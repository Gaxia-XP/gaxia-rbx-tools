"""Step 2 (Blender): body facets + crystals, head, wings -> skinned mesh, baked texture, build/dragon.blend
blender -b --factory-startup -P build.py -- <texture size>"""
import bpy, bmesh, sys, os, json, math, random
import numpy as np
sys.path.insert(0, os.getcwd()); from shape import *
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
R = int(sys.argv[sys.argv.index("--") + 1]); rnd = random.Random(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
V, T, C, Wt, MIR = [], [], [], [], {}      # vertices, triangles, colour class, weights per vertex, right face -> left face
B = lambda p: Vector((p[0], -p[1], p[2])); vec = lambda *p: np.array(p, float)
def unit(v): v = np.asarray(v, float); return v / (np.linalg.norm(v) + 1e-12)
def swap(n): return n[:-1] + {"L": "R", "R": "L"}[n[-1]] if n[-1] in "LR" else n

def piece(verts, faces, cls, w, mirror=False, out=None, jitter=0):
    """out None: closed piece, normals recalculated; vector: open sheet that faces it. w: weights dict, or one per vertex.
    cls: class name, or one per face."""
    verts = [np.asarray(v, float) + (np.array([rnd.uniform(-1, 1) for _ in range(3)]) * jitter if jitter else 0) for v in verts]
    bm = bmesh.new(); vs = [bm.verts.new(B(v)) for v in verts]; cl = bm.faces.layers.int.new("c"); names = [cls] if isinstance(cls, str) else sorted(set(cls))
    for i, f in enumerate(faces):
        try: q = bm.faces.new([vs[k] for k in f])
        except ValueError: continue
        q[cl] = 0 if isinstance(cls, str) else names.index(cls[i])
    bm.verts.index_update()
    if out is None: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for q in [f for f in bm.faces if len(f.verts) == 4]:           # shorter diagonal, so facets stay compact
        a, b, c, d = q.verts; pr = (a, c) if (a.co - c.co).length < (b.co - d.co).length else (b, d); bmesh.utils.face_split(q, *pr)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.normal_update(); tri = [([x.index for x in f.verts], names[f[cl]], f.normal.copy()) for f in bm.faces]; bm.free()
    if out is not None:
        o = B(out); tri = [(t if n.dot(o) > 0 else t[::-1], c, n) for t, c, n in tri]
    W = [w] * len(verts) if isinstance(w, dict) else w; first = len(T)
    for sg in ((1, -1) if mirror else (1,)):
        k = len(V); V.extend(v * (sg, 1, 1) for v in verts); Wt.extend(q if sg > 0 else {swap(n): x for n, x in q.items()} for q in W)
        for i, (t, c, _) in enumerate(tri):
            if sg < 0: MIR[len(T)] = first + i; t = [t[0], t[2], t[1]]
            T.append([k + x for x in t]); C.append(c)

def tube(path, cls, w, n=5, roll=0., flat=1., side=(0, 0, 1), mirror=False, jitter=0, wpath=None):
    """Faceted tube or crystal through (point, radius); radius 0 ends in a tip. flat < 1 thins it across `side`."""
    P = [np.asarray(p, float) for p, _ in path]; v, f, ww, prev = [], [], [], None; k0 = 0
    for i, (p, r) in enumerate(zip(P, [r for _, r in path])):
        d = unit(P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]); a = np.array(side, float); a = unit(a - d * (a @ d)); b = np.cross(d, a)
        m = 1 if r == 0 else n; k = len(v)
        for j in range(m): g = 2 * math.pi * j / n + roll + (i % 2) * math.pi / n * (n > 4); v.append(p + (a * math.cos(g) * flat + b * math.sin(g)) * r)
        ww += [w if wpath is None else wpath[i]] * m
        if prev is not None:
            pk, pm = prev
            for j in range(n):
                j2 = (j + 1) % n
                if m == 1: f.append([pk + j, pk + j2, k])
                elif pm == 1: f.append([pk, k + j, k + j2])
                elif n > 4 : f += [[pk + j, pk + j2, k + (j if i % 2 else j2)], [k + j, k + j2, pk + (j2 if i % 2 else j)]]
                else: f.append([pk + j, pk + j2, k + j2, k + j])
        elif m > 1: f.append(list(range(k, k + m)))
        prev = (k, m)
    if prev[1] > 1: f.append(list(range(prev[0], prev[0] + prev[1])))
    if jitter: v = [q + np.array([rnd.uniform(-1, 1) for _ in range(3)]) * jitter for q in v]
    piece(v, f, cls, ww, mirror)
def spike(base, tip, r, w, cls="horn", n=4, mid=.3, bulge=1.25, bend=(0, 0, 0), side=(1, 0, 0), flat=1., mirror=False, sink=.25):
    a, b = np.asarray(base, float), np.asarray(tip, float); d = b - a
    tube([(a - d * sink, r * .8), (a + d * mid + np.asarray(bend, float), r * bulge), (b, 0)], cls, w, n=n, side=side, flat=flat, mirror=mirror, roll=math.pi / 4 * 0)

