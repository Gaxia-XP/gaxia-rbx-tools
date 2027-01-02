"""The character: which parts it has, how they hang together, and its clips. This is the file to change, with the pictures in parts/.

Every part is one picture, parts/<image>.svg or .png, transparent, all on the same canvas and drawn where it sits at rest,
facing right. Lengths are canvas pixels, angles are degrees, + turns clockwise."""
from rig import action, gait, wave

CANVAS = (1300, 900)
CENTER = 480                                              # the x it stands on: it stays in the middle of its frame, also when it turns round
FAR = (.66, .55, .70)                                     # tint of the limbs on the far side: darker and bluer, so they step back


def bone(name, parent, joint, image=None, tint=(1, 1, 1), offset=(0, 0), angle=0, hidden=False):
    """joint: the point it turns around, drawn on the canvas. parent: another bone, or "root".
    offset, angle: moves a second copy of a picture (the far wing). hidden: shown only while a clip's `a` track is above 0."""
    return dict(name=name, parent=parent, joint=joint, image=image or name, tint=tint, offset=offset, angle=angle, hidden=hidden)


# Drawing order: back to front. A parent may come after its child.
BONES = [
    bone("wingIF", "torso", (497, 512), "wingI", FAR, (78, -22), 24),
    bone("wingOF", "wingIF", (418, 222), "wingO", FAR, angle=6),
    bone("tail3", "tail2", (108, 562)),
    bone("tail2", "tail1", (228, 652)),
    bone("tail1", "torso", (372, 615)),
    bone("pawF", "armF", (580, 712), "paw", FAR),
    bone("armF", "root", (586, 610), "arm", FAR, (66, -16)),
    bone("shinF", "thighF", (384, 712), "shin", FAR),
    bone("thighF", "root", (386, 616), "thigh", FAR, (74, -16)),
    bone("torso", "root", (480, 640)),
    bone("neck", "torso", (590, 575)),
    bone("paw", "arm", (580, 712)),
    bone("arm", "root", (586, 610)),
    bone("shin", "thigh", (384, 712)),
    bone("thigh", "root", (386, 616)),
    bone("wingI", "torso", (497, 512)),
    bone("wingO", "wingI", (418, 222)),
    bone("flame", "head", (884, 322), hidden=True),
    bone("jaw", "head", (700, 318)),
    bone("head", "neck", (676, 318)),
    bone("lid", "head", (790, 226), hidden=True),
]

# A clip: seconds, loops or plays once, and per bone the channels that move: r = turn, x and y = move, s = scale,
# sy = extra height, a = shown (0 or 1). Each channel is a list of (second, value). The motion runs smoothly through the keys
# and comes to rest where a value turns round or is held.
IDLE = 2.0
idle = {
    "torso": dict(y=wave(4, 5, .25, 5, IDLE), sy=wave(4, .012, .25, 1.0, IDLE)),
    "neck": dict(r=wave(8, 2.6, .10, 0, IDLE)), "head": dict(r=wave(8, 3.0, .28, 0, IDLE)), "jaw": dict(r=wave(4, 1.5, .25, 1.5, IDLE)),
    "tail1": dict(r=wave(8, 4, 0, 0, IDLE)), "tail2": dict(r=wave(8, 7, .14, 0, IDLE)), "tail3": dict(r=wave(8, 11, .28, 0, IDLE)),
    "wingI": dict(r=wave(8, 5, .05, 0, IDLE)), "wingO": dict(r=wave(8, 7, .20, 0, IDLE)),
    "wingIF": dict(r=wave(8, 5, .10, 0, IDLE)), "wingOF": dict(r=wave(8, 7, .25, 0, IDLE)),
    "lid": dict(a=[(0, 0), (1.40, 0), (1.41, 1), (1.52, 1), (1.53, 0), (IDLE, 0)]),
}

