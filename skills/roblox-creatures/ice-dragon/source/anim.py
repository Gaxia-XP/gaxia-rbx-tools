"""Step 3 (system Python): clips -> build/clips.json. Every bone's rest rotation is the identity in model space,
so a pose is {bone: (up, tilt, turn)} in degrees, with the same meaning on any bone:
  up   > 0  nose up / leg swings forward / tail down      (about the left-right axis)
  tilt > 0  outward end up for wings; mirrored on the right side; on the trunk: leans to the dragon's right
  turn > 0  towards the dragon's left; mirrored on the right side (wing: sweeps back)
Frame here: Blender axes (x = dragon's left, y = back, z = up)."""
import json, sys
import numpy as np
from shape import BONES, PARENT, HEAD
FPS = 30; NAMES = [b[0] for b in BONES]; REST = {n: np.array((h[0], -h[1], h[2])) for n, h in HEAD.items()}
rad = np.radians
def rot(ax, a):
    a = rad(a); c, s = np.cos(a), np.sin(a); return {"x": np.array([[1, 0, 0], [0, c, -s], [0, s, c]]), "y": np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]), "z": np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])}[ax]
def R(p, side=1): up, tilt, turn = p; return rot("z", turn * side) @ rot("y", -tilt * side) @ rot("x", -up)
def frame(d, pole): d = d / np.linalg.norm(d); p = pole - d * (pole @ d); p /= np.linalg.norm(p) + 1e-9; return np.stack([d, p, np.cross(d, p)], 1)
LEG = {"F": ("FUp", "FLow", "FPaw", "FToe"), "H": ("HUp", "HLow", "HFoot", "HToe")}

class Pose:
    def __init__(s): s.r, s.t, s.feet, s.m, s.w = {}, np.zeros(3), {}, {}, {}      # w: bone -> orientation in the world
    def add(s, **k):
        """Name without L/R sets both sides, mirrored. Values add up."""
        for n, v in k.items():
            for q in ([n] if n in REST else [n + "L", n + "R"]): s.r[q] = s.r.get(q, np.zeros(3)) + np.array(v, float)
        return s
    def chain(s, pre, vals, axis):
        for i, v in enumerate(vals): a = np.zeros(3); a[axis] = v; s.add(**{f"{pre}{i+1}": a})
        return s
    def move(s, x=0, f=0, z=0): s.t = s.t + (x, -f, z); return s
    def foot(s, leg, f=0, z=0, x=0, pitch=0, toe=0): s.feet[leg] = (np.array((x * (1 if leg[1] == "L" else -1), -f, z), float), pitch, toe); return s
    def solve(s):
        W, P, Q = {}, {}, {}
        side = lambda n: -1 if n[-1] == "R" else 1
        def fk(n):
            p = PARENT[n]; Q[n] = (W[p].T @ s.w[n] if n in s.w else s.m.get(n, np.eye(3))) @ (R(s.r[n], side(n)) if n in s.r else np.eye(3))
            W[n] = W[p] @ Q[n] if p else Q[n]; P[n] = (P[p] + W[p] @ (REST[n] - REST[p])) if p else REST[n].copy()
            if n == "Body": P[n] = P[n] + s.t
        for n in NAMES:
            leg = n[0] + n[-1]
            if leg in s.feet and n[:-1] in LEG.get(n[0], ()):
                if n[:-1] != LEG[n[0]][0]: continue
                fk(n); a, b, c, d = (q + n[-1] for q in LEG[n[0]]); off, pitch, toe = s.feet[leg]; par = W[PARENT[a]]
                Wc = R((pitch, 0, 0)); toe_w = REST[d] + off; ank = toe_w - Wc @ (REST[d] - REST[c])          # paw pitches about its toes
                u, l = REST[b] - REST[a], REST[c] - REST[b]; v = ank - P[a]; L = np.linalg.norm(v); lu, ll = np.linalg.norm(u), np.linalg.norm(l); M = min(L, (lu + ll) * .999); M = max(M, abs(lu - ll) * 1.02); v = v / L
                pole0 = u - (REST[c] - REST[a]) * (u @ (REST[c] - REST[a])) / ((REST[c] - REST[a]) @ (REST[c] - REST[a])); pole = par @ pole0
                ca = (lu * lu + M * M - ll * ll) / (2 * lu * M); pl = pole - v * (pole @ v); pl /= np.linalg.norm(pl); kn = v * ca * lu + pl * np.sqrt(max(0, 1 - ca * ca)) * lu
                W[a] = frame(kn, pl) @ frame(u, pole0).T; P[b] = P[a] + kn; W[b] = frame(v * M - kn, pl) @ frame(l, pole0).T; P[c] = P[b] + W[b] @ l; W[c] = Wc; P[d] = P[c] + Wc @ (REST[d] - REST[c]); W[d] = Wc @ R((toe, 0, 0))
                Q[a], Q[b], Q[c], Q[d] = par.T @ W[a], W[a].T @ W[b], W[b].T @ W[c], W[c].T @ W[d]
            else: fk(n)
        return Q, P, W