# ---------------------------------------------------------------- body: decimated to facets
d = np.load("build/body.npz"); me = bpy.data.meshes.new("hi"); me.from_pydata([B(v) for v in d["v"]], [], [list(map(int, t)) for t in d["t"]]); hi = bpy.data.objects.new("hi", me)
bpy.context.scene.collection.objects.link(hi); bpy.context.view_layer.objects.active = hi
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); skin = BVHTree.FromBMesh(bm); bm.free()
lo = hi.copy(); lo.data = me.copy(); bpy.context.scene.collection.objects.link(lo); bpy.context.view_layer.objects.active = lo
m = lo.modifiers.new("s", "SMOOTH"); m.iterations = 6; m.factor = .5
m = lo.modifiers.new("d", "DECIMATE"); m.ratio = 780 / len(d["t"]); m.use_symmetry = False
bm = bmesh.new(); bm.from_object(lo, bpy.context.evaluated_depsgraph_get()); bmesh.ops.triangulate(bm, faces=bm.faces)
bv = [vec(q.co.x, -q.co.y, q.co.z) for q in bm.verts]; bf = [[x.index for x in f.verts] for f in bm.faces]; bm.free()
SEG = {}                                                                         # bone -> segment and reach
def seg(n, a, b, r): SEG[n] = (np.asarray(a, float), np.asarray(b, float), r)
H = RAW
seg("Hips", (0, -3.3, 4.45), (0, -1.3, 4.45), 1.5); seg("Body", (0, -1.3, 4.45), (0, 0, 4.45), 1.5); seg("Chest", (0, .2, 4.5), (0, 2.6, 4.75), 1.9)
for a, b, r in (("Neck1", "Neck2", 1.3), ("Neck2", "Neck3", 1.), ("Neck3", "Neck4", .85), ("Neck4", "Head", .8)): seg(a, H[a], H[b], r)
seg("Head", H["Head"], (0, 7, 9.6), .8)
for i in range(1, 7): seg(f"Tail{i}", H[f"Tail{i}"], H[f"Tail{i+1}"] if i < 6 else (0, -12.6, 2), (1.25, .95, .7, .52, .4, .3)[i - 1])
for s, n in ((1, "L"), (-1, "R")):
    x = vec(s, 1, 1); seg("Arm" + n, vec(1.25, 1.0, 5.85) * x, vec(1.9, .8, 6.0) * x, .45)
    for U, L_, Pw, To, Ch, rs in (("FUp", "FLow", "FPaw", "FToe", FRONT, (.95, .52, .42, .4)), ("HUp", "HLow", "HFoot", "HToe", HIND, (1.1, .55, .4, .4))):
        a = [np.array(q[:3]) * x for q in Ch]
        seg(U + n, a[0] * vec(1.15, 1, 1), a[2], rs[0]); seg(L_ + n, a[2], a[4], rs[1]); seg(Pw + n, a[4], a[5], rs[2]); seg(To + n, a[5], a[5] + vec(0, .4, -.1), rs[3])
def weigh(p, only=None):
    w = {}
    for n, (a, b, r) in SEG.items():
        if only and n not in only: continue
        if (n[-1] == "L" and p[0] < -.05) or (n[-1] == "R" and p[0] > .05): continue
        t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); w[n] = 1 / (np.linalg.norm(p - a - (b - a) * t) / r + .05) ** 7
    top = sorted(w.items(), key=lambda q: -q[1])[:4]; s = sum(x for _, x in top); top = [(n, x / s) for n, x in top if x / s > .04]; s = sum(x for _, x in top); return {n: x / s for n, x in top}
S0 = [16.4, 15.55, 14.7, 13.85, 13.0, 12.1, 11.1, 10.05, 9.0, 8.0, 7.0, 6.0, 5.0, 4.0, 3.1, 2.3]
half = lambda s: np.interp(s, [2, 5, 8, 10, 11.5, 13, 14.5, 16.5], [.5, .58, .66, .80, 1.10, 1.0, .92, .9])      # half angle of the belly plates
_ss = np.linspace(2.3, 16.4, 200); _sp = [spine_at(s) for s in _ss]; _sc = np.array([q[0] for q in _sp])
for i, v in enumerate(bv):                                                       # tuck the body in under the plates, so no facet pokes through them
    k = int(np.linalg.norm(_sc - v, axis=1).argmin()); c, t, n, hw, hh = _sp[k]; dv = v - c; a = abs(math.atan2(dv[0], dv @ n))
    if a < half(_ss[k]) * 1.02 and np.linalg.norm(dv) < 1.45 * max(hw, hh): bv[i] = v - unit(dv) * .20 * min(1, hw / 1.1) * np.clip(4 * (1.02 - a / half(_ss[k])), 0, 1)
piece(bv, bf, "body", [weigh(v) for v in bv])
def surf(o, dr):
    """Outer surface along dr from inside point o."""
    h = skin.ray_cast(B(np.asarray(o) + unit(dr) * 6), B(-unit(dr))); return vec(h[0].x, -h[0].y, h[0].z) if h[0] else np.asarray(o, float)
TRUNK = {"Hips", "Body", "Chest", "Neck1", "Neck2", "Neck3", "Neck4", "Head"} | {f"Tail{i}" for i in range(1, 7)}

# ---------------------------------------------------------------- belly plates, throat to tail
def under(s, th, off):
    c, t, n, hw, hh = spine_at(s); dr = n * math.cos(th) + vec(1, 0, 0) * math.sin(th)
    h = skin.ray_cast(B(c), B(dr)); return c + dr * (min(h[3] if h[0] else hh, np.interp(s, (8.6, 9.6, 12.3, 13.2), (1.16, 1.42, 1.42, 1.2)) * max(hw, hh)) + off + (.05 * min(1, hw) if s > 8 else -.02))          # never out into a leg
def corner(a, q, wd):
    """The last chest plates run into the front legs: their corners sink into the leg instead of riding out over it as a spur."""
    return 0. if abs(q) < wd else -.05 - .75 * float(np.interp(a, (8.5, 9.0, 10.1, 11.2, 12.0), (0, .6, 1, .25, 0)))
