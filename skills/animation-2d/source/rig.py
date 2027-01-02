"""The skeleton solver (the same maths as kit/Rig2D/Solver.luau) and helpers that write clip keys. Edit character.py, not this."""
import math

GAIT_KEYS = 20                                             # keys in one step of a leg
REST = dict(r=0., x=0., y=0., s=1., sy=1., a=1.)          # what each channel means: turn, move x, move y, scale, extra height, shown


def wave(count, size, phase=0., middle=0., length=1., cycles=1):
    """Keys of a sine that loops: `count` steps, `size` either side of `middle`, `cycles` waves in `length` seconds.
    A later phase (0-1) starts later: give each next bone of a tail or neck about .15 more, and it whips."""
    return [(round(length * i / count, 4), round(middle + size * math.sin(2 * math.pi * (cycles * i / count - phase)), 3)) for i in range(count + 1)]


def gait(length, lands, hip, knee, ankle, stride, lift):
    """Tracks (upper leg, lower leg, foot) of one walking leg, solved from the path of its ankle: 60 % of the step it stands and
    slides back at one steady speed, then it swings forward. Move the ground at stride / (.6 * length) pixels a second and it holds.
    lands: the part of the step at which this foot lands (two legs: 0, .5; four: 0, .25, .5, .75). hip, knee, ankle: the joints as
    drawn, the leg almost straight. stride, lift: how far and how high the ankle travels. No foot of its own: give the middle of
    the sole as the ankle and ignore the third track."""
    (hx, hy), (kx, ky), (ax, ay) = hip, knee, ankle
    upper, lower = math.dist(hip, knee), math.dist(knee, ankle)
    drop = max(0., (ay - hy) - math.sqrt(max((upper + lower) ** 2 - (abs(ax - hx) + stride / 2) ** 2, 0)) + 1)   # a straight leg can't step out: the hip sinks this much
    rest_upper, rest_lower = math.atan2(hx - kx, ky - hy), math.atan2(kx - ax, ay - ky)
    turns = [[], [], []]
    for i in range(GAIT_KEYS + 1):
        t = (i / GAIT_KEYS - lands) % 1
        if t <= .6: x, y = stride * (.5 - t / .6), 0.
        else: u = (t - .6) / .4; x, y = -stride / 2 * math.cos(math.pi * u), -lift * math.sin(math.pi * u)
        dx, dy = ax + x - hx, ay + y - hy - drop
        far = min(math.hypot(dx, dy), upper + lower - .01); aim = math.atan2(-dx, dy)
        bend = lambda side, other: math.acos(max(-1, min(1, (side * side + far * far - other * other) / (2 * side * far))))
        a, b = aim - bend(upper, lower), aim + bend(lower, upper)            # the knee points forward
        for keys, angle in zip(turns, (a - rest_upper, (b - rest_lower) - (a - rest_upper), rest_lower - b)):
            keys.append((round(length * i / GAIT_KEYS, 4), round(math.degrees(angle), 2)))
    return dict(r=turns[0], y=[(0, round(drop, 1)), (length, round(drop, 1))]), dict(r=turns[1]), dict(r=turns[2])


def action(length, *keys):
    """Keys of a one-shot: from rest at 0, through `keys`, back to rest at the end."""
    return [(0, 0), *keys, (length, 0)]


def slope(keys, k, loop):
    """How fast the curve runs through key k: 0 where it turns round or stops, so it never overshoots a key."""
    last = len(keys) - 1
    if last < 1 or (not loop and k in (0, last)): return 0.
    a, b = keys[last - 1 if k == 0 else k - 1], keys[1 if k == last else k + 1]; start, stop = keys[last if k == 0 else k], keys[0 if k == last else k]
    before, after = (start[1] - a[1]) / max(start[0] - a[0], 1e-6), (b[1] - stop[1]) / max(b[0] - stop[0], 1e-6)
    return 2 * before * after / (before + after) if before * after > 0 else 0.


def value(keys, t, loop):
    for i in range(1, len(keys)):
        (t0, v0), (t1, v1) = keys[i - 1], keys[i]
        if t <= t1:
            u = max(0, min(1, (t - t0) / (t1 - t0))) if t1 > t0 else 1; v = 1 - u
            return v0 * v * v * (1 + 2 * u) + v1 * u * u * (3 - 2 * u) + (t1 - t0) * u * v * (v * slope(keys, i - 1, loop) - u * slope(keys, i, loop))
    return keys[-1][1]


def pose(bones, clip, t):
    """bone name -> (joint x, joint y, angle, scale, extra height, shown) on the canvas at time t of the clip."""
    by_name = {b["name"]: b for b in bones}
    solved, out = {"root": (0., 0., 0.)}, {}

    def solve(name):
        if name in solved: return solved[name]
        b = by_name[name]; track = clip["tracks"].get(name, {})
        get = lambda channel: value(track[channel], t, clip["loop"]) if channel in track else REST[channel]
        px, py, pr = solve(b["parent"])
        qx, qy = (0, 0) if b["parent"] == "root" else by_name[b["parent"]]["joint"]
        dx = b["joint"][0] - qx + b["offset"][0] + get("x"); dy = b["joint"][1] - qy + b["offset"][1] + get("y")
        c, s = math.cos(math.radians(pr)), math.sin(math.radians(pr))
        solved[name] = (px + dx * c - dy * s, py + dx * s + dy * c, pr + b["angle"] + get("r"))
        shown = 0. if b["hidden"] and "a" not in track else get("a")
        out[name] = (*solved[name], get("s"), get("sy"), shown)
        return solved[name]

    for b in bones: solve(b["name"])
    return out