def quat(m):
    w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w > 1e-4: return np.array((w, (m[2, 1] - m[1, 2]) / (4 * w), (m[0, 2] - m[2, 0]) / (4 * w), (m[1, 0] - m[0, 1]) / (4 * w)))
    i = int(np.argmax(np.diag(m))); j, k = (i + 1) % 3, (i + 2) % 3; s = np.sqrt(max(0, 1 + m[i, i] - m[j, j] - m[k, k])) * 2; q = np.zeros(4); q[1 + i] = s / 4; q[0] = (m[k, j] - m[j, k]) / s; q[1 + j] = (m[j, i] + m[i, j]) / s; q[1 + k] = (m[k, i] + m[i, k]) / s; return q
def slerp(a, b, k):
    if a @ b < 0: b = -b
    c = min(1, a @ b); th = np.arccos(c); q = a + (b - a) * k if th < 1e-4 else (np.sin((1 - k) * th) * a + np.sin(k * th) * b) / np.sin(th); return q / np.linalg.norm(q)
def curve(*k):
    """Smooth curve through (t, value) keys, flat at the ends; value may be a tuple."""
    T = np.array([a for a, _ in k], float); V = np.array([np.atleast_1d(b) for _, b in k], float); m = np.zeros_like(V)
    for i in range(1, len(T) - 1):
        a, b = (V[i] - V[i - 1]) / (T[i] - T[i - 1]), (V[i + 1] - V[i]) / (T[i + 1] - T[i]); m[i] = np.where(a * b > 0, 2 * a * b / np.where(a + b == 0, 1, a + b), 0)
    def f(t):
        t = np.clip(t, T[0], T[-1]); i = min(np.searchsorted(T, t, "right") - 1, len(T) - 2); h = T[i + 1] - T[i]; u = (t - T[i]) / h
        r = (2 * u**3 - 3 * u**2 + 1) * V[i] + (u**3 - 2 * u**2 + u) * h * m[i] + (3 * u**2 - 2 * u**3) * V[i + 1] + (u**3 - u**2) * h * m[i + 1]; return float(r[0]) if len(r) == 1 else r
    return f
S = lambda t, k=1, ph=0.: np.sin(2 * np.pi * (k * t - ph))
ALL = ("FL", "FR", "HL", "HR")

# ------------------------------------------------------------------ base poses
MIRROR = np.diag((-1., 1, 1))
def along(d, trail): return frame(np.array(d, float), np.array(trail, float))
# Left wing, as directions in Blender axes (x out, y back, z up): (along the bone, where its membrane hangs)
WING = {0: None,
        1: {"Arm": ((.90, .22, .40), (-.2, 1, -.3)), "Fore": ((.12, -.10, 1), (.3, 1, .1)), "Hand": ((.90, .34, -.36), (-.35, .15, -1))},     # standing, half open
        2: {"Arm": ((.55, .62, .45), (-.2, 1, -.3)), "Fore": ((.10, -.55, .80), (.3, .8, .3)), "Hand": ((.20, .95, -.10), (.55, 0, -1))}}         # folded over the back
def _wing(k):
    """Local matrices of Arm, Fore, Hand for stage k."""
    ln = {"Arm": REST["ForeL"] - REST["ArmL"], "Fore": REST["HandL"] - REST["ForeL"], "Hand": REST["F1bL"] - REST["HandL"]}; q = {}
    for n in ("Arm", "Fore", "Hand"): q[n] = np.eye(3) if k == 0 else along(*WING[k][n]) @ along(ln[n], (0, 1, 0)).T
    return {"Arm": q["Arm"], "Fore": q["Arm"].T @ q["Fore"], "Hand": q["Fore"].T @ q["Hand"]}
