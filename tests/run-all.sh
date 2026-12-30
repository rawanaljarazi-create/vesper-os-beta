#!/bin/bash
# VesperOS NEXT Phase 1 checks. No network, no root, no ISO build.
set -uo pipefail
cd "$(dirname "$0")/.."
FAILED=0
t() { local n=$1; shift; if "$@"; then :; else echo "FAIL: $n"; FAILED=1; fi; }

echo "== syntax"
for f in overlay/usr/sbin/vesper-install-next overlay/usr/sbin/vesper-comet-update overlay/usr/sbin/vesper-aurora-assets \
	recipe/build-rootfs.sh scripts/make-aurora-release.sh scripts/pack-aurora-3d.sh scripts/aurora-install-updater.in tests/*.sh; do t "bash -n $f" bash -n "$f"; done
for f in overlay/usr/bin/vesper-update overlay/usr/lib/vesper/vesper-next-firstboot overlay/usr/lib/vesper/recovery/vesper-recovery-menu \
	overlay/usr/lib/vesper/recovery/initramfs-tools/hooks/vesper-recovery overlay/usr/lib/vesper/recovery/initramfs-tools/scripts/init-premount/vesper-recovery \
	overlay/etc/grub.d/41_vesper-recovery bridge-4.0.10/overlay/usr/local/sbin/vesper-prepare-next bridge-4.0.10/overlay/usr/local/bin/vesper-update; do
	t "dash -n $f" dash -n "$f"
done
t py_compile python3 -m py_compile overlay/usr/bin/vesper-core overlay/usr/bin/vesper-oobe overlay/usr/lib/vespercore/vespercore-bus \
	overlay/usr/lib/vespercore/vespercore-service overlay/usr/lib/vespercore/vespercore/*.py overlay/usr/lib/vespercore/vespercore/services/*.py overlay/usr/bin/vesper-console tests/qemu/vesper-console-selftest overlay/usr/lib/vesper/comet_covers.py overlay/usr/lib/vesper/aurora_presence.py tests/qemu/make-fixtures.py \
	scripts/*.py tests/*.py
t "oobe.js" node --check overlay/usr/share/vesper-oobe/oobe.js
t "console app.js" node --check overlay/usr/share/vesper-console/app.js
t "aurora.js" node --check overlay/usr/share/aurora/aurora.js
t "aurora scene.js" node --check packages/aurora-3d/scene.js
cp overlay/usr/share/gnome-shell/extensions/vesper-shell@vesperos.org/extension.js /tmp/vesper-ext-check.mjs
t "extension.js" node --check /tmp/vesper-ext-check.mjs
for j in overlay/usr/share/vespercore/policy.json overlay/usr/share/gnome-shell/extensions/vesper-shell@vesperos.org/metadata.json; do t "json $j" python3 -m json.tool "$j" >/dev/null; done
t "gschema xml" python3 -c "import xml.dom.minidom,sys; xml.dom.minidom.parse(sys.argv[1])" overlay/usr/share/gnome-shell/extensions/vesper-shell@vesperos.org/schemas/org.gnome.shell.extensions.vesper-shell.gschema.xml
echo "== systemd units"
U=$(mktemp -d); cp overlay/usr/lib/systemd/system/* "$U/"
SA=systemd-analyze; [ "$(id -u)" -eq 0 ] || { sudo -n true 2>/dev/null && SA="sudo -n systemd-analyze"; }
out=$(cd "$U" && SYSTEMD_LOG_LEVEL=warning $SA verify --man=no ./*.service ./*.timer ./*.target 2>&1 | grep -v -E "Command /usr/(bin|lib|sbin)/[^ ]+ is not executable: No such file or directory" || true)
if [ -n "$out" ]; then echo "$out"; echo "FAIL: systemd-analyze verify"; FAILED=1; else echo "systemd-analyze verify: clean (missing target binaries ignored)"; fi
for s in bus settings snapshots backups pairing recovery; do
	sc=$($SA security --offline=yes "$U/vespercore-$s.service" 2>/dev/null | tail -n1 | sed 's/.*exposure level for [^:]*: //')
	echo "  vespercore-$s: $sc"
done
rm -rf "$U"
echo "== VesperCore"; t vespercore python3 tests/test_vespercore.py
echo "== games + covers (Comet)"; t games python3 tests/test_games.py; t covers python3 tests/test_covers.py
echo "== vesper-update guard"; t update-guard sh tests/test-update-guard.sh
echo "== migration (prepare -> keep-home -> firstboot)"; t migration bash tests/test-migration.sh
echo "== session defaults (VesperOS GNOME vs Comet console)"; t session-defaults bash tests/test-session-defaults.sh
echo "== Aurora channel + 3D package"; t aurora python3 tests/test_aurora.py
echo "== Aurora release checksums + channel switch"; t aurora-release bash tests/test-aurora-release.sh
echo "== assets"; t assets python3 tests/test_assets.py
t "recipe plan" bash recipe/build-rootfs.sh --plan >/dev/null
[ "$FAILED" -eq 0 ] && echo "ALL CHECKS PASSED" || { echo "SOME CHECKS FAILED"; exit 1; }
