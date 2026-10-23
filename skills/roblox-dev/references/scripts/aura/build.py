# Builds "rendering trick" aura accessories (A flicker hearts, B see-through bubbles, C half-flipped crystal wings).
# Approved by the owner 2026-10-23; playbook: ../../aura-ugc.md
#
#   blender.exe -b --factory-startup -P build.py -- <out_dir> <A|B|C|all> [style.json]
#
# Per item it writes into <out_dir>/<name>/ : <name>.glb, <name>.fbx, <name>.blend, <name>_texture.png,
# <name>_info.json (tris, bounds + slack for Normal/Slender/Classic, attachment offset, checks) and the
# renders (catalog, front, 34, side, back; A also 34_frame2 + the GAP fallback; C also the optional solid variant
# when "variant_solid" is non-empty).
# Units: 1 Blender unit = 1 stud, Z up, avatar faces -Y. Roblox axes = (-bx, bz, by).
# NOTHING is uploaded or imported anywhere. Every number lives in PARAMS; style.json is deep-merged over it
# (give only the keys you change). Approved styles: styles/*.json.
import bpy, bmesh, math, sys, os, json, random
import numpy as np
from mathutils import Vector, Matrix

PARAMS = {
    "render": {"res": 800, "samples": 32, "background": [222, 222, 232], "catalog_bg": [236, 236, 242],
               "sun_energy": 3.0, "preview_emit": 0.15},
    "tex_size": 1024,
    "attachments": {"NeckAttachment": [0, 0, 4.0], "BodyBackAttachment": [0, 0.5, 3.2]},
    # create.roblox.com/docs/art/accessories/specifications  (W x H x D studs, centred on the attachment;
    # Back depth is off-centre 1/3 front, 2/3 behind - stated for Normal 1.623/3.246, assumed same ratio for the others)
    "bounds": {
        "Shoulder_Neck": {"Normal": [6.90, 3.68, 3.24], "Slender": [6.05, 3.39, 2.88], "Classic": [7.0, 3.0, 3.0]},
        "Back": {"Normal": [9.86, 8.59, 4.87], "Slender": [8.64, 7.91, 4.32], "Classic": [10.0, 7.0, 4.5]},
    },
    "back_depth_front_share": 1.0 / 3.0,
    # Thick-hair envelope (measured on thick best-seller hair, "thick" radial): <= 1.01 stud from the head axis
    # between neck+0 and neck+1.9; max envelope 1.37. Head-area aura geometry should stay outside it.
    "hair": {"thick_radius": 1.01, "max_radius": 1.37, "z_from_neck": [0.0, 1.9]},
    "A": {
        "name": "A_holo_glitch_hearts", "attachment": "NeckAttachment", "bounds": "Shoulder_Neck", "head_area": True,
        "seed": 7, "jitter_deg": 4, "heart_segments": 32, "heart_thickness": 0.07, "gap_fallback": 0.003,
        "samples": 1,  # 1 TAA sample so Eevee does not average the z-fight away
        "hearts": [[-1.5, -0.15, 0.85, 0.62, 14], [1.55, -0.05, 0.92, 0.66, -12], [-2.3, 0.1, 0.25, 0.5, 24],
                   [2.35, 0.05, 0.32, 0.52, -20], [-1.15, -0.5, 1.28, 0.27, 8], [1.2, -0.45, 1.3, 0.25, -10],
                   [-2.62, 0.25, -0.85, 0.36, 30], [2.64, 0.25, -0.65, 0.4, -28]],
        "sparkles": [[-1.95, -0.2, 1.2, 0.12], [1.98, -0.1, 1.25, 0.13], [-2.8, 0.2, -0.2, 0.1],
                     [2.85, 0.2, -0.1, 0.11], [-1.25, -0.2, 0.62, 0.09], [1.25, -0.25, 0.68, 0.09]],
        "atlas": {"pink": [0, 0.5, 0.5, 1], "cyan": [0.5, 0.5, 1, 1], "pink_rim": [0, 0.375, 0.5, 0.5],
                  "cyan_rim": [0.5, 0.375, 1, 0.5], "mix_rim": [0, 0.25, 0.5, 0.375], "sparkle": [0, 0, 0.25, 0.25],
                  "mix": [0.5, 0, 0.875, 0.375]},
        "colors": {"pink": [[255, 140, 200], [255, 175, 225], [215, 165, 255]],
                   "cyan": [[120, 230, 255], [165, 255, 230], [185, 200, 255]],
                   "pink_rim": [255, 205, 232], "cyan_rim": [200, 248, 255]},
        "camera": {"target": [0, 0, 4.4], "dist": 9.5, "lens": 55, "elev": 8,
                   "catalog": {"az": 0, "elev": 22, "dist": 10.0, "target": [0, 0, 4.3]}},
    },
    "B": {
        "name": "B_dream_bubbles", "attachment": "NeckAttachment", "bounds": "Shoulder_Neck", "head_area": True,
        "seed": 3, "jitter_deg": 6, "bubble_subdiv": 3, "core_scale": 0.5, "core_thick_k": 0.42, "heart_core_segments": 32,
        "puff_angles": [-60, -30, 0, 30, 60],
        "bubbles": [[-1.62, -0.1, 0.82, 0.5, "star"], [1.65, 0.0, 0.92, 0.47, "heart"],
                    [-2.52, 0.2, -0.3, 0.4, "heart"], [2.52, 0.15, -0.1, 0.42, "star"],
                    [-1.2, -0.62, 1.24, 0.2, "star"]],
        "atlas": {"wall": [0, 0.5, 0.5, 1], "star": [0.5, 0.5, 1, 1], "heart": [0, 0, 0.5, 0.5]},
        "colors": {"wall": [[150, 228, 255], [200, 185, 255], [255, 190, 228], [255, 222, 200]],
                   "star": [[255, 236, 150], [255, 196, 92]], "heart": [[255, 160, 205], [242, 92, 158]]},
        "camera": {"target": [0, 0, 4.4], "dist": 9.5, "lens": 55, "elev": 8,
                   "catalog": {"az": 0, "elev": 22, "dist": 10.0, "target": [0, 0, 4.3]}},
    },
    "C": {
        "name": "C_phantom_crystal_wings", "attachment": "BodyBackAttachment", "bounds": "Back", "head_area": False,
        "seed": 11, "jitter_deg": 3, "sides": 6, "depth_k": 0.7, "core_k": 0.6,
        "rings": [[0.18, 0.92], [0.5, 1.0], [0.82, 0.78]],   # (t along length, radius factor)
        "root": [0.35, 0.65, 0.45], "back_tilt": 0.18,
        # angle deg (from +X toward +Z), length, radius, y offset
        "feathers": [[78, 2.4, 0.30, -0.05], [58, 3.0, 0.36, 0.05], [38, 3.25, 0.38, 0.15], [18, 3.0, 0.34, 0.2],
                     [-2, 2.5, 0.3, 0.2], [-22, 1.9, 0.26, 0.15], [-42, 1.3, 0.22, 0.1]],
        "coverts": [[68, 1.2, 0.2, -0.15], [46, 1.4, 0.22, -0.12], [26, 1.3, 0.2, -0.08], [6, 1.1, 0.18, -0.04]],
        "solid": [],                  # main build: these feather indices (per wing) stay solid (not half-flipped)
        "variant_solid": [0, 2, 6],   # optional extra build "<name>_OPTIONAL_solid_outline"; [] or null = skip
        "atlas": {"outer": [0, 0.5, 0.5, 1], "inner": [0.5, 0.5, 1, 1], "gem": [0, 0, 0.5, 0.5]},
        "colors": {"outer": [[178, 208, 255], [242, 250, 255]], "inner": [[105, 78, 200], [205, 165, 255]],
                   "gem": [[255, 175, 228], [232, 80, 175]]},
        "camera": {"target": [0, 0.8, 3.8], "dist": 13, "lens": 50, "elev": 10,
                   "catalog": {"az": 200, "elev": 14, "dist": 10.5, "target": [0, 1.0, 4.4]}},
    },
}

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) < 2 or argv[1] not in ("A", "B", "C", "all"):
    sys.exit("usage: blender -b --factory-startup -P build.py -- <out_dir> <A|B|C|all> [style.json]")
