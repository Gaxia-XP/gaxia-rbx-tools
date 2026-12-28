"""Turns parts/ and character.py into what the game uses, and checks them. make.py runs it."""
import glob, hashlib, io, os, re, sys
import cv2, numpy as np
from PIL import Image
from character import BONES, CANVAS, CENTER, CLIPS
from rig import pose

PAGE = 1024                                               # the picture is this wide, and 256, 512 or 1024 tall
LUAU_WORDS = "and break continue do else elseif end false for function if in local nil not or repeat return then true until while const export type".split()
SPARE = 20                                                # clear pixels between two pieces: a small character is drawn from a shrunken picture, where close neighbours leak in


def load():
    """image name -> RGBA of the whole canvas, 0-1, colour multiplied by alpha."""
    names = list(dict.fromkeys(b["image"] for b in BONES)); out = {}; svgs = []
    for n in names:
        if os.path.exists(f"parts/{n}.png") and os.path.exists(f"parts/{n}.svg"): sys.exit(f"parts/{n}: there is a .png and an .svg. Keep the one to use")
        if os.path.exists(f"parts/{n}.png"): out[n] = np.array(Image.open(f"parts/{n}.png").convert("RGBA"))
        elif os.path.exists(f"parts/{n}.svg"): svgs.append(n)
        else: sys.exit(f"parts/{n}.svg or parts/{n}.png is missing (character.py names it)")
    if svgs:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="chrome"); page = browser.new_page(viewport=dict(width=CANVAS[0], height=CANVAS[1]))
            for n in svgs:
                page.set_content('<body style="margin:0;background:transparent">' + open(f"parts/{n}.svg", encoding="utf8").read())
                size = page.evaluate("(() => { const r = document.querySelector('svg').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] })()")
                if tuple(size) != tuple(CANVAS): sys.exit(f"parts/{n}.svg: it is {size[0]}x{size[1]}, but every part must be the whole canvas, {CANVAS[0]}x{CANVAS[1]}")
                out[n] = np.array(Image.open(io.BytesIO(page.screenshot(omit_background=True))).convert("RGBA"))
            browser.close()
    for n, a in out.items():
        if a.shape[:2] != (CANVAS[1], CANVAS[0]): sys.exit(f"parts/{n}: it is {a.shape[1]}x{a.shape[0]}, but every part must be the whole canvas, {CANVAS[0]}x{CANVAS[1]}")
        if not a[..., 3].any(): sys.exit(f"parts/{n} is empty")
        if a[..., 3].min() == 255: sys.exit(f"parts/{n} has no clear pixel: remove its background")
        a = a.astype(np.float32) / 255; a[..., :3] *= a[..., 3:]; out[n] = a
    return out


def straight(a):
    """Back to plain colour and alpha, with the clear pixels in the colour of their nearest painted neighbour: without that the engine
    mixes in black when it scales the picture, and every part gets a dark fringe."""
    alpha = a[..., 3:]; img = (np.clip(np.concatenate([np.where(alpha > 1e-4, a[..., :3] / np.maximum(alpha, 1e-4), 0), alpha], -1), 0, 1) * 255 + .5).astype(np.uint8)
    clear = (img[..., 3] < 8).astype(np.uint8); label = cv2.distanceTransformWithLabels(clear, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)[1]
    ys, xs = np.nonzero(clear == 0); nearest = np.zeros(label.max() + 1, int); nearest[label[ys, xs]] = np.arange(len(ys)); k = nearest[label]
    img[..., :3] = np.where(clear[..., None] == 1, img[ys[k], xs[k], :3], img[..., :3])
    return img


