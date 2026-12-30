#!/bin/bash
# Pack the opt-in Aurora 3D assets (Three.js + scene). Not part of the Comet ISO.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
VER=${1:-$(cat "$REPO/packages/aurora-3d/VERSION")}
OUT=${2:-$REPO/packages/aurora-3d/aurora-3d-$VER.tar.gz}
tar -C "$REPO/packages/aurora-3d" -czf "$OUT" three.min.js scene.js THREE-LICENSE.txt VERSION
( cd "$(dirname "$OUT")" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256" )
echo "$OUT"
