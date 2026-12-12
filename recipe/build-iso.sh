#!/bin/bash
# Build the VesperOS NEXT live ISO (UEFI + BIOS, casper live boot, Plymouth splash).
#
#   sudo recipe/build-iso.sh WORKDIR OUT.iso
#
# WORKDIR holds the rootfs and ISO tree (scratch, several GB). Reuses WORKDIR/rootfs if
# it is already built (delete it to rebuild). Needs: mmdebstrap, ubuntu-keyring,
# squashfs-tools, xorriso, grub-pc-bin, grub-efi-amd64-bin, mtools.
# VESPER_SQUASH_COMP=xz (default, smallest) or zstd (faster build).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=${1:?usage: $0 WORKDIR OUT.iso}
ISO=${2:?usage: $0 WORKDIR OUT.iso}
COMP=${VESPER_SQUASH_COMP:-xz}
VERSION=5.0.0-alpha2
LABEL=VESPEROS_NEXT
[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
step() { printf '==> %s\n' "$*"; }

ROOT="$WORK/rootfs" TREE="$WORK/iso"
if [ ! -x "$ROOT/usr/bin/vesper-core" ]; then
	rm -rf "$ROOT"
	step "building rootfs"
	"$HERE/build-rootfs.sh" "$ROOT"
elif [ ! -e "$ROOT/.vesper-configured" ]; then
	step "configuring existing rootfs"
	"$HERE/build-rootfs.sh" --configure "$ROOT"
fi

step "laying out the ISO tree"
rm -rf "$TREE"; mkdir -p "$TREE/casper" "$TREE/boot/grub" "$TREE/.disk"
KVER=$(ls "$ROOT"/boot/vmlinuz-* | sed 's#.*/vmlinuz-##' | sort -V | tail -1)
cp "$ROOT/boot/vmlinuz-$KVER" "$TREE/casper/vmlinuz"
cp "$ROOT/boot/initrd.img-$KVER" "$TREE/casper/initrd"
chroot "$ROOT" dpkg-query -W --showformat='${Package} ${Version}\n' > "$TREE/casper/filesystem.manifest"
du -sx --block-size=1 "$ROOT" | cut -f1 > "$TREE/casper/filesystem.size"
echo "VesperOS NEXT $VERSION \"VesperCore\" - Alpha amd64 ($(date -u +%Y%m%d))" > "$TREE/.disk/info"
touch "$TREE/.disk/base_installable"
echo "full_cd/single" > "$TREE/.disk/cd_type"

step "squashing the rootfs ($COMP)"
case "$COMP" in
	xz) CARGS=(-comp xz -Xbcj x86 -b 1M) ;;
	zstd) CARGS=(-comp zstd -Xcompression-level 19 -b 1M) ;;
	*) echo "unknown VESPER_SQUASH_COMP=$COMP" >&2; exit 2 ;;
esac
mksquashfs "$ROOT" "$TREE/casper/filesystem.squashfs" -noappend -no-progress "${CARGS[@]}" \
	-wildcards -e 'proc/*' -e 'sys/*' -e 'dev/*' -e 'run/*' -e 'tmp/*' -e .vesper-configured

cat > "$TREE/boot/grub/grub.cfg" <<EOF
set timeout=8
set default=0
insmod all_video
insmod gfxterm
insmod png
if loadfont unicode; then
	set gfxmode=auto
	terminal_output gfxterm
fi
set menu_color_normal=light-gray/black
set menu_color_highlight=white/blue

menuentry "Try VesperOS NEXT $VERSION" --id live {
	set gfxpayload=keep
	linux /casper/vmlinuz boot=casper quiet splash ---
	initrd /casper/initrd
}
menuentry "VesperOS NEXT (Upgrade / Keep /home)" --id keep-home {
	set gfxpayload=keep
	linux /casper/vmlinuz boot=casper vesper.mode=keep-home quiet splash ---
	initrd /casper/initrd
}
menuentry "VesperOS NEXT (safe graphics)" --id safe {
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
grub-mkrescue -o "$ISO" "$TREE" -- -volid "$LABEL"
( cd "$(dirname "$ISO")" && sha256sum "$(basename "$ISO")" > "$(basename "$ISO").sha256" )
step "ISO ready: $ISO ($(du -h "$ISO" | cut -f1))"
