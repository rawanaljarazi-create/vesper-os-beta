#!/bin/sh
# vesper-update base guard: 5.x refuses Alpine/4.x, 4.0.10 refuses NEXT.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(dirname "$HERE")
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL: $*"; exit 1; }
U5="$REPO/overlay/usr/bin/vesper-update"
cat > "$T/releases.json" <<'J'
[{"tag_name":"v4.0.9","body":"VesperOS 4.0.9\nVESPER_BUILD=abc","draft":false},
 {"tag_name":"v5.0.0-beta1","body":"VesperOS NEXT\nVESPER_BASE=ubuntu\nVESPER_MAJOR=5","draft":false},
 {"tag_name":"v5.0.0-beta3","body":"VesperOS NEXT draft\nVESPER_BASE=ubuntu\nVESPER_MAJOR=5","draft":true},
 {"tag_name":"v5.9.0","body":"mislabelled\nVESPER_BASE=alpine\nVESPER_MAJOR=5","draft":false},
 {"tag_name":"v4.1.0","body":"","draft":false}]
J
printf 'VESPER_BASE=ubuntu\nVESPER_MAJOR=5\nVERSION_ID="5.0.0-alpha1"\n' > "$T/rel5"
printf 'VESPER_BASE=alpine\nVESPER_MAJOR=4\nVERSION_ID="4.0.10"\n' > "$T/rel4"
export VESPER_RELEASES_JSON="$T/releases.json" VESPER_UPDATE_WORKDIR="$T/w" VESPER_UPDATE_CHANNEL_FILE="$T/ch"
out=$(VESPER_RELEASE_FILE="$T/rel5" sh "$U5" --check 2>&1) || fail "5.x check: $out"
echo "$out" | grep -q 'latest 5.x 5.0.0-beta1' || fail "5.x picked wrong release: $out"
echo "$out" | grep -q 'skipping v4.0.9' || fail "4.x release not skipped"
echo "$out" | grep -q 'skipping v5.9.0' || fail "alpine-marked 5.9.0 not skipped"
if VESPER_RELEASE_FILE="$T/rel4" sh "$U5" --check >/dev/null 2>&1; then fail "5.x updater ran on an Alpine install"; fi
if VESPER_RELEASE_FILE="$T/missing" sh "$U5" --check >/dev/null 2>&1; then fail "5.x updater ran without a marker"; fi
VESPER_RELEASE_FILE="$T/rel5" sh "$U5" --list-versions | grep -q 'v4.0.9  (VesperOS 4.x on alpine' || fail "list-versions"
echo "ok: 5.x guard (picks 5.0.0-beta1, skips 4.x, mislabelled and drafts, refuses Alpine)"
# 4.0.10 updater: extract the guard functions and exercise them
U4="$REPO/bridge-4.0.10/overlay/usr/local/bin/vesper-update"
sed -n '/^tag_major()/,/^}/p; /^release_is_next()/,/^}/p' "$U4" > "$T/g4.sh"
. "$T/g4.sh"
release_is_next v5.0.0-beta1 || fail "4.x guard let v5 through"
release_is_next 4.0.9 && fail "4.x guard blocked 4.0.9"
printf '{"body":"VESPER_BASE=ubuntu"}' > "$T/r.json"
release_is_next 4.9.9 "$T/r.json" || fail "4.x guard ignored VESPER_BASE=ubuntu marker"
sh -n "$U4" || fail "4.0.10 updater syntax"
grep -c 'guard_release_base$' "$U4" | grep -q 2 || fail "guard not wired into update+rollback"
echo "ok: 4.0.10 guard (blocks v5 tags and ubuntu-marked releases, allows 4.x)"