WALK = .9
walk = {
    "torso": dict(y=wave(16, 7, 0, 4, WALK, 2), r=wave(8, 1.6, .1, 0, WALK)),
    "neck": dict(r=wave(16, 4, .15, 2, WALK, 2)), "head": dict(r=wave(16, 4, .4, -2, WALK, 2)), "jaw": dict(r=wave(8, 2, 0, 3, WALK)),
    "tail1": dict(r=wave(8, 6, 0, 0, WALK)), "tail2": dict(r=wave(8, 9, .15, 0, WALK)), "tail3": dict(r=wave(8, 13, .3, 0, WALK)),
    "wingI": dict(r=wave(8, 6, 0, -6, WALK)), "wingO": dict(r=wave(8, 8, .15, -4, WALK)),
    "wingIF": dict(r=wave(8, 6, .05, -6, WALK)), "wingOF": dict(r=wave(8, 8, .2, -4, WALK)),
}
hind, fore = dict(hip=(386, 616), knee=(384, 712), ankle=(398, 822)), dict(hip=(586, 610), knee=(580, 712), ankle=(602, 822))
for upper, lower, lands, leg in (("thigh", "shin", 0, hind), ("arm", "paw", .25, fore), ("thighF", "shinF", .5, hind), ("armF", "pawF", .75, fore)):
    walk[upper], walk[lower], _ = gait(WALK, lands, **leg, stride=72, lift=26)

# Wind up (.40), strike (.58), hold, settle: the joints further out arrive a little later.
ATTACK = 1.6
do = lambda *keys: action(ATTACK, *keys)
attack = {
    "torso": dict(x=do((.40, -26), (.58, 22), (1.10, 18)), y=do((.40, 10), (.58, 2), (1.10, 4)), r=do((.40, -7), (.58, 4), (1.10, 3))),
    "neck": dict(r=do((.40, -24), (.58, 14), (1.10, 11))),
    "head": dict(r=do((.40, -16), (.58, 4), (.70, 0), (.84, 4), (.98, 0), (1.10, 3))),
    "jaw": dict(r=do((.40, 5), (.56, 27), (1.08, 25), (1.25, 0))),
    "wingI": dict(r=do((.40, 26), (.60, -20), (1.10, -12))), "wingO": dict(r=do((.42, 5), (.64, -26), (1.10, -14))),
    "wingIF": dict(r=do((.40, 22), (.60, -16), (1.10, -10))), "wingOF": dict(r=do((.42, 5), (.64, -22), (1.10, -12))),
    "tail1": dict(r=do((.40, 12), (.62, -12), (1.10, -6))), "tail2": dict(r=do((.44, 16), (.70, -18), (1.14, -8))), "tail3": dict(r=do((.48, 20), (.78, -24), (1.18, -10))),
    "thigh": dict(r=do((.40, 8), (.58, -6), (1.10, -5))), "shin": dict(r=do((.40, -8), (.58, 6), (1.10, 5))),
    "arm": dict(r=do((.40, 10), (.58, -8), (1.10, -7))), "paw": dict(r=do((.40, -10), (.58, 8), (1.10, 7))),
    "lid": dict(a=[(0, 0), (.20, 0), (.21, 1), (.40, 1), (.41, 0), (ATTACK, 0)]),
    "flame": dict(a=[(0, 0), (.52, 0), (.53, 1), (1.15, 1), (1.16, 0), (ATTACK, 0)], r=do((.64, -2), (.76, 3), (.88, -3), (1.0, 3)),
                  s=[(0, .05), (.52, .05), (.64, 1.0), (.72, .90), (.80, 1.04), (.88, .92), (.96, 1.05), (1.04, .9), (1.16, .05), (ATTACK, .05)]),
}

CLIPS = {                                                 # Idle must be there: a new character starts with it
    "Idle": dict(length=IDLE, loop=True, tracks=idle),
    "Walk": dict(length=WALK, loop=True, tracks=walk),
    "Attack": dict(length=ATTACK, loop=False, tracks=attack),
}
