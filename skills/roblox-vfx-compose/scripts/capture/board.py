"""Turn slow-motion Studio grabs into effect-time frames, strips and a look-dev board.

The Studio harness (harness.luau) shows a pure-green marker square the moment it calls FxPlayer.play with
FxPlayer.timeScale = TS. The first grabbed frame that shows the marker is effect time 0; any later frame is at
(wall_ms - wall_ms_of_marker) x TS. The marker sits in a corner the crop removes afterwards.

    python board.py frames CAPDIR --ts 0.1                     # writes CAPDIR/times.json
    python board.py strip CAPDIR --ms 0,50,100,200,300,400 --crop x0,y0,x1,y1 --out strip.png [--label "Epic"]
    python board.py board OUT.png --title "..." ROW1.png ROW2.png ...   # stacks strips into one board
    python board.py phone IN.png OUT.png --px-per-stud 22.4             # scales a gameplay strip to phone_small
"""
import argparse
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

GREEN_MIN_PX = 40


def font(size: int):
    for name in ("segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def green_count(img: Image.Image) -> int:
    small = img.convert("RGB")
    w, h = small.size
    box = small.crop((0, 0, min(w, 160), min(h, 160)))          # the marker lives in the top-left corner
    n = 0
    for r, g, b in box.getdata():
        if g > 230 and r < 40 and b < 40:
            n += 1
    return n


def cmd_frames(a):
    meta = json.load(open(os.path.join(a.capdir, "frames.json"), encoding="utf-8"))
    frames = meta["frames"]
    start = None
    for fr in frames:
        img = Image.open(os.path.join(a.capdir, fr["file"]))
        fr["green"] = green_count(img)
        if start is None and fr["green"] >= GREEN_MIN_PX:
            start = fr["wall_ms"]
    if start is None:
        sys.exit("no frame shows the green marker: the play did not start inside the grab window")
    for fr in frames:
        fr["effect_ms"] = round((fr["wall_ms"] - start) * a.ts, 1)
    step = (frames[1]["wall_ms"] - frames[0]["wall_ms"]) * a.ts if len(frames) > 1 else 0
    out = {"ts": a.ts, "marker_wall_ms": start, "effect_ms_per_frame": round(step, 1), "frames": frames}
    json.dump(out, open(os.path.join(a.capdir, "times.json"), "w", encoding="utf-8", newline="\n"), indent=1)
    print(json.dumps({"marker_wall_ms": start, "effect_ms_per_frame": round(step, 1), "frames": len(frames)}))


def nearest(frames, ms):
    best = None
    for fr in frames:
        if fr.get("effect_ms", -1e9) < -1:
            continue
        d = abs(fr["effect_ms"] - ms)
        if best is None or d < best[0]:
            best = (d, fr)
    return best[1] if best else None


def cmd_strip(a):
    t = json.load(open(os.path.join(a.capdir, "times.json"), encoding="utf-8"))
    crop = tuple(int(v) for v in a.crop.split(",")) if a.crop else None
    tiles = []
    for ms in [float(v) for v in a.ms.split(",")]:
        fr = nearest(t["frames"], ms)
        img = Image.open(os.path.join(a.capdir, fr["file"])).convert("RGB")
        if crop:
            img = img.crop(crop)
        if a.height and img.height != a.height:
            img = img.resize((round(img.width * a.height / img.height), a.height), Image.LANCZOS)
        cap = f"{int(round(fr['effect_ms']))} ms"
        d = ImageDraw.Draw(img)
        f = font(max(14, img.height // 18))
        d.rectangle((0, 0, img.width, f.size + 10), fill=(22, 18, 58))
        d.text((6, 4), cap, fill=(255, 246, 251), font=f)
        tiles.append(img)
    gap = 6
    w = sum(i.width for i in tiles) + gap * (len(tiles) - 1)
    h = max(i.height for i in tiles)
    lab_w = 0
    if a.label:
        lab_w = 170
    strip = Image.new("RGB", (w + lab_w, h), (22, 18, 58))
    x = lab_w
    for i in tiles:
        strip.paste(i, (x, 0))
        x += i.width + gap
    if a.label:
        d = ImageDraw.Draw(strip)
        d.text((10, h // 2 - 14), a.label, fill=(255, 246, 251), font=font(26))
    strip.save(a.out)
    print(json.dumps({"out": a.out, "size": strip.size}))


def cmd_board(a):
    rows = [Image.open(p).convert("RGB") for p in a.rows]
    w = max(r.width for r in rows)
    head = 64 if a.title else 0
    gap = 8
    h = head + sum(r.height for r in rows) + gap * (len(rows) - 1)
    board = Image.new("RGB", (w, h), (22, 18, 58))
    if a.title:
        ImageDraw.Draw(board).text((12, 14), a.title, fill=(255, 246, 251), font=font(30))
    y = head
    for r in rows:
        board.paste(r, (0, y))
        y += r.height + gap
    board.save(a.out)
    print(json.dumps({"out": a.out, "size": board.size}))


def cmd_phone(a):
    img = Image.open(a.inp).convert("RGB")
    s = 11.4 / a.px_per_stud                       # phone_small 640x360 shows 11.4 px per stud at CameraRoll
    img = img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)
    img.save(a.out)
    print(json.dumps({"out": a.out, "size": img.size, "scale": round(s, 3)}))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("frames"); p.add_argument("capdir"); p.add_argument("--ts", type=float, required=True)
    p = sub.add_parser("strip"); p.add_argument("capdir"); p.add_argument("--ms", required=True)
    p.add_argument("--crop"); p.add_argument("--out", required=True); p.add_argument("--label"); p.add_argument("--height", type=int, default=0)
    p = sub.add_parser("board"); p.add_argument("out"); p.add_argument("rows", nargs="+"); p.add_argument("--title")
    p = sub.add_parser("phone"); p.add_argument("inp"); p.add_argument("out"); p.add_argument("--px-per-stud", type=float, default=22.4)
    a = ap.parse_args()
    {"frames": cmd_frames, "strip": cmd_strip, "board": cmd_board, "phone": cmd_phone}[a.cmd](a)


if __name__ == "__main__":
    main()
