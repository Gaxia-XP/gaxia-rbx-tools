"""Cuts generated pictures (layers/) into the parts of a character. cuts.py says what to cut; `python make.py cut` runs it.

A layer is the whole character's picture with everything but one limb taken away by the image tool, on flat green (or blue).
All points are canvas pixels, the same as in character.py; `python make.py rulers` draws the layers with a scale to read them from."""
import functools, os, sys
import cv2, numpy as np
from PIL import Image
from character import BONES, CANVAS

LAYERS, SHIFT = {}, {}


def find(name):
    for end in (".png", ".jpg"):
        if os.path.exists(f"layers/{name}{end}"): return f"layers/{name}{end}"
    sys.exit(f"layers/{name}.png or .jpg is missing (cuts.py names it)")


@functools.cache
def read(name):
    p = cv2.imread(find(name))
    if p is None: sys.exit(f"{find(name)} can't be read as a picture")
    if abs(p.shape[1] / p.shape[0] - CANVAS[0] / CANVAS[1]) > .01: sys.exit(f"{find(name)} is {p.shape[1]}x{p.shape[0]}: another shape than CANVAS {CANVAS[0]}x{CANVAS[1]} in character.py")
    p = p.astype(np.float32)
    if (solid(p) > .7).mean() < 1e-4: sys.exit(f"{find(name)} is empty: nothing on it but the background")
    return p