def places(sizes):
    """Where each piece goes on the page, largest first, each in the free corner that it fits best; None when they don't fit."""
    at, free = {}, [(0, 0, PAGE + SPARE, PAGE + SPARE)]     # free areas as left, top, right, bottom; they overlap each other
    for n, (w, h) in sorted(sizes.items(), key=lambda i: -i[1][0] * i[1][1]):
        w += SPARE; h += SPARE; fits = [(min(r - x - w, b - y - h), x, y) for x, y, r, b in free if r - x >= w and b - y >= h]
        if not fits: return None
        _, X, Y = min(fits); at[n] = (X, Y); left = []
        for x, y, r, b in free:
            if X >= r or X + w <= x or Y >= b or Y + h <= y: left.append((x, y, r, b))
            else: left += [f for f in ((x, y, X, b), (X + w, y, r, b), (x, y, r, Y), (x, Y + h, r, b)) if f[2] > f[0] and f[3] > f[1]]
        free = [f for f in set(left) if not any(o != f and o[0] <= f[0] and o[1] <= f[1] and o[2] >= f[2] and o[3] >= f[3] for o in left)]
    return at


def boxes(images):
    out = {}
    for n, a in images.items():
        xs, ys = np.nonzero((a[..., 3] > .004).any(0))[0], np.nonzero((a[..., 3] > .004).any(1))[0]
        out[n] = (max(int(xs[0]) - 2, 0), max(int(ys[0]) - 2, 0), min(int(xs[-1]) + 3, CANVAS[0]), min(int(ys[-1]) + 3, CANVAS[1]))
    return out


def corners(box, joint, p):
    """The four corners of a part's box on the canvas in a pose."""
    x, y, r, s, sy, _ = p; c, q = np.cos(np.radians(r)), np.sin(np.radians(r))
    X = (np.array([box[0], box[2], box[2], box[0]]) - joint[0]) * s; Y = (np.array([box[1], box[1], box[3], box[3]]) - joint[1]) * s * sy
    return x + X * c - Y * q, y + X * q + Y * c


def moments(clip, step=1 / 60):
    return np.arange(0, clip["length"] + 1e-6, step)


def reach(box, clips):
    """The canvas area the character touches in these clips."""
    lo, hi = np.full(2, 1e9), np.full(2, -1e9)
    for clip in clips:
        for t in moments(clip):
            p = pose(BONES, clip, t)
            for b in BONES:
                if p[b["name"]][5] > 0:
                    X, Y = corners(box[b["image"]], b["joint"], p[b["name"]]); lo = np.minimum(lo, (X.min(), Y.min())); hi = np.maximum(hi, (X.max(), Y.max()))
    return [int(np.floor(lo[0])), int(np.floor(lo[1])), int(np.ceil(hi[0])), int(np.ceil(hi[1]))]


def problems(images):
    """What would break or look broken in the game."""
    names = [b["name"] for b in BONES]; out = []
    for n in [*names, *CLIPS]:
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", n) or n in LUAU_WORDS or n == "root": out.append(f"{n!r} can't be a name: use letters and digits, like tail2")
    if len(set(names)) < len(names): out.append("two bones have the same name")
    if "Idle" not in CLIPS or not CLIPS["Idle"].get("loop"): out.append("there is no looping clip called Idle")
    by_name = {b["name"]: b for b in BONES}
    for b in BONES:
        if max(b["tint"]) > 1: out.append(f"{b['name']}: tint goes from 0 to 1, not to 255")
        seen, p = {b["name"]}, b["parent"]
        while p != "root":
            if p not in by_name: out.append(f"{b['name']}: its parent {p} is no bone"); break
            if p in seen: out.append(f"{b['name']}: its parents go round in a circle"); break
            seen.add(p); p = by_name[p]["parent"]
        else:
            own = b["joint"]; on_parent = (own[0] + b["offset"][0], own[1] + b["offset"][1])
            for who, image, at in ((b["name"], b["image"], own), *(((b["parent"], by_name[b["parent"]]["image"], on_parent),) if b["parent"] != "root" else ())):
                x, y = map(round, at)
                a = images[image][max(y - 2, 0):y + 3, max(x - 2, 0):x + 3, 3]
                if not b["hidden"] and (not a.size or a.max() < .5): out.append(f"{b['name']}: nothing of {who} is painted at the joint {at}, so a gap opens there when it turns")
    for name, clip in CLIPS.items():
        if set(clip) != {"length", "loop", "tracks"} or clip["length"] <= 0: out.append(f"{name}: a clip has a length above 0, loop and tracks"); continue
        for bone, track in clip["tracks"].items():
            if bone not in by_name: out.append(f"{name}: {bone} is no bone"); continue
            for channel, keys in track.items():
                times = [t for t, _ in keys]; where = f"{name}: {bone}.{channel}"
                if not keys: out.append(f"{where} has no keys"); continue
                if channel not in ("r", "x", "y", "s", "sy", "a"): out.append(f"{where} is no channel")
                if times != sorted(set(times)) or times[0] != 0 or abs(times[-1] - clip["length"]) > 1e-3: out.append(f"{where}: keys must rise from 0 to the clip's length, {clip['length']}")
                if clip["loop"] and abs(keys[0][1] - keys[-1][1]) > .011: out.append(f"{where}: the loop jumps from {keys[-1][1]} to {keys[0][1]}")
    return out


