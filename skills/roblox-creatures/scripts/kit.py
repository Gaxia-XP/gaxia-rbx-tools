# Soft Facet creature kit (see ../SKILL.md, "Soft Facet creatures from a view sheet").
# A creature script builds named parts from these pieces and calls export(); run.py then bakes and renders them.
# Points are (x, L, y): x sideways, L and y = pixels measured on the sheet's side view (L grows towards the nose,
# y grows down). setup(px_per_stud, L_origin, y_ground) maps them to studs: nose = -Y, up = Z.
# Colours: row() registers a ramp; each corner reads its row at t (0..1), so gradients survive the bake.
import bpy, bmesh, math, json
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
S, L0, Y0 = 27.0, 780.0, 417.0
parts, rows, marks = {}, [], []          # part name -> objects; ramp rows; painted marks

def setup(s, l0, y0):
    global S, L0, Y0
    S, L0, Y0 = s, l0, y0; bpy.ops.wm.read_factory_settings(use_empty=True)
def P(p): return Vector((p[0] / S, -(p[1] - L0) / S, (Y0 - p[2]) / S))
def U(v): return Vector((v.x * S, L0 - v.y * S, Y0 - v.z * S))
def rgb(h): return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
def mix(a, b, t): t = max(0, min(1, t)); return tuple(p + (q - p) * t for p, q in zip(a, b))
def lerp(a, b, t): return a + (b - a) * t
def ramp(st, v):
    if v <= st[0][0]: return st[0][1]
    for (a, ca), (b, cb) in zip(st, st[1:]):
        if v <= b: return mix(ca, cb, (v - a) / (b - a))
    return st[-1][1]
def row(*stops):
    """Register a colour ramp ((t, hex), ...) or one hex; returns its row number."""
    rows.append([(0, rgb(stops[0]))] if isinstance(stops[0], str) else [(t, rgb(c)) for t, c in stops]); return len(rows) - 1

def piece(part, verts, faces, r, t=None, mirror=False, bevel=0, smooth=False, sub=0):
    """t = None, f(x, L, y) -> 0..1, or one value per vertex: where each corner reads ramp row r."""
    first = None
    for sg in ((1, -1) if mirror else (1,)):
        bm = bmesh.new(); tl = bm.verts.layers.float.new("t"); vs = []
        for i, v in enumerate(verts):
            b = bm.verts.new(P((v[0] * sg, v[1], v[2]))); b[tl] = 0 if t is None else (t(abs(v[0]), v[1], v[2]) if callable(t) else t[i]); vs.append(b)
        for f in faces:
            try: bm.faces.new([vs[i] for i in f])
            except ValueError: pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > .8], offset=bevel / S, segments=1, affect="EDGES", profile=.5)
        uv = bm.loops.layers.uv.new("UVMap")
        for f in bm.faces:
            f.smooth = smooth
            for l in f.loops: l[uv].uv = (min(.996, max(.004, l.vert[tl])), (r + .5) / 64)
        me = bpy.data.meshes.new(part); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(part, me); bpy.context.scene.collection.objects.link(o)
        if sub:
            md = o.modifiers.new('s', 'SUBSURF'); md.levels = sub; md.uv_smooth = 'NONE'; m2 = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = m2
        parts.setdefault(part, []).append(o); first = first or o
    return first

def loft(rings, caps=(True, True)):
    n = len(rings[0]); v = [p for r in rings for p in r]
    f = [[i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j] for i in range(len(rings) - 1) for j in range(n)]
    if caps[0]: f.append(list(range(n)))
    if caps[1]: f.append(list(range((len(rings) - 1) * n, len(rings) * n)))
    return v, f
def oval(L, top, bot, hw, n=14, e=2.2):
    cy, hh = (top + bot) / 2, (bot - top) / 2; out = []
    for i in range(n):
        a = 2 * math.pi * (i + .5) / n; c, s = math.cos(a), math.sin(a)
        out.append((hw * math.copysign(abs(s) ** (2 / e), s), L, cy - hh * math.copysign(abs(c) ** (2 / e), c)))
    return out
def tube(part, pts, r, t=None, n=10, up=(0, 0, 1), flat=1.0, tip=(.62, .45), mirror=True, sub=0):
    """Faceted limb through (x, L, y, radius); tip = (end radius factor, how far it bulges past the end)."""
    C = [Vector(p[:3]) for p in pts]; rings = []
    for i, c in enumerate(C):
        d = (C[min(i + 1, len(C) - 1)] - C[max(i - 1, 0)]).normalized(); a = Vector(up); a = (a - d * a.dot(d)).normalized(); b = d.cross(a); R = pts[i][3]
        def ring(cc, q): return [tuple(cc + a * math.cos(2 * math.pi * (k + .5) / n) * q * flat + b * math.sin(2 * math.pi * (k + .5) / n) * q) for k in range(n)]
        if i == 0: rings.append(ring(c - d * R * tip[1], R * tip[0]))
        rings.append(ring(c, R))
        if i == len(C) - 1: rings.append(ring(c + d * R * tip[1], R * tip[0]))
    v, f = loft(rings); return piece(part, v, f, r, t, mirror=mirror, smooth=bool(sub), sub=sub)