OUT = os.path.abspath(argv[0])
WHICH = argv[1]


def deep_merge(base, over):
    for k, v in over.items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            deep_merge(base[k], v)
        else:
            base[k] = v


if len(argv) > 2:
    with open(argv[2], encoding="utf-8-sig") as fh:
        deep_merge(PARAMS, json.load(fh))
R = PARAMS["render"]
DUMMY_BOXES = []   # (min, max) world AABBs of the stand-in, for the body-intersection check


def lin(c):
    return tuple((v / 255.0) ** 2.2 for v in c)


def att(name):
    return Vector(PARAMS["attachments"][name])


# ------------------------------------------------------------------ scene
def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights, bpy.data.images):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)
    DUMMY_BOXES.clear()


def setup_scene(samples):
    sc = bpy.context.scene
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            pass
    sc.render.resolution_x = sc.render.resolution_y = R["res"]
    sc.render.resolution_percentage = 100
    sc.eevee.taa_render_samples = samples
    try:
        sc.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    w = sc.world or bpy.data.worlds.new("W")
    sc.world = w
    if w.node_tree is None:
        try:
            w.use_nodes = True
        except Exception:
            pass
    nt = w.node_tree
    bg = next((n for n in nt.nodes if n.type == "BACKGROUND"), None)
    if bg is None:
        bg = nt.nodes.new("ShaderNodeBackground")
        out = next((n for n in nt.nodes if n.type == "OUTPUT_WORLD"), None) or nt.nodes.new("ShaderNodeOutputWorld")
        nt.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs[1].default_value = 1.0
    ld = bpy.data.lights.new("Sun", "SUN")
    ld.energy = R["sun_energy"]
    sun = bpy.data.objects.new("Sun", ld)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    sc.collection.objects.link(sun)
    return bg


def set_bg(bg, rgb):
    bg.inputs[0].default_value = (*lin(rgb), 1)


def plain_material(name, rgb, rough=0.8):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*lin(rgb), 1)
    b.inputs["Roughness"].default_value = rough
    return m


def textured_material(name, img_path):
    """One material, one texture. Backface culling ON = Roblox MeshPart DoubleSided=false."""
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(img_path, check_existing=False)
    tex.interpolation = "Linear"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = R["preview_emit"]
    b.inputs["Roughness"].default_value = 0.45
    m.use_backface_culling = True
    return m


def set_emit(m, v):
    next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"].default_value = v


