#!/usr/bin/env python3
"""OOBE + Plymouth + Vesper Shell asset checks."""
import json, os, re, sys
from html.parser import HTMLParser
from PIL import Image

R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OV = os.path.join(R, "overlay")
LINE = "We forgot to tell you VesperOS was a vibe coded project to see if NavaOS really needed that much time for a vibe coder, It didn’t."
errs = []
def check(c, m):
    if not c: errs.append(m)

pal = dict(l.strip().split("=", 1) for l in open(os.path.join(OV, "usr/share/vesper/palette")) if "=" in l and not l.startswith("#"))
check(pal["BG0"] == "#0c1117" and pal["ACCENT"] == "#7dd3fc", "palette is not the VesperOS 4 palette")

# OOBE
html = open(os.path.join(OV, "usr/share/vesper-oobe/index.html"), encoding="utf-8").read()
css = open(os.path.join(OV, "usr/share/vesper-oobe/style.css")).read()
check(html.count(LINE) == 1, "exact welcome line missing or duplicated")
class P(HTMLParser):
    def __init__(s): super().__init__(); s.stack=[]; s.found=None; s.ids=[]
    def handle_starttag(s, t, a):
        a = dict(a); s.stack.append((t, a.get("class",""), a.get("id","")))
        if a.get("id"): s.ids.append(a["id"])
    def handle_endtag(s, t):
        while s.stack and s.stack.pop()[0] != t: pass
    def handle_data(s, d):
        if LINE in d: s.found = list(s.stack)
p = P(); p.feed(html)
check(p.found is not None, "line not in text node")
if p.found:
    tag, cls, _ = p.found[-1]
    check(tag == "p" and cls == "aside", "line wrapper is %s.%s, expected plain p.aside" % (tag, cls))
    check(any(i == "welcome" for _, _, i in p.found), "line not on page 1 (welcome)")
    check(not any(t in ("mark", "strong", "em", "b") or re.search(r"badge|pill|highlight|glow", c) for t, c, _ in p.found), "line is highlighted")
aside = re.search(r"\.aside\s*\{([^}]*)\}", css).group(1)
check(not re.search(r"background|box-shadow|border|text-shadow|var\(--accent\)", aside), "the .aside style is highlighted: " + aside)
order = [m for m in re.findall(r'<section id="(\w+)"', html)]
check(order == ["welcome", "account", "network", "ready"], "OOBE step order: %s" % order)
check(not re.search(r"extras|fp-on|snap-on|pair-on", html + open(os.path.join(OV, "usr/share/vesper-oobe/oobe.js")).read()), "Phase 1 OOBE must not show the unbuilt Extras page")
check("wallpaper-blur.jpg" in css and "backdrop-filter" in css, "blurred wallpaper backdrop missing")
for k, v in pal.items():
    if k in ("BG0", "BG1", "BG2", "FG", "MUTED", "ACCENT", "BORDER"):
        check(v.lower() in css.lower(), "palette %s %s not used in OOBE css" % (k, v))
wp = Image.open(os.path.join(OV, "usr/share/vesper/wallpaper.png"))
bl = Image.open(os.path.join(OV, "usr/share/vesper-oobe/wallpaper-blur.jpg"))
check(wp.size == bl.size, "blurred backdrop is not derived from the real wallpaper")
js = open(os.path.join(OV, "usr/share/vesper-oobe/oobe.js")).read()
for i in re.findall(r'\$\("([\w-]+)"\)', js):
    check(i in p.ids, "oobe.js references missing #%s" % i)

# Plymouth
pd = os.path.join(OV, "usr/share/plymouth/themes/vesper")
script = open(os.path.join(pd, "vesper.script")).read()
check(script.count("{") == script.count("}") and script.count("(") == script.count(")"), "plymouth script unbalanced")
for img in set(re.findall(r'Image\("([\w.-]+\.png)"\)', script)):
    check(os.path.exists(os.path.join(pd, img)), "plymouth image missing: " + img)
check(len([f for f in os.listdir(pd) if f.startswith("spinner-")]) == 36, "spinner frames")
for fn in ("SetDisplayPasswordFunction", "SetDisplayNormalFunction", "SetRefreshFunction", "SetBootProgressFunction", "SetMessageFunction"):
    check("Plymouth." + fn in script, "plymouth missing " + fn)
lg = Image.open(os.path.join(pd, "logo.png"))
check(lg.mode == "RGBA" and lg.getextrema()[3][0] == 0, "logo has no transparency")
ini = open(os.path.join(pd, "vesper.plymouth")).read()
check("ModuleName=script" in ini and "vesper.script" in ini, "vesper.plymouth")

# Vesper Shell
ext = os.path.join(OV, "usr/share/gnome-shell/extensions/vesper-shell@vesperos.org")
md = json.load(open(os.path.join(ext, "metadata.json")))
check(md["uuid"] == "vesper-shell@vesperos.org", "extension uuid")
check("Shell.BlurEffect" in open(os.path.join(ext, "extension.js")).read(), "no Gaussian blur effect")
dconf = open(os.path.join(OV, "etc/dconf/db/vesper.d/00-vesper-shell")).read()
check("vesper-shell@vesperos.org" in dconf and "/usr/share/vesper/wallpaper.png" in dconf, "dconf defaults")

if errs:
    print("\n".join("FAIL: " + e for e in errs)); sys.exit(1)
print("ok: OOBE (exact plain line on page 1, 4 steps, real palette, blurred real wallpaper), Plymouth (%d images, LUKS prompt), Vesper Shell blur" % len(os.listdir(pd)))
