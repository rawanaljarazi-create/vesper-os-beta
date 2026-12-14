#!/bin/bash
# comet-install — guided Comet installer. Run from the Comet live USB (Desktop mode terminal):
#   sudo bash comet-install.sh
# Wraps vesper-install-next. ERASES the disk you pick.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || exec sudo bash "$0" "$@"
command -v vesper-install-next >/dev/null || { echo "vesper-install-next not found. Boot the Comet USB first."; exit 1; }

# the disk the live system booted from, so we never offer it
LIVE=$(findmnt -no SOURCE /cdrom 2>/dev/null || findmnt -no SOURCE /run/live/medium 2>/dev/null || true)
LIVE_DISK=${LIVE:+$(lsblk -no PKNAME "$LIVE" 2>/dev/null || true)}

echo; echo "  Comet installer"; echo "  ---------------"
echo "  Disks you can install to:"; echo
mapfile -t DISKS < <(lsblk -dno NAME,TYPE,RM | awk '$2=="disk"{print $1}' | grep -v "^${LIVE_DISK:-__none__}$" | grep -v '^loop\|^zram\|^sr')
[ ${#DISKS[@]} -gt 0 ] || { echo "  No disks found (other than the USB you booted from)."; exit 1; }
i=1; for d in "${DISKS[@]}"; do
  printf '  %d) /dev/%-10s %8s  %s\n' $i "$d" "$(lsblk -dno SIZE /dev/$d)" "$(lsblk -dno MODEL /dev/$d | xargs)"; i=$((i+1))
done
echo; read -rp "  Pick a disk number: " n
[[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le ${#DISKS[@]} ] || { echo "  Not a valid choice."; exit 1; }
DISK=/dev/${DISKS[$((n-1))]}

echo; lsblk -o NAME,SIZE,FSTYPE,LABEL,MOUNTPOINTS "$DISK"; echo
read -rp "  Encrypt the disk (asks for a passphrase at boot)? [y/N] " e
ENC=(); [[ "$e" =~ ^[Yy]$ ]] && ENC=(--encrypt)

echo; echo "  Plan (nothing changed yet):"; vesper-install-next fresh --disk "$DISK" "${ENC[@]}" --dry-run
echo; echo "  EVERYTHING on $DISK will be erased."
read -rp "  Type the disk name ($(basename "$DISK")) to confirm: " c
[ "$c" = "$(basename "$DISK")" ] || { echo "  Cancelled. Nothing was changed."; exit 1; }

umount "${DISK}"* 2>/dev/null || true
vesper-install-next fresh --disk "$DISK" "${ENC[@]}" --yes
echo; echo "  Done. Remove the USB and reboot:  sudo reboot"
