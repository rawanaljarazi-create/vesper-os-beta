#!/usr/bin/env python3
"""Comet boot splash assets: a Plymouth theme "comet" derived from the vesper theme, with the
Comet mark + wordmark (anti-aliased, 4x supersampled) and a colorful, neutral backdrop.
  python3 scripts/gen-comet-assets.py [BRAND]"""
import math, os, re, shutil, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
BRAND = sys.argv[1] if len(sys.argv) > 1 else "Comet"
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "overlay/usr/share/plymouth/themes/vesper")
DST = os.path.join(HERE, "..", "overlay-comet/usr/share/plymouth/themes/comet")
os.makedirs(DST, exist_ok=True)
for f in os.listdir(SRC):
    if f.endswith(".png") and f != "logo.png":
        shutil.copy(os.path.join(SRC, f), DST)
S = 4
W, H = 420 * S, 176 * S
img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
# tail: soft gradient streak
tail = Image.new("RGBA", (W, H), (0, 0, 0, 0))
td = ImageDraw.Draw(tail)
cx, cy, r = 70 * S, 70 * S, 26 * S
cols = [(108, 99, 255), (47, 211, 181), (255, 182, 54)]
for i in range(60):
    t = i / 59
    c = cols[0] if t < .5 else cols[1]
    a = int(200 * (1 - t))
    rr = r * (1 - 0.8 * t)
    x = cx - math.cos(math.radians(35)) * 90 * S * t
    y = cy + math.sin(math.radians(35)) * 90 * S * t
    td.ellipse([x - rr, y - rr, x + rr, y + rr], fill=c + (a,))
tail = tail.filter(ImageFilter.GaussianBlur(6 * S))
img.alpha_composite(tail)
head = Image.new("RGBA", (W, H), (0, 0, 0, 0))
hd = ImageDraw.Draw(head)
hd.ellipse([cx - r - 10 * S, cy - r - 10 * S, cx + r + 10 * S, cy + r + 10 * S], fill=(255, 93, 115, 120))
head = head.filter(ImageFilter.GaussianBlur(8 * S))
img.alpha_composite(head)
d = ImageDraw.Draw(img)
d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255, 255))
d.ellipse([cx - r * .55, cy - r * .55, cx + r * .2, cy + r * .2], fill=(255, 240, 210, 255))
font = None
for p in (os.environ.get("COMET_FONT", ""), "/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf", "/usr/share/fonts/truetype/inter/Inter-ExtraBold.ttf",
          "/usr/share/fonts/opentype/inter/Inter-Bold.otf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
    if os.path.exists(p):
        font = ImageFont.truetype(p, 64 * S); break
d.text((130 * S, 88 * S), BRAND, font=font, fill=(255, 255, 255, 255), anchor="lm")
img = img.resize((W // S, H // S), Image.LANCZOS)
img.save(os.path.join(DST, "logo.png"))
sc = open(os.path.join(SRC, "vesper.script")).read()
sc = sc.replace("# VesperOS boot splash — evening palette", "# Comet boot splash (derived from the VesperOS splash)")
sc = re.sub(r"Window\.SetBackgroundTopColor\([^)]*\);", "Window.SetBackgroundTopColor(0.36, 0.30, 0.95);", sc)
sc = re.sub(r"Window\.SetBackgroundBottomColor\([^)]*\);", "Window.SetBackgroundBottomColor(0.93, 0.33, 0.55);", sc)
open(os.path.join(DST, "comet.script"), "w").write(sc)
open(os.path.join(DST, "comet.plymouth"), "w").write("[Plymouth Theme]\nName=%s\nDescription=%s boot splash\nModuleName=script\n\n[script]\nImageDir=/usr/share/plymouth/themes/comet\nScriptFile=/usr/share/plymouth/themes/comet/comet.script\n" % (BRAND, BRAND))
print("ok", DST)