_W = {k: {n: quat(m) for n, m in _wing(k).items()} for k in (0, 1, 2)}
def qmat(q): w, x, y, z = q; return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])
def wings(p, k):
    """0 = spread flat (bind), 1 = raised and half open (standing), 2 = folded over the back."""
    i = min(int(k), 1)
    for n in ("Arm", "Fore", "Hand"): m = qmat(slerp(_W[i][n], _W[i + 1][n], k - i)); p.m[n + "L"] = m; p.m[n + "R"] = MIRROR @ m @ MIRROR
    for i, (h, f) in enumerate(((0, 0), (0, -10), (0, -24), (3, -42))): p.add(**{f"F{i+1}a": (0, 0, np.interp(k, (0, 1, 2), (0, h, f))), f"F{i+1}b": (0, -12 * min(k, 1), 0), f"F{i+1}c": (0, -10 * min(k, 1), 0)})
    return p
def wing_to(p, sd, **dirs):
    """Points one wing's bones in the world (for poses where both wings must read from one side): bone -> (along it, where its membrane hangs)."""
    nx = {"Arm": "Fore", "Fore": "Hand", "Hand": "F1b"}
    for n, (d, tr) in dirs.items(): p.w[n + sd] = along(d, tr) @ along(REST[nx[n] + sd] - REST[n + sd], (0, 1, 0)).T
    return p
def tail_on_floor(p, turns, drop=0., lift=.0):
    """Lays the tail along the floor: turns = heading of each segment in degrees (0 = straight back, + = to the dragon's right)."""
    up = np.array((0., 0, 1)); W = R(p.r.get("Hips", np.zeros(3))); z = REST["Tail1"][2] - drop; rad_ = np.array((1.2, 1.0, .85, .75, .80, .95)) + lift
    for i, h in enumerate(turns):
        a = REST[f"Tail{i+1}"]; b = REST[f"Tail{i+2}"] if i < 5 else a + (0, 1.6, -.05); l = np.linalg.norm(b - a); dz = np.clip((np.append(rad_, .95 + lift)[i + 1] - z) / l, -.6, .6); z += dz * l; c = np.sqrt(1 - dz * dz)
        w = frame(np.array((-np.sin(rad(h)) * c, np.cos(rad(h)) * c, dz)), up) @ frame(b - a, up).T; p.m[f"Tail{i+1}"] = W.T @ w; W = w
    return p
def stand(k=1., tail=True):
    p = wings(Pose(), k); p.chain("Neck", (15, 11, 5, -7), 0).add(Head=(-19, 0, 0), Jaw=(13, 0, 0))
    if tail: tail_on_floor(p, (-4, -20, -46, -80, -114, -146))
    else: p.chain("Tail", (6, 4, 0, -4, -6, -8), 0)
    for l in ALL: p.foot(l)
    return p
def fly_legs(p, k=1.):
    p.add(FUp=(-20 * k, 0, 0), FLow=(42 * k, 0, 0), FPaw=(-54 * k, 0, 0), FToe=(-26 * k, 0, 0), HUp=(22 * k, 0, 0), HLow=(-52 * k, 0, 0), HFoot=(-34 * k, 0, 0), HToe=(-30 * k, 0, 0)); return p
def flap(p, t, amp=1., mid=16., lag=.09, fold=1.):
    """One beat per t; the arm leads, forearm, hand and finger tips follow."""
    p.add(Arm=(0, mid + 38 * amp * S(t, 1, -.25), 7 * S(t, 1, .0)), Fore=(0, 22 * amp * S(t, 1, -.25 + lag) - 2 , -10 * fold * max(0, S(t, 1, .55))), Hand=(0, 20 * amp * S(t, 1, -.25 + 2 * lag) - 6, 12 * fold * max(0, S(t, 1, .55))))
    for i in range(4):
        w = 1 - .08 * i; p.add(**{f"F{i+1}a": (0, 7 * amp * w * S(t, 1, -.25 + 2.6 * lag), (0, 3, 7, 12)[i] * fold * max(0, S(t, 1, .55))), f"F{i+1}b": (0, 11 * amp * w * S(t, 1, -.25 + 3.4 * lag), 0), f"F{i+1}c": (0, 13 * amp * w * S(t, 1, -.25 + 4.2 * lag), 0)})
    return p