def box(name, center, size, mat, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(center)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if bevel:
        md = o.modifiers.new("bev", "BEVEL")
        md.width, md.segments = bevel, 3
    c, s = Vector(center), Vector(size) / 2
    DUMMY_BOXES.append((name, c - s, c + s))
    return o


def dummy():
    """Block R15 stand-in (~5.2 studs): Head 1.2^3 at z 4.0-5.2, UpperTorso 2x1x1.6, arms/legs 1x1x2."""
    g = plain_material("Dummy", (150, 150, 156))
    eye = plain_material("Eye", (40, 40, 48), 0.6)
    objs = [box("Head", (0, 0, 4.6), (1.2, 1.2, 1.2), g, 0.22), box("UpperTorso", (0, 0, 3.2), (2, 1, 1.6), g, 0.05),
            box("LowerTorso", (0, 0, 2.2), (2, 1, 0.4), g, 0.05)]
    for s in (-1, 1):
        objs += [box("Arm", (1.5 * s, 0, 3.0), (0.98, 0.98, 2), g, 0.06), box("Leg", (0.5 * s, 0, 1.0), (0.98, 0.98, 2), g, 0.06)]
        e = box("Eye", (0.22 * s, -0.6, 4.72), (0.12, 0.04, 0.2), eye)
        DUMMY_BOXES.pop()
        objs.append(e)
    return objs


def camera_orbit(cfg, az, elev=None, dist=None, target=None, lens=None):
    elev = cfg["elev"] if elev is None else elev
    dist = cfg["dist"] if dist is None else dist
    target = Vector(cfg["target"] if target is None else target)
    a, e = math.radians(az), math.radians(elev)
    loc = target + dist * Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    cd = bpy.data.cameras.new("Cam")
    cd.lens = lens or cfg["lens"]
    c = bpy.data.objects.new("Cam", cd)
    bpy.context.scene.collection.objects.link(c)
    c.location = loc
    c.rotation_euler = (target - loc).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = c


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("WROTE", path)


# ------------------------------------------------------------------ mesh builder with UV regions + tags
class Builder:
    """One bmesh per item. Each face records local (s,t) per vertex and an atlas rect; UVs are written at
    the end so rects can still change (e.g. after a half-flip). Face int layers tag trick pairs."""

    def __init__(self, atlas):
        self.bm = bmesh.new()
        self.atlas = atlas
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.tg = self.bm.faces.layers.int.new("trick_group")
        self.ly = self.bm.faces.layers.int.new("trick_layer")
        self.recs = {}

    def face(self, verts, st, rect, tg=0, ly=0, smooth=False):
        f = self.bm.faces.new(verts)
        self.recs[f] = [dict(zip(verts, st)), rect]
        f[self.tg], f[self.ly], f.smooth = tg, ly, smooth
        return f

    def tag(self, f, st_of_vert, rect, tg=0, ly=0, smooth=False):
        self.recs[f] = [{v: st_of_vert[v] for v in f.verts}, rect]
        f[self.tg], f[self.ly], f.smooth = tg, ly, smooth

    def finalize_uv(self, inset=0.03):
        for f, (st, rect) in self.recs.items():
            u0, v0, u1, v1 = self.atlas[rect]
            for loop in f.loops:
                s, t = st[loop.vert]
                s = inset + min(max(s, 0), 1) * (1 - 2 * inset)
                t = inset + min(max(t, 0), 1) * (1 - 2 * inset)
                loop[self.uv].uv = (u0 + s * (u1 - u0), v0 + t * (v1 - v0))


def heart_outline(n, size):
    """Classic parametric heart, resampled at EQUAL ARC LENGTH (n even; point 0 = top notch, n/2 = bottom tip).
    Sampling by t crowds near-collinear points at the notch and tip, and ear-clipping then folds slivers over
    each other (a self z-fight)."""
    dense = []
    for i in range(4000):
        t = 2 * math.pi * i / 4000
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        dense.append(Vector((x / 32 * size, (y + 2.5) / 32 * size)))
    cum = [0.0]
    for i in range(1, len(dense) + 1):
        cum.append(cum[-1] + (dense[i % len(dense)] - dense[i - 1]).length)
    total, pts, k = cum[-1], [], 0
    for j in range(n):
        target = total * j / n
        while cum[k + 1] < target:
            k += 1
        f = (target - cum[k]) / max(cum[k + 1] - cum[k], 1e-12)
        p = dense[k].lerp(dense[(k + 1) % len(dense)], f)
        pts.append((p.x, p.y))
    return pts


def star_outline(points, r_out, r_in, sub=1):
    base = [(math.cos(math.pi / 2 + math.pi * i / points) * (r_out if i % 2 == 0 else r_in),
             math.sin(math.pi / 2 + math.pi * i / points) * (r_out if i % 2 == 0 else r_in)) for i in range(points * 2)]
    out = []
    for i, p in enumerate(base):
        q = base[(i + 1) % len(base)]
        for k in range(sub + 1):
            f = k / (sub + 1)
            out.append((p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f))
    return out


def offset_outline(pts, d):
    """Grow a CCW-or-CW closed outline by d (miter offset)."""
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    sgn = -1 if area < 0 else 1
    out = []
    for i in range(n):
        p0, p1, p2 = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % n])
        e1, e2 = (p1 - p0).normalized(), (p2 - p1).normalized()
        n1, n2 = Vector((e1.y, -e1.x)) * sgn, Vector((e2.y, -e2.x)) * sgn
        m = (n1 + n2)
        m = m.normalized() if m.length > 1e-6 else n1
        k = d / max(m.dot(n1), 0.3)
        out.append(tuple(p1 + m * k))
    return out


def norm_st(outline):
    xs, ys = [p[0] for p in outline], [p[1] for p in outline]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    span = max(max(xs) - min(xs), max(ys) - min(ys))
    return lambda x, y: ((x - cx) / span + 0.5, (y - cy) / span + 0.5)


def ear_clip(pts):
    """Plain ear clipping of a simple 2D polygon -> list of index triples, CCW. (bmesh's ngon triangulation
    folded overlapping slivers on the heart: triangle area 0.565 vs polygon 0.547.)"""
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    idx = list(range(n)) if area > 0 else list(reversed(range(n)))
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    def inside(p, a, b, c):
        return cross(a, b, p) > 1e-12 and cross(b, c, p) > 1e-12 and cross(c, a, p) > 1e-12
    tris = []
    while len(idx) > 3:
        best = None
        for k in range(len(idx)):
            i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            a, b, c = pts[i0], pts[i1], pts[i2]
            if cross(a, b, c) <= 1e-12:
                continue
            if any(inside(pts[j], a, b, c) for j in idx if j not in (i0, i1, i2)):
                continue
            # prefer the fattest ear (avoids slivers)
            e = [math.dist(a, b), math.dist(b, c), math.dist(c, a)]
            q = cross(a, b, c) / (max(e) ** 2)
            if best is None or q > best[0]:
                best = (q, k, (i0, i1, i2))
        if best is None:
            raise RuntimeError("ear_clip failed (polygon not simple?)")
        tris.append(best[2])
        idx.pop(best[1])
    tris.append(tuple(idx))
    return tris


