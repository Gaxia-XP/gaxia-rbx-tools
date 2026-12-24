"""A grid of capture frames at chosen effect times (after board.py frames), for looking at a capture closely.

    python grid.py CAPDIR OUT.png --ms 200,400,600 [--crop x0,y0,x1,y1] [--cols 3] [--scale 0.52] [--title "..."]
"""
import argparse
import json
import os

from PIL import Image, ImageDraw, ImageFont


def font(size):
    for name in ("segoeuib.ttf", "arialbd.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("capdir")
    ap.add_argument("out")
    ap.add_argument("--ms", required=True)
    ap.add_argument("--crop", default="250,0,1230,640")
    ap.add_argument("--cols", type=int, default=3)
    ap.add_argument("--scale", type=float, default=0.52)
    ap.add_argument("--title", default=None)
    a = ap.parse_args()
    t = json.load(open(os.path.join(a.capdir, "times.json"), encoding="utf-8"))
    frames = [f for f in t["frames"] if f["effect_ms"] >= -1]
    crop = tuple(int(v) for v in a.crop.split(","))
    tiles = []
    for ms in [float(v) for v in a.ms.split(",")]:
        f = min(frames, key=lambda fr: abs(fr["effect_ms"] - ms))
        im = Image.open(os.path.join(a.capdir, f["file"])).convert("RGB").crop(crop)
        im = im.resize((int(im.width * a.scale), int(im.height * a.scale)), Image.LANCZOS)
        d = ImageDraw.Draw(im)
        d.rectangle((0, 0, 120, 26), fill=(22, 18, 58))
        d.text((6, 3), f"{int(round(f['effect_ms']))} ms", fill=(255, 246, 251), font=font(18))
        tiles.append(im)
    w, h = tiles[0].size
    rows = (len(tiles) + a.cols - 1) // a.cols
    head = 44 if a.title else 0
    g = Image.new("RGB", (w * a.cols + 4 * (a.cols - 1), head + h * rows + 4 * (rows - 1)), (22, 18, 58))
    if a.title:
        ImageDraw.Draw(g).text((10, 8), a.title, fill=(255, 246, 251), font=font(26))
    for i, tl in enumerate(tiles):
        g.paste(tl, ((i % a.cols) * (w + 4), head + (i // a.cols) * (h + 4)))
    g.save(a.out)
    print(json.dumps({"out": a.out, "size": g.size}))


if __name__ == "__main__":
    main()