def beat(p, t):
    """Flight beat as in ref/dragon-1k.jpg: at the top the wrists are high and the hands lie out and back, so the wings never stand upright."""
    top = (.5 + .5 * S(t, 1, -.25)) ** 1.5
    p.add(Arm=(0, 8 + 30 * S(t, 1, -.25), -4 - 10 * top + 6 * S(t)), Fore=(0, 14 * S(t, 1, -.16), -6 * top), Hand=(0, 18 * S(t, 1, -.05) - 8 - 16 * top, 8 * max(0, S(t, 1, .55))))
    for i in range(4):
        w = 1 - .08 * i; p.add(**{f"F{i+1}a": (0, 5 * w * S(t, 1, .0), (0, 2, 5, 9)[i] * max(0, S(t, 1, .55))), f"F{i+1}b": (0, 9 * w * S(t, 1, .06), 0), f"F{i+1}c": (0, 11 * w * S(t, 1, .13), 0)})
    return p
def wave(p, pre, n, amp, t, k=1, axis=2, lag=.09, ph=0.): return p.chain(pre, [amp * (.6 + .16 * i) * S(t, k, ph + lag * i) for i in range(n)], axis)
def blink(p, v): return p.add(Lid=(0, 90 * v, 0))

# ------------------------------------------------------------------ clips: name -> (seconds, loop, function of t 0..1, markers)
def idle(t):
    b = S(t); p = stand().move(z=.07 * b - .04, f=.03 * S(t, 1, .2)).add(Chest=(1.6 * b, 0, 0), Hips=(-.6 * b, 0, 0), Arm=(0, 2.5 * S(t, 1, .08), 0), Fore=(0, 1.5 * S(t, 1, .14), 0), Hand=(0, -2.5 * S(t, 1, .2), 0), Head=(1.5 * S(t, 1, .3), 0, 3 * S(t, 1, .1)), Jaw=(-1.5 + 1.5 * S(t, 1, .2), 0, 0))
    wave(p, "Neck", 4, 1.6, t, 1, 0, .06, .1); wave(p, "Neck", 4, 2, t, 1, 2, .05); wave(p, "Tail", 6, 5, t, 1, 2, .08); return blink(p, max(0, 1 - abs(t - .62) / .025))
def walk(t):
    p = stand(1.35, False).move(z=.06 * S(t, 2, .1) - .12, x=.10 * S(t, 1, .1)).add(Chest=(0, 2.5 * S(t, 1, .1), 4 * S(t, 1, .0)), Hips=(0, -2.5 * S(t, 1, .1), -4 * S(t, 1, .0)), Arm=(0, 2.5 * S(t, 2, .2), 0), Hand=(0, 3 * S(t, 2, .3), 0), Head=(2 * S(t, 2, .35), 0, -2 * S(t)))
    wave(p, "Neck", 4, 2, t, 2, 0, .06, .15); wave(p, "Tail", 6, 6, t, 1, 2, .1, .1)
    for l, o in (("HL", 0), ("FL", .22), ("HR", .5), ("FR", .72)): step(p, l, (t + o) % 1, .66, 1.15, .75)
    return p
def step(p, l, u, duty, stride, lift):
    if u < duty: q = u / duty; p.foot(l, f=stride * (1 - 2 * q), pitch=-34 * max(0, (q - .8) / .2) ** 1.5, toe=34 * max(0, (q - .8) / .2) ** 1.5)
    else:
        q = (u - duty) / (1 - duty); e = q * q * (3 - 2 * q); p.foot(l, f=stride * (2 * e - 1), z=lift * np.sin(np.pi * q) ** .8, pitch=-34 * (1 - q) ** 2 - 14 * np.sin(np.pi * q), toe=34 * (1 - q) ** 2 - 4 * np.sin(np.pi * q))
