"""The fox: a character on two legs whose parts are generated pictures (cuts.py cuts them). Copied by `make.py new <folder> <Name> generated`.

Same rules as the dragon's character.py: every part is a picture on the same canvas, facing right, lengths in canvas pixels, + turns clockwise.
The joints are the ones that `make.py cut` prints; the others are the middle of a limb's round end."""
import math
import numpy as np
from rig import action, gait, wave

CANVAS = (1402, 1051)                                     # the generated pictures are 2336x1752: 0.6 of that keeps the parts sharp on one page
CENTER = 700
FAR = (.76, .70, .78)


def bone(name, parent, joint, image=None, tint=(1, 1, 1), offset=(0, 0), angle=0, hidden=False):
    return dict(name=name, parent=parent, joint=joint, image=image or name, tint=tint, offset=offset, angle=angle, hidden=hidden)


KNEE, HIP, ANKLE = (765, 802), (747, 690), (759, 886)
# Drawing order: back to front. The outer piece of a cut limb comes before the piece it hangs on: its round end lies behind. Both legs hang on root, so the feet stay down while the body breathes; both use the one leg that was drawn.
BONES = [
    bone("tail4", "tail3", (394, 758)),
    bone("tail3", "tail2", (459, 784)),
    bone("tail2", "tail1", (553, 757)),
    bone("tail1", "torso", (591, 717)),
    bone("sword", "armS", (822, 647)),
    bone("armS", "torso", (763, 519)),
    bone("footF", "shinF", ANKLE, "foot", FAR),
    bone("shinF", "thighF", KNEE, "shin", FAR),
    bone("thighF", "root", HIP, "thigh", FAR),
    bone("foot", "shin", ANKLE),
    bone("shin", "thigh", KNEE),
    bone("thigh", "root", HIP, offset=(-109, 16)),
    bone("torso", "root", (696, 708)),
    bone("fist", "arm", (562, 639)),
    bone("head", "torso", (696, 435)),
    bone("shout", "torso", (696, 435), hidden=True),      # another face: it takes the head's place while the head's `a` is 0
    bone("lid", "head", (741, 334), hidden=True),
    bone("arm", "torso", (606, 516)),
]

IDLE = 2.0
idle = {
    "torso": dict(y=wave(4, 4, .25, 4, IDLE), sy=wave(4, .010, .25, 1.0, IDLE)),
    "head": dict(r=wave(8, 2.2, .22, 0, IDLE)),
    "arm": dict(r=wave(8, 3, .1, 1, IDLE)), "fist": dict(r=wave(8, 4, .2, -3, IDLE)),
    "armS": dict(r=wave(8, 2.5, .15, 0, IDLE)), "sword": dict(r=wave(8, 3, .25, -2, IDLE)),
    **{f"tail{i + 1}": dict(r=wave(8, d, .09 * i, 0, IDLE)) for i, d in enumerate((6, 4, 5, 6))},
    "lid": dict(a=[(0, 0), (1.40, 0), (1.41, 1), (1.52, 1), (1.53, 0), (IDLE, 0)]),
}

WALK = .72
walk = {
    "torso": dict(y=wave(16, 7, .1, 6, WALK, 2), r=wave(8, 1.6, .1, 3, WALK)),
    "head": dict(r=wave(16, 2.5, .3, -2, WALK, 2)),
    "arm": dict(r=wave(8, 24, .75, 0, WALK)), "fist": dict(r=wave(8, 12, .85, -14, WALK)),
    "armS": dict(r=wave(8, 12, .25, 0, WALK)), "sword": dict(r=wave(8, 7, .35, -8, WALK)),
    **{f"tail{i + 1}": dict(r=wave(8, d, .11 * i, m, WALK)) for i, (d, m) in enumerate(((8, 4), (5, 1), (6, 0), (7, 0)))},
}
leg = dict(hip=HIP, knee=KNEE, ankle=ANKLE)
for f, lands in (("", 0), ("F", .5)):
    walk["thigh" + f], walk["shin" + f], walk["foot" + f] = gait(WALK, lands, **leg, stride=136, lift=36)
    walk["thigh" + f]["x"] = [(0, -45 if f else 45), (WALK, -45 if f else 45)]     # in the picture the legs stand apart; walking, both hips go under the body, so both steps are equally long
    tilt = lambda u: np.interp(u % 1, (0, .1, .58, .74, .92, 1), (-9, 0, 0, 20, -4, -9))                # lands on the heel, leaves by the toes
    walk["foot" + f]["r"] = [(s, round(v + float(tilt(s / WALK - lands)), 2)) for s, v in walk["foot" + f]["r"]]

