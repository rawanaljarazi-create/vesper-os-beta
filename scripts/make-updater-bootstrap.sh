#!/bin/bash
# Generates comet-install-updater.sh: a self-contained bootstrap that gives an installed
# Comet 1.0.0-alpha5 (or older) the in-place updater from this tree, without reinstalling.
#   scripts/make-updater-bootstrap.sh VERSION OUT
set -euo pipefail
REPO=$(cd "$(dirname "$0")/.." && pwd)
VERSION=${1:?version}; OUT=${2:?out}
FILES="usr/sbin/vesper-comet-update usr/sbin/vesper-install-next usr/lib/systemd/system/vesper-comet-update@.service
etc/polkit-1/rules.d/51-comet-update.rules usr/bin/vesper-console usr/share/vesper-console/app.js
usr/share/vesper-console/app.css usr/share/vesper-console/index.html usr/bin/comet-install usr/lib/systemd/system/vesper-oobe.service usr/lib/vespercore/vespercore/services/setup.py usr/lib/vesper/vesper-comet-session"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
for f in $FILES; do mkdir -p "$TMP/root/$(dirname "$f")"; cp "$REPO/overlay/$f" "$TMP/root/$f"; done
mkdir -p "$TMP/root/etc/vesper"
cp "$REPO/overlay/etc/vesper/comet-update.conf" "$TMP/root/etc/vesper/comet-update.conf.new"
sed -e "s/@TARGET@/$VERSION/g" "$REPO/scripts/comet-install-updater.in" > "$OUT"
tar -C "$TMP/root" --owner=0 --group=0 -czf - . | base64 -w 76 >> "$OUT"
chmod 0755 "$OUT"
echo "$OUT: $(wc -c < "$OUT") bytes"