def run(t):
    p = stand(1.9, False).move(z=.30 * S(t, 1, .18) - .1, f=.1 * S(t)).add(Chest=(8 * S(t, 1, .45), 0, 0), Hips=(-10 * S(t, 1, .45), 0, 0), Body=(4 * S(t, 1, .02), 0, 0), Arm=(0, 16 + 6 * S(t, 1, .3), -6), Hand=(0, 12 + 7 * S(t, 1, .4), 0), Head=(34 - 5 * S(t, 1, .3), 0, 0))
    p.chain("Neck", (-30, -20, -8, 2), 0).chain("Tail", [-3.5] * 6, 0); wave(p, "Neck", 4, 4, t, 1, 0, .05, .25); wave(p, "Tail", 6, 7, t, 1, 0, .1, .2)
    for l, o in (("HL", 0), ("HR", .10), ("FL", .48), ("FR", .58)): step(p, l, (t + o) % 1, .38, 2.35, 1.35)
    return p
def air(neck=1.):
    """Level flight as in ref/dragon-1k.jpg: neck low and forward, tail in an S."""
    p = Pose().chain("Neck", (-26 * neck, -14 * neck, -4 * neck, 6 * neck), 0).add(Head=(27 * neck, 0, 0), Jaw=(2, 0, 0)).chain("Tail", (6, 6, 0, -8, -12, -10), 0); return p
def fly(t):
    p = beat(fly_legs(air()), t).move(z=-.42 * S(t, 1, -.02) + 1.5).add(Body=(2.5 * S(t, 1, .2), 0, 0), Head=(-2.5 * S(t, 1, .25), 0, 0), FUp=(5 * S(t, 1, .2), 0, 0), HUp=(4 * S(t, 1, .3), 0, 0)); wave(p, "Neck", 4, 2, t, 1, 0, .05, .2); return wave(p, "Tail", 6, 5, t, 1, 0, .09, .3)
def glide(t):
    p = fly_legs(air()).move(z=1.5 + .12 * S(t)).add(Body=(0, 2.5 * S(t), 0), Arm=(0, 13 + 2 * S(t, 1, .1), 3), Fore=(0, 4 + S(t, 2), 0), Hand=(0, -7 + 1.5 * S(t, 2, .2), 0), Head=(0, 0, 4 * S(t, 1, .2)))
    for i in range(4): p.add(**{f"F{i+1}c": (0, 5 + 3 * S(t, 3, .1 * i), 0)})
    return wave(p, "Tail", 6, 5, t, 1, 2, .1)
def hover(t):
    p = flap(fly_legs(Pose(), .75), t, 1.05, 8).move(z=1.5 - .5 * S(t, 1, -.02)).add(Body=(26 + 2 * S(t, 1, .2), 0, 0), Head=(-16 - 2 * S(t, 1, .3), 0, 0), Jaw=(-2, 0, 0), Arm=(0, 0, 10)).chain("Neck", (-6, -6, -4, -4), 0).chain("Tail", (-6, -9, -9, -7, -2, 4), 0); wave(p, "Neck", 4, 2.5, t, 1, 0, .05, .2); return wave(p, "Tail", 6, 6, t, 1, 0, .08, .3)
def mix(a, b, k):
    """Blend two solved poses bone by bone (used by take-off, landing and falls)."""
    return ("mix", a, b, k)
def takeoff(t):
    c = curve((0, 0), (.30, 1), (.46, 0), (1, 0))(t); k = curve((.36, 0), (.62, 1))(t); w = curve((0, 1), (.32, 0), (1, 0))(t)
    g = stand(w, False).move(z=-.95 * c + .5 * curve((.34, 0), (.5, 1))(t), f=-.25 * c).add(Chest=(-6 * c + 10 * curve((.3, 0), (.45, 1))(t), 0, 0), Head=(6 * c, 0, 0), Arm=(0, 52 * curve((.05, 0), (.32, 1), (.52, -.4), (.6, -.4))(t), 0), Fore=(0, 14 * curve((.1, 0), (.36, 1), (.56, -1))(t), 0), Hand=(0, 18 * curve((.1, 0), (.40, 1), (.60, -1))(t), 0)).chain("Neck", [-7 * c] * 4, 0)
    return mix(g, hover((t - .62) / .55 + .52), k)