for i, (a, b) in enumerate(zip(S0, S0[1:])):
    wd = half(a); th = [-wd, -wd * .5, 0, wd * .5, wd]; dip = (a - b) * (.62 if a > 9 else .36)
    rows = []
    k_ = min(1, spine_at(a)[3] / 1.1) ** 1.6                                        # thin tail, thin plates
    for s, off in ((a + .12, -.03), (b - .02, .13 * k_ * (1 if a > 8 else .35)), (b + .03, -.16)):
        rows.append([under(s - dip * (1 - abs(q) / wd) + dip * .3, q, off + corner(a, q, wd)) for q in th])
    v = [p for r in rows for p in r]; f = [[r * 5 + j, r * 5 + j + 1, r * 5 + 6 + j, r * 5 + 5 + j] for r in range(2) for j in range(4)]
    piece(v[:10], f[:4], "belly", [weigh(p, TRUNK) for p in v[:10]], out=spine_at((a + b) / 2)[2])
    piece(v[5:], [[q - 5 for q in g] for g in f[4:]], "lip", [weigh(p, TRUNK) for p in v[5:]], out=-spine_at(b)[1])

    for sg in (1, -1):                                                              # skirts: each plate ends in a clean straight side that runs into the body
        e = [under(s - dip + dip * .3, sg * wd * m_, o_ * max(.3, k_)) for m_, o_ in ((1.09, -.30),) for s in (a + .12, b - .02)]; j_ = 4 if sg > 0 else 0; q = [rows[0][j_], rows[1][j_], e[1], e[0]]
        piece(q, [[0, 1, 2, 3]], "lip", [weigh(p, TRUNK) for p in q], out=(sg, 0, 0))

# ---------------------------------------------------------------- crystals along the back
def back(s): c, t, n, hw, hh = spine_at(s); return surf(c, -n), t, -n
for s, h, r in ((15.6, .95, .26), (14.75, 1.15, .32), (13.85, 1.15, .34), (12.95, .95, .32), (12.1, .8, .28), (11.4, .85, .3), (10.7, .75, .27), (10.0, 1.1, .34), (9.2, .7, .26), (8.3, .75, .28),
                (7.5, 1.0, .36), (6.7, 1.05, .38), (5.95, 1.0, .35), (5.25, .9, .31), (4.6, .8, .27), (4.0, .68, .23), (3.4, .6, .2), (2.85, .52, .17), (2.3, .45, .14)):
    p, t, n = back(s); w = weigh(p, TRUNK); tip = p + n * h * .9 - t * h * .75
    tube([(p - n * .22 + t * r * .5, r * .62), (p + n * h * .2 - t * h * .02, r * .8), (tip, 0)], "horn", w, n=4, side=t, flat=2.0)
c = vec(0, -12.2, 2.05); w = {"Tail6": 1.}                                       # tail cluster
tube([(c + vec(0, .4, 0), .2), (c + vec(0, -.65, .03), .42), (c + vec(0, -2.75, .25), 0)], "horn", w, n=4, side=(0, 0, 1), flat=.75)
for a, l, sp in ((90, 1.3, .62), (38, 1.45, .7), (-18, 1.5, .7), (-90, 1.0, .5)):
    for sg in ((1,) if abs(a) == 90 else (1, -1)):
        o = vec(math.cos(math.radians(a)) * sg, 0, math.sin(math.radians(a))) if abs(a) != 90 else vec(0, 0, a / 90)
        b0 = c + o * .1 + vec(0, .25, 0); tube([(b0, .13), (b0 + o * l * .33 + vec(0, -l * .3, 0), .24), (b0 + o * l * sp + vec(0, -l, 0), 0)], "horn", w, n=4, side=o)

# ---------------------------------------------------------------- head
h = lambda x, a, u: HEAD_O + vec(x, a, u)
ST = [(-.65, (0, 1.72), (.52, 1.55), (.86, 1.02), (.92, .3), (.6, -.3)), (.1, (0, 2.12), (.6, 1.92), (1.08, 1.32), (1.2, .5), (.96, -.12)),
      (.8, (0, 2.06), (.58, 1.86), (1.12, 1.36), (1.2, .55), (1.04, .06)), (1.35, (0, 1.76), (.5, 1.64), (1.0, 1.26), (1.02, .56), (.94, .14)),
      (1.95, (0, 1.40), (.42, 1.32), (.80, 1.0), (.84, .46), (.76, -.07)), (2.45, (0, 1.18), (.36, 1.12), (.60, .86), (.70, .40), (.64, .10)),
      (2.95, (0, 1.02), (.33, .95), (.56, .78), (.62, .34), (.52, -.13)), (3.35, (0, .80), (.24, .74), (.40, .54), (.42, .18), (.32, -.14)), (3.80, (0, .30), (.06, .28), (.11, .18), (.11, -.04), (.06, -.38))]
v, f = [], []
for a, *q in ST: v += [h(x, a, u) for x, u in q] + [h(-x, a, u) for x, u in q[:0:-1]]
n = 9
for i in range(len(ST) - 1):
    for j in range(n - 1): f.append([i * n + j, i * n + j + 1, i * n + n + j + 1, i * n + n + j])
f = [q for q in f if not (q[0] % n == 4)]                                        # open under the palate
f = f + [[i * n + 8, i * n, i * n + n, i * n + n + 8] for i in range(len(ST) - 1)] + [list(range(n))[::-1], [(len(ST) - 1) * n + j for j in range(n)]]
roof = [[i * n + 4, i * n + 5, i * n + n + 5, i * n + n + 4] for i in range(len(ST) - 1)]
piece(v, f + roof, ["head"] * len(f) + ["mouth"] * len(roof), {"Head": 1.}, jitter=.0)
j = lambda x, a, u: HEAD_O + vec(x, a, u)                                        # lower jaw, slightly open
JS = [(.15, .98, .02, -.62, .62), (.85, .96, -.08, -.72, .60), (1.5, .84, -.2, -.74, .50), (2.1, .68, -.3, -.78, .40), (2.65, .54, -.38, -.84, .32), (3.1, .40, -.42, -.86, .22), (3.32, .2, -.48, -.78, .1)]
v, f = [], []
for a, x, top, bot, xb in JS: v += [j(x, a, top), j(x * .98, a, (top + bot) / 2 + .02), j(xb, a, bot), j(-xb, a, bot), j(-x * .98, a, (top + bot) / 2 + .02), j(-x, a, top)]
for i in range(len(JS) - 1): f += [[i * 6 + k, i * 6 + k + 1, i * 6 + 7 + k, i * 6 + 6 + k] for k in range(5)]
f += [list(range(6)), [(len(JS) - 1) * 6 + k for k in range(6)]]; g = [[i * 6 + 5, i * 6, i * 6 + 6, i * 6 + 11] for i in range(len(JS) - 1)]
JW, HW = {"Jaw": 1.}, {"Head": 1.}
piece(v, f + g, ["head"] * len(f) + ["mouth"] * len(g), JW)
tube([(j(0, .9, -.12), .3), (j(0, 1.9, -.16), .3), (j(0, 2.6, -.2), .18), (j(0, 2.95, -.1), 0)], "tongue", JW, n=4, side=(0, 0, 1), flat=.4, roll=math.pi / 4)
def hs(b, t, r, cls="horn", wt=HW, **k): spike(h(*b), h(*t), r, wt, cls, mirror=b[0] > 0, **k)
for q in ((.62, 1.55, .17), (.63, 2.15, .2), (.52, 2.75, .25), (.27, 3.24, .19)):                                    # upper teeth
    spike(h(q[0] * .97, q[1], .06), h(q[0] * .93, q[1] + .05, -q[2] - .12), .1, HW, "tooth", mid=.05, bulge=.9, mirror=True, sink=.4)