def fingerprint():
    """Changes with character.py, rig.py and the parts: the module carries it, so a test can tell when it is out of date."""
    h = hashlib.sha256()
    for f in ["character.py", "rig.py", *sorted(glob.glob("parts/*.*"), key=os.path.basename)]: h.update(open(f, "rb").read().replace(b"\r\n", b"\n"))
    return h.hexdigest()[:16]


def luau(v):
    if isinstance(v, bool): return "true" if v else "false"
    if isinstance(v, str): return f'"{v}"'
    if isinstance(v, dict): return "{ " + ", ".join(f"{k} = {luau(x)}" for k, x in v.items()) + " }"
    if isinstance(v, (list, tuple)): return "{ " + ", ".join(luau(x) for x in v) + " }"
    return f"{float(v):g}"


def pack(name, picture, module):
    images = load(); bad = problems(images)
    if bad: sys.exit("Fix this first:\n  " + "\n  ".join(bad))
    box = boxes(images); scale = 1.
    while True:
        size = {n: (max(round((b[2] - b[0]) * scale), 1), max(round((b[3] - b[1]) * scale), 1)) for n, b in box.items()}; at = places(size)
        if at: break
        scale -= .01
    bottom = max(y + size[n][1] for n, (x, y) in at.items()); page = np.zeros((next(h for h in (256, 512, 1024) if h >= bottom), PAGE, 4), np.float32)
    for n, (x, y) in at.items():
        b, (w, h) = box[n], size[n]; page[y:y + h, x:x + w] = cv2.resize(images[n][b[1]:b[3], b[0]:b[2]], (w, h), interpolation=cv2.INTER_AREA)
    idle = reach(box, [CLIPS["Idle"]]); wide = idle[2] - idle[0]
    if not idle[0] + wide / 4 < CENTER < idle[2] - wide / 4: sys.exit(f"CENTER is {CENTER}, but in Idle the character reaches from {idle[0]} to {idle[2]}: set it to the middle of the feet or the body")
    Image.fromarray(straight(page)).save(picture, optimize=True)
    half = max(CENTER - idle[0], idle[2] - CENTER); area = [CENTER - half, idle[1], CENTER + half, idle[3]]   # what fills the frame
    whole = reach(box, CLIPS.values()); over = [max(0, round(100 * d / (area[3] - area[1]))) for d in (area[0] - whole[0], area[1] - whole[1], whole[2] - area[2], whole[3] - area[3])]
    lines = ["--!strict", f"-- {name}: skeleton and clips for Rig2D. Written by pack.py from character.py, so change that file and not this one.", f"-- Made from {fingerprint()}, picture {hashlib.sha256(open(picture, 'rb').read()).hexdigest()[:16]}.",
             'const Types = require("./Types")', "", "const data: Types.Data = {", f"\tview = {luau(area)},", "\tbones = {"]
    for b in BONES:
        lines.append("\t\t" + luau(dict(name=b["name"], parent=b["parent"], joint=b["joint"], image=dict(offset=at[b["image"]], size=size[b["image"]]), box=box[b["image"]], tint=b["tint"], offset=b["offset"], angle=b["angle"], hidden=b["hidden"])) + ",")
    lines += ["\t},", "\tclips = {"]
    for n, c in CLIPS.items():
        lines += [f"\t\t{n} = {{", f"\t\t\tlength = {c['length']:g},", f"\t\t\tloop = {luau(c['loop'])},", "\t\t\ttracks = {", *[f"\t\t\t\t{b} = {luau(t)}," for b, t in c["tracks"].items()], "\t\t\t},", "\t\t},"]
    lines += ["\t},", "}", "", "return data", ""]
    open(module, "w", encoding="utf8", newline="\n").write("\n".join(lines))
    tall = area[3] - area[1]
    print(f"{name}: {len(at)} pictures, {len(BONES)} bones, clips {', '.join(CLIPS)}; the picture holds the art at {scale:.0%}, so it is sharp up to {round(tall * scale)} screen pixels tall ({round(tall * scale / 3)} points on a phone with 3 pixels a point)")
    print(f"Idle fills a frame {(area[2] - area[0]) / tall:.2f} times as wide as it is tall; other clips reach out of it by {over[0]} % of its height at the left, {over[1]} % at the top, {over[2]} % at the right, {over[3]} % at the bottom")
    return images, whole


