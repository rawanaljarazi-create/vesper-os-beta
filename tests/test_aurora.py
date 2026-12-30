#!/usr/bin/python3
"""Aurora v1: channel files, 3D package stays out of the Comet overlay, presence seam, tier override."""
import ast
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fail = 0


def ok(msg):
    print("ok  ", msg)


def bad(msg):
    global fail
    fail = 1
    print("FAIL", msg)


def read(rel):
    return open(os.path.join(ROOT, rel)).read()


# 3D assets are not in the Comet overlay
if os.path.exists(os.path.join(ROOT, "overlay/usr/share/aurora-3d/three.min.js")):
    bad("Three.js was copied into the Comet overlay")
else:
    ok("Comet overlay does not ship Three.js")
if not os.path.isfile(os.path.join(ROOT, "packages/aurora-3d/three.min.js")):
    bad("vendored Three.js missing from packages/aurora-3d")
else:
    ok("Three.js lives in the opt-in package")

# session + mode
for rel in ("overlay/usr/share/wayland-sessions/aurora.desktop",
            "overlay/usr/lib/vesper/aurora-session",
            "overlay/usr/lib/vesper/aurora-start"):
    if not os.path.isfile(os.path.join(ROOT, rel)):
        bad("missing " + rel)
ok("Aurora session files exist")
mode = read("overlay/usr/lib/vesper/vesper-mode")
if "aurora) sess=aurora" not in mode:
    bad("vesper-mode does not switch to aurora")
else:
    ok("vesper-mode knows aurora")

# Comet stays default
if read("overlay/etc/vesper/channel").strip() != "comet":
    bad("default channel is not comet")
else:
    ok("default channel is comet")

# presence seam is local-only
sys.path.insert(0, os.path.join(ROOT, "overlay/usr/lib/vesper"))
import aurora_presence as p
if p.backend()["kind"] != "local" or p.list_friends() != []:
    bad("presence seam is not offline-first")
else:
    ok("presence seam is local / empty")

# console still compiles and music waits for paint
src = read("overlay/usr/bin/vesper-console")
ast.parse(src)
if 'win.connect("map"' in src:
    bad("music still starts on map")
elif "painted" not in src or "load-changed" not in src:
    bad("console does not wait for paint")
else:
    ok("console waits for load FINISHED + painted")

# updater channel
upd = read("overlay/usr/sbin/vesper-comet-update")
if "aurora-" not in upd or "TAG_PREFIX" not in upd:
    bad("updater is not channel-aware")
else:
    ok("updater selects comet-* or aurora-* tags")
if "switch must be comet or aurora" not in upd:
    bad("updater has no channel switch command")
else:
    ok("updater can switch comet/aurora after verifying assets")
optin = src[src.find("def aurora_optin"):src.find("def aurora_leave")]
if "self.aurora_assets()" not in optin or "except Exception" in optin:
    bad("aurora_optin still switches channel when the 3D pack fails")
else:
    ok("aurora_optin verifies assets before switching channel")

# pack script
subprocess.check_call(["bash", os.path.join(ROOT, "scripts/pack-aurora-3d.sh"), "1.0.0-alpha1",
                       os.path.join(tempfile.mkdtemp(), "aurora-3d-1.0.0-alpha1.tar.gz")])
ok("3D package packs")

# Comet UI still has Try Aurora, and painted
app = read("overlay/usr/share/vesper-console/app.js")
if "aurora_optin" not in app or "painted" not in app:
    bad("Comet settings missing Aurora opt-in or painted signal")
else:
    ok("Comet can opt into Aurora and reports first paint")

# Aurora UI has empty state, no stub games
aj = read("overlay/usr/share/aurora/aurora.js")
html = read("overlay/usr/share/aurora/index.html")
if "Add your games" not in html:
    bad("Aurora empty library copy missing")
elif "Pocket Quest" in aj or "demo tile" in aj.lower():
    bad("Aurora UI ships stub games")
else:
    ok("Aurora empty library is a clean add-your-games state")

sys.exit(fail)