def slab(b, outline, thick, xf, cap_rect, rim_rect, tg=0, ly=0, fan=True, flip_diag=False, st_from=None):
    """Closed extrusion of a 2D outline (x, up), thickness along local Y, faces -Y. fan: caps fanned around a
    centre vertex; else ear-clipped. Caps UV-planar into cap_rect, side wall unrolled into rim_rect."""
    n = len(outline)
    st = st_from or norm_st(outline)
    fr = [b.bm.verts.new(xf @ Vector((x, -thick / 2, y))) for x, y in outline]
    br = [b.bm.verts.new(xf @ Vector((x, thick / 2, y))) for x, y in outline]
    cap_st = {}
    for (x, y), vf, vb in zip(outline, fr, br):
        cap_st[vf] = st(x, y)
        cap_st[vb] = (1 - st(x, y)[0], st(x, y)[1])   # back cap mirrored so it reads correctly from behind
    faces = []
    if fan:
        cx, cy = sum(p[0] for p in outline) / n, sum(p[1] for p in outline) / n
        cf, cb = b.bm.verts.new(xf @ Vector((cx, -thick / 2, cy))), b.bm.verts.new(xf @ Vector((cx, thick / 2, cy)))
        cap_st[cf], cap_st[cb] = st(cx, cy), (1 - st(cx, cy)[0], st(cx, cy)[1])
        for i in range(n):
            j = (i + 1) % n
            faces.append(b.face((cf, fr[j], fr[i]), [cap_st[cf], cap_st[fr[j]], cap_st[fr[i]]], cap_rect, tg, ly))
            faces.append(b.face((cb, br[i], br[j]), [cap_st[cb], cap_st[br[i]], cap_st[br[j]]], cap_rect, tg, ly))
    else:
        for i0, i1, i2 in ear_clip(outline):
            for ring in (fr, br):
                vs = (ring[i0], ring[i1], ring[i2])
                faces.append(b.face(vs, [cap_st[v] for v in vs], cap_rect, tg, ly))
    for i in range(n):
        j = (i + 1) % n
        si, sj = i / n, (i + 1) / n
        a, bb, c, d = fr[i], fr[j], br[j], br[i]
        sa, sb, sc, sd = (si, 0), (sj, 0), (sj, 1), (si, 1)
        if flip_diag:
            faces.append(b.face((a, bb, d), [sa, sb, sd], rim_rect, tg, ly))
            faces.append(b.face((bb, c, d), [sb, sc, sd], rim_rect, tg, ly))
        else:
            faces.append(b.face((a, bb, c), [sa, sb, sc], rim_rect, tg, ly))
            faces.append(b.face((a, c, d), [sa, sc, sd], rim_rect, tg, ly))
    bmesh.ops.recalc_face_normals(b.bm, faces=faces)
    return faces


def puffy(b, outline, thick, xf, rect, angles):
    """Inflated 'puffy sticker' solid: rings of the outline shrunk toward the centre, closed by centre points."""
    n = len(outline)
    st = norm_st(outline)
    cx, cy = sum(p[0] for p in outline) / n, sum(p[1] for p in outline) / n
    rings, stmap = [], {}
    for a in angles:
        k = 0.35 + 0.65 * math.cos(math.radians(a))
        y = thick / 2 * math.sin(math.radians(a))
        ring = []
        for x, z in outline:
            px, pz = cx + (x - cx) * k, cy + (z - cy) * k
            v = b.bm.verts.new(xf @ Vector((px, y, pz)))
            stmap[v] = st(px, pz) if y <= 0 else (1 - st(px, pz)[0], st(px, pz)[1])
            ring.append(v)
        rings.append(ring)
    cf, cb = b.bm.verts.new(xf @ Vector((cx, -thick / 2, cy))), b.bm.verts.new(xf @ Vector((cx, thick / 2, cy)))
    stmap[cf], stmap[cb] = st(cx, cy), (1 - st(cx, cy)[0], st(cx, cy)[1])
    faces = []
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            q = (r0[i], r0[j], r1[j], r1[i])
            faces.append(b.face(q, [stmap[v] for v in q], rect, smooth=True))
    for i in range(n):
        j = (i + 1) % n
        t1, t2 = (cf, rings[0][j], rings[0][i]), (cb, rings[-1][i], rings[-1][j])
        faces.append(b.face(t1, [stmap[v] for v in t1], rect, smooth=True))
        faces.append(b.face(t2, [stmap[v] for v in t2], rect, smooth=True))
    bmesh.ops.recalc_face_normals(b.bm, faces=faces)
    return faces