def land(t):
    k = curve((.32, 0), (.52, 1))(t); c = curve((.40, 0), (.58, 1), (.86, 0), (1, 0))(t); w = curve((.45, 0), (1, 1))(t)
    a = hover(t * 1.25); a.move(z=-1.1 * curve((0, 0), (.5, 1))(t)); g = stand(w, False).move(z=-.75 * c).add(Chest=(-7 * c, 0, 0), Head=(5 * c, 0, 0), Arm=(0, curve((.5, 24), (.8, 0))(t), 0)).chain("Neck", [-5 * c] * 4, 0).chain("Tail", [-4 * c] * 6, 0); return mix(a, g, k)
def roar(t):
    a = curve((0, 0), (.20, 1), (.30, 0), (1, 0))(t); o = curve((.20, 0), (.30, 1), (.70, 1), (.86, 0))(t); sh = o * S(t, 34) * .8
    p = stand(1 - .8 * o).move(z=-.35 * a + .18 * o, f=-.35 * a + .45 * o).add(Chest=(7 * a + 6 * o, 0, 0), Head=(-14 * a + 12 * o + sh, sh, 7 * o * S(t, 2.5)), Jaw=(6 * a - 36 * o - 2 * sh, 0, 0), Arm=(0, 10 * o + 8 * a, 0), Hand=(0, 4 * o * S(t, 9), 0)).chain("Neck", [9 * a - 3 * o, 8 * a - 2 * o, 5 * a, 2 * a + 3 * o], 0); wave(p, "Tail", 6, 7 * (.3 + o), t, 2, 2, .08); return blink(p, .25 * o)
def breath(t):
    a = curve((0, 0), (.24, 1), (.33, 0), (1, 0))(t); o = curve((.24, 0), (.33, 1), (.80, 1), (.90, 0))(t); sw = curve((.33, 0), (.42, 1), (.62, -1), (.80, .6), (.92, 0), (1, 0))(t); sh = o * S(t, 40) * .5
    p = stand(1 - .35 * o).move(z=-.15 * a - .3 * o, f=-.5 * a + .5 * o).add(Chest=(8 * a - 5 * o, 0, 4 * sw * o), Head=(-20 * a + 10 * o + sh, 0, 12 * sw * o), Jaw=(5 * a - 30 * o - sh, 0, 0), Arm=(0, 12 * a, 0)).chain("Neck", [12 * a - 15 * o, 9 * a - 9 * o, 6 * a - 5 * o, 0], 0).chain("Neck", [6 * sw * o] * 4, 2); return wave(p, "Tail", 6, 5, t, 1, 2, .08)
def claw(t):
    a = curve((0, 0), (.32, 1), (.46, 0), (1, 0))(t); h = curve((.32, 0), (.46, 1), (.62, 1), (.9, 0), (1, 0))(t); up_ = curve((0, 0), (.14, .5), (.32, 1), (.46, .42), (.62, .30), (.76, .30), (.94, 0), (1, 0))(t)
    p = stand(1 - .4 * (a + h)).move(z=.15 * a - .45 * h, f=-.7 * a + 1.35 * h, x=.2 * (a + h)).add(Body=(9 * a - 4 * h, 0, 0), Hips=(-10 * a + 4 * h, 0, 0), Chest=(9 * a - 6 * h, -10 * a + 7 * h, 16 * a - 22 * h), Head=(-6 * a, 0, -10 * a + 12 * h), Jaw=(-12 * h, 0, 0)).chain("Neck", [-2 * a - 2 * h] * 4, 0)
    p.foot("FR", f=2.5 * a + 3.1 * h, z=3.9 * up_, x=2.3 * a - 1.5 * h, pitch=40 * a - 14 * h, toe=26 * a - 16 * h); return wave(p, "Tail", 6, 8 * (a + h), t, 1, 2, .07)
def bite(t):
    a = curve((0, 0), (.36, 1), (.52, 0), (1, 0))(t); h = curve((.36, 0), (.52, 1), (.64, .95), (1, 0))(t); j = curve((.1, 0), (.42, 1), (.52, 0), (1, 0))(t)
    return wave(stand(1).move(f=-.45 * a + .8 * h, z=-.25 * h).add(Chest=(6 * a - 5 * h, 0, 0), Head=(-26 * a + 22 * h, 0, 0), Jaw=(-32 * j + 3 * h, 0, 0)).chain("Neck", [16 * a - 20 * h, 10 * a - 14 * h, 4 * a - 8 * h, -4 * a + 2 * h], 0), "Tail", 6, 5, t, 1, 2, .08)