ATTACK = 1.1


def plant(leg, length, *keys):
    """Tracks (upper leg, lower leg, foot) of a one-shot whose hip follows the body while its foot goes where it is told.
    leg: its hip, knee and ankle. length: of the clip. keys: (time, hip x, hip y, foot x, foot y), canvas pixels away from rest."""
    (hx, hy), (kx, ky), (ax, ay) = leg["hip"], leg["knee"], leg["ankle"]; upper, lower = math.dist((hx, hy), (kx, ky)), math.dist((kx, ky), (ax, ay))
    a0, b0 = math.atan2(hx - kx, ky - hy), math.atan2(kx - ax, ay - ky); out = dict(x=[(0, 0)], y=[(0, 0)], r=[(0, 0)]), dict(r=[(0, 0)]), dict(r=[(0, 0)])
    for t, x, y, fx, fy in keys:
        dx, dy = ax + fx - hx - x, ay + fy - hy - y; far = min(math.hypot(dx, dy), upper + lower - .01); aim = math.atan2(-dx, dy)
        bend = lambda side, other: math.acos(max(-1, min(1, (side * side + far * far - other * other) / (2 * side * far))))
        a, b = aim - bend(upper, lower) - a0, aim + bend(lower, upper) - b0
        for keys_, v in ((out[0]["x"], x), (out[0]["y"], y), (out[0]["r"], math.degrees(a)), (out[1]["r"], math.degrees(b - a)), (out[2]["r"], math.degrees(-b))): keys_.append((t, round(v, 2)))
    for track in out:
        for k in track.values(): k.append((length, 0))
    return out


# The sword hand stays in front of the face and the body: behind them the weapon can't be seen on a phone.
do = lambda *keys: action(ATTACK, *keys)
attack = {
    "torso": dict(x=do((.36, -16), (.48, 26), (.80, 22)), y=do((.36, 6), (.48, 8), (.80, 6)), r=do((.36, -7), (.48, 11), (.80, 8))),
    "head": dict(r=do((.36, 2), (.48, -6), (.80, -4)), a=[(0, 1), (.38, 1), (.39, 0), (.84, 0), (.85, 1), (ATTACK, 1)]),
    "shout": dict(r=do((.36, 2), (.48, -6), (.80, -4)), a=[(0, 0), (.38, 0), (.39, 1), (.84, 1), (.85, 0), (ATTACK, 0)]),
    "armS": dict(r=do((.18, -28), (.36, -74), (.42, -62), (.50, -26), (.80, -20))), "sword": dict(r=do((.18, -52), (.36, -46), (.42, -20), (.52, 40), (.80, 36))),
    "arm": dict(r=do((.36, -26), (.50, 34), (.80, 26))), "fist": dict(r=do((.36, -34), (.52, -8), (.80, -10))),
    **{f"tail{i + 1}": dict(r=do((.36 + .03 * i, up), (.54 + .05 * i, -down), (.84 + .02 * i, -rest))) for i, (up, down, rest) in enumerate(((12, 14, 8), (6, 6, 4), (7, 7, 4), (8, 8, 4)))},
}
attack["thigh"], attack["shin"], attack["foot"] = plant(leg, ATTACK, (.36, -14, 10, 0, 0), (.48, 24, 14, 0, 0), (.80, 20, 11, 0, 0))
attack["thighF"], attack["shinF"], attack["footF"] = plant(leg, ATTACK, (.30, -14, 10, 0, 0), (.38, 0, 11, 22, -24), (.48, 24, 14, 38, 0), (.80, 20, 11, 38, 0), (.96, 8, 5, 16, -16))

CLIPS = {
    "Idle": dict(length=IDLE, loop=True, tracks=idle),
    "Walk": dict(length=WALK, loop=True, tracks=walk),
    "Attack": dict(length=ATTACK, loop=False, tracks=attack),
}