def sphere(b, center, r, subdiv, rect, smooth=True, invert=False):
    """Icosphere copied in from its own temp bmesh (create_icosphere in a shared bmesh altered faces
    made by earlier calls). invert=True is the SEE-THROUGH shell: every normal inward, still watertight."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdiv, radius=r)
    vmap = {v: b.bm.verts.new(Vector(center) + v.co) for v in tmp.verts}
    faces = []
    for tf in tmp.faces:
        vs = [vmap[v] for v in tf.verts]
        if invert:
            vs.reverse()
        st = [(((v.co - center).x / r + 1) / 2, ((v.co - center).z / r + 1) / 2) for v in vs]
        faces.append(b.face(vs, st, rect, smooth=smooth))
    tmp.free()
    return faces


def place(loc, yaw=0.0, roll=0.0, pitch=0.0):
    return (Matrix.Translation(Vector(loc)) @ Matrix.Rotation(math.radians(yaw), 4, "Z")
            @ Matrix.Rotation(math.radians(pitch), 4, "X") @ Matrix.Rotation(math.radians(roll), 4, "Y"))


# ------------------------------------------------------------------ texture painting (numpy, sRGB values)
def ramp(x, stops):
    x = np.clip(x, 0, 1)
    stops = np.array(stops, dtype=float) / 255.0
    pos = np.linspace(0, 1, len(stops))
    return np.stack([np.interp(x, pos, stops[:, c]) for c in range(3)], -1)


def region(img, rect, N, fn):
    u0, v0, u1, v1 = rect
    x0, x1, y0, y1 = int(u0 * N), int(u1 * N), int(v0 * N), int(v1 * N)
    s = (np.arange(x1 - x0) + 0.5) / (x1 - x0)
    t = (np.arange(y1 - y0) + 0.5) / (y1 - y0)
    S, T = np.meshgrid(s, t)
    img[y0:y1, x0:x1, :3] = np.clip(fn(S, T), 0, 1)


def mix(a, b, w):
    return a * (1 - w[..., None]) + b * w[..., None]


def glitter(col, S, T, rng, density, strength=0.8):
    m = rng.random(S.shape) < density
    return mix(col, np.ones_like(col), m * strength)


def holo(stops, seed):
    def fn(S, T):
        rng = np.random.default_rng(seed)
        g = 0.6 * S + 0.4 * T + 0.08 * np.sin(2 * np.pi * (2 * S - T))
        col = ramp(g, stops)
        band = (0.5 + 0.5 * np.sin(2 * np.pi * 3 * (0.8 * S + 0.6 * T) + 1.5 * np.sin(2 * np.pi * T))) ** 6
        col = mix(col, np.ones_like(col), 0.35 * band)
        return glitter(col, S, T, rng, 0.004)
    return fn


def paint_A(P, N):
    C, A = P["colors"], P["atlas"]
    img = np.ones((N, N, 4))
    region(img, A["pink"], N, holo(C["pink"], 1))
    region(img, A["cyan"], N, holo(C["cyan"], 2))
    region(img, A["mix"], N, lambda S, T: mix(holo(C["pink"], 3)(S, T), holo(C["cyan"], 4)(S, T),
                                                (0.5 + 0.5 * np.sin(2 * np.pi * 2.5 * (S + 0.7 * T))) ** 2))
    pr, cr = np.array(C["pink_rim"]) / 255, np.array(C["cyan_rim"]) / 255
    region(img, A["pink_rim"], N, lambda S, T: mix(np.broadcast_to(pr, S.shape + (3,)), np.ones(S.shape + (3,)), 0.25 * T))
    region(img, A["cyan_rim"], N, lambda S, T: mix(np.broadcast_to(cr, S.shape + (3,)), np.ones(S.shape + (3,)), 0.25 * T))
    region(img, A["mix_rim"], N, lambda S, T: mix(np.broadcast_to(pr, S.shape + (3,)), np.broadcast_to(cr, S.shape + (3,)),
                                                    0.5 + 0.5 * np.sin(2 * np.pi * 4 * S)))
    region(img, A["sparkle"], N, lambda S, T: ramp(1 - np.hypot(S - 0.5, T - 0.5) * 2, [[255, 240, 200], [255, 255, 255]]))
    return img


def paint_B(P, N):
    C, A = P["colors"], P["atlas"]
    img = np.ones((N, N, 4))

    def wall(S, T):
        r = np.hypot(S - 0.5, T - 0.5) * 2
        col = ramp(T + 0.1 * np.sin(2 * np.pi * (1.7 * S + 0.6 * T)), C["wall"])
        film = (0.5 + 0.5 * np.sin(2 * np.pi * (3 * T + 0.3 * np.sin(2 * np.pi * 2 * S)))) * 0.22
        col = mix(col, ramp(1 - T, C["wall"]), film)
        col = mix(col, np.ones_like(col), 0.6 * np.clip((r - 0.7) / 0.3, 0, 1) ** 1.5)       # bright rim
        hl = 0.85 * np.exp(-((S - 0.32) ** 2 + (T - 0.7) ** 2) / 0.004) + 0.6 * np.exp(-((S - 0.42) ** 2 + (T - 0.8) ** 2) / 0.0012)
        return mix(col, np.ones_like(col), np.clip(hl, 0, 1))

    def core(stops):
        def fn(S, T):
            col = ramp(1 - T, stops)
            return mix(col, np.ones_like(col), np.clip(0.75 * np.exp(-((S - 0.38) ** 2 + (T - 0.68) ** 2) / 0.008), 0, 1))
        return fn
    region(img, A["wall"], N, wall)
    region(img, A["star"], N, core(C["star"]))
    region(img, A["heart"], N, core(C["heart"]))
    return img


def paint_C(P, N):
    C, A, n = P["colors"], P["atlas"], P["sides"]
    img = np.ones((N, N, 4))

    def crystal(stops, seed, tipglow):
        def fn(S, T):
            rng = np.random.default_rng(seed)
            col = ramp(T ** 0.8, stops)
            facet = np.floor(S * n) % 3 - 1
            col = col * (1 + 0.07 * facet[..., None])
            col = mix(col, np.ones_like(col), 0.18 * (0.5 + 0.5 * np.sin(2 * np.pi * (S * n * 3) + 4 * T)) ** 8)
            col = mix(col, np.ones_like(col), tipglow * np.clip((T - 0.85) / 0.15, 0, 1))
            return glitter(col, S, T, rng, 0.002, 0.6)
        return fn

    def gem(S, T):
        r = np.hypot(S - 0.5, T - 0.5) * 2
        col = ramp(r, C["gem"])
        return mix(col, np.ones_like(col), np.clip(0.8 * np.exp(-((S - 0.4) ** 2 + (T - 0.65) ** 2) / 0.006), 0, 1))
    region(img, A["outer"], N, crystal(C["outer"], 5, 0.5))
    region(img, A["inner"], N, crystal(C["inner"], 6, 0.2))
    region(img, A["gem"], N, gem)
    return img


def save_texture(img, path):
    N = img.shape[0]
    im = bpy.data.images.new(os.path.basename(path), N, N, alpha=False)
    im.pixels.foreach_set(img.astype(np.float32).ravel())
    im.filepath_raw = path
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)


# ------------------------------------------------------------------ item builders
def build_A(P, gap=0.0):
    rng = random.Random(P["seed"])
    J = lambda: rng.uniform(-P["jitter_deg"], P["jitter_deg"])
    b = Builder(P["atlas"])
    A = att(P["attachment"])
    for i, (x, y, z, s, roll) in enumerate(P["hearts"]):
        xf = place(A + Vector((x, y, z)), yaw=-x * 9 + J(), roll=roll + J())
        ol = heart_outline(P["heart_segments"], s)
        st = norm_st(ol)
        # FLICKER: layer 0 (pink, fan caps) + layer 1 (cyan, ear-clipped caps, other side diagonal), offset 0.
        slab(b, ol, P["heart_thickness"], xf, "pink", "pink_rim", tg=i + 1, ly=0, fan=True)
        if gap:   # fallback: layer 1 grown by `gap` all round -> no coplanar faces; holo-mix paint on the outer shell
            slab(b, offset_outline(ol, gap), P["heart_thickness"] + 2 * gap, xf, "mix", "mix_rim", tg=i + 1, ly=1,
                 fan=False, flip_diag=True, st_from=st)
        else:
            slab(b, ol, P["heart_thickness"], xf, "cyan", "cyan_rim", tg=i + 1, ly=1, fan=False, flip_diag=True)
    for x, y, z, s in P["sparkles"]:
        slab(b, star_outline(4, s, s * 0.32, sub=0), 0.04, place(A + Vector((x, y, z)), yaw=-x * 9), "sparkle", "sparkle")
    return b


def build_B(P):
    rng = random.Random(P["seed"])
    b = Builder(P["atlas"])
    A = att(P["attachment"])
    for bub in P["bubbles"]:
        x, y, z, r, kind = bub[:5]
        sub = bub[5] if len(bub) > 5 else P["bubble_subdiv"]
        c = A + Vector((x, y, z))
        sphere(b, c, r, sub, "wall", smooth=True, invert=True)   # SEE-THROUGH shell
        k = P["core_scale"]
        ol = star_outline(5, r * k, r * k * 0.45, sub=1) if kind == "star" else heart_outline(P["heart_core_segments"], r * k * 1.9)
        xf = place(c, yaw=-x * 10 + rng.uniform(-P["jitter_deg"], P["jitter_deg"]), roll=x * 6)
        puffy(b, ol, r * P["core_thick_k"], xf, kind, P["puff_angles"])   # normal solid, normals OUT
    return b


def build_C(P, solid=()):
    rng = random.Random(P["seed"])
    b = Builder(P["atlas"])
    B = att(P["attachment"])
    n = P["sides"]
    for s in (-1, 1):
        root = B + Vector((P["root"][0] * s, P["root"][1], P["root"][2]))
        for idx, (ang, L, r, yoff) in enumerate(P["feathers"] + P["coverts"]):
            a = math.radians(ang + rng.uniform(-P["jitter_deg"], P["jitter_deg"]))
            d = Vector((math.cos(a) * s, P["back_tilt"], math.sin(a))).normalized()
            base = root + d * 0.25 + Vector((0, yoff, 0))
            xa = Vector((0, 1, 0)).cross(d).normalized()
            ya = d.cross(xa).normalized()
            rings = []
            for t, rf in P["rings"]:
                rings.append((t, [b.bm.verts.new(base + d * (L * t) + xa * (math.cos(th) * r * rf) +
                                                 ya * (math.sin(th) * r * rf * P["depth_k"]))
                                  for th in (2 * math.pi * k / n + math.pi / n for k in range(n))]))
            tip0, tip1 = b.bm.verts.new(base), b.bm.verts.new(base + d * L)
            faces = []
            for k in range(n):
                j = (k + 1) % n
                u0, u1, um = k / n, (k + 1) / n, (k + 0.5) / n
                t0, ring0 = rings[0]
                faces.append(b.face((tip0, ring0[j], ring0[k]), [(um, 0), (u1, t0), (u0, t0)], "outer"))
                for (ta, ra), (tb, rb) in zip(rings, rings[1:]):
                    faces.append(b.face((ra[k], ra[j], rb[j], rb[k]), [(u0, ta), (u1, ta), (u1, tb), (u0, tb)], "outer"))
                tl, rl = rings[-1]
                faces.append(b.face((rl[k], rl[j], tip1), [(u0, tl), (u1, tl), (um, 1)], "outer"))
            bmesh.ops.recalc_face_normals(b.bm, faces=faces)
            if idx not in solid:   # SEE-THROUGH: flip the body-facing (-Y) half; it gets the violet "inside" paint
                flip = [f for f in faces if f.normal.y < 0]
                bmesh.ops.reverse_faces(b.bm, faces=flip)
                for f in flip:
                    b.recs[f][1] = "inner"
            cr = r * P["depth_k"] * P["core_k"]
            sphere(b, base + d * (L * 0.5), cr, 1, "gem", smooth=False)   # faceted gem core, normals OUT
    return b


# ------------------------------------------------------------------ checks
def tri_overlap_2d(a, b, eps=1e-4):
    """True if two coplanar triangles (2D) overlap by more than eps studs (touching/shared edges = no)."""
    for tri in (a, b):
        for i in range(3):
            e = tri[(i + 1) % 3] - tri[i]
            if e.length < 1e-9:
                continue
            ax = Vector((-e.y, e.x)).normalized()
            pa, pb = [ax.dot(p) for p in a], [ax.dot(p) for p in b]
            if max(pa) - min(pb) < eps or max(pb) - min(pa) < eps:
                return False
    return True


def piece_gaps(key, P):
    """Min gap between pieces' bounding spheres (hearts r=0.5*size, sparkles r=size, bubbles r).
    Negative = pieces may intersect (for flat hearts the sphere is conservative)."""
    if key == "A":
        pcs = [(Vector(h[:3]), 0.5 * h[3]) for h in P["hearts"]] + [(Vector(sp[:3]), sp[3]) for sp in P["sparkles"]]
    elif key == "B":
        pcs = [(Vector(bb[:3]), bb[3]) for bb in P["bubbles"]]
    else:
        return None
    g = min(((pcs[i][0] - pcs[j][0]).length - pcs[i][1] - pcs[j][1])
            for i in range(len(pcs)) for j in range(i + 1, len(pcs)))
    return round(g, 3)


def body_gap(obj):
    """Smallest distance from any item vertex to the stand-in's body boxes (arm-swing margin)."""
    mw = obj.matrix_world
    best = 1e9
    for v in obj.data.vertices:
        w = mw @ v.co
        for _, a, c in DUMMY_BOXES:
            d = Vector((max(a[k] - w[k], 0, w[k] - c[k]) for k in range(3))).length
            best = min(best, d)
    return round(best, 3)


