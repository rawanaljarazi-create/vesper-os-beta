#!/bin/bash
# Build the Comet live ISO: the TV / living-room game console edition of VesperOS NEXT.
# All branding comes from BRAND / VERSION / LABEL / SLUG below (override from the environment).
#
#   sudo recipe/build-console-iso.sh WORKDIR [OUT.iso]   (default WORKDIR/release/$SLUG-$VERSION-x86_64.iso)
#
# Reuses WORKDIR/rootfs (a configured VesperOS NEXT rootfs from build-iso.sh, or builds one),
# adds recipe/packages/console.list, lays the overlay again and enables the console bits.
# Emulators other than RetroArch are installed on demand from Flathub/GitHub at first use:
# no firmware, BIOS, keys or games are ever bundled or downloaded.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
WORK=${1:?usage: $0 WORKDIR OUT.iso}
COMP=${VESPER_SQUASH_COMP:-zstd}
BRAND=${BRAND:-Comet}
VERSION=${VERSION:-1.0.0-alpha16}
LABEL=${LABEL:-COMET}
SLUG=${SLUG:-comet}
TESTSFX=""; [ "${COMET_TEST:-0}" = 1 ] && TESTSFX="-test"
ISO=${2:-$WORK/release/$SLUG-$VERSION$TESTSFX-x86_64.iso}
VPRETTY=$(echo "$VERSION" | sed "s/-alpha/ Alpha /; s/-beta/ Beta /")
[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
step() { printf '==> %s\n' "$*"; }
ROOT="$WORK/rootfs" TREE="$WORK/iso"
[ -x "$ROOT/usr/bin/vesper-core" ] || "$HERE/build-rootfs.sh" "$ROOT"
[ -e "$ROOT/.vesper-configured" ] || "$HERE/build-rootfs.sh" --configure "$ROOT"

for d in proc sys dev dev/pts run; do mkdir -p "$ROOT/$d"; done
mount -t proc proc "$ROOT/proc"; mount -t sysfs sys "$ROOT/sys"
mount --bind /dev "$ROOT/dev"; mount --bind /dev/pts "$ROOT/dev/pts"; mount -t tmpfs tmpfs "$ROOT/run"
trap 'umount -l "$ROOT/run" "$ROOT/dev/pts" "$ROOT/dev" "$ROOT/sys" "$ROOT/proc" 2>/dev/null || true' EXIT
mkdir -p "$ROOT/run/systemd/resolve"; cp -L /etc/resolv.conf "$ROOT/run/systemd/resolve/stub-resolv.conf"
PKGS=$(grep -hv '^\s*#' "$HERE/packages/console.list" | sed '/^\s*$/d' | tr '\n' ' ')
if ! chroot "$ROOT" dpkg -s $PKGS >/dev/null 2>&1; then
	step "installing console packages"
	chroot "$ROOT" sh -c "export DEBIAN_FRONTEND=noninteractive; apt-get update -q && apt-get install -y -q --no-install-recommends $PKGS && apt-get clean"
fi
step "laying the overlay"
tar -C "$REPO/overlay" --exclude=__pycache__ --exclude="*.pyc" -cf - . | tar -C "$ROOT" -xf - --keep-directory-symlink --no-same-owner
step "boot splash: $BRAND"
COMET_FONT="$ROOT/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf" python3 "$REPO/scripts/gen-comet-assets.py" "$BRAND"
tar -C "$REPO/overlay-comet" -cf - . | tar -C "$ROOT" -xf - --keep-directory-symlink --no-same-owner
sed -i "s/^export USERFULLNAME=.*/export USERFULLNAME=\"$BRAND Player\"/; s/^export FLAVOUR=.*/export FLAVOUR=$BRAND/" "$ROOT"/etc/casper.conf
chroot "$ROOT" /bin/sh -exc '
chmod 0755 /usr/bin/vesper-* /usr/sbin/vesper-* /usr/lib/vespercore/vespercore-* /usr/lib/vesper/vesper-* /usr/lib/vesper/aurora-* /usr/lib/vesper/recovery/vesper-recovery-menu /usr/lib/vesper/recovery/initramfs-tools/hooks/vesper-recovery /usr/lib/vesper/recovery/initramfs-tools/scripts/init-premount/vesper-recovery /etc/grub.d/41_vesper-recovery
DEBIAN_FRONTEND=noninteractive pam-auth-update --package --enable fprintd || true
systemd-tmpfiles --create >/dev/null 2>&1 || true
systemctl enable vespercore-games.service vesper-session-activate.service cups.service avahi-daemon.service cups-browsed.service
udevadm hwdb --update >/dev/null 2>&1 || true
printf "[Daemon]\nTheme=comet\nShowDelay=0\n" > /etc/plymouth/plymouthd.conf
update-alternatives --install /usr/share/plymouth/themes/default.plymouth default.plymouth /usr/share/plymouth/themes/comet/comet.plymouth 400
update-alternatives --set default.plymouth /usr/share/plymouth/themes/comet/comet.plymouth
update-initramfs -u -k all
apt-get clean
'
# The QEMU self-test (drives the UI with a virtual pad, creates empty test games) is only in COMET_TEST=1 builds.
sed -i "/# comet-test hosts/d" "$ROOT"/etc/hosts
rm -rf "$ROOT"/usr/lib/vesper/vesper-console-selftest "$ROOT"/usr/lib/systemd/system/vesper-console-selftest.service \
	"$ROOT"/etc/systemd/system/graphical.target.wants/vesper-console-selftest.service "$ROOT"/usr/share/comet-test
if [ "${COMET_TEST:-0}" = 1 ]; then
	step "TEST BUILD: adding the QEMU self-test (not for release)"
	install -m 0755 "$REPO/tests/qemu/vesper-console-selftest" "$ROOT"/usr/lib/vesper/
	install -m 0644 "$REPO/tests/qemu/vesper-console-selftest.service" "$ROOT"/usr/lib/systemd/system/
	ln -sf /usr/lib/systemd/system/vesper-console-selftest.service "$ROOT"/etc/systemd/system/graphical.target.wants/vesper-console-selftest.service
	mkdir -p "$ROOT"/usr/share/comet-test && cp "$REPO"/tests/qemu/fixtures/* "$ROOT"/usr/share/comet-test/
	[ -d "${COMET_TEST_SEED:-/nonexistent}" ] && mkdir -p "$ROOT"/usr/share/comet-test/seed && cp "${COMET_TEST_SEED}"/* "$ROOT"/usr/share/comet-test/seed/
fi
step "branding: $BRAND $VERSION"
for f in "$ROOT"/usr/share/vesper-console/index.html "$ROOT"/usr/share/vesper-console/app.js "$ROOT"/usr/bin/vesper-console \
	"$ROOT"/usr/share/wayland-sessions/vesper-console.desktop "$ROOT"/usr/share/applications/vesper-console-mode.desktop \
	"$ROOT"/usr/share/aurora/index.html "$ROOT"/usr/share/aurora/aurora.js; do
	[ -f "$f" ] && sed -i "s/@BRAND@/$BRAND/g; s/@VERSION@/$VERSION/g" "$f"
done
# Aurora 3D assets stay out of the Comet image; they install only when the user opts in.
rm -rf "$ROOT"/usr/share/aurora-3d
sed -i "s/Welcome to VesperOS/Welcome to $BRAND/g; s/Start using VesperOS/Start using $BRAND/; s/VesperOS NEXT is set up/$BRAND is set up/" \
	"$ROOT"/usr/share/vesper-oobe/index.html "$ROOT"/usr/bin/vesper-oobe
# first-boot setup page: Comet words and logo instead of the VesperOS evening-desktop copy
LBRAND=$(echo "$BRAND" | tr 'A-Z' 'a-z')
sed -i -e '/class="aside"/d' \
	-e "s|An evening desktop, built to stay out of your way.|Games, apps and music, ready for the couch. Let's make your account.|" \
	-e "s|Your evening desktop is ready|$BRAND is ready|" \
	-e "s|Settings, containers and recovery are all in Vesper Settings.|Your games, apps and music are on the home screen. Desktop mode is in Settings.|" \
	-e "s|value=\"vesperos\"|value=\"$LBRAND\"|" -e "s|alt=\"VesperOS\"|alt=\"$BRAND\"|" \
	"$ROOT"/usr/share/vesper-oobe/index.html
sed -i "s/^VERSION=.*/VERSION=\"$VPRETTY\"/; s/^PRETTY_NAME=.*/PRETTY_NAME=\"$BRAND $VPRETTY (built on VesperOS NEXT)\"/; s/^NAME=.*/NAME=\"$BRAND\"/" "$ROOT"/etc/os-release
printf '%s\n' "BRAND=$BRAND" "VERSION=$VERSION" "BASE=VesperOS NEXT" > "$ROOT"/etc/comet-release
# Live Comet: casper autologin must start Game Mode, not the VesperOS GNOME session.
if grep -q '^DefaultSession=' "$ROOT"/etc/gdm3/custom.conf; then
	sed -i 's/^DefaultSession=.*/DefaultSession=vesper-console.desktop/' "$ROOT"/etc/gdm3/custom.conf
else
	sed -i '/^\[daemon\]/a DefaultSession=vesper-console.desktop' "$ROOT"/etc/gdm3/custom.conf
fi
mkdir -p "$ROOT"/var/lib/AccountsService/users
printf '[User]\nSession=vesper-console\nXSession=vesper-console\nSystemAccount=false\n' > "$ROOT"/var/lib/AccountsService/users/vesper
chmod 600 "$ROOT"/var/lib/AccountsService/users/vesper
rm -rf "$ROOT"/var/lib/apt/lists/* "$ROOT"/var/cache/apt/*.bin "$ROOT"/tmp/*
umount -l "$ROOT/run" "$ROOT/dev/pts" "$ROOT/dev" "$ROOT/sys" "$ROOT/proc"; trap - EXIT

step "laying out the ISO tree"
rm -rf "$TREE"; mkdir -p "$TREE/casper" "$TREE/boot/grub" "$TREE/.disk"
KVER=$(ls "$ROOT"/boot/vmlinuz-* | sed 's#.*/vmlinuz-##' | sort -V | tail -1)
cp "$ROOT/boot/vmlinuz-$KVER" "$TREE/casper/vmlinuz"
cp "$ROOT/boot/initrd.img-$KVER" "$TREE/casper/initrd"
chroot "$ROOT" dpkg-query -W --showformat='${Package} ${Version}\n' > "$TREE/casper/filesystem.manifest"
du -sx --block-size=1 "$ROOT" | cut -f1 > "$TREE/casper/filesystem.size"
echo "$BRAND $VERSION (built on VesperOS NEXT) - amd64 ($(date -u +%Y%m%d))" > "$TREE/.disk/info"
touch "$TREE/.disk/base_installable"; echo "full_cd/single" > "$TREE/.disk/cd_type"
step "squashing the rootfs ($COMP)"
case "$COMP" in xz) CARGS=(-comp xz -Xbcj x86 -b 1M) ;; zstd) CARGS=(-comp zstd -Xcompression-level 15 -b 1M) ;; *) exit 2 ;; esac
mksquashfs "$ROOT" "$TREE/casper/filesystem.squashfs" -noappend -no-progress "${CARGS[@]}" \
	-wildcards -e 'proc/*' -e 'sys/*' -e 'dev/*' -e 'run/*' -e 'tmp/*' -e .vesper-configured