for q in ((.72, 1.85, -.24, .2), (.54, 2.5, -.36, .24), (.37, 2.98, -.42, .3)):                                     # lower teeth
    spike(h(q[0] * .9, q[1], q[2] - .02), h(q[0] * .86, q[1] + .04, q[2] + q[3]), .09, JW, "tooth", mid=.05, bulge=.9, mirror=True, sink=.4)
# main horns: thick base, bend, blade
for pth, nn in (([((.45, .5, 1.45), .30), ((.86, -.45, 2.05), .50), ((1.12, -1.25, 2.42), .40), ((1.28, -1.75, 2.85), .32), ((1.38, -2.2, 4.25), 0)], 5),
                ([((.6, .75, 1.15), .20), ((1.24, -.35, 1.42), .42), ((1.58, -1.45, 1.62), .27), ((1.92, -2.55, 2.3), 0)], 4),
                ([((.7, .95, .74), .16), ((1.38, -.2, .82), .36), ((2.0, -1.95, 1.0), 0)], 4), ([((.7, .95, .3), .14), ((1.32, -.1, .24), .31), ((1.85, -1.5, .1), 0)], 4)):
    tube([(h(*p), r) for p, r in pth], "horn", HW, n=nn, side=(1, 0, 0), flat=.8, mirror=True)
for b, t, r in (((.8, .75, -.3), (1.42, -.75, -.52), .24), ((.62, .95, -.55), (1.12, -.3, -.98), .2), ((.5, 1.7, -.74), (.62, 1.3, -1.12), .13)): hs(b, t, r, wt=JW, side=(0, 0, 1))
for b, t, r in (((0, 1.5, 1.66), (0, .95, 2.35), .26), ((0, .95, 1.98), (0, .25, 2.85), .32), ((0, .35, 2.1), (0, -.55, 3.05), .34), ((0, -.35, 1.85), (0, -1.3, 2.75), .3), ((0, 1.95, 1.4), (0, 1.6, 1.88), .19),
                ((0, 3.28, .74), (0, 3.30, 1.46), .25), ((.34, 1.25, 1.72), (.42, .55, 2.45), .24), ((.38, .65, 1.95), (.55, -.15, 2.85), .26), ((.62, .85, 1.72), (.85, .1, 2.3), .24),
                ((.72, 1.35, 1.42), (.86, .8, 1.98), .2), ((1.02, .95, 1.3), (1.3, .3, 1.78), .2), ((.35, 1.75, 1.45), (.4, 1.3, 1.95), .17)): hs(b, t, r, side=(0, 1, 0) if b[0] == 0 else (1, 0, 0), flat=.75 if b[0] else 1.3)
spike(h(0, 2.98, -.82), h(0, 3.12, -1.62), .24, JW, side=(0, 1, 0)); spike(h(.3, 2.55, -.8), h(.36, 2.42, -1.25), .15, JW, mirror=True)
def mixw(*q):
    o = {}
    for w, k in q:
        for n, x in w.items(): o[n] = o.get(n, 0) + x * k
    s = sorted(o.items(), key=lambda z: -z[1])[:4]; t = sum(x for _, x in s); return {n: x / t for n, x in s if x > 1e-3}
# throat: closes the back of the open mouth, its lower edge follows the jaw
piece([h(-.8, .72, .3), h(.8, .72, .3), h(.72, .85, -.25), h(-.72, .85, -.25), h(.6, .95, -.62), h(-.6, .95, -.62)], [[0, 1, 2, 3], [3, 2, 4, 5]], "mouth", [HW, HW, mixw((HW, .5), (JW, .5)), mixw((HW, .5), (JW, .5)), JW, JW], out=(0, 1, 0))
LIP = [(.98, .62, .22), (1.07, .85, .02), (.965, 1.35, .10), (.785, 1.95, -.11), (.665, 2.45, .06), (.545, 2.95, -.17), (.345, 3.35, -.18)]
_v = [h(x + .03, a, u + .05 * min(1, 9 * k)) for k, (x, a, u) in enumerate(LIP)] + [h(x + .03, a, u - .055) for x, a, u in LIP]
piece(_v, [[k, k + 1, k + 8, k + 7] for k in range(6)], "socket", HW, mirror=True, out=(1, .25, 0))
# brow ridge, socket, eye, lids, nostril
def slab(pts, nrm, th, cls, w=HW):
    P = [h(*p) for p in pts]; o = unit(nrm); c = sum(P) / len(P); k = len(P); vv = [p - o * .12 for p in P] + [c + (p - c) * .8 + o * th for p in P]
    piece(vv, [list(range(k)), list(range(k, 2 * k))] + [[i, (i + 1) % k, k + (i + 1) % k, k + i] for i in range(k)], cls, w, mirror=True)
