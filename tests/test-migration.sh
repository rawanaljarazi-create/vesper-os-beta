#!/bin/bash
# End-to-end dry run in a temp dir: fake VesperOS 4 root -> vesper-prepare-next
# (USB + no-USB GRUB modes) -> vesper-install-next keep-home -> first-boot cleanup.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(dirname "$HERE")
PREP="$REPO/bridge-4.0.10/overlay/usr/local/sbin/vesper-prepare-next"
INST="$REPO/overlay/usr/sbin/vesper-install-next"
FB="$REPO/overlay/usr/lib/vesper/vesper-next-firstboot"
T=$(mktemp -d /tmp/vesper-mig.XXXXXX); trap 'rm -rf "$T"' EXIT
R=$T/root
fail() { echo "FAIL: $*"; exit 1; }
homesum() { (cd "$R/home" && find . -path ./.vesper-migrate -prune -o -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1); }

# ---- fake VesperOS 4 (Alpine) root
mkdir -p "$R"/{etc/apk,etc/vesper,etc/NetworkManager/system-connections,var/lib/iwd,usr/bin,lib,sbin,boot/grub,proc,home/alex/Documents,home/alex/.config/vesper,var/lib/flatpak/app/org.gimp.GIMP,var/lib/machines/deb1/etc,root,vesper-next-stage}
echo "3.24.0" > "$R/etc/alpine-release"
cp "$REPO/../vesper-os/overlay/usr/share/vesper/os-release" "$R/etc/os-release" 2>/dev/null || printf 'NAME="VesperOS"\nID=vesperos\nID_LIKE=alpine\nVERSION_ID="4.0.9"\n' > "$R/etc/os-release"
printf 'root:x:0:0:root:/root:/bin/ash\nalex:x:1000:1000:Alex:/home/alex:/bin/ash\n' > "$R/etc/passwd"
printf 'root:x:0:\nwheel:x:10:alex\naudio:x:18:alex\nalex:x:1000:\n' > "$R/etc/group"
printf 'root:*:0::::::\nalex:$6$salt$hashvalue:20000:0:99999:7:::\n' > "$R/etc/shadow"
echo beta > "$R/etc/vesper/update-channel"; echo vesperbox > "$R/etc/hostname"
printf '/dev/sda2 / ext4 rw 0 0\n' > "$R/proc/mounts"; printf 'MemTotal:        6000000 kB\n' > "$R/proc/meminfo"
printf 'UUID=OLD / ext4 defaults 0 1\nUUID=EFI /boot/efi vfat defaults 0 2\n' > "$R/etc/fstab"
printf '[connection]\nid=HomeNM\ntype=wifi\n' > "$R/etc/NetworkManager/system-connections/HomeNM.nmconnection"
printf '[Security]\nPassphrase=iwdsecret\n' > "$R/var/lib/iwd/CafeNet.psk"
echo apk > "$R/usr/bin/apk"; echo busybox > "$R/sbin/init"; echo stale > "$R/vesper-next-stage/junk"
head -c 200000 /dev/urandom > "$R/home/alex/Documents/big.bin"; echo "my notes" > "$R/home/alex/Documents/notes.txt"
echo "/usr/share/vesper/wallpapers/dusk.jpg" > "$R/home/alex/.config/vesper/wallpaper"
ln -s Documents/notes.txt "$R/home/alex/link"
echo deb > "$R/var/lib/machines/deb1/etc/os-release"; echo keep > "$R/var/lib/flatpak/app/org.gimp.GIMP/marker"
cp "$REPO/../vesper-os/overlay/usr/share/grub/grub.cfg" "$R/boot/grub/grub.cfg" 2>/dev/null || printf 'set default=0\nset timeout_style=menu\nmenuentry "VesperOS 4" {}\n' > "$R/boot/grub/grub.cfg"
H0=$(homesum)

