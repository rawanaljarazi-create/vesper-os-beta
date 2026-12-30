#!/usr/bin/env python3
"""Original test artwork for the QEMU self-test (user-supplied cover + a PS4 icon0.png). Not shipped in the ISO."""
import os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
OUT = sys.argv[1]
FONT = sys.argv[2] if len(sys.argv) > 2 else None
os.makedirs(OUT, exist_ok=True)
S = 2


def art(w, h, a, b, title, sub, path):
    W, H = w * S, h * S
    im = Image.new("RGB", (W, H))
    px = im.load()
    for y in range(H):
        for x in range(W):
            t = (x / W * 0.45 + y / H * 0.55)
            px[x, y] = tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(3))
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.ellipse([W * 0.35, -H * 0.12, W * 1.25, H * 0.5], fill=(255, 255, 255, 60))
    d.polygon([(0, H * 0.62), (W * 0.45, H * 0.45), (W, H * 0.68), (W, H), (0, H)], fill=(20, 20, 60, 70))
    d.polygon([(0, H * 0.74), (W * 0.6, H * 0.58), (W, H * 0.8), (W, H), (0, H)], fill=(10, 10, 40, 90))
    d.ellipse([W * 0.62, H * 0.18, W * 0.86, H * 0.18 + W * 0.24], fill=(255, 236, 170, 235))
    ov = ov.filter(ImageFilter.GaussianBlur(1.2 * S))
    im = Image.alpha_composite(im.convert("RGBA"), ov)
    d = ImageDraw.Draw(im)
    f1 = ImageFont.truetype(FONT, int(H * 0.09)) if FONT else ImageFont.load_default()
    f2 = ImageFont.truetype(FONT, int(H * 0.035)) if FONT else ImageFont.load_default()
    d.text((W * 0.08, H * 0.1), sub.upper(), font=f2, fill=(255, 255, 255, 215))
    d.text((W * 0.08, H * 0.16), title, font=f1, fill=(255, 255, 255, 255))
    im.convert("RGB").resize((w, h), Image.LANCZOS).save(path)


art(400, 600, (255, 107, 107), (108, 99, 255), "Pocket\nQuest", "Your own cover", os.path.join(OUT, "Pocket Quest.png"))
art(512, 512, (47, 123, 255), (34, 199, 232), "Neon\nDrift", "Embedded icon", os.path.join(OUT, "icon0.png"))
