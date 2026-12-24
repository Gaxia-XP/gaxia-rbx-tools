"""Animated GIF from a slow-motion capture (after board.py frames), played back at real speed or slower.

Each grabbed frame sits at its effect time; the GIF shows it for the effect-time gap to the next frame times
--slow (1 = real speed). GIF timing is in 10 ms steps and browsers stretch frames under 20 ms, so frames closer
than 20 ms of playback are merged.

    python gif.py CAPDIR OUT.gif [--from-ms -100] [--to-ms 1500] [--crop x0,y0,x1,y1] [--scale 0.5] [--slow 1] [--label "..."]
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
    ap.add_argument("--from-ms", type=float, default=-150)
    ap.add_argument("--to-ms", type=float, default=1500)
    ap.add_argument("--crop", default="150,0,1330,700")
    ap.add_argument("--scale", type=float, default=0.5)
    ap.add_argument("--slow", type=float, default=1.0)
    ap.add_argument("--label", default="")
    ap.add_argument("--hold-end-ms", type=float, default=600)
    a = ap.parse_args()
    t = json.load(open(os.path.join(a.capdir, "times.json"), encoding="utf-8"))
    frames = [f for f in t["frames"] if a.from_ms <= f["effect_ms"] <= a.to_ms]
    crop = tuple(int(v) for v in a.crop.split(","))
    imgs, durs = [], []
    last_kept = None
    for i, f in enumerate(frames):
        nxt = frames[i + 1]["effect_ms"] if i + 1 < len(frames) else f["effect_ms"] + a.hold_end_ms / a.slow
        dur = (nxt - f["effect_ms"]) * a.slow
        if last_kept is not None and durs[-1] < 20:
            durs[-1] += dur                         # merge into the previous frame: too short for a GIF
            continue
        im = Image.open(os.path.join(a.capdir, f["file"])).convert("RGB").crop(crop)
        im = im.resize((int(im.width * a.scale), int(im.height * a.scale)), Image.LANCZOS)
        d = ImageDraw.Draw(im)
        cap = f"{a.label}  {int(round(f['effect_ms']))} ms" + (f"  (x{a.slow:g} slower)" if a.slow != 1 else "  (real speed)")
        d.rectangle((0, 0, im.width, 24), fill=(22, 18, 58))
        d.text((6, 3), cap.strip(), fill=(255, 246, 251), font=font(16))
        imgs.append(im)
        durs.append(dur)
        last_kept = f
    durs = [max(20, int(round(d / 10.0)) * 10) for d in durs]
    imgs[0].save(a.out, save_all=True, append_images=imgs[1:], duration=durs, loop=0, optimize=True)
    print(json.dumps({"out": a.out, "frames": len(imgs), "ms_total": sum(durs), "bytes": os.path.getsize(a.out)}))


if __name__ == "__main__":
    main()