# ---- prepare: dry run changes nothing
export VESPER_PREPARE_ROOT="$R"
sh "$PREP" --dry-run >/dev/null
[ ! -e "$R/home/.vesper-migrate" ] || fail "dry run created the export"
# ---- USB mode
sh "$PREP" --yes > "$T/prep.log"
M="$R/home/.vesper-migrate"
[ -f "$M/READY" ] && [ -f "$M/manifest.sha256" ] || fail "export incomplete"
(cd "$M" && sha256sum -c --quiet manifest.sha256) || fail "manifest does not verify"
grep -q $'^alex\t1000\t1000\tAlex\t/home/alex\t/bin/ash\twheel,audio$' "$M/account/users.tsv" || fail "users.tsv: $(cat "$M/account/users.tsv")"
grep -q '^alex:\$6\$salt' "$M/account/shadow" || fail "shadow hash not exported"
[ "$(stat -c %a "$M/account/shadow")" = 600 ] || fail "shadow export not 0600"
grep -qx org.gimp.GIMP "$M/flatpak/apps.txt" || fail "flatpak list"
grep -qx deb1 "$M/containers/machines.txt" || fail "container list"
[ -f "$M/network/iwd/CafeNet.psk" ] && [ -f "$M/network/system-connections/HomeNM.nmconnection" ] || fail "wifi export"
[ "$(homesum)" = "$H0" ] || fail "prepare changed /home"
echo "ok: vesper-prepare-next USB mode (export + SHA-256 manifest, /home untouched)"
# ---- no-USB GRUB-to-RAM mode
mkdir -p "$T/iso/casper"; for f in vmlinuz initrd filesystem.squashfs; do echo "$f" > "$T/iso/casper/$f"; done
sh "$PREP" --grub --iso "$T/iso" --yes > "$T/prep2.log"
for f in vmlinuz initrd filesystem.squashfs SHA256SUMS; do [ -f "$R/vesper-next-stage/casper/$f" ] || fail "stage missing $f"; done
grep -q 'BEGIN VESPER-NEXT-STAGE' "$R/boot/grub/grub.cfg" || fail "GRUB entry not added"
grep -q 'toram' "$R/boot/grub/grub.cfg" && grep -q 'live-media-path=/vesper-next-stage/casper' "$R/boot/grub/grub.cfg" || fail "entry is not toram"
[ "$(grep -c 'BEGIN VESPER-NEXT-STAGE' "$R/boot/grub/grub.cfg")" = 1 ] || fail "duplicate entry"
sh "$PREP" --grub --iso "$T/iso" --yes >/dev/null   # idempotent
[ "$(grep -c 'BEGIN VESPER-NEXT-STAGE' "$R/boot/grub/grub.cfg")" = 1 ] || fail "re-run duplicated the entry"
[ "$(wc -c < "$R/boot/grub/grubenv")" = 1024 ] && grep -q vesper_next_stage=1 "$R/boot/grub/grubenv" || fail "grubenv one-shot flag"
# low RAM must refuse no-USB mode
printf 'MemTotal: 2000000 kB\n' > "$R/proc/meminfo"
if sh "$PREP" --grub --iso "$T/iso" --yes >/dev/null 2>&1; then fail "low RAM accepted for toram"; fi
printf 'MemTotal: 6000000 kB\n' > "$R/proc/meminfo"
[ "$(homesum)" = "$H0" ] || fail "staging changed /home"
echo "ok: vesper-prepare-next no-USB mode (stage + one-time toram GRUB entry, idempotent, RAM check)"
unset VESPER_PREPARE_ROOT