en = (.95, .28, .12)
slab([(.93, 2.18, .72), (.97, 1.95, .92), (1.03, 1.5, 1.05), (1.1, 1.12, 1.09), (1.09, 1.22, .86), (1.0, 1.68, .7)], en, .0, "socket")
slab([(.92, 2.04, .77), (.97, 1.88, .88), (1.03, 1.52, 1.0), (1.08, 1.28, 1.01), (1.07, 1.38, .84), (.99, 1.74, .75)], en, .06, "eye")
tube([(h(.74, 2.46, .74), .1), (h(.95, 1.98, 1.06), .17), (h(1.10, 1.45, 1.27), .20), (h(1.19, .95, 1.34), .15), (h(1.30, .42, 1.52), 0)], "head", HW, n=4, side=(0, 0, 1), flat=.75, mirror=True)
tube([(h(.82, 2.3, .6), .08), (h(.98, 1.72, .56), .16), (h(1.13, 1.1, .74), .15), (h(1.14, .7, .95), .05)], "head", HW, n=4, side=(0, 0, 1), flat=.7, mirror=True)
slab([(.94, 2.10, .80), (.99, 1.88, 1.03), (1.05, 1.5, 1.17), (1.11, 1.2, 1.15), (1.1, 1.26, 1.05), (1.03, 1.58, 1.0), (.98, 1.86, .90)], en, .09, "head")   # upper lid rim
# The lid itself: modelled closed, then folded inwards about its top edge, so that it hides inside the head until the bone swings it down 90 degrees
_hl = h(*LID); _h0 = h
h = lambda x, a, u: _hl + (lambda d: vec(d[2], d[1], -d[0]))(_h0(1.0 + (x - 1.0) * 1.1 + .07, 1.62 + (a - 1.62) * 1.12, .92 + (u - .92) * 1.12) - _hl)
slab([(.92, 2.04, .80), (.97, 1.88, .99), (1.03, 1.52, 1.10), (1.08, 1.28, 1.05), (1.07, 1.38, .82), (.99, 1.74, .74)], (en[2], en[1], -en[0]), .05, "lid", {"LidL": 1.})
slab([(.955, 1.90, .80), (.99, 1.74, .80), (1.07, 1.38, .88), (1.07, 1.38, .82), (.99, 1.74, .74)], (en[2], en[1], -en[0]), .065, "socket", {"LidL": 1.}); h = _h0       # lash line of the closed eye
slab([(.26, 3.62, .26), (.36, 3.44, .50), (.47, 3.14, .52), (.44, 3.36, .30)], (.9, .45, .2), .03, "socket")
tube([(h(.28, 3.60, .42), .05), (h(.40, 3.36, .60), .13), (h(.55, 2.95, .60), .05)], "head", HW, n=4, side=(0, 0, 1), mirror=True)

# ---------------------------------------------------------------- feet and joint spikes
for ch, n_, ang, sz in ((FRONT, "F", (-34, -2, 28, 78), 1.55), (HIND, "H", (-28, 2, 32), 1.48)):
    x, a, z = ch[-1][:3]; o = vec(x, a - .05, .42)
    for g in ang:
        th = g > 60; d_ = vec(math.sin(math.radians(-g)), math.cos(math.radians(g)), 0); L = (.62 if th else .85) * sz; up = vec(0, 0, 1); w = {f"{n_}ToeL": .85, ("FPawL" if n_ == "F" else "HFootL"): .15}
        tube([(o + d_ * .1 + up * .05, .36), (o + d_ * L * .66 + up * .09, .37), (o + d_ * L * 1.0 - up * .06, .27), (o + d_ * L * 1.05 - up * .12, .13)], "body", w, n=5, side=(0, 0, 1), roll=.3, mirror=True)
        q = o + d_ * L * .98 - up * .08; tube([(q - d_ * .1, .22), (q + d_ * .26 + up * .04, .20), (q + d_ * .78 - up * .33, 0)], "claw", w, n=4, side=(0, 0, 1), flat=1.1, mirror=True)
L_ = {"FLowL": .75, "FUpL": .25}
spike((2.08, .75, 2.75), (2.2, -.3, 3.45), .23, L_, mirror=True); spike((2.08, .95, 2.2), (2.2, .05, 2.45), .17, {"FLowL": 1.}, mirror=True)
spike((1.84, -3.35, 1.62), (1.9, -4.05, 2.2), .19, {"HFootL": .6, "HLowL": .4}, mirror=True)

# ---------------------------------------------------------------- wings (left, mirrored)
A, Fo, Ha, Ch = {"ArmL": 1.}, {"ForeL": 1.}, {"HandL": 1.}, {"Chest": 1.}
S, E, W = map(np.array, (S_, E_, W_)); up = vec(0, 0, 1)
tube([(S + vec(-.35, .1, -.1), .72), (S + (E - S) * .3, .60), (S + (E - S) * .72, .46), (E, .52), (E + (W - E) * .3, .46), (E + (W - E) * .75, .38), (W, .50), (W + vec(.35, .05, .02), .28)], "arm", None, n=5, side=up, flat=.85, mirror=True,
     wpath=[mixw((A, .5), (Ch, .5)), A, A, mixw((A, .5), (Fo, .5)), Fo, Fo, mixw((Fo, .5), (Ha, .5)), Ha])
tube([(W + vec(-.1, -.05, .1), .24), (W + vec(-.55, .32, .12), .32), (W + vec(-1.15, .58, .16), .22), (W + vec(-1.85, .80, -.22), 0)], "horn", Ha, n=4, side=up, mirror=True)
spike(E + vec(.05, -.1, .25), E + vec(-.35, -.85, .8), .2, mixw((A, .5), (Fo, .5)), mirror=True)
def fw(k, t):
    """Weights along finger k; t in joints (0 wrist .. 3 tip)."""
    n = [f"F{k+1}{c}L" for c in "abc"]
    if t < .06: return mixw((Ha, .6), ({n[0]: 1.}, .4))
    i = min(int(t), 2); u = t - i; near = .16
    if u < near and i > 0: return {n[i]: .5 + .5 * u / near, n[i - 1]: .5 - .5 * u / near}
    if u > 1 - near and i < 2: return {n[i]: .5 + .5 * (1 - u) / near, n[i + 1]: .5 - .5 * (1 - u) / near}
    return {n[i]: 1.}