def run_checks(obj, P):
    me = obj.data
    me.calc_loop_triangles()
    mw = obj.matrix_world
    tg = me.attributes["trick_group"].data
    ly = me.attributes["trick_layer"].data
    tris = []
    for lt in me.loop_triangles:
        ps = [mw @ me.vertices[i].co for i in lt.vertices]
        tris.append((ps, lt.polygon_index))
    # coplanar overlapping triangle pairs
    buckets = {}
    zero_area = 0
    info = []
    for idx, (ps, pi) in enumerate(tris):
        nrm = (ps[1] - ps[0]).cross(ps[2] - ps[0])
        if nrm.length < 1e-7:
            zero_area += 1
            info.append(None)
            continue
        nrm.normalize()
        for c in (nrm.x, nrm.y, nrm.z):
            if abs(c) > 1e-6:
                if c < 0:
                    nrm = -nrm
                break
        d = nrm.dot(ps[0])
        info.append((nrm, d))
        key = (round(nrm.x, 2), round(nrm.y, 2), round(nrm.z, 2), round(d, 2))
        buckets.setdefault(key, []).append(idx)
    trick_pairs = other_pairs = 0
    breakdown = {}
    for ids in buckets.values():
        for ii in range(len(ids)):
            for jj in range(ii + 1, len(ids)):
                i, j = ids[ii], ids[jj]
                (ni, di), (nj, dj) = info[i], info[j]
                if abs(ni.dot(nj)) < 0.9999 or abs(di - dj) > 1e-4:
                    continue
                ax = ni.orthogonal().normalized()
                ay = ni.cross(ax)
                ta = [Vector((ax.dot(p), ay.dot(p))) for p in tris[i][0]]
                tb = [Vector((ax.dot(p), ay.dot(p))) for p in tris[j][0]]
                if not tri_overlap_2d(ta, tb):
                    continue
                pi, pj = tris[i][1], tris[j][1]
                if tg[pi].value and tg[pi].value == tg[pj].value and ly[pi].value != ly[pj].value:
                    trick_pairs += 1
                else:
                    other_pairs += 1
                    kk = "same_group_same_layer" if tg[pi].value == tg[pj].value else "different_groups"
                    kk += "_untagged" if not tg[pi].value else ""
                    breakdown[kk] = breakdown.get(kk, 0) + 1
    # watertight: edges with exactly 2 faces, by welded position
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    nonman = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    bm.free()
    # bounds
    anchor = att(P["attachment"])
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for v in me.vertices:
        w = mw @ v.co - anchor
        lo, hi = Vector(map(min, lo, w)), Vector(map(max, hi, w))
    bounds = {}
    worst = 1e9
    for scale, (W, H, D) in PARAMS["bounds"][P["bounds"]].items():
        if P["bounds"] == "Back":
            fs = PARAMS["back_depth_front_share"]
            bmin, bmax = Vector((-W / 2, -D * fs, -H / 2)), Vector((W / 2, D * (1 - fs), H / 2))
        else:
            bmin, bmax = Vector((-W / 2, -D / 2, -H / 2)), Vector((W / 2, D / 2, H / 2))
        sl = {"x-": lo.x - bmin.x, "x+": bmax.x - hi.x, "y_front": lo.y - bmin.y, "y_back": bmax.y - hi.y,
              "z-": lo.z - bmin.z, "z+": bmax.z - hi.z}
        bounds[scale] = {k: round(v, 3) for k, v in sl.items()}
        worst = min(worst, min(sl.values()))
    # body intersection + hair clearance
    inside = 0
    hair_min = 1e9
    H = PARAMS["hair"]
    for v in me.vertices:
        w = mw @ v.co
        for _, a, c in DUMMY_BOXES:
            if all(a[k] + 0.02 < w[k] < c[k] - 0.02 for k in range(3)):
                inside += 1
                break
        zr = w.z - PARAMS["attachments"]["NeckAttachment"][2]
        if H["z_from_neck"][0] <= zr <= H["z_from_neck"][1]:
            hair_min = min(hair_min, math.hypot(w.x, w.y))
    uv_ok = all(0 <= d.uv[0] <= 1 and 0 <= d.uv[1] <= 1 for d in me.uv_layers["UVMap"].data)
    return {
        "tris": len(tris), "tri_limit_ok": len(tris) <= 4000,
        "coplanar_overlap_pairs_trick": trick_pairs, "coplanar_overlap_pairs_non_trick": other_pairs, "non_trick_breakdown": breakdown,
        "zero_area_tris": zero_area, "boundary_edges": boundary, "nonmanifold_edges": nonman,
        "min_from_attachment": [round(x, 3) for x in lo], "max_from_attachment": [round(x, 3) for x in hi],
        "size_w_h_d": [round(hi.x - lo.x, 3), round(hi.z - lo.z, 3), round(hi.y - lo.y, 3)],
        "bounds_slack": bounds, "worst_slack": round(worst, 3), "fits_all_scales": worst >= 0,
        "verts_inside_body": inside, "min_gap_to_body": body_gap(obj),
        "hair_clearance_min_radius": round(hair_min, 3) if hair_min < 1e9 else None,
        "hair_thick_ok": (hair_min >= H["thick_radius"]) if P.get("head_area") and hair_min < 1e9 else None,
        "uv_in_0_1": uv_ok,
    }