def tail(t):
    """The whole rear swings round the front feet; the hind feet step with it, the wings lift clear of the tail."""
    sw = lambda d: curve((0, 0), (.30, .75), (.52, -1.25), (.70, -.85), (1, 0))(t - d); a = sw(0); u = curve((0, 0), (.25, 1), (.68, 1), (1, 0))(t); w = curve((0, 0), (.28, 1), (.48, 0), (1, 0))(t); yaw = 17 * a
    p = stand(1.1, False).add(Body=(0, 5 * a, yaw), Hips=(0, 0, 9 * a), Chest=(-3 * u, -4 * a, -10 * a), Head=(0, 0, -9 * a), Arm=(0, 34 * u, -8 * u), Hand=(0, 10 * u, 0), Jaw=(-10 * u, 0, 0)).chain("Neck", [-7 * a] * 4, 2)
    c = (REST["FToeL"] + REST["FToeR"]) / 2 * (1, 1, 0); d = rot("z", yaw) @ (REST["Body"] - c) + c - REST["Body"]; p.t = p.t + (d[0], d[1], -.35 * u)
    for l, o in (("HL", .0), ("HR", .03)):                                          # hind feet follow three quarters of the turn, in steps
        q = REST["HToe" + l[1]]; k = curve((.04, 0), (.24, 1), (.36, 1), (.52, -1.25), (.76, -1.25), (.96, 0))(t - o); m = rot("z", 13 * k) @ (q - c) + c - q; z = sum(.55 * np.sin(np.pi * np.clip((t - o - x) / y, 0, 1)) for x, y in ((.04, .20), (.36, .16), (.76, .20))); p.feet[l] = (m + (0, 0, z), 0, 0)
    return p.chain("Tail", [(20, 22, 22, 20, 17, 14)[i] * sw(.035 * i) for i in range(6)], 2).chain("Tail", [-3 * u - 5 * w] * 6, 0)
def hit(t):
    h = curve((0, 0), (.16, 1), (.42, .55), (1, 0))(t); return blink(stand(1).move(f=-.4 * h, z=-.18 * h).add(Chest=(7 * h, 5 * h, 5 * h), Head=(12 * h, 8 * h, 14 * h), Jaw=(-14 * h, 0, 0), Arm=(0, 10 * h, 0), Hand=(0, 8 * h, 0)).chain("Neck", [6 * h, 4 * h, 2 * h, 0], 0).chain("Tail", [6 * h] * 6, 2), min(1, h * 1.2))
SLEEP_ROLL = 14
def lying(b=0.):
    """Curled up as in ref/dragon-asleep.jpg: belly down, head on the paws, tail round to the front."""
    p = wings(Pose(), 1.7).move(z=-2.2 + .05 * b).add(Chest=(2 + 1.2 * b, 0, 9), Hips=(0, 0, -12), Arm=(0, 1.5 * b, 0), Jaw=(13, 0, 0)).chain("Neck", (-60, -42, 10, 44), 0).chain("Neck", (22, 30, 32, 30), 2); wing_to(p, "R", Arm=((-.55, .30, .24), (0, 1, -.2)), Fore=((-.40, -.62, .42), (0, 1, .6)), Hand=((-.30, .92, .02), (-.1, .2, -1))); p.w["Head"] = R((-3 + 1.2 * b, SLEEP_ROLL, 148))
    tail_on_floor(p, (-40, -62, -92, -128, -160, -176), 2.2); p.foot("FL", f=2.7, x=1.9); p.foot("FR", f=3.3, x=-2.3); p.foot("HL", f=1.3, x=.7); p.foot("HR", f=1.3, x=.7); return blink(p, 1)