class Skin:
    def __init__(self, *obs):
        v, f = [], []
        for o in obs: k = len(v); v += [x.co.copy() for x in o.data.vertices]; f += [[i + k for i in p.vertices] for p in o.data.polygons]
        self.t = BVHTree.FromPolygons(v, f)
    def hit(self, o, d):
        o2 = P(o); d2 = (P(Vector(o) + Vector(d)) - o2).normalized(); h = self.t.ray_cast(o2, d2)
        if h[0] is None: return None
        n = h[1] if h[1].dot(d2) < 0 else -h[1]; return U(h[0]), Vector((n.x, -n.y, -n.z))
def mark(skin, o, d, u, r, color, line=2.2, alpha=.75, fill=None, mirror=True, part="Body"):
    """Square outline painted into the baked texture, seen along direction d."""
    h = skin.hit(o, d)
    if not h: return
    for sg in ((1, -1) if mirror else (1,)):
        f = lambda v: [v[0] * sg / S, -v[1] / S, -v[2] / S]
        c = P((h[0].x * sg, h[0].y, h[0].z)); n = -Vector(d).normalized(); uu = Vector(u).normalized(); w = n.cross(uu)
        marks.append(dict(part=part, c=list(c), n=[x * S for x in f(n)], u=[x * S for x in f(uu)], w=[x * S for x in f(w)], r=r / S, line=line / S, color=rgb(color), alpha=alpha, fill=fill and rgb(fill)))

def plate(part, c, u, w, n, hu, hw, d, r, back=6, cut=.26, bev=.16, mirror=True):
    """Chamfered slab: octagon outline and a sloped rim."""
    c, u, w, n = map(Vector, (c, u, w, n)); k = min(hu, hw) * cut; s = min(hu, hw) * bev
    def octo(a, b, q):
        c3 = [(a, b - q), (a - q * .29, b - q * .29), (a - q, b)]; return c3 + [(-x, y) for x, y in c3[::-1]] + [(-x, -y) for x, y in c3] + [(x, -y) for x, y in c3[::-1]]
    v = [tuple(c + u * x + w * y + n * z) for pr, z in ((octo(hu, hw, k), -back), (octo(hu, hw, k), d - s), (octo(hu - s, hw - s, k * .8), d)) for x, y in pr]
    f = [list(range(12)), list(range(24, 36))] + [[a * 12 + i, a * 12 + (i + 1) % 12, a * 12 + 12 + (i + 1) % 12, a * 12 + 12 + i] for a in range(2) for i in range(12)]
    return piece(part, v, f, r, mirror=mirror)

def petal(part, base, tip, normal, width, thick, r, t0=0, t1=1, fat=.45, blunt=0, back=.7, mirror=True, root=.5):
    """Leaf with a centre ridge. blunt > 0 gives a rounded end."""
    b, t = Vector(base), Vector(tip); ax = t - b; ln = ax.length; ax.normalize(); n = Vector(normal); n = (n - ax * n.dot(ax)).normalized(); s = ax.cross(n)
    rs = [(0, root), (fat * .5, .86), (fat, 1), (fat + (1 - fat) * .5, .84), (fat + (1 - fat) * .84, .55), (1, blunt)] if blunt else [(0, root), (fat * .5, .84), (fat, 1), (fat + (1 - fat) * .42, .86), (fat + (1 - fat) * .78, .46)]
    v, tt = [], []
    for k, q in rs:
        m = b + ax * ln * k; h = thick * (.35 + .65 * q)
        v += [tuple(m + s * width * q), tuple(m + n * h), tuple(m - s * width * q), tuple(m - n * h * back)]; tt += [t0 + (t1 - t0) * k] * 4
    f = [[i * 4 + j, i * 4 + (j + 1) % 4, i * 4 + 4 + (j + 1) % 4, i * 4 + 4 + j] for i in range(len(rs) - 1) for j in range(4)] + [[0, 1, 2, 3]]; k = (len(rs) - 1) * 4
    if blunt: f.append([k, k + 1, k + 2, k + 3])
    else: v.append(tuple(t)); tt.append(t1); f += [[k + j, k + (j + 1) % 4, k + 4] for j in range(4)]
    return piece(part, v, f, r, tt, mirror=mirror)

