#!/bin/bash
# Build the VesperOS NEXT rootfs: Ubuntu LTS (systemd) + GNOME minimal + Vesper Shell,
# then lay the overlay (VesperCore, OOBE, Plymouth, installer, recovery) on top.
#
#   recipe/build-rootfs.sh --plan              print the steps, download nothing
#   sudo recipe/build-rootfs.sh OUTDIR         build into OUTDIR (several GB; not run in Phase 1)
#
# Ubuntu suite defaults to the current LTS (26.04 "resolute"); override with VESPER_SUITE.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
SUITE=${VESPER_SUITE:-resolute}
MIRROR=${VESPER_MIRROR:-http://archive.ubuntu.com/ubuntu}
PLAN=0
[ "${1:-}" = --plan ] && PLAN=1
OUT=${1:-}
pkgs() { grep -hv '^\s*#' "$@" | sed '/^\s*$/d' | paste -sd, -; }
BASE=$(pkgs "$HERE/packages/base.list")
GNOME=$(pkgs "$HERE/packages/gnome.list")

step() { printf '==> %s\n' "$*"; }
if [ "$PLAN" -eq 1 ]; then
	step "mmdebstrap --variant=minbase --components=main,restricted,universe $SUITE OUT $MIRROR"
	step "  include: $(echo "$BASE" | tr ',' ' ' | wc -w) base packages + $(echo "$GNOME" | tr ',' ' ' | wc -w) GNOME packages (no ubuntu-desktop, no snaps)"
	step "copy overlay/ -> OUT/"
	step "chroot: systemd-sysusers; systemd-tmpfiles --create; glib-compile-schemas; dconf update"
	step "chroot: plymouth-set-default-theme vesper; update-initramfs -u"
	step "chroot: systemctl enable vespercore.target vesper-snapshot.timer vesper-backup.timer vesper-oobe.service vesper-next-firstboot.service gdm3"
	step "chroot: touch /var/lib/vesper/oobe-pending; apt-get clean"
	step "mksquashfs OUT -> casper/filesystem.squashfs (ISO step, Phase 2)"
	exit 0
fi
[ -n "$OUT" ] || { echo "usage: $0 --plan | OUTDIR" >&2; exit 2; }
[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
mmdebstrap --variant=minbase --components=main,restricted,universe \
	--include="$BASE,$GNOME" --dpkgopt='path-exclude=/usr/share/doc/*' \
	"$SUITE" "$OUT" "$MIRROR"
cp -a "$REPO/overlay/." "$OUT/"
chmod 0755 "$OUT"/usr/bin/vesper-* "$OUT"/usr/sbin/vesper-* "$OUT"/usr/lib/vespercore/vespercore-* "$OUT"/usr/lib/vesper/vesper-* "$OUT"/etc/grub.d/41_vesper-recovery
chroot "$OUT" /bin/sh -e <<'CH'
systemd-sysusers
systemd-tmpfiles --create
glib-compile-schemas /usr/share/glib-2.0/schemas
glib-compile-schemas /usr/share/gnome-shell/extensions/vesper-shell@vesperos.org/schemas
dconf update
plymouth-set-default-theme vesper
update-initramfs -u
systemctl enable vespercore.target vesper-snapshot.timer vesper-backup.timer vesper-oobe.service vesper-next-firstboot.service gdm3
mkdir -p /var/lib/vesper && touch /var/lib/vesper/oobe-pending
apt-get clean
CH
step "rootfs ready in $OUT"
