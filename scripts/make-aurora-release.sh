#!/bin/bash
# Build the Aurora in-place release artifacts (no standalone ISO in v1).
#
#   scripts/make-aurora-release.sh VERSION [OUTDIR]
#
# VERSION is 1.0.0-alpha1 or aurora-1.0.0-alpha1. Default OUTDIR is out/aurora-VERSION.
#
# Produces, with a .sha256 sidecar next to every artifact:
#   aurora-VERSION-update.tar.gz     in-place payload (session, UI, updater; no Three.js)
#   aurora-3d-VERSION.tar.gz         opt-in 3D package from scripts/pack-aurora-3d.sh
#   aurora-install-updater.sh        bootstrap, same shape as comet-install-updater.sh
#
# Expected tree (from feat/aurora / PR #4):
#   overlay/usr/share/aurora/                 2D UI
#   overlay/usr/share/wayland-sessions/aurora.desktop
#   overlay/usr/lib/vesper/aurora-session, aurora-start, aurora_presence.py
#   overlay/usr/sbin/vesper-aurora-assets
#   overlay/etc/aurora-release, overlay/etc/vesper/channel
#   packages/aurora-3d/{three.min.js,scene.js,THREE-LICENSE.txt,VERSION}
#   scripts/pack-aurora-3d.sh
#
# Cut this in lockstep with the matching Comet ISO (see docs/aurora-release.md).
set -euo pipefail
REPO=$(cd "$(dirname "$0")/.." && pwd)
RAW=${1:?usage: $0 VERSION [OUTDIR]}
VER=${RAW#aurora-}
OUT=${2:-$REPO/out/aurora-$VER}
PACK="$REPO/scripts/pack-aurora-3d.sh"

die() { printf 'make-aurora-release: %s\n' "$*" >&2; exit 1; }
need() { [ -e "$1" ] || die "missing $1 (expected on feat/aurora after PR #4)"; }

need "$PACK"
need "$REPO/packages/aurora-3d/three.min.js"
need "$REPO/packages/aurora-3d/scene.js"
need "$REPO/overlay/usr/share/wayland-sessions/aurora.desktop"
need "$REPO/overlay/usr/sbin/vesper-aurora-assets"
need "$REPO/overlay/usr/sbin/vesper-comet-update"
need "$REPO/scripts/aurora-install-updater.in"

mkdir -p "$OUT"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# In-place payload: Aurora channel files only. Never the 3D package.
FILES="
etc/aurora-release
usr/share/wayland-sessions/aurora.desktop
usr/lib/vesper/aurora-session
usr/lib/vesper/aurora-start
usr/lib/vesper/aurora_presence.py
usr/lib/vesper/vesper-mode
usr/lib/systemd/system/vesper-mode@.service
etc/polkit-1/rules.d/50-vesper-mode.rules
usr/sbin/vesper-aurora-assets
usr/sbin/vesper-comet-update
usr/lib/systemd/system/vesper-comet-update@.service
etc/polkit-1/rules.d/51-comet-update.rules
usr/bin/vesper-console
usr/share/vesper-console/app.js
usr/share/vesper-console/app.css
usr/share/vesper-console/index.html
"
for f in $FILES; do
	need "$REPO/overlay/$f"
	mkdir -p "$TMP/payload/$(dirname "$f")"
	cp "$REPO/overlay/$f" "$TMP/payload/$f"
done
# Aurora UI directory
need "$REPO/overlay/usr/share/aurora/index.html"
mkdir -p "$TMP/payload/usr/share/aurora"
cp -a "$REPO/overlay/usr/share/aurora/." "$TMP/payload/usr/share/aurora/"
# Stamp this release's version. Channel default stays comet: do not ship /etc/vesper/channel=aurora.
mkdir -p "$TMP/payload/etc" "$TMP/payload/usr/share/aurora"
printf 'BRAND=Aurora\nVERSION=%s\nBASE=VesperOS NEXT\n' "$VER" > "$TMP/payload/etc/aurora-release"
printf '%s\n' "$VER" > "$TMP/payload/usr/share/aurora/VERSION"
if [ -e "$TMP/payload/usr/share/aurora-3d" ] || [ -e "$TMP/payload/three.min.js" ]; then
	die "payload must not contain the aurora-3d package"
fi
# Drop any accidental 3D files copied with the UI tree
rm -rf "$TMP/payload/usr/share/aurora-3d"

UPDATE="$OUT/aurora-$VER-update.tar.gz"
tar -C "$TMP/payload" --owner=0 --group=0 -czf "$UPDATE" .
( cd "$OUT" && sha256sum "$(basename "$UPDATE")" > "$(basename "$UPDATE").sha256" )

# Opt-in 3D package: reuse PR #4's packer (it already writes the .sha256 sidecar).
PACK_OUT="$OUT/aurora-3d-$VER.tar.gz"
bash "$PACK" "$VER" "$PACK_OUT" >/dev/null
[ -f "$PACK_OUT" ] || die "pack-aurora-3d.sh did not write $PACK_OUT"
[ -f "$PACK_OUT.sha256" ] || die "pack-aurora-3d.sh did not write $PACK_OUT.sha256"
# Confirm the packer sidecar matches (and rewrite from OUT so the name is stable)
( cd "$OUT" && sha256sum "$(basename "$PACK_OUT")" > "$(basename "$PACK_OUT").sha256" )

# Bootstrap with the payload appended, same convention as make-updater-bootstrap.sh
BOOT="$OUT/aurora-install-updater.sh"
sed -e "s/@TARGET@/$VER/g" "$REPO/scripts/aurora-install-updater.in" > "$BOOT"
tar -C "$TMP/payload" --owner=0 --group=0 -czf - . | base64 -w 76 >> "$BOOT"
chmod 0755 "$BOOT"
( cd "$OUT" && sha256sum "$(basename "$BOOT")" > "$(basename "$BOOT").sha256" )

# Guard: Comet-only payload check
if tar -tzf "$UPDATE" | grep -Eq 'three\.min\.js|aurora-3d'; then
	die "update payload contains 3D assets"
fi

echo "Aurora $VER artifacts in $OUT:"
ls -l "$OUT"/aurora-"$VER"-update.tar.gz "$OUT"/aurora-"$VER"-update.tar.gz.sha256 \
	"$OUT"/aurora-3d-"$VER".tar.gz "$OUT"/aurora-3d-"$VER".tar.gz.sha256 \
	"$OUT"/aurora-install-updater.sh "$OUT"/aurora-install-updater.sh.sha256
echo "No ISO: Aurora v1 is an in-place channel on an installed Comet. Publish with the matching comet-* release."