def fp(k, t): P = [np.array(q, float) for q in FINGERS[k]]; i = min(int(t), 2); return P[i] + (P[i + 1] - P[i]) * (t - i)
RR = [(.36, .32, .24), (.27, .24, .18), (.25, .22, .17), (.24, .21, .16)]
for k in range(4):
    r = RR[k]; ts = (.0, .5, 1, 1.5, 2, 2.62, 3)
    tube([(fp(k, t), 0 if t == 3 else float(np.interp(t, (0, 1, 2, 2.62), (*r, r[2] * 1.1)))) for t in ts], "arm" if k == 0 else "strut", None, n=4, side=up, flat=1.0, mirror=True, wpath=[fw(k, t) for t in ts])
def sheet(L, Rt, mid, name="membrane"):
    """L, Rt, mid: lists of (point, weights), root to trailing edge. Two skins .05 apart, closed at the trailing edge."""
    v, w, f = [], [], []; m = len(L); th = .025
    for sg in (1, -1):
        for a, b, c in zip(L, mid, Rt):
            for p, q in (a, b, c): v.append(p + up * th * sg); w.append(q)
    for s in (0, 1):
        o = s * m * 3
        for i in range(m - 1):
            for q in range(2):
                a, b, c, e = o + i * 3 + q, o + i * 3 + q + 1, o + i * 3 + 4 + q, o + i * 3 + 3 + q
                f.append([a, b, c, e] if s == 0 else [a, b, c, e])
    k = m * 3; f += [[k - 3 + q, k - 2 + q, 2 * k - 2 + q, 2 * k - 3 + q] for q in range(2)]
    piece(v[:k], f[:2 * (m - 1)], name, w[:k], mirror=True, out=(0, 0, 1)); piece(v[k:], [[x - k for x in q] for q in f[2 * (m - 1):4 * (m - 1)]], name, w[k:], mirror=True, out=(0, 0, -1))
ts = [.08, .55, 1.0, 1.5, 2.0, 2.7]
for k in range(3):
    a = [(fp(k, t), fw(k, t)) for t in ts]; b = [(fp(k + 1, t), fw(k + 1, t)) for t in ts]; pull = [0, .02, .03, .06, .0, .0]; mid = []
    for i, ((p, w1), (q, w2)) in enumerate(zip(a, b)):
        c = (p + q) / 2; back_ = (W - c); c = c + back_ * (0 if i < 4 else (.08 if i == 4 else .22)); c = c - up * (.12 + .1 * min(i, 3)); mid.append((c, mixw((w1, .5), (w2, .5))))
    sheet(a, b, mid)
K, Rr = np.array(KNEE_TRAIL), np.array(ROOT_TRAIL); kw = mixw((Fo, .45), (A, .35), (Ch, .2)); rw = mixw((Ch, .55), ({"Body": 1.}, .45))
a = [(fp(3, t), fw(3, t)) for t in ts]; us = (0, .2, .42, .64, .84, 1.); b = [(E + (K - E) * u, mixw((Fo, .5), (A, .5)) if u == 0 else mixw((mixw((Fo, .5), (A, .5)), 1 - u), (kw, u))) for u in us]
mid = []
for i, ((p, w1), (q, w2)) in enumerate(zip(a, b)): c = (p + q) / 2; c = c + ((E + W) / 2 - c) * (.0 if i == 0 else (.18 if i == 5 else .04)) - up * .18 * min(i, 2) / 2; mid.append((c, mixw((w1, .5), (w2, .5))))
sheet(a, b, mid)
b2 = [(S + vec(.1, -.25, 0) + (Rr - S) * u, mixw((A, .35 * (1 - u)), (Ch, .65 + .35 * u - .3 * u), ({"Body": 1.}, .3 * u))) for u in us]; mid = []
for i, ((p, w1), (q, w2)) in enumerate(zip(b, b2)): c = (p + q) / 2; c = c + ((S + E) / 2 - c) * (.0 if i == 0 else (.16 if i == 5 else .0)) - up * .15 * min(i, 2) / 2; mid.append((c, mixw((w1, .5), (w2, .5))))
sheet(b, b2, mid)

# ---------------------------------------------------------------- one mesh, UVs, baked texture
V = np.array(V); V[:, 2] = lift(V[:, 2]); BV = V * (1, -1, 1); T = np.array(T); nT = len(T); print("TRIS", nT, "VERTS", len(V), {c: C.count(c) for c in sorted(set(C))})
me = bpy.data.meshes.new("Dragon"); me.from_pydata(BV.tolist(), [], T.tolist()); me.update(); ob = bpy.data.objects.new("Dragon", me); bpy.context.scene.collection.objects.link(ob)
own = np.array([i not in MIR for i in range(nT)])
SC = {"membrane": .55, "head": 1.5, "lid": 1.2, "eye": 2.2, "socket": 1.3, "tooth": .8, "mouth": .6, "tongue": .6}
tmp = me.copy(); tob = bpy.data.objects.new("uv", tmp); bpy.context.scene.collection.objects.link(tob); bm = bmesh.new(); bm.from_mesh(tmp); fi = bm.faces.layers.int.new("i"); bm.faces.ensure_lookup_table()
for i, f in enumerate(bm.faces): f[fi] = i
bmesh.ops.delete(bm, geom=[f for f in bm.faces if not own[f[fi]]], context="FACES"); bm.to_mesh(tmp); bm.free()
bpy.ops.object.select_all(action="DESELECT"); bpy.context.view_layer.objects.active = tob; tob.select_set(True); tmp.uv_layers.new(name="UVMap")
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(angle_limit=math.radians(80), island_margin=.0, correct_aspect=False); bpy.ops.object.mode_set(mode="OBJECT")
bm = bmesh.new(); bm.from_mesh(tmp); uvl = bm.loops.layers.uv.active; fi = bm.faces.layers.int["i"]; seen = set()        # scale whole islands by what they are
for f0 in bm.faces:
    if f0 in seen: continue
    st, isl = [f0], []; seen.add(f0)
    while st:
        f = st.pop(); isl.append(f)
        for l in f.loops:
            g = l.link_loop_radial_next
            if g.face not in seen and (g.link_loop_next[uvl].uv - l[uvl].uv).length < 1e-6 and (g[uvl].uv - l.link_loop_next[uvl].uv).length < 1e-6: seen.add(g.face); st.append(g.face)
    k = SC.get(C[f0[fi]], 1.)
    for f in isl:
        for l in f.loops: l[uvl].uv *= k
