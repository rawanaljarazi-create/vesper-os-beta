#!/bin/bash
# Build the VesperOS NEXT rootfs: Ubuntu LTS (systemd) + GNOME minimal + Vesper Shell,
# then lay the overlay (VesperCore, OOBE, Plymouth, installer, recovery) on top.
#
#   recipe/build-rootfs.sh --plan              print the steps, download nothing
#   sudo recipe/build-rootfs.sh OUTDIR         build the live rootfs into OUTDIR
#   (recipe/build-iso.sh wraps this and turns OUTDIR into a bootable live ISO)
#
# Ubuntu suite defaults to the current LTS (26.04 "resolute"); override with VESPER_SUITE.
# Needs on the build host: mmdebstrap, ubuntu-keyring.
# minbase does not install apt (Priority:important); recipe/packages/base.list includes it.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
SUITE=${VESPER_SUITE:-resolute}
MIRROR=${VESPER_MIRROR:-http://archive.ubuntu.com/ubuntu}
KEYRING=${VESPER_KEYRING:-/usr/share/keyrings/ubuntu-archive-keyring.gpg}
PLAN=0
[ "${1:-}" = --plan ] && PLAN=1
OUT=${1:-}
pkgs() { grep -hv '^\s*#' "$@" | sed '/^\s*$/d' | paste -sd, -; }
BASE=$(pkgs "$HERE/packages/base.list")
GNOME=$(pkgs "$HERE/packages/gnome.list")

step() { printf '==> %s\n' "$*"; }
if [ "$PLAN" -eq 1 ]; then
	step "mmdebstrap --variant=minbase --components=main,restricted,universe $SUITE OUT $MIRROR (no recommends)"
	step "  include: $(echo "$BASE" | tr ',' ' ' | wc -w) base packages + $(echo "$GNOME" | tr ',' ' ' | wc -w) GNOME packages (no ubuntu-desktop, no snaps)"
	step "  drop docs, man pages, info and locales other than en/ar"
	step "copy overlay/ -> OUT/"
	step "chroot: locale, casper live user, systemd-sysusers, tmpfiles, schemas, dconf"
	step "chroot: Plymouth theme vesper (plymouthd.conf + default.plymouth); update-initramfs -u"
	step "chroot: systemctl enable vespercore.target vesper-snapshot.timer vesper-backup.timer vesper-oobe.service vesper-next-firstboot.service gdm3"
	step "chroot: apt-get clean; empty machine-id and apt lists (oobe-pending is set by the installer, not the live image)"
	exit 0
fi

# Configure the rootfs in a chroot. Separate from the package install so a failed
# step can be fixed and re-run without downloading everything again:
#   sudo recipe/build-rootfs.sh --configure OUTDIR
configure() {
	local R=$1
	for d in proc sys dev dev/pts run; do mkdir -p "$R/$d"; done
	mount -t proc proc "$R/proc"; mount -t sysfs sys "$R/sys"
	mount --bind /dev "$R/dev"; mount --bind /dev/pts "$R/dev/pts"; mount -t tmpfs tmpfs "$R/run"
	trap 'umount -l "$R/run" "$R/dev/pts" "$R/dev" "$R/sys" "$R/proc" 2>/dev/null || true' RETURN
	tar -C "$REPO/overlay" --exclude=__pycache__ --exclude="*.pyc" -cf - . | tar -C "$R" -xf - --keep-directory-symlink --no-same-owner
	chroot "$R" /bin/sh -exc '
chmod 0755 /usr/bin/vesper-* /usr/sbin/vesper-* /usr/lib/vespercore/vespercore-* /usr/lib/vesper/vesper-* /usr/lib/vesper/recovery/vesper-recovery-menu /usr/lib/vesper/recovery/initramfs-tools/hooks/vesper-recovery /usr/lib/vesper/recovery/initramfs-tools/scripts/init-premount/vesper-recovery /etc/grub.d/41_vesper-recovery
echo vesperos > /etc/hostname
printf "127.0.0.1 localhost\n127.0.1.1 vesperos\n" > /etc/hosts
locale-gen en_US.UTF-8
echo LANG=en_US.UTF-8 > /etc/default/locale
printf "export USERNAME=vesper\nexport USERFULLNAME=\"VesperOS Live\"\nexport HOST=vesperos\nexport BUILD_SYSTEM=Ubuntu\nexport FLAVOUR=VesperOS\n" > /etc/casper.conf
mkdir -p /etc/dpkg/dpkg.cfg.d
printf "path-exclude=/usr/share/doc/*\npath-include=/usr/share/doc/*/copyright\npath-exclude=/usr/share/man/*\npath-exclude=/usr/share/info/*\n" > /etc/dpkg/dpkg.cfg.d/01-vesper-nodoc
systemd-sysusers
systemd-tmpfiles --create >/dev/null 2>&1 || true
glib-compile-schemas /usr/share/glib-2.0/schemas
glib-compile-schemas /usr/share/gnome-shell/extensions/vesper-shell@vesperos.org/schemas
dconf update
# plymouth-set-default-theme is gone from current Ubuntu plymouth; set the theme directly
mkdir -p /etc/plymouth
printf "[Daemon]\nTheme=vesper\nShowDelay=0\n" > /etc/plymouth/plymouthd.conf
update-alternatives --install /usr/share/plymouth/themes/default.plymouth default.plymouth /usr/share/plymouth/themes/vesper/vesper.plymouth 300
update-alternatives --set default.plymouth /usr/share/plymouth/themes/vesper/vesper.plymouth
DEBIAN_FRONTEND=noninteractive pam-auth-update --package --enable fprintd || true
systemctl enable vespercore.target vesper-snapshot.timer vesper-backup.timer vesper-oobe.service vesper-next-firstboot.service vesper-live-activate.service cups.service avahi-daemon.service cups-browsed.service gdm3
# Desktop live image: hide the Comet session so GDM only offers GNOME. The Comet ISO lays the overlay again.
if [ -f /usr/share/wayland-sessions/vesper-console.desktop ] && ! grep -q '^NoDisplay=' /usr/share/wayland-sessions/vesper-console.desktop; then
	printf "NoDisplay=true\n" >> /usr/share/wayland-sessions/vesper-console.desktop
fi
if [ -f /usr/share/wayland-sessions/aurora.desktop ] && ! grep -q '^NoDisplay=' /usr/share/wayland-sessions/aurora.desktop; then
	printf "NoDisplay=true\n" >> /usr/share/wayland-sessions/aurora.desktop
fi
update-initramfs -u -k all
apt-get clean
'
	rm -rf "$R"/var/lib/apt/lists/* "$R"/var/cache/apt/*.bin "$R"/tmp/*
	: > "$R/etc/machine-id"; rm -f "$R/var/lib/dbus/machine-id"
	touch "$R/.vesper-configured"
}
if [ "${1:-}" = --configure ]; then
	[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
	configure "${2:?usage: $0 --configure OUTDIR}"
	step "rootfs configured in $2"
	exit 0
fi
[ -n "$OUT" ] || { echo "usage: $0 --plan | OUTDIR" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
[ ! -e "$OUT" ] || [ -z "$(ls -A "$OUT")" ] || { echo "$OUT is not empty" >&2; exit 1; }

mmdebstrap --variant=minbase --components=main,restricted,universe \
	--keyring="$KEYRING" \
	--aptopt='APT::Install-Recommends "false"' \
	--dpkgopt='path-exclude=/usr/share/doc/*' \
	--dpkgopt='path-include=/usr/share/doc/*/copyright' \
	--dpkgopt='path-exclude=/usr/share/man/*' \
	--dpkgopt='path-exclude=/usr/share/info/*' \
	--dpkgopt='path-exclude=/usr/share/help/*' \
	--dpkgopt='path-include=/usr/share/help/C/*' \
	--dpkgopt='path-exclude=/usr/share/locale/*' \
	--dpkgopt='path-include=/usr/share/locale/en*' \
	--dpkgopt='path-include=/usr/share/locale/ar*' \
	--dpkgopt='path-include=/usr/share/locale/locale.alias' \
	--include="$BASE,$GNOME" \
		"$SUITE" "$OUT" "deb $MIRROR $SUITE main restricted universe" "deb $MIRROR $SUITE-updates main restricted universe" "deb http://security.ubuntu.com/ubuntu $SUITE-security main restricted universe"
configure "$OUT"
step "rootfs ready in $OUT"