def background(p):
    """Channel of the flat background (blue 0, green 1) and its colour."""
    flat = np.median(p[:max(len(p) // 40, 4)].reshape(-1, 3), 0); channel = int(flat[:2].argmax())
    if flat[channel] - np.delete(flat, channel).max() < 90: sys.exit("the background must be one flat pure green or blue")
    return channel, flat


def solid(p):
    """Alpha: 0 on the background, 1 on the art. A patch of the character that only resembles the background (a blue eye on blue) stays solid."""
    channel, flat = background(p); rest = np.delete(p, channel, 2).max(2); a = 1 - np.clip((p[..., channel] - rest) / (flat[channel] - np.delete(flat, channel).max()), 0, 1)
    n, label = cv2.connectedComponents((a < .94).astype(np.uint8)); open_ = np.zeros(n, bool); open_[np.unique(label[a < .06])] = True
    return np.where(open_[label], a, 1).astype(np.float32)


def outline():
    """Colour and width of the drawn outline, measured round the whole character."""
    p = read("full"); deep = cv2.distanceTransform((solid(p) > .7).astype(np.uint8), cv2.DIST_L2, 5); k = p.shape[1] / 2336
    ink = np.median(p[(deep > 4 * k) & (deep < 7 * k)], 0); near = np.abs(p - ink).max(2) < 45
    width = next((d for d in range(3, 40) if near[(deep > d - .5) & (deep <= d + .5)].mean() < .6), 3)
    if width < 5 * k or ink.max() > 130: print(f"  LOOK: no clear dark outline round layers/full (colour {ink[::-1].round()}, {width} px wide). The round ends get this colour")
    return ink[::-1] / 255, float(width)


def layer(name, base="full"):
    """The layer as RGBA 0-1, colour multiplied by alpha, without what the background mixed into its edges."""
    if name in LAYERS: return LAYERS[name]
    p = read(name); channel, flat = background(p)
    if name != base: SHIFT[name] = tuple(np.add(register(name, base, p), SHIFT.get(base, (0, 0)))); p = np.roll(p, (-SHIFT[name][1], -SHIFT[name][0]), (0, 1))
    raw = solid(p); a = np.clip((raw - .06) / .88, 0, 1); k = p.shape[1] / 2336
    c = np.clip((p - (1 - a[..., None]) * flat) / np.maximum(a[..., None], .02), 0, 255); rest = np.delete(c, channel, 2).max(2)
    size = int(6 * k) * 2 + 1; band = cv2.dilate((a < .5).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))) > 0      # the outline next to the background keeps a tint of it
    c[band, channel] = np.minimum(c[band, channel], np.maximum(rest[band] * INK[2 - channel] / max(np.delete(INK, 2 - channel).max(), .01), np.delete(c, channel, 2).min(2)[band]))
    a = np.clip((a - .22) / .7, 0, 1)[..., None]; c = np.where(a < .97, np.minimum(c, INK[::-1] * 255), c)                                         # every edge is outline: no light rim
    LAYERS[name] = np.concatenate([c[..., ::-1] / 255 * a, a], 2).astype(np.float32); return LAYERS[name]


def register(name, base, p):
    """The image tool must not have moved what it kept: finds the shift at which the most of this layer is the same as in `base`.
    Returns it when it is a pixel or so, which `layer` takes back."""
    b = read(base)
    if b.shape != p.shape: sys.exit(f"{find(name)} and {find(base)} have different sizes: ask the tool for the same size")
    art = solid(p); x = y = 0; k = p.shape[1] / 2336
    for step, reach in ((8, 15), (2, 5), (1, 2)):                                     # up to 120 px away, coarse to fine
        small = lambda q: cv2.resize(q, None, fx=1 / step, fy=1 / step, interpolation=cv2.INTER_AREA); P, B, m = small(p), small(b), small(art) > .7; h, w = m.shape; ys, xs = np.nonzero(m); few = max(len(ys) // 20000, 1); ys, xs = ys[::few], xs[::few]; art_ = P[ys, xs]; tries = []
        for v in range(round(y / step) - reach, round(y / step) + reach + 1):
            for u in range(round(x / step) - reach, round(x / step) + reach + 1):
                off = np.abs(art_ - B[np.clip(ys - v, 0, h - 1), np.clip(xs - u, 0, w - 1)]).max(1); tries.append((np.minimum(off, 60).mean() + 1e-3 * np.hypot(u, v), u * step, v * step, (off < 40).mean()))
        _, x, y, share = min(tries)
    bad = share < .15 or np.hypot(x, y) > 1.5 * max(k, 1)
    print(f"  {'LOOK: ' if bad else ''}{name}: {share:.0%} of it is unchanged art of {base}, moved by {x}, {y} px{'. Drawn anew or moved: ask the image tool again' if bad else ''}"); return (0, 0) if bad else (x, y)


def ramp(v, a, b): return np.clip((v - a) / (b - a), 0, 1)


def joint(art, point, toward, top=False):
    """The joint near `point`; `toward` points out along the limb. On the line across the limb it is the middle of the largest circle that fits
    inside the art. The circle touches the outline once on each side, and the cut runs from the middle to those two points. So it meets both
    outlines at a right angle, also where the limb widens or bends, and the outline stays whole when the joint turns.
    -> x, y and radius in layer pixels, and how far every pixel lies past the cut."""
    H, W = art.shape[:2]; k = W / CANVAS[0]; x, y = point[0] * k, point[1] * k; dx, dy = np.array(toward, float) / max(np.hypot(*toward), 1e-9); inside = (art[..., 3] > .5).astype(np.uint8)
    if not inside[int(np.clip(y, 0, H - 1)), int(np.clip(x, 0, W - 1))]: sys.exit(f"cuts.py: the joint {point} lies beside the art. Read it again from out/rulers-*.jpg")
    if not np.hypot(*toward) > 0: sys.exit(f"cuts.py: joint {point} needs a direction outwards along the limb, such as (0, 1) for down")
    t = np.arange(-W // 4, W // 4, .5, np.float32); line = lambda v: cv2.remap(v, (x - t * dy).astype(np.float32)[None], (y + t * dx).astype(np.float32)[None], cv2.INTER_LINEAR)[0]
    deep = cv2.distanceTransform(inside, cv2.DIST_L2, cv2.DIST_MASK_PRECISE); across = line(deep); lo = hi = len(t) // 2
    while lo > 0 and across[lo - 1] > 0: lo -= 1
    while hi < len(t) - 1 and across[hi + 1] > 0: hi += 1
    best = lo + int(across[lo:hi + 1].argmax()); X, Y, R = float(x - t[best] * dy), float(y + t[best] * dx), float(across[best])
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); side = (xx - X) * -dy + (yy - Y) * dx; past = np.zeros((H, W), np.float32)
    ys, xs = np.nonzero(inside - cv2.erode(inside, np.ones((3, 3), np.uint8))); px, py = xs - X, ys - Y; far = np.hypot(px, py); lean = (px * -dy + py * dx) / far
    for way in (1, -1):
        near = np.where(lean * way > .5, far, 1e9).argmin(); nx, ny = -py[near] * way / far[near], px[near] * way / far[near]
        if nx * dx + ny * dy < 0: nx, ny = -nx, -ny
        past = np.where(side * way >= 0, (xx - X) * nx + (yy - Y) * ny, past)
        if far[near] > R + 2.5 * W / 2336: print(f"  LOOK: joint {point}: the circle misses one edge of the limb by {(far[near] - R) / k:.1f} px, so the outline gets a step there when it turns. Move the point along the limb, off the bump, tuft or fold")
    # The cut ends at the limb's two edges. Farther away the art belongs to the side it hangs on, also where the limb curls back past the line.
    h = np.hypot(xx - X, yy - Y); _, label = cv2.connectedComponents((inside & ~((np.abs(past) < 2) & (h < R * 1.25 + 4))).astype(np.uint8), connectivity=4); at = lambda s: label[int(np.clip(Y + s * dy, 0, H - 1)), int(np.clip(X + s * dx, 0, W - 1))]; out, back = at(6), at(-6)
    left = [((label == i) & (h > R * 1.3)).sum() for i in (out, back)]
    if not top and (out == back or min(left) < .3 * R * R): print(f"  LOOK: joint {point}: the cut leaves almost nothing on one side. Is the limb bent there? Then `toward` is halfway between the directions of its two pieces")
    if out and back and out != back:
        grow = lambda i: cv2.dilate((label == i).astype(np.uint8), np.ones((9, 9))) > 0; far = h > R * 1.25 + 4; past = np.where(far & grow(out), np.abs(past) + 20, np.where(far & grow(back), -np.abs(past) - 20, past))
    return X, Y, R, past


def front(art, j):
    """The part that is drawn in front ends on the cut, with a soft edge."""
    soft = 9 * art.shape[1] / 2336; return art * ramp(j[3], soft, -soft)[..., None]


def behind(art, j):
    """The part that lies behind starts with a round, outlined end about the joint: it turns without a gap or a corner."""
    X, Y, R, past = j; yy, xx = np.mgrid[0:art.shape[0], 0:art.shape[1]].astype(np.float32); h = np.hypot(xx - X, yy - Y)
    ball, line = np.clip(R - h + .5, 0, 1)[..., None], np.clip(h - (R - PEN) + .5, 0, 1)[..., None]
    end = np.concatenate([(art[..., :3] * (1 - line) + INK * line) * (art[..., 3:] > .5), art[..., 3:]], 2) * ball
    top = art * np.clip(past + 8 * (h < R), 0, 1)[..., None]; return top + end * (1 - top[..., 3:])


def save(name, art, pieces=False):
    """parts/<name>.png on the canvas. Only the biggest piece, unless pieces=True: a cut leaves crumbs."""
    p = cv2.resize(art.astype(np.float32), CANVAS, interpolation=cv2.INTER_AREA); _, label, stats, _ = cv2.connectedComponentsWithStats((p[..., 3] > .1).astype(np.uint8)); order = 1 + np.argsort(-stats[1:, 4])
    if not len(order): sys.exit(f"cuts.py: nothing is left of the part {name}: its joints cut everything away")
    if not pieces:
        for i in order[1:]:
            if stats[i, 4] > 200: print(f"  LOOK: {name}: a loose piece of {stats[i, 4]} px at ({stats[i, 0]}, {stats[i, 1]}) was dropped")
        p = p * cv2.dilate((label == order[0]).astype(np.uint8), np.ones((3, 3)))[..., None]
    a = p[..., 3:]; os.makedirs("parts", exist_ok=True)
    Image.fromarray((np.concatenate([np.where(a > 0, p[..., :3] / np.maximum(a, 1e-4), 0), a], 2).clip(0, 1) * 255 + .5).astype(np.uint8)).save(f"parts/{name}.png", optimize=True)


def show(name, j, art): k = art.shape[1] / CANVAS[0]; print(f"{name}: joint ({j[0] / k:.0f}, {j[1] / k:.0f}), {2 * j[2] / k:.0f} px wide there")


def whole(source, name=None, rim=False, base="full"):
    """A layer that stays in one piece: body, head, another face. rim: draws the outline again all round, for a layer that the tool left open
    somewhere (under the chin). base: the picture it was made from."""
    art = layer(source, base)
    if rim: line = np.clip(PEN + .5 - cv2.distanceTransform((art[..., 3] > .5).astype(np.uint8), cv2.DIST_L2, 5), 0, 1)[..., None]; art = np.concatenate([art[..., :3] * (1 - line) + INK * art[..., 3:] * line, art[..., 3:]], 2)
    save(name or source, art, pieces=True)


def limb(source, names, joints, root=None):
    """A layer with one whole limb, cut into `names` from the body outwards. joints: (point, toward) between them. root: (point, toward) where
    the first piece gets its round end, when the tool drew the limb longer than it is needed."""
    art = layer(source)
    if root: j = joint(art, *root, top=True); show(names[0], j, art); art = behind(art, j)
    if len(joints) != len(names) - 1: sys.exit(f"cuts.py: {len(names)} pieces of {source} need {len(names) - 1} joints")
    cuts = [joint(art, *j) for j in joints]
    for i, name in enumerate(names):
        piece = art if i == 0 else behind(art, cuts[i - 1])
        save(name, front(piece, cuts[i]) if i < len(cuts) else piece)
    for name, j in zip(names[1:], cuts): show(name, j, art)
    order = [b["image"] for b in BONES]
    for inner, outer in zip(names, names[1:]):
        if inner in order and outer in order and order.index(outer) > order.index(inner): print(f"  LOOK: character.py must list {outer} before {inner}: its round end has to lie behind, or it shows as a dark arc")


def difference(source, base, name):
    """Only what `source` changed in `base`: closed eyelids over the open eyes. Both eyes come along, also a small far one."""
    a, b = layer(source, base), layer(base); k = a.shape[1] / 2336; blur = lambda q: cv2.GaussianBlur(q[..., :3], (0, 0), 1.5 * k); wide = int(7 * k) * 2 + 1
    changed = cv2.dilate((np.abs(blur(a) - blur(b)).max(2) > .12).astype(np.uint8), np.ones((wide, wide))); _, label, stats, _ = cv2.connectedComponentsWithStats(changed)
    big = [i for i in range(1, len(stats)) if stats[i, 4] > 700 * k * k]
    if not big: sys.exit(f"{source} shows no change against {base}")
    if len(big) > 2: print(f"  LOOK: {name}: {len(big)} pieces changed, more than two eyes. Look at parts/{name}.png, and ask for {source} again if it also changed the head")
    print(f"{name}: {len(big)} piece(s), joint ({stats[big[0], 0] / a.shape[1] * CANVAS[0] + stats[big[0], 2] / a.shape[1] * CANVAS[0] / 2:.0f}, {(stats[big[0], 1] + stats[big[0], 3] / 2) / a.shape[0] * CANVAS[1]:.0f}) or any point of the head on it")
    save(name, a * cv2.GaussianBlur(np.isin(label, big).astype(np.float32), (0, 0), 2.5 * k)[..., None], pieces=True)


def rulers():
    """out/rulers-<layer>.jpg: every layer with a grid in canvas pixels."""
    names = [os.path.splitext(f)[0] for f in sorted(os.listdir("layers")) if f.endswith((".jpg", ".png"))]; os.makedirs("out", exist_ok=True)
    if not names: sys.exit("layers/ has no .jpg or .png: make the pictures first (prompts.md) and copy the good ones there")
    for name in names:
        p = cv2.resize(read(name), (CANVAS[0], CANVAS[1]), interpolation=cv2.INTER_AREA); art = solid(p) > .5; p[~art] = 235; ys, xs = np.nonzero(art); m = 40
        x0, y0, x1, y1 = max(xs.min() - m, 0), max(ys.min() - m, 0), min(xs.max() + m, CANVAS[0]), min(ys.max() + m, CANVAS[1]); z = min(1500 / (x1 - x0), 1100 / (y1 - y0), 3); q = cv2.resize(p[y0:y1, x0:x1], None, fx=z, fy=z, interpolation=cv2.INTER_CUBIC).clip(0, 255).astype(np.uint8).copy()
        step = 20 if z > 1.6 else 50
        for v in range(int(np.ceil(x0 / step)) * step, x1, step): u = int((v - x0) * z); cv2.line(q, (u, 0), (u, q.shape[0]), (190, 60, 200) if v % 100 == 0 else (190, 190, 190), 1); cv2.putText(q, str(v), (u + 2, 12), cv2.FONT_HERSHEY_SIMPLEX, .42, (0, 0, 0), 1, cv2.LINE_AA)
        for v in range(int(np.ceil(y0 / step)) * step, y1, step): u = int((v - y0) * z); cv2.line(q, (0, u), (q.shape[1], u), (190, 60, 200) if v % 100 == 0 else (190, 190, 190), 1); cv2.putText(q, str(v), (2, u - 2), cv2.FONT_HERSHEY_SIMPLEX, .42, (0, 0, 0), 1, cv2.LINE_AA)
        cv2.imwrite(f"out/rulers-{name}.jpg", q); print(f"out/rulers-{name}.jpg")


if __name__ == "__main__": rulers()
else: INK, PEN = outline(); print(f"outline: colour {tuple(int(v) for v in INK * 255)}, {PEN:.0f} px wide")
