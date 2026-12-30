#!/bin/bash
# Aurora release artifacts: SHA-256 sidecars, tampered packages rejected, channel switch
# only after a good checksum, rollback to Comet is /etc/vesper/channel=comet (not a reinstall).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(dirname "$HERE")
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok   $*"; }

VER=1.0.0-alpha1
OUT="$T/out"
bash "$REPO/scripts/make-aurora-release.sh" "$VER" "$OUT" >/dev/null

need() { [ -f "$1" ] || fail "missing $1"; }
need "$OUT/aurora-$VER-update.tar.gz"
need "$OUT/aurora-$VER-update.tar.gz.sha256"
need "$OUT/aurora-3d-$VER.tar.gz"
need "$OUT/aurora-3d-$VER.tar.gz.sha256"
need "$OUT/aurora-install-updater.sh"
need "$OUT/aurora-install-updater.sh.sha256"
ok "release script wrote payload, aurora-3d pack, bootstrap, and sidecars"

( cd "$OUT" && sha256sum -c aurora-$VER-update.tar.gz.sha256 aurora-3d-$VER.tar.gz.sha256 aurora-install-updater.sh.sha256 ) >/dev/null \
	|| fail "a generated SHA-256 sidecar did not match"
ok "SHA-256 sidecars verify"

UPDATE_LIST=$(tar -tzf "$OUT/aurora-$VER-update.tar.gz")
PACK_LIST=$(tar -tzf "$OUT/aurora-3d-$VER.tar.gz")
printf '%s\n' "$UPDATE_LIST" | grep -q 'usr/share/wayland-sessions/aurora.desktop' \
	|| fail "update payload is missing aurora.desktop"
printf '%s\n' "$UPDATE_LIST" | grep -Eq 'three\.min\.js|aurora-3d' \
	&& fail "update payload contains the opt-in 3D package"
printf '%s\n' "$PACK_LIST" | grep -q 'three.min.js' \
	|| fail "aurora-3d pack is missing three.min.js"
ok "payload is the channel files; Three.js stays in aurora-3d"

# Tampered 3D pack is rejected and does not install
mkdir -p "$T/assets"
cp "$OUT/aurora-3d-$VER.tar.gz" "$T/assets/"
cp "$OUT/aurora-3d-$VER.tar.gz.sha256" "$T/assets/"
printf 'x' >> "$T/assets/aurora-3d-$VER.tar.gz"
if AURORA_3D_SOURCE="$T/assets/aurora-3d-$VER.tar.gz" AURORA_3D_DEST="$T/dest-bad" \
	bash "$REPO/overlay/usr/sbin/vesper-aurora-assets" install >/dev/null 2>"$T/tamper.err"; then
	fail "tampered aurora-3d pack was accepted"
fi
grep -q 'SHA-256 mismatch' "$T/tamper.err" || fail "tamper rejection did not mention SHA-256: $(cat "$T/tamper.err")"
[ ! -f "$T/dest-bad/three.min.js" ] || fail "tampered pack was unpacked"
ok "tampered aurora-3d artifact is rejected"

# Missing sidecar is rejected
cp "$OUT/aurora-3d-$VER.tar.gz" "$T/nosha.tar.gz"
if AURORA_3D_SOURCE="$T/nosha.tar.gz" AURORA_3D_DEST="$T/dest-nosha" \
	bash "$REPO/overlay/usr/sbin/vesper-aurora-assets" install >/dev/null 2>"$T/nosha.err"; then
	fail "aurora-3d pack without a sidecar was accepted"
fi
ok "missing SHA-256 sidecar is rejected"

# Fake installed Comet root: channel stays comet until a verified switch
SYS="$T/sys"
mkdir -p "$SYS/etc/vesper" "$SYS/usr/sbin" "$SYS/usr/share"
printf 'BRAND=Comet\nVERSION=1.0.0-alpha16\n' > "$SYS/etc/comet-release"
echo comet > "$SYS/etc/vesper/channel"
cp "$REPO/overlay/usr/sbin/vesper-comet-update" "$SYS/usr/sbin/"
cp "$REPO/overlay/usr/sbin/vesper-aurora-assets" "$SYS/usr/sbin/"
chmod 0755 "$SYS/usr/sbin/"*