def blade(part, outline, half, rim, r, t, thin=.3, mirror=False):
    """Upright slab in the L-y plane with wide chamfers."""
    pts = [Vector(p) for p in outline]; ar = sum(a.x * b.y - b.x * a.y for a, b in zip(pts, pts[1:] + pts[:1])); sg = 1 if ar > 0 else -1; ins = []
    for i, p in enumerate(pts):
        e1, e2 = (p - pts[i - 1]).normalized(), (pts[(i + 1) % len(pts)] - p).normalized(); n1, n2 = Vector((-e1.y, e1.x)) * sg, Vector((-e2.y, e2.x)) * sg; h = n1 + n2
        ins.append(p + (h / max(.5, h.dot(n1)) if h.length > 1e-3 else n1) * rim)
    v = [(x, p.x, p.y) for ps, x in ((ins, half), (pts, half * thin), (pts, -half * thin), (ins, -half)) for p in ps]; k = len(pts)
    f = [list(range(k)), list(range(3 * k, 4 * k))] + [[a * k + i, a * k + (i + 1) % k, a * k + k + (i + 1) % k, a * k + k + i] for a in range(3) for i in range(k)]
    return piece(part, v, f, r, t, mirror=mirror)

def fan(part, bases, tips, side, lateral, r, bow=(0, 0, 0), m=5, thick=(2, 4), mirror=False, lift=.05):
    """Pleated fin; lateral(i, k, n) = sideways offset of ray i at k = 0 root .. 1 edge."""
    side, bow = Vector(side).normalized(), Vector(bow); n = len(tips); q = [Vector(b) for b in bases]; fr, bk, tt = [], [], []
    for i in range(n):
        u = i / (n - 1) * (len(q) - 1); z = min(int(u), len(q) - 2); b = q[z].lerp(q[z + 1], u - z); t = Vector(tips[i]); ln = (t - b).length
        for j in range(m + 1):
            k = j / m; p = b.lerp(t, k) + bow * 4 * k * (1 - k) * ln + side * lateral(i, k, n); h = lerp(thick[0], thick[1], k)
            fr.append(p + side * h); bk.append(p - side * h); tt.append(min(1, max(0, k + (lift if i % 2 else -lift) * (k > .05))))
    w = m + 1; N = n * w; v = [tuple(p) for p in fr + bk]; f = []
    for i in range(n - 1):
        for j in range(m): a = i * w + j; f += [[a, a + 1, a + w + 1, a + w], [N + a, N + a + w, N + a + w + 1, N + a + 1]]
    rim = list(range(w)) + [i * w + m for i in range(1, n)] + [(n - 1) * w + j for j in range(m - 1, -1, -1)] + [i * w for i in range(n - 2, 0, -1)]
    f += [[rim[i], rim[(i + 1) % len(rim)], N + rim[(i + 1) % len(rim)], N + rim[i]] for i in range(len(rim))]
    return piece(part, v, f, r, tt + tt, mirror=mirror)

def export(out, name, bake, soft):
    """bake = {part: bake_edge_style.py options}; soft = {part: bevel width in studs (rounded after the bake), or
    -angle (shade smooth up to that angle, crisp above)}. Parts not in soft keep their baked faces as they are."""
    W, H = 256, 512; a = np.ones((H, W, 4), np.float32)
    for i, st in enumerate(rows):
        for x in range(W): a[i * 8:i * 8 + 8, x, :3] = ramp(st, x / (W - 1))
    img = bpy.data.images.new("ramps", W, H); img.pixels.foreach_set(a.ravel()); img.filepath_raw = f"{out}/raw/{name}_ramps.png"; img.file_format = "PNG"; img.save()
    mat = bpy.data.materials.new("m"); mat.use_nodes = True; nt = mat.node_tree; tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = img; nt.links.new(tx.outputs[0], nt.nodes["Principled BSDF"].inputs["Base Color"])
    for part, obs in parts.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in obs: o.data.materials.append(mat); o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1: bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active; bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges)
        bd = sorted(math.degrees(e.calc_face_angle(0)) for e in bm.edges if len(e.link_faces) == 2); tri = sum(len(f.verts) - 2 for f in bm.faces); bm.to_mesh(o.data); bm.free()
        vis = [b for b in bd if b > 4]; print(f"BUILT {name}_{part} tris {tri} bend p50 {vis[len(vis)//2]:.0f} p75 {vis[len(vis)*3//4]:.0f}")
        bpy.ops.export_scene.gltf(filepath=f"{out}/raw/{name}_{part}.glb", use_selection=True, export_format="GLB")
    json.dump(dict(marks=marks, parts=list(parts), bake=bake, soft=soft), open(f"{out}/raw/{name}.json", "w"))
