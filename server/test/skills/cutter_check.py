"""Run by animation-2d.test.mjs inside a fresh `make.py new ... generated` copy: made-up layers with a known right answer."""
import contextlib, io, os, sys
import cv2, numpy as np
sys.path.insert(0, os.getcwd())
W, H, GREEN, INK = 1168, 876, (0, 255, 0), (18, 31, 57)


def picture(name, draw, back=GREEN):
    p = np.full((H, W, 3), back, np.uint8); draw(p); cv2.imwrite(f"layers/{name}.png", p); return p


def limb(p, points, half, colour=(60, 130, 240)):
    line = [np.int32([points])]
    for wide, c in ((half * 2, INK), (half * 2 - 14, colour)): cv2.polylines(p, line[0], False, c, wide, cv2.LINE_AA)


def says(call, *words):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        try: call()
        except SystemExit as e: print(e)
    assert all(w in out.getvalue() for w in words), f"wanted {words}, got: {out.getvalue()}"
    return out.getvalue()


U = [(300, 250), (800, 250), (800, 550), (300, 550)]
picture("full", lambda p: (limb(p, U, 40), cv2.circle(p, (1000, 300), 70, INK, -1), cv2.circle(p, (1000, 300), 60, (90, 200, 250), -1), cv2.circle(p, (1020, 280), 12, INK, -1)))
import cutter
from character import CANVAS
k = W / CANVAS[0]; part = lambda name: cv2.imread(f"parts/{name}.png", -1)[..., 3] > 127; point = lambda x, y: (x / k, y / k)

# a layer that moved is reported with its shift, one that stayed is not
head = lambda dx, dy: lambda p: (cv2.circle(p, (1000 + dx, 300 + dy), 70, INK, -1), cv2.circle(p, (1000 + dx, 300 + dy), 60, (90, 200, 250), -1), cv2.circle(p, (1020 + dx, 280 + dy), 12, INK, -1))
for i, (dx, dy) in enumerate(((0, 0), (1, 0), (3, 0), (-13, 6), (40, 20))):
    picture(f"head{i}", head(dx, dy)); said = says(lambda: cutter.layer(f"head{i}"), f"moved by {dx}, {dy} px"); assert ("LOOK" in said) == (i > 1), said

# a limb that curls back past the line of the cut keeps all of its art, and the joint lies in the middle of the limb
picture("tail", lambda p: limb(p, U, 40)); said = says(lambda: cutter.limb("tail", ["base", "tip"], [(point(500, 262), (1, 0))]), "tip: joint")
art = cv2.resize(cutter.layer("tail")[..., 3], CANVAS, interpolation=cv2.INTER_AREA) > .5; missing = art & ~cv2.dilate((part("base") | part("tip")).astype(np.uint8), np.ones((3, 3))).astype(bool)
assert missing.sum() < 60, f"{missing.sum()} px of the limb are in neither part"
assert part("tip")[int(550 / k), int(320 / k)] and not part("base")[int(550 / k), int(320 / k)], "the end of the limb belongs to the outer part"
x, y = map(int, said.split("joint (")[1].split(")")[0].split(", ")); assert abs(y - 250 / k) < 3 and abs(x - 500 / k) < 3, said

# an arm that is bent at the joint: right with the direction between its two pieces, a warning with the forearm's
for bend in (45, 90, 120):
    a = np.radians(bend); end = (int(500 + 260 * np.sin(a)), int(450 + 260 * np.cos(a))); name = f"arm{bend}"; picture(name, lambda p: limb(p, [(500, 150), (500, 450), end], 35))
    said = says(lambda: cutter.limb(name, ["upper", "lower"], [(point(500, 450), (np.sin(a / 2), np.cos(a / 2)))]), "lower: joint"); assert "LOOK: joint" not in said, (bend, said)
    whole = lambda n, x, y: part(n)[int(y / k), int(x / k)]; assert whole("upper", 500, 180) and not whole("lower", 500, 180) and whole("lower", *end) and not whole("upper", *end), bend
says(lambda: cutter.limb("arm120", ["upper", "lower"], [(point(500, 450), (np.sin(a), np.cos(a)))]), "LOOK: joint")

# blue eyes on a blue background stay solid; an empty layer and a joint without a direction say what is wrong
eye = picture("eye", lambda p: (cv2.circle(p, (600, 400), 150, INK, -1), cv2.circle(p, (600, 400), 60, (230, 120, 60), -1)), (255, 0, 0)).astype(np.float32); assert cutter.solid(eye)[400, 600] == 1 and cutter.solid(eye)[10, 10] == 0
picture("empty", lambda p: None); says(lambda: cutter.layer("empty"), "layers/empty.png is empty")
says(lambda: cutter.limb("tail", ["base", "tip"], [(point(500, 262), (0, 0))]), "needs a direction"); says(lambda: cutter.limb("tail", ["base", "tip"], [(point(500, 400), (1, 0))]), "lies beside the art")
print("ok")
