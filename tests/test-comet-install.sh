#!/bin/bash
# Comet install tests that need no disk and no btrfs: what the installer copies, the de-live + Comet
# branding steps on an unpacked image, the first-boot account setup (autologin into the console), and the
# root-side wrapper (disk list, dry-run).   tests/test-comet-install.sh path/to/filesystem.squashfs
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(dirname "$HERE")
SQ=${1:?usage: $0 filesystem.squashfs}
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok   $*"; }

# 1. the image the installer copies is Comet's (the same squashfs the live system booted from)
unsquashfs -q -f -d "$T/r" "$SQ" etc usr/share/plymouth/themes usr/bin/vesper-console usr/sbin etc/alternatives var/lib/vesper >/dev/null
grep -q '^BRAND=Comet' "$T/r/etc/comet-release" || fail "image has no Comet branding"
grep -q '^NAME="Comet"' "$T/r/etc/os-release" || fail "os-release is not Comet"
[ -x "$T/r/usr/bin/vesper-console" ] && [ -x "$T/r/usr/sbin/vesper-comet-install" ] || fail "console files missing from the image"
grep -q 'DefaultSession=vesper-console.desktop' "$T/r/etc/gdm3/custom.conf" || fail "GDM default session is not the console"
ok "the squashfs is Comet: $(grep ^VERSION= "$T/r/etc/comet-release")"

# 2. de-live + Comet steps on that tree (file level, as a real install does after unpacking)
mkdir -p "$T/r/etc/vesper"; echo "UUID=x / btrfs" > "$T/r/etc/fstab"
printf '[daemon]\nAutomaticLoginEnable=true\nAutomaticLogin=vesper\n' >> "$T/r/etc/gdm3/custom.conf"
echo 'vesper:x:1000:1000:Comet Player:/home/vesper:/bin/bash' >> "$T/r/etc/passwd"; echo 'vesper:*:1::::::' >> "$T/r/etc/shadow"
( export VESPER_INSTALL_LIB=1; . "$REPO/overlay/usr/sbin/vesper-install-next"
  DRY=0; unlive_files "$T/r" >/dev/null; mkdir -p "$T/r/var/lib/vesper"; touch "$T/r/var/lib/vesper/oobe-pending"; comet_files "$T/r" >/dev/null
  [ "$BRAND" = Comet ] && [ "$BOOTID" = Comet ] || { echo "FAIL: brand/bootid $BRAND/$BOOTID"; exit 1; } )
grep -q '^vesper:' "$T/r/etc/passwd" && fail "the live user stayed on the installed system"
grep -qE '^[[:space:]]*AutomaticLogin' "$T/r/etc/gdm3/custom.conf" && fail "live autologin stayed"
[ -f "$T/r/var/lib/vesper/oobe-pending" ] || fail "OOBE not pending"
[ ! -e "$T/r/etc/casper.conf" ] || fail "casper.conf stayed"
grep -q 'DefaultSession=vesper-console.desktop' "$T/r/etc/gdm3/custom.conf" || fail "console is not the default session after install"
ok "installed tree: live user/autologin/casper gone, OOBE pending, console session default, brand Comet"

# 3. first-boot setup: after the account exists, finish() turns on autologin into the console and clears the marker
echo 'hashem:x:1000:1000:H:/home/hashem:/bin/bash' >> "$T/r/etc/passwd"
VESPERCORE_ROOT="$T/r" PYTHONPATH="$REPO/overlay/usr/lib/vespercore" python3 - <<'PY'
import os
from vespercore.services.setup import Setup
s = Setup.__new__(Setup); s.root = os.environ["VESPERCORE_ROOT"]; s.dryrun = False
r = s.m_finish({}, None)
assert r["autologin"] == "hashem", r
PY
grep -q '^AutomaticLogin=hashem' "$T/r/etc/gdm3/custom.conf" && grep -q '^AutomaticLoginEnable=true' "$T/r/etc/gdm3/custom.conf" || fail "no autologin after setup"
[ ! -e "$T/r/var/lib/vesper/oobe-pending" ] || fail "oobe-pending stayed after finish"
grep -q "^Session=vesper-console" "$T/r/var/lib/AccountsService/users/hashem" || fail "no console session saved for the new account"
ok "setup.finish: autologin=hashem, saved session = console, oobe-pending removed"

# 4. the root-side wrapper: disk list, never the USB, dry-run request
cat > "$T/disks.json" <<'J'
[{"name":"sdb","dev":"/dev/sdb","size":64000000000,"sizeText":"64 GB","model":"USB Flash","tran":"usb","removable":true,"parts":[],"repairable":false},
 {"name":"nvme0n1","dev":"/dev/nvme0n1","size":256000000000,"sizeText":"256 GB","model":"Test SSD","tran":"nvme","removable":false,"parts":[],"repairable":false}]
J
W="$REPO/overlay/usr/sbin/vesper-comet-install"
export COMET_INSTALL_FAKE_DISKS="$T/disks.json" COMET_INSTALL_DRY=1 COMET_INSTALL_STATUS="$T/st/status.json" COMET_INSTALL_NEXT="$REPO/overlay/usr/sbin/vesper-install-next"
python3 "$W" disks | grep -q nvme0n1 || fail "disk list"
python3 "$W" run 'fresh-../etc' 2>/dev/null && fail "accepted a bad spec"
python3 "$W" run fresh-sdz 2>/dev/null && fail "accepted an unlisted disk"
python3 "$W" run fresh-nvme0n1 >/dev/null 2>&1 || { cat "$T"/st/*.log 2>/dev/null; fail "dry-run install failed"; }
grep -q '"done": true' "$T/st/status.json" && grep -q '"ok": true' "$T/st/status.json" || fail "status did not end ok: $(cat "$T/st/status.json")"
ok "wrapper: lists disks, rejects bad/unlisted specs, dry-run fresh-nvme0n1 ends ok"
echo "ALL OK"
