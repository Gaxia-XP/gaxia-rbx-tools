"""Tile renders into one labelled compare sheet (one row per option or per screen).

    py sheet.py out.jpg --row "A  current layout" a1.png a2.png --row "B  bottom nav" b1.png b2.png [--cell 960]

Labels may be Thai. Every image is scaled to --cell pixels wide.
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONTS = [r"C:\Windows\Fonts\tahomabd.ttf", r"C:\Windows\Fonts\LeelawUI.ttf", "/System/Library/Fonts/Supplemental/Tahoma Bold.ttf",
         "/usr/share/fonts/truetype/noto/NotoSansThai-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("out")
ap.add_argument("--row", nargs="+", action="append", required=True, metavar=("LABEL", "IMAGE"))
ap.add_argument("--cell", type=int, default=960)
a = ap.parse_args()

font = None
for f in FONTS:
    if Path(f).exists():
        font = ImageFont.truetype(f, 28)
        break
font = font or ImageFont.load_default()
PAD, BAR = 12, 52
rows = []
for label, *files in a.row:
    ims = []
    for f in files:
        im = Image.open(f).convert("RGB")
        ims.append(im.resize((a.cell, round(im.height * a.cell / im.width)), Image.LANCZOS))
    rows.append((label, ims))
cols = max(len(ims) for _, ims in rows)
height = PAD + sum(BAR + max(im.height for im in ims) + PAD for _, ims in rows)
sheet = Image.new("RGB", (PAD + cols * (a.cell + PAD), height), "#1B1E2B")
d = ImageDraw.Draw(sheet)
y = PAD
for label, ims in rows:
    d.text((PAD + 4, y + 8), label, font=font, fill="#F4F1EA")
    y += BAR
    for i, im in enumerate(ims):
        sheet.paste(im, (PAD + i * (a.cell + PAD), y))
    y += max(im.height for im in ims) + PAD
Path(a.out).parent.mkdir(parents=True, exist_ok=True)
sheet.save(a.out, quality=90)
print(a.out, sheet.size)