export COMET_UPDATE_ROOT="$SYS"
export AURORA_ASSETS_BIN="$SYS/usr/sbin/vesper-aurora-assets"
export AURORA_3D_DEST="$SYS/usr/share/aurora-3d"

# Tampered pack: switch aurora must leave channel=comet
cp "$OUT/aurora-3d-$VER.tar.gz" "$T/assets/tampered.tar.gz"
cp "$OUT/aurora-3d-$VER.tar.gz.sha256" "$T/assets/tampered.tar.gz.sha256"
printf 'x' >> "$T/assets/tampered.tar.gz"
if AURORA_3D_SOURCE="$T/assets/tampered.tar.gz" \
	bash "$SYS/usr/sbin/vesper-comet-update" switch aurora >/dev/null 2>"$T/switch-bad.err"; then
	fail "switch aurora succeeded with a tampered pack"
fi
[ "$(tr -d ' \n' < "$SYS/etc/vesper/channel")" = comet ] || fail "channel changed after a failed checksum"
ok "checksum failure does not switch /etc/vesper/channel"

# Good pack: switch aurora, then roll back to comet
AURORA_3D_SOURCE="$OUT/aurora-3d-$VER.tar.gz" \
	bash "$SYS/usr/sbin/vesper-comet-update" switch aurora >/dev/null \
	|| fail "switch aurora failed with a good pack"
[ "$(tr -d ' \n' < "$SYS/etc/vesper/channel")" = aurora ] || fail "channel is not aurora after a verified switch"
[ -f "$SYS/usr/share/aurora-3d/three.min.js" ] || fail "verified pack was not installed"
ok "verified aurora-3d pack switches channel to aurora"

bash "$SYS/usr/sbin/vesper-comet-update" switch comet >/dev/null || fail "switch comet failed"
[ "$(tr -d ' \n' < "$SYS/etc/vesper/channel")" = comet ] || fail "rollback did not restore channel=comet"
[ -f "$SYS/etc/comet-release" ] || fail "rollback removed the Comet system"
ok "rollback to Comet is a channel switch, not a reinstall"

# Bootstrap installs payload onto the fake root and --rollback restores comet
echo aurora > "$SYS/etc/vesper/channel"
AURORA_BOOTSTRAP_ROOT="$SYS" bash "$OUT/aurora-install-updater.sh" --rollback --no-restart >/dev/null \
	|| fail "bootstrap --rollback failed"
[ "$(tr -d ' \n' < "$SYS/etc/vesper/channel")" = comet ] || fail "bootstrap --rollback left channel=$(cat "$SYS/etc/vesper/channel")"
ok "bootstrap --rollback writes /etc/vesper/channel=comet"

# Fresh root: bootstrap must not pull the 3D pack
SYS2="$T/sys2"
mkdir -p "$SYS2/etc/vesper"
printf 'BRAND=Comet\nVERSION=1.0.0-alpha16\n' > "$SYS2/etc/comet-release"
echo comet > "$SYS2/etc/vesper/channel"
AURORA_BOOTSTRAP_ROOT="$SYS2" bash "$OUT/aurora-install-updater.sh" --no-restart >/dev/null \
	|| fail "bootstrap install failed"
[ -f "$SYS2/usr/share/wayland-sessions/aurora.desktop" ] || fail "bootstrap did not install aurora.desktop"
[ ! -f "$SYS2/usr/share/aurora-3d/three.min.js" ] || fail "bootstrap installed Three.js without opt-in"
[ "$(tr -d ' \n' < "$SYS2/etc/vesper/channel")" = comet ] || fail "bootstrap changed the channel without --switch"
ok "bootstrap installs Aurora files and leaves Comet as the channel"

echo "ALL OK"