cat > "$TREE/boot/grub/grub.cfg" <<EOF
set timeout=6
set default=0
insmod all_video
insmod gfxterm
insmod png
if loadfont unicode; then set gfxmode=auto; terminal_output gfxterm; fi
set menu_color_normal=light-gray/black
set menu_color_highlight=white/magenta
menuentry "Play $BRAND $VPRETTY" --id live {
	set gfxpayload=keep
	linux /casper/vmlinuz boot=casper quiet splash ---
	initrd /casper/initrd
}
menuentry "$BRAND (safe graphics)" --id safe {
	linux /casper/vmlinuz boot=casper nomodeset vesper.safe=1 ---
	initrd /casper/initrd
}
if [ "\$grub_platform" = "efi" ]; then
	menuentry "UEFI firmware settings" { fwsetup }
else
	menuentry "Boot from the first hard disk" { set root=(hd0); chainloader +1 }
fi
EOF
step "making the hybrid UEFI + BIOS image"
mkdir -p "$(dirname "$ISO")"
rm -f "$ISO" "$ISO.sha256"   # xorriso would otherwise add a session to an old image
grub-mkrescue -o "$ISO" "$TREE" -- -volid "$LABEL"
( cd "$(dirname "$ISO")" && sha256sum "$(basename "$ISO")" > "$(basename "$ISO").sha256" )
step "ISO ready: $ISO ($(du -h "$ISO" | cut -f1))"
