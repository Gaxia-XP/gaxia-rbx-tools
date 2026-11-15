"""Turn a game screenshot into a mockup backdrop.

    py backdrop.py shot.png bg.jpg [--crop x0,y0,x1,y1] [--size 1280x720]

Crops (optional box first, e.g. to cut off editor chrome), then centre-crops to the target aspect
and resizes. Use a real in-game view with the current HUD hidden.
"""
import argparse

from PIL import Image

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("src")
ap.add_argument("dst")
ap.add_argument("--crop", help="x0,y0,x1,y1 in source pixels")
ap.add_argument("--size", default="1280x720")
a = ap.parse_args()
w, h = (int(v) for v in a.size.lower().split("x"))
im = Image.open(a.src).convert("RGB")
if a.crop:
    im = im.crop(tuple(int(v) for v in a.crop.split(",")))
sw, sh = im.size
if sw * h > sh * w:  # too wide
    nw = round(sh * w / h)
    im = im.crop(((sw - nw) // 2, 0, (sw - nw) // 2 + nw, sh))
else:
    nh = round(sw * h / w)
    im = im.crop((0, (sh - nh) // 2, sw, (sh - nh) // 2 + nh))
im.resize((w, h), Image.LANCZOS).save(a.dst, quality=92)
print(a.dst, (w, h), "from", (sw, sh))