def sleep(t): b = S(t); return lying(b).add(Arm=(0, 0, 0), Neck1=(.8 * b, 0, 0))
DEAD_NECK = (-60, -41, 5, 38)
def death(t):
    a = curve((0, 0), (.16, 1), (.34, 0), (1, 0))(t); k = curve((.18, 0), (.62, 1))(t); g = stand(1).move(z=.2 * a, f=-.3 * a).add(Chest=(12 * a, 0, 0), Head=(16 * a, 0, 0), Jaw=(-26 * a, 0, 0), Arm=(0, 22 * a, 0)).chain("Neck", [8 * a] * 4, 0)
    e = wings(Pose(), .55).move(z=-2.2).add(Chest=(0, 0, -5), Arm=(0, -40, -6), Fore=(0, -26, 0), Hand=(0, 52, 0), Jaw=(-7, 0, 0)).chain("Neck", DEAD_NECK, 0).chain("Neck", (-6, -8, -8, -6), 2).chain("Neck", (2, 4, 8, 16), 1); e.w["Head"] = R((-4, 72, -30)); tail_on_floor(e, (8, 20, 34, 46, 56, 64), 2.2); e.foot("FL", f=1.0, x=1.0); e.foot("FR", f=1.3, x=.9); e.foot("HL", f=-.6, x=1.1); e.foot("HR", f=.6, x=1.0); return mix(g, blink(e, curve((.5, 0), (.75, 1))(t)), k)
CLIPS = {"Idle": (4.0, True, idle, {}), "Walk": (1.5, True, walk, {"StepHL": [.0], "StepFR": [.28], "StepHR": [.5], "StepFL": [.78]}), "Run": (.8, True, run, {"StepHL": [.0], "StepFR": [.42], "StepFL": [.52], "StepHR": [.90]}),
         "TakeOff": (1.5, False, takeoff, {"Flap": [.44, .86], "Launch": [.40]}), "Hover": (1.15, True, hover, {"Flap": [.30]}), "Fly": (1.35, True, fly, {"Flap": [.30]}), "Glide": (4.0, True, glide, {}), "Land": (1.5, False, land, {"Flap": [.24], "Land": [.50]}),
         "Roar": (2.8, False, roar, {"Inhale": [.02], "Roar": [.27], "RoarEnd": [.72]}), "IceBreath": (3.4, False, breath, {"Inhale": [.02], "BreathStart": [.31], "BreathEnd": [.82]}), "Claw": (1.15, False, claw, {"Whoosh": [.34], "Hit": [.47], "SwingEnd": [.62]}),
         "Bite": (.95, False, bite, {"Whoosh": [.40], "Hit": [.52]}), "TailSwipe": (1.6, False, tail, {"Whoosh": [.32], "Hit": [.46], "SwingEnd": [.72]}), "Hurt": (.6, False, hit, {"Hurt": [.06]}), "Sleep": (5.0, True, sleep, {"Breath": [.05]}), "Death": (2.6, False, death, {"Cry": [.05], "Fall": [.55]})}
PRI = {"Idle": "Idle", "Sleep": "Idle", "Glide": "Movement", "Walk": "Movement", "Run": "Movement", "Hover": "Movement", "Fly": "Movement"}

def sample(p):
    if isinstance(p, tuple): (qa, ta), (qb, tb) = sample(p[1]), sample(p[2]); return {n: slerp(qa[n], qb[n], p[3]) for n in qa}, ta + (tb - ta) * p[3]
    Q, _, _ = p.solve(); return {n: quat(Q[n]) for n in NAMES}, p.t
if __name__ == "__main__":
    out = {}
    for n, (sec, loop, fn, mk) in CLIPS.items():
        N = round(sec * FPS); F = [sample(fn(i / N)) for i in range(N + 1)]; prev = None; q = np.array([[f[0][b] for b in NAMES] for f in F])
        for i in range(1, N + 1): q[i][(q[i] * q[i - 1]).sum(1) < 0] *= -1
        if loop: assert np.abs(np.abs((q[0] * q[-1]).sum(1)) - 1).max() < 1e-4, n + " does not close"; q[-1] = q[0] * np.sign((q[0] * q[-1]).sum(1))[:, None]
        jump = np.degrees(2 * np.arccos(np.clip(np.abs((q[1:] * q[:-1]).sum(2)), 0, 1))); print(f"{n:10} {N:4} frames  fastest {NAMES[jump.max(0).argmax()]:7} {jump.max():5.1f} deg/frame")
        out[n] = dict(fps=FPS, loop=loop, seconds=sec, markers=mk, priority=PRI.get(n, "Action"), rot=np.round(q, 5).tolist(), pos=np.round([f[1] for f in F], 4).tolist())
    json.dump(dict(bones=NAMES, clips=out), open("build/clips.json", "w"))
