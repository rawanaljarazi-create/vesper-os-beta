#!/bin/bash
# VesperOS live/install must land in GNOME; Comet must still land in the console.
# Also: menu music must not start until the web UI has painted.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(dirname "$HERE")
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok   $*"; }

grep -q '^DefaultSession=gnome.desktop$' "$REPO/overlay/etc/gdm3/custom.conf" \
	|| fail "VesperOS overlay GDM default is not gnome.desktop"
grep -q '^Session=gnome$' "$REPO/overlay/var/lib/AccountsService/users/vesper" \
	|| fail "live user session is not gnome"
grep -q 'DefaultSession=vesper-console.desktop' "$REPO/recipe/build-console-iso.sh" \
	|| fail "Comet ISO build does not restore the console default session"
grep -q 'Session=vesper-console' "$REPO/recipe/build-console-iso.sh" \
	|| fail "Comet ISO build does not restore the live console session"
# configure runs inside a single-quoted chroot script; inner single quotes would write NoDisplay=truen
grep -q 'printf "NoDisplay=true' "$REPO/recipe/build-rootfs.sh" \
	|| fail "VesperOS rootfs configure does not hide the Comet session with a quoted NoDisplay=true"
grep -q "printf 'NoDisplay=true" "$REPO/recipe/build-rootfs.sh" \
	&& fail "VesperOS rootfs configure uses nested single quotes around NoDisplay=true"
ok "overlay is GNOME; Comet ISO build switches to the console"

python3 - "$REPO/overlay/usr/bin/vesper-console" <<'PY'
import ast, sys
src = open(sys.argv[1]).read()
mod = ast.parse(src)
audio = next(n for n in mod.body if isinstance(n, ast.ClassDef) and n.name == "Audio")
init = next(n for n in audio.body if isinstance(n, ast.FunctionDef) and n.name == "__init__")
calls = [n.func.attr for n in ast.walk(init) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)]
assert "apply" not in calls, "Audio.__init__ still starts music"
assert "start" in [n.name for n in audio.body if isinstance(n, ast.FunctionDef)]
assert 'win.connect("map"' not in src, "music still starts on GTK map"
assert 'load-changed' in src and "painted" in src and "self.audio.start()" in src
print("ok   console music waits for web UI paint")
PY

T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/etc/gdm3" "$T/etc/vesper" "$T/etc/default" "$T/home/vesper"
printf '[daemon]\nDefaultSession=vesper-console.desktop\nAutomaticLoginEnable=true\nAutomaticLogin=vesper\n' > "$T/etc/gdm3/custom.conf"
printf 'vesper:x:1000:1000:VesperOS Live,,,:/home/vesper:/bin/bash\n' > "$T/etc/passwd"
printf 'vesper:*:1::::::\n' > "$T/etc/shadow"
printf 'vesper:x:1000:\n' > "$T/etc/group"
printf 'GRUB_CMDLINE_LINUX_DEFAULT="quiet splash boot=casper"\n' > "$T/etc/default/grub"
( export VESPER_INSTALL_LIB=1 DRY=0
  . "$REPO/overlay/usr/sbin/vesper-install-next"
  unlive_files "$T" >/dev/null
)
grep -q '^DefaultSession=gnome.desktop$' "$T/etc/gdm3/custom.conf" \
	|| fail "unlive_files did not set GNOME as the installed default: $(cat "$T/etc/gdm3/custom.conf")"
grep -q AutomaticLogin "$T/etc/gdm3/custom.conf" && fail "live autologin stayed"
ok "VesperOS install: GDM default is GNOME"

printf 'BRAND=Comet\nVERSION=1.0.0-alpha16\n' > "$T/etc/comet-release"
( export VESPER_INSTALL_LIB=1 DRY=0
  . "$REPO/overlay/usr/sbin/vesper-install-next"
  comet_files "$T" >/dev/null
)
grep -q '^DefaultSession=vesper-console.desktop$' "$T/etc/gdm3/custom.conf" \
	|| fail "comet_files did not restore the console session: $(cat "$T/etc/gdm3/custom.conf")"
ok "Comet install: GDM default is the console"
echo "ALL OK"