bm.to_mesh(tmp); bm.free(); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.pack_islands(margin=3 / R, margin_method="FRACTION", rotate=True, shape_method="CONCAVE"); bpy.ops.object.mode_set(mode="OBJECT")
UV = np.zeros((nT, 3, 2)); idx = [a.value for a in tmp.attributes["i"].data]; ul = tmp.uv_layers.active.data
for p, i in zip(tmp.polygons, idx):
    loc = {tuple(np.round(tmp.vertices[tmp.loops[l].vertex_index].co, 5)): tuple(ul[l].uv) for l in p.loop_indices}
    UV[i] = [loc[tuple(np.round(Vector(BV[x]), 5))] for x in T[i]]
for r, l in MIR.items(): UV[r] = UV[l][[0, 2, 1]]
bpy.data.objects.remove(tob); area = np.abs(np.linalg.det(np.stack([UV[own][:, 1] - UV[own][:, 0], UV[own][:, 2] - UV[own][:, 0]], 1))).sum() / 2; print("UV coverage", round(area, 3))
u = me.uv_layers.new(name="UVMap"); u.data.foreach_set("uv", UV.reshape(-1))
hx = lambda s: np.array([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)])
PAL = {"body": ("b9dce8 a8cfdf cfe9f0 b3dcda c3cae7 b0c6e1 c0d8ea abd4da d3d6ee def0f5 b1d5e4", 0), "head": ("c4e2ea afd6e1 d9eff3 b9e1da c8cdea e2edf5 b1c7e3", 0), "lid": ("afd6e1 b9d8e6 b1c7e3", 0), "horn": ("b2dbe5 cbebef 95c8db b0dadb cbd6ee 94badb", 0),
       "belly": ("e6efec dbe8e6 ecedf0 e1ede8 e9e6ee", 0), "arm": ("c9e4ec b7d6e6 d3e4f0 c2c8e6 b9dfe0", 0), "strut": ("869cc2 7f96be 93a7cd 9aa0ca 84a1c2", 0), "membrane": ("b4d2de b6d9db accddb b9cfe1 afd4da c1cde2 bfdae5", 0),
       "lip": ("9fb4cc a8b9d2 98b2c8", 0), "claw": ("b5b3d0 c6c6de a3a4c6", 0), "tooth": ("f3f6fa e6ecf4", 0), "mouth": ("4b4a70 555681", 0), "tongue": ("8d86bd 9c93c6", 0), "socket": ("47678c 52759a", 0), "eye": ("45d8f5 8cf0ff", 0)}
DEEP = {"body": .90, "head": .92, "lid": .88, "horn": .93, "arm": .91, "membrane": .92, "belly": .95}
nb = {}
for i, t in enumerate(T):
    for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])): nb.setdefault(tuple(sorted((tuple(np.round(V[a], 3)), tuple(np.round(V[b], 3))))), []).append(i)
P0, P1, P2 = (BV[T[:, k]] for k in range(3)); N = np.cross(P1 - P0, P2 - P0); AR = np.linalg.norm(N, axis=1) / 2; N /= AR[:, None] * 2 + 1e-12; CE = (P0 + P1 + P2) / 3
last = {}; col = np.zeros((nT, 3))
for i in range(nT):                                                              # neighbours never share a swatch
    if i in MIR: col[i] = col[MIR[i]]; last[i] = last[MIR[i]]; continue
    p = PAL[C[i]][0].split(); used = {last.get(q) for a, b in ((0, 1), (1, 2), (2, 0)) for q in nb[tuple(sorted((tuple(np.round(V[T[i][a]], 3)), tuple(np.round(V[T[i][b]], 3)))))]}
    q = [c for c in p if c not in used] or p; c = rnd.choice(q); last[i] = c; c = hx(c)
    if C[i] in DEEP: g = c.mean(); c = np.clip((g + (c - g) * 1.24) * DEEP[C[i]], 0, 1)
    col[i] = c * (1 + rnd.uniform(-.045, .045))
tree = BVHTree.FromPolygons(BV.tolist(), T.tolist()); dirs = []                    # ambient occlusion per corner
for k in range(48): z = 1 - (k + .5) / 48; a = k * 2.399963; r_ = math.sqrt(1 - z * z); dirs.append((math.cos(a) * r_, math.sin(a) * r_, z))
ao = np.ones((nT, 3))
for i in np.nonzero(own)[0]:
    n_ = Vector(N[i]); M = n_.to_track_quat("Z", "Y").to_matrix(); two = C[i] == "membrane"
    for k in range(3):
        o = Vector(BV[T[i][k]] * .86 + CE[i] * .14) + n_ * .02; s = 0
        for dv in dirs[::2]:
            hh_ = tree.ray_cast(o, M @ Vector(dv), 2.2)
            if hh_[0]: s += (1 - hh_[3] / 2.2) * (.35 if C[hh_[2]] == "membrane" else 1)
        ao[i, k] = 1 - s / 24
