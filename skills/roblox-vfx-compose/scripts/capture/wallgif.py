"""An animated GIF of a grab.py capture by wall time, at real speed (for play tests: no marker).

    python wallgif.py CAPDIR OUT.gif --from-ms 17800 --to-ms 19800 [--crop x0,y0,x1,y1] [--scale 0.6] [--label "..."]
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
    ap.add_argument("--from-ms", type=int, required=True)
    ap.add_argument("--to-ms", type=int, required=True)
    ap.add_argument("--crop", default=None)
    ap.add_argument("--scale", type=float, default=0.6)
    ap.add_argument("--label", default="")
    a = ap.parse_args()
    frames = json.load(open(os.path.join(a.capdir, "frames.json"), encoding="utf-8"))["frames"]
    frames = [f for f in frames if a.from_ms <= f["wall_ms"] <= a.to_ms]
    crop = tuple(int(v) for v in a.crop.split(",")) if a.crop else None
    ims, durs = [], []
    for i, f in enumerate(frames):
        im = Image.open(os.path.join(a.capdir, f["file"])).convert("RGB")
        if crop:
            im = im.crop(crop)
        im = im.resize((int(im.width * a.scale), int(im.height * a.scale)), Image.LANCZOS)
        if a.label:
            d = ImageDraw.Draw(im)
            fnt = font(16)
            d.rectangle([0, 0, d.textlength(a.label, font=fnt) + 10, 24], fill=(0, 0, 0))
            d.text((5, 3), a.label, fill=(255, 230, 0), font=fnt)
        ims.append(im)
        nxt = frames[i + 1]["wall_ms"] if i + 1 < len(frames) else f["wall_ms"] + 800
        durs.append(max(20, int(round((nxt - f["wall_ms"]) / 10.0)) * 10))
    ims[0].save(a.out, save_all=True, append_images=ims[1:], duration=durs, loop=0, optimize=True)
    print(json.dumps({"frames": len(ims), "size": ims[0].size, "out": a.out}))


if __name__ == "__main__":
    main()