# ---- fake NEXT rootfs (stands in for filesystem.squashfs)
F=$T/rootfs
mkdir -p "$F"; cp -a "$REPO/overlay/." "$F/"
mkdir -p "$F/usr/bin" "$F/var/lib/vesper"
printf 'root:x:0:0:root:/root:/bin/bash\nsystemd-network:x:998:998::/:/usr/sbin/nologin\n' > "$F/etc/passwd"
printf 'root:x:0:\nsudo:x:27:\nadm:x:4:\naudio:x:29:\nvideo:x:44:\nnetdev:x:120:\nlpadmin:x:121:\n' > "$F/etc/group"
printf 'root:*:20000:0:99999:7:::\n' > "$F/etc/shadow"
echo dpkg > "$F/usr/bin/dpkg"; mkdir -p "$F/home/should-not-land"
# live-image leftovers the installer must strip
mkdir -p "$F/etc/gdm3" "$F/etc/initramfs-tools/conf.d" "$F/etc/sudoers.d"
printf '[daemon]\nAutomaticLoginEnable=true\nAutomaticLogin=vesper\nWaylandEnable=true\n' > "$F/etc/gdm3/custom.conf"
printf 'export USERNAME=vesper\nexport FLAVOUR=VesperOS\n' > "$F/etc/casper.conf"
printf 'vesper:x:1001:1001:VesperOS Live,,,:/home/vesper:/bin/bash\n' >> "$F/etc/passwd"
printf 'vesper:!:20000:0:99999:7:::\n' >> "$F/etc/shadow"
printf 'vesper:x:1001:\n' >> "$F/etc/group"
echo 'vesper ALL=(ALL) NOPASSWD: ALL' > "$F/etc/sudoers.d/casper"
echo 'machine-id-from-live' > "$F/etc/machine-id"

