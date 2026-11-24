"""A contact sheet of a grab.py capture by wall time (no marker needed: for real-speed play tests).

    python sheet.py CAPDIR OUT.png [--from-ms 0] [--to-ms 60000] [--step-ms 500] [--crop x0,y0,x1,y1] [--scale 0.3] [--cols 8]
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
    ap.add_argument("--from-ms", type=int, default=0)
    ap.add_argument("--to-ms", type=int, default=10 ** 9)
    ap.add_argument("--step-ms", type=int, default=500)
    ap.add_argument("--crop", default=None)
    ap.add_argument("--scale", type=float, default=0.3)
    ap.add_argument("--cols", type=int, default=8)
    a = ap.parse_args()
    frames = json.load(open(os.path.join(a.capdir, "frames.json"), encoding="utf-8"))["frames"]
    frames = [f for f in frames if a.from_ms <= f["wall_ms"] <= a.to_ms]
    picked, next_ms = [], a.from_ms
    for f in frames:
        if f["wall_ms"] >= next_ms:
            picked.append(f)
            next_ms = f["wall_ms"] + a.step_ms
    crop = tuple(int(v) for v in a.crop.split(",")) if a.crop else None
    tiles = []
    for f in picked:
        im = Image.open(os.path.join(a.capdir, f["file"])).convert("RGB")
        if crop:
            im = im.crop(crop)
        im = im.resize((max(1, int(im.width * a.scale)), max(1, int(im.height * a.scale))), Image.LANCZOS)
        d = ImageDraw.Draw(im)
        label = f"{f['wall_ms'] / 1000:.2f}s"
        fnt = font(max(12, int(40 * a.scale)))
        d.rectangle([0, 0, d.textlength(label, font=fnt) + 8, fnt.size + 6], fill=(0, 0, 0))
        d.text((4, 2), label, fill=(255, 230, 0), font=fnt)
        tiles.append(im)
    if not tiles:
        raise SystemExit("no frames in range")
    w, h = tiles[0].size
    rows = (len(tiles) + a.cols - 1) // a.cols
    sheet = Image.new("RGB", (w * min(a.cols, len(tiles)), h * rows), (24, 24, 28))
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % a.cols) * w, (i // a.cols) * h))
    sheet.save(a.out)
    print(json.dumps({"tiles": len(tiles), "size": sheet.size, "out": a.out}))


if __name__ == "__main__":
    main()