def draw(images, area, clip, t, scale):
    """One pose as the game shows it."""
    w, h = round((area[2] - area[0]) * scale), round((area[3] - area[1]) * scale); out = np.zeros((h, w, 4), np.float32); p = pose(BONES, CLIPS[clip], t)
    for b in BONES:
        x, y, r, s, sy, shown = p[b["name"]]
        if shown <= 0: continue
        c, q = np.cos(np.radians(r)), np.sin(np.radians(r)); M = np.array([[c * s, -q * s * sy], [q * s, c * s * sy]]) * scale
        move = (np.array((x - area[0], y - area[1])) * scale) - M @ np.array(b["joint"], float)
        part = cv2.warpAffine(images[b["image"]], np.c_[M, move].astype(np.float32), (w, h), flags=cv2.INTER_LINEAR) * np.array((*b["tint"], 1), np.float32)
        out = part + out * (1 - part[..., 3:])
    return out


def look(images, area, path, clips=CLIPS, columns=6, tall=230):
    """A sheet with each of the clips in a row, evenly spread over its length."""
    scale = 2 * tall / (area[3] - area[1]); rows = []       # drawn at twice the size and halved: smooth edges
    for name in clips:
        clip = CLIPS[name]; cells = [draw(images, area, name, clip["length"] * i / (columns if clip["loop"] else columns - 1), scale) for i in range(columns)]; row = np.vstack([np.hstack(cells[i:i + 6]) for i in range(0, columns, 6)]); row = cv2.resize(row, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA)
        row = row[..., :3] + (1 - row[..., 3:]) * np.array((.81, .90, .95), np.float32); row = np.ascontiguousarray((np.clip(row, 0, 1) * 255).astype(np.uint8))
        cv2.putText(row, name, (8, 24), cv2.FONT_HERSHEY_SIMPLEX, .7, (60, 40, 60), 2, cv2.LINE_AA); rows.append(row)
    Image.fromarray(np.vstack(rows)).save(path, quality=90); print(path)


if __name__ == "__main__":
    name = sys.argv[1]; os.makedirs("out", exist_ok=True)
    if len(sys.argv) > 2:
        if sys.argv[2] not in CLIPS: sys.exit(f"character.py has no clip {sys.argv[2]}, only {', '.join(CLIPS)}")
        images = load(); look(images, reach(boxes(images), CLIPS.values()), f"out/{sys.argv[2]}.jpg", [sys.argv[2]], 18, 330); sys.exit()
    look(*pack(name, f"out/{name}.png", glob.glob("place/src/Rig2D/Types.luau")[0].replace("Types.luau", f"{name}.luau")), "out/look.jpg")