edge = np.zeros((nT, 3))                                                         # convex + , concave -
for key, fs in nb.items():
    if len(fs) != 2: continue
    a, b = fs; ang = math.degrees(math.acos(np.clip(N[a] @ N[b], -1, 1))); s = np.sign(N[a] @ (CE[a] - CE[b])) if ang > 4 else 0
    k = s * np.clip((ang - 8) / 30, 0, 1)
    for i in (a, b):
        for e in range(3):
            if {tuple(np.round(V[T[i][e]], 3)), tuple(np.round(V[T[i][(e + 1) % 3]], 3))} == set(key): edge[i, e] = k
SS = 3; R0 = R; R = R0 * SS                                                       # drawn 3x and averaged: no saw teeth between facets
img = np.zeros((R, R, 3)); hit = np.full((R, R), -1.); shade = np.array((.58, .68, .80))
for i in np.nonzero(own)[0]:
    p = UV[i] * R; lo_, hi_ = np.maximum(np.floor(p.min(0)).astype(int) - 2 * SS, 0), np.minimum(np.ceil(p.max(0)).astype(int) + 2 * SS, R - 1)
    gx, gy = np.meshgrid(np.arange(lo_[0], hi_[0] + 1) + .5, np.arange(lo_[1], hi_[1] + 1) + .5); dd = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
    if abs(dd) < 1e-9: continue
    l0 = ((p[1, 1] - p[2, 1]) * (gx - p[2, 0]) + (p[2, 0] - p[1, 0]) * (gy - p[2, 1])) / dd; l1 = ((p[2, 1] - p[0, 1]) * (gx - p[2, 0]) + (p[0, 0] - p[2, 0]) * (gy - p[2, 1])) / dd; ls = [l0, l1, 1 - l0 - l1]
    pxs = [abs(dd) / (np.linalg.norm(p[(k + 1) % 3] - p[(k + 2) % 3]) + 1e-9) for k in range(3)]; inn = np.minimum.reduce([l * s for l, s in zip(ls, pxs)]); ok = inn > -2.2 * SS       # distance inside, px
    sub = hit[lo_[1]:hi_[1] + 1, lo_[0]:hi_[0] + 1]; pr = np.where(inn >= 0, 1., inn / (10 * SS)); w_ = ok & (pr > np.where(sub == -1, -9, sub))
    if not w_.any(): continue
    lc = [np.clip(l, 0, 1) for l in ls]; g = sum(l * ao[i, k] for k, l in enumerate(lc)) / sum(lc); g = np.clip((g - .25) / .75, 0, 1) ** .8
    c = col[i] * (1 - (1 - g)[..., None] * (1 - shade) * {"eye": .3, "tooth": .35, "membrane": .5, "belly": .95, "lip": .8, "lid": .1}.get(C[i], 1.))
    c = c * (1 - .16 * max(0, -N[i][2]) * (1 - shade) / .32) if C[i] in ("body", "arm") else c          # undersides a step deeper
    st = math.sqrt(AR[i] / (abs(dd) / 2 + 1e-9))                                 # studs per texel
    for e in range(3):
        k = edge[i, e]; d_ = np.maximum(ls[(e + 2) % 3] * pxs[(e + 2) % 3], 0)
        if k > 0: a_ = (.35 if C[i] == "membrane" else 1) * k * (.42 * np.exp(-(d_ / (.8 * SS)) ** 2) + .07 * np.exp(-(d_ * st / .12) ** 2)); c = c + (1 - c) * a_[..., None]
        elif k < 0: c = c * (1 + k * .16 * np.exp(-(d_ / (1.4 * SS)) ** 2))[..., None]
    if C[i] == "eye": c = np.clip(c * 1.08, 0, 1)
    img[lo_[1]:hi_[1] + 1, lo_[0]:hi_[0] + 1][w_] = c[w_]; sub[w_] = pr[w_]
ms = (hit > -1).astype(float)[..., None]; bx = lambda q: q.reshape(R0, SS, R0, SS, -1).mean((1, 3)); mm = bx(ms); img = np.where(mm > 0, bx(img * ms) / np.maximum(mm, 1e-9), hx("b0cfe0")); R = R0
im = bpy.data.images.new("Dragon_Color", R, R); im.pixels.foreach_set(np.dstack([np.clip(img, 0, 1), np.ones((R, R))]).astype(np.float32).ravel()); im.filepath_raw = os.path.abspath("build/Dragon_Color.png"); im.file_format = "PNG"; im.save(); im.pack()
mt = bpy.data.materials.new("Dragon"); mt.use_nodes = True; nt = mt.node_tree; tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = im; bs = nt.nodes["Principled BSDF"]; nt.links.new(tx.outputs[0], bs.inputs["Base Color"]); bs.inputs["Roughness"].default_value = .75; me.materials.append(mt)
for n, _, _ in BONES: ob.vertex_groups.new(name=n)
for i, w in enumerate(Wt):
    for n, x in w.items(): ob.vertex_groups[n].add([i], x, "REPLACE")
ar = bpy.data.armatures.new("Rig"); ao_ = bpy.data.objects.new("Rig", ar); bpy.context.scene.collection.objects.link(ao_); bpy.context.view_layer.objects.active = ao_; bpy.ops.object.mode_set(mode="EDIT")
for n, p, q in BONES:                                                            # every bone upright and unrotated: pose axes = model axes
    e = ar.edit_bones.new(n); e.head = B(q); e.tail = B(q) + Vector((0, 0, .5)); e.roll = 0; e.parent = ar.edit_bones[p] if p else None; e.use_deform = True
bpy.ops.object.mode_set(mode="OBJECT"); ob.parent = ao_; m = ob.modifiers.new("Rig", "ARMATURE"); m.object = ao_
for o in (hi, lo): bpy.data.objects.remove(o)
np.savez("build/mesh.npz", V=V, T=T, UV=UV, N=N); json.dump(dict(weights=Wt, cls=C, bones=[(n, p, list(map(float, q))) for n, p, q in BONES]), open("build/rig.json", "w"))
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath("build/dragon.blend"), compress=True)