# ---- install: dry run changes nothing
snap() { (cd "$R" && find . | LC_ALL=C sort | sha256sum); }
S0=$(snap)
bash "$INST" keep-home --target "$R" --rootfs "$F" --dry-run > "$T/dry.log"
[ "$(snap)" = "$S0" ] || fail "install dry run changed the disk"
grep -q 'rm -rf --one-file-system -- .*/usr$' "$T/dry.log" || fail "dry run did not plan clearing /usr"
grep -q 'rm -rf.*/home' "$T/dry.log" && fail "dry run plans to delete /home"
# ---- real keep-home swap (in the temp dir)
bash "$INST" keep-home --target "$R" --rootfs "$F" --yes > "$T/inst.log" || { cat "$T/inst.log"; fail "keep-home failed"; }
[ "$(homesum)" = "$H0" ] || fail "/home content changed"
[ -L "$R/home/alex/link" ] || fail "symlink in /home lost"
[ ! -e "$R/home/should-not-land" ] || fail "rootfs /home leaked into user /home"
[ ! -e "$R/usr/bin/apk" ] && [ ! -e "$R/etc/apk" ] && [ ! -e "$R/etc/alpine-release" ] && [ ! -e "$R/sbin/init" ] || fail "Alpine system left behind"
[ -f "$R/usr/bin/dpkg" ] || fail "NEXT rootfs not unpacked"
grep -q '^VESPER_BASE=ubuntu' "$R/etc/vesper-release" && grep -q '^VESPER_MAJOR=5' "$R/etc/vesper-release" || fail "vesper-release marker"
grep -q '^alex:x:1000:1000:Alex:/home/alex:/bin/bash$' "$R/etc/passwd" || fail "user not restored: $(cat "$R/etc/passwd")"
grep -q '^alex:\$6\$salt\$hashvalue:' "$R/etc/shadow" || fail "password hash not carried"
grep -q '^alex:x:1000:' "$R/etc/group" || fail "user group"
grep -q '^sudo:x:27:alex$' "$R/etc/group" || fail "wheel->sudo mapping: $(grep sudo "$R/etc/group")"
grep -q '^audio:x:29:alex$' "$R/etc/group" || fail "audio group"
[ -f "$R/etc/NetworkManager/system-connections/HomeNM.nmconnection" ] || fail "NM profile"
grep -q 'psk=iwdsecret' "$R/etc/NetworkManager/system-connections/CafeNet.nmconnection" || fail "iwd -> NM conversion"
[ -f "$R/var/lib/machines/deb1/etc/os-release" ] || fail "containers not kept"
[ -f "$R/var/lib/flatpak/app/org.gimp.GIMP/marker" ] || fail "flatpak store not kept"
grep -qx org.gimp.GIMP "$R/var/lib/vesper/migrate/flatpak-apps.txt" || fail "flatpak list"
[ -f "$R/etc/vesper/migrated-from-4/update-channel" ] || fail "vesper settings"
[ "$(cat "$R/etc/hostname")" = vesperbox ] || fail "hostname"
grep -q 'UUID=EFI /boot/efi' "$R/etc/fstab" || fail "fstab ESP line kept"
[ ! -e "$R/vesper-next-stage" ] || fail "/vesper-next-stage not deleted"
[ ! -e "$R/.vesper-swap" ] || fail "scratch left"
grep -q VESPER-NEXT-STAGE "$R/boot/grub/grub.cfg" && fail "stage GRUB entry survived"
grep -q vesper-recovery "$R/boot/grub/grub.cfg" || fail "recovery entry missing"
[ -f "$R/var/lib/vesper/migrate/pending" ] && [ -f "$R/var/lib/vesper/oobe-pending" ] || fail "first-boot markers"
grep -q $'^alex\t1000' "$R/var/lib/vesper/migrate/user.tsv" || fail "OOBE migrated-user hint"
[ ! -e "$R/etc/casper.conf" ] && [ ! -e "$R/etc/sudoers.d/casper" ] || fail "casper leftovers in the installed system"
grep -q 'AutomaticLogin' "$R/etc/gdm3/custom.conf" && fail "live auto-login survived"
grep -q 'WaylandEnable=true' "$R/etc/gdm3/custom.conf" || fail "gdm config mangled"
grep -q '^DefaultSession=gnome.desktop' "$R/etc/gdm3/custom.conf" || fail "installed VesperOS default session is not GNOME"
grep -q '^vesper:' "$R/etc/passwd" "$R/etc/shadow" "$R/etc/group" && fail "live user survived"
[ ! -s "$R/etc/machine-id" ] || fail "live machine-id kept"
grep -q boot=casper "$R/etc/default/grub" "$R/boot/grub/grub.cfg" 2>/dev/null && fail "boot=casper in installed GRUB config"
echo "ok: live image converted (casper.conf, auto-login, live user, machine-id gone)"
echo "ok: vesper-install-next keep-home (Alpine cleared, /home byte-identical, user/UID/GID/password, Wi-Fi, settings, Flatpak, containers kept, stage removed)"
# refuses a non-VesperOS-4 target
mkdir -p "$T/other/home"
if bash "$INST" keep-home --target "$T/other" --rootfs "$F" --yes >/dev/null 2>&1; then fail "swapped a non-Alpine root without --force"; fi
# ---- first boot cleanup
mkdir -p "$R/vesper-next-stage"   # pretend the installer was interrupted before deleting it
VESPER_ROOT="$R" sh "$FB"
[ ! -e "$R/vesper-next-stage" ] || fail "firstboot did not remove stage"
[ ! -e "$R/home/.vesper-migrate" ] || fail "firstboot did not remove .vesper-migrate"
[ ! -e "$R/var/lib/vesper/migrate/pending" ] || fail "pending marker left"
[ "$(homesum)" = "$H0" ] || fail "firstboot touched user files"
echo "ok: vesper-next-firstboot (stage gone, migration data cleaned, user files untouched)"
# ---- fresh install plan
bash "$INST" fresh --disk /dev/nvme0n1 --encrypt --rootfs "$F" --dry-run > "$T/fresh.log"
for p in 'VESPER_RECOVERY' 'luksFormat --type luks2' 'mkfs.btrfs' 'subvolume create .*/@snapshots' 'VESPER_HOME' 'mkfs.ext4 -F -L VESPER_RECOVERY /dev/nvme0n1p3'; do
	grep -q -- "$p" "$T/fresh.log" || fail "fresh plan missing: $p"
done
echo "ok: vesper-install-next fresh --dry-run (ESP | /boot | 1.5G recovery | btrfs / | /home, LUKS2)"
