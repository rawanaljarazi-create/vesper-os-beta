#!/usr/bin/env python3
"""Generate VesperOS NEXT image assets from the real VesperOS 4 sources.

Inputs (copied verbatim from VesperOS 4):
  assets/vesperos-logo.jpg               the VesperOS logo
  overlay/usr/share/vesper/wallpaper.png  the default VesperOS wallpaper
  overlay/usr/share/vesper/palette        the evening palette

Outputs:
  overlay/usr/share/pixmaps/vesperos-logo.png         logo with alpha
  overlay/usr/share/vesper-oobe/wallpaper-blur.jpg    blurred wallpaper (OOBE backdrop)
  overlay/usr/share/plymouth/themes/vesper/*.png      boot splash images
"""
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OV = os.path.join(ROOT, "overlay")


def palette():
    pal = {}
    with open(os.path.join(OV, "usr/share/vesper/palette")) as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                pal[k] = v
    return pal


def rgb(hexstr, a=255):
    h = hexstr.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def logo_alpha(size):
    """Key the dark logo background to transparency, keep the glyph and glow."""
    src = Image.open(os.path.join(ROOT, "assets/vesperos-logo.jpg")).convert("RGB")
    # crop to the glyph area (the jpg has generous dark margins)
    w, h = src.size
    src = src.crop((int(w * 0.14), int(h * 0.14), int(w * 0.86), int(h * 0.86)))
    src = src.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", src.size)
    px, po = src.load(), out.load()
    for y in range(src.size[1]):
        for x in range(src.size[0]):
            r, g, b = px[x, y]
            lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
            a = max(0.0, min(1.0, (lum - 22) / 90.0))
            po[x, y] = (r, g, b, int(a * 255))
    return out


def main():
    pal = palette()
    pix = os.path.join(OV, "usr/share/pixmaps")
    ply = os.path.join(OV, "usr/share/plymouth/themes/vesper")
    oobe = os.path.join(OV, "usr/share/vesper-oobe")
    for d in (pix, ply, oobe):
        os.makedirs(d, exist_ok=True)

    logo = logo_alpha(512)
    logo.save(os.path.join(pix, "vesperos-logo.png"))
    logo.resize((176, 176), Image.LANCZOS).save(os.path.join(ply, "logo.png"))
    logo.resize((96, 96), Image.LANCZOS).save(os.path.join(oobe, "logo.png"))

    # OOBE backdrop: the real wallpaper, Gaussian-blurred (the card sits on top)
    wp = Image.open(os.path.join(OV, "usr/share/vesper/wallpaper.png")).convert("RGB")
    wp.filter(ImageFilter.GaussianBlur(28)).save(
        os.path.join(oobe, "wallpaper-blur.jpg"), quality=90)
    wp.save(os.path.join(oobe, "wallpaper.jpg"), quality=92)

    # Plymouth spinner: 36 frames of a soft arc in ACCENT on transparent
    acc = rgb(pal["ACCENT"])
    dim = rgb(pal["BORDER"], 160)
    S, ss = 40, 4  # final size, supersample
    for i in range(36):
        im = Image.new("RGBA", (S * ss, S * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        box = (3 * ss, 3 * ss, (S - 3) * ss, (S - 3) * ss)
        d.ellipse(box, outline=dim, width=3 * ss)
        start = i * 10
        # tapered arc: draw short segments with rising alpha
        for k in range(24):
            a = int(255 * (k + 1) / 24)
            d.arc(box, start + k * 4, start + k * 4 + 5, fill=acc[:3] + (a,), width=3 * ss)
        im.resize((S, S), Image.LANCZOS).save(os.path.join(ply, "spinner-%02d.png" % i))

    # LUKS prompt pieces
    W, H = 360, 44
    ent = Image.new("RGBA", (W * ss, H * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(ent)
    d.rounded_rectangle((0, 0, W * ss - 1, H * ss - 1), radius=12 * ss,
                        fill=rgb(pal["BG2"], 235), outline=rgb(pal["BORDER"]), width=2 * ss)
    ent.resize((W, H), Image.LANCZOS).save(os.path.join(ply, "entry.png"))
    b = Image.new("RGBA", (12 * ss, 12 * ss), (0, 0, 0, 0))
    ImageDraw.Draw(b).ellipse((1 * ss, 1 * ss, 11 * ss, 11 * ss), fill=rgb(pal["FG"]))
    b.resize((12, 12), Image.LANCZOS).save(os.path.join(ply, "bullet.png"))
    lk = Image.new("RGBA", (20 * ss, 24 * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(lk)
    d.arc((4 * ss, 1 * ss, 16 * ss, 15 * ss), 180, 360, fill=rgb(pal["MUTED"]), width=2 * ss)
    d.line((4 * ss + ss, 8 * ss, 4 * ss + ss, 11 * ss), fill=rgb(pal["MUTED"]), width=2 * ss)
    d.line((16 * ss - ss, 8 * ss, 16 * ss - ss, 11 * ss), fill=rgb(pal["MUTED"]), width=2 * ss)
    d.rounded_rectangle((1 * ss, 10 * ss, 19 * ss, 23 * ss), radius=3 * ss, fill=rgb(pal["MUTED"]))
    lk.resize((20, 24), Image.LANCZOS).save(os.path.join(ply, "lock.png"))
    # progress track/fill (thin line under the logo)
    Image.new("RGBA", (220, 2), rgb(pal["BORDER"])).save(os.path.join(ply, "progress-track.png"))
    Image.new("RGBA", (220, 2), rgb(pal["ACCENT"])).save(os.path.join(ply, "progress-fill.png"))
    print("assets generated")


if __name__ == "__main__":
    sys.exit(main())