# ------------------------------------------------------------------ assemble, export, render
def make_object(b, name, mat):
    b.finalize_uv()
    me = bpy.data.meshes.new(name)
    b.bm.to_mesh(me)
    b.bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.visible_shadow = False   # Handles ship with CastShadow = false
    # origin at the bounds centre (glTF import keeps the origin; centred files land at 0)
    lo = Vector(map(min, *[v.co for v in me.vertices]))
    hi = Vector(map(max, *[v.co for v in me.vertices]))
    c = (lo + hi) / 2
    me.transform(Matrix.Translation(-c))
    o.location = c
    bpy.context.view_layer.update()
    return o


def export(o, folder, base, mat, P):
    me = o.data
    for nm in ("trick_group", "trick_layer"):
        if nm in me.attributes:
            me.attributes.remove(me.attributes[nm])
    set_emit(mat, 0.0)   # no emissive in the files (emissive is a paid/closed feature)
    keep = o.location.copy()
    o.location = (0, 0, 0)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.export_scene.gltf(filepath=os.path.join(folder, base + ".glb"), export_format="GLB", use_selection=True)
    bpy.ops.export_scene.fbx(filepath=os.path.join(folder, base + ".fbx"), use_selection=True, path_mode="COPY",
                             embed_textures=True, mesh_smooth_type="FACE", add_leaf_bones=False)
    o.location = keep
    set_emit(mat, R["preview_emit"])
    anchor = att(P["attachment"])
    off = anchor - keep   # attachment position in the mesh's (centred) local frame
    return {"glb": os.path.join(folder, base + ".glb"), "fbx": os.path.join(folder, base + ".fbx"),
            "mesh_center_world_blender": [round(x, 4) for x in keep],
            "attachment_in_handle_blender_xyz": [round(x, 4) for x in off],
            "attachment_in_handle_roblox_xyz": [round(-off.x, 4), round(off.z, 4), round(off.y, 4)]}


def views(o, dummy_objs, P, folder, prefix, which=("catalog", "front", "34", "side", "back")):
    cam = P["camera"]
    bg = bpy.context.scene.world.node_tree.nodes.get("Background") or next(
        n for n in bpy.context.scene.world.node_tree.nodes if n.type == "BACKGROUND")
    az = {"front": 0, "34": 35, "side": 90, "back": 180}
    out = []
    for v in which:
        for d in dummy_objs:
            d.hide_render = (v == "catalog")
        if v == "catalog":
            set_bg(bg, R["catalog_bg"])
            c = cam["catalog"]
            camera_orbit(cam, c["az"], c["elev"], c["dist"], c["target"])
        else:
            set_bg(bg, R["background"])
            camera_orbit(cam, az[v])
        p = os.path.join(folder, f"{prefix}_{v}.png")
        render(p)
        out.append(p)
    for d in dummy_objs:
        d.hide_render = False
    return out


def do_item(key):
    P = PARAMS[key]
    name = P["name"]
    folder = os.path.join(OUT, name)
    os.makedirs(folder, exist_ok=True)
    tex = os.path.join(folder, f"{name}_texture.png")
    save_texture({"A": paint_A, "B": paint_B, "C": paint_C}[key](P, PARAMS["tex_size"]), tex)
    report = {"item": name, "attachment": P["attachment"], "bounds_type": P["bounds"], "texture": tex,
              "texture_size": PARAMS["tex_size"], "variants": {}}

    def one(variant, builder, renders, base):
        clear()
        bg = setup_scene(P.get("samples", R["samples"]))
        set_bg(bg, R["background"])
        dobjs = dummy()
        mat = textured_material(name + "_mat", tex)
        o = make_object(builder(), base, mat)
        chk = run_checks(o, P)
        chk["min_piece_gap"] = piece_gaps(key, P)
        exp = export(o, folder, base, mat, P)
        imgs = views(o, dobjs, P, folder, base, renders) if renders else []
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(folder, base + ".blend"), copy=True)
        report["variants"][variant] = {"checks": chk, "export": exp, "renders": imgs}
        return o, dobjs

    if key == "A":
        o, dobjs = one("main_true_coplanar", lambda: build_A(P, 0.0), ("catalog", "front", "34", "side", "back"), name)
        # frame 2: aura bobbed + camera nudged -> the z-fight re-rolls
        o.rotation_euler = (0, math.radians(1.5), 0)
        o.location.z += 0.02
        camera_orbit(P["camera"], 36.5)
        p = os.path.join(folder, f"{name}_34_frame2.png")
        render(p)
        report["variants"]["main_true_coplanar"]["renders"].append(p)
        g = P["gap_fallback"]
        one(f"fallback_gap_{g}", lambda: build_A(P, g), ("catalog", "34"), f"{name}_GAP{str(g).split('.')[1]}_fallback")
    elif key == "B":
        one("main", lambda: build_B(P), ("catalog", "front", "34", "side", "back"), name)
    else:
        one("main", lambda: build_C(P, solid=set(P.get("solid") or ())), ("catalog", "front", "34", "side", "back"), name)
        if P.get("variant_solid"):
            one("optional_solid_outline", lambda: build_C(P, solid=set(P["variant_solid"])), ("front", "34"),
                f"{name}_OPTIONAL_solid_outline")
    with open(os.path.join(folder, f"{name}_info.json"), "w") as fh:
        json.dump(report, fh, indent=2)
    print("INFO", json.dumps({v: {k: d["checks"][k] for k in ("tris", "worst_slack", "coplanar_overlap_pairs_trick",
                                                              "coplanar_overlap_pairs_non_trick", "non_trick_breakdown", "boundary_edges",
                                                              "verts_inside_body", "min_gap_to_body", "min_piece_gap", "hair_clearance_min_radius")}
                              for v, d in report["variants"].items()}))


for k in ("A", "B", "C"):
    if WHICH in (k, "all"):
        do_item(k)
