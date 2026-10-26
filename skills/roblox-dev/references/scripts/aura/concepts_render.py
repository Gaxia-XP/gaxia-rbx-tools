# Concept renders for the "rendering trick" aura UGC concepts (2026-10-23).
#
#   blender.exe -b --factory-startup -P concepts_render.py -- <out_dir> [A|B|C|all] [params.json]
#
# Units: 1 Blender unit = 1 stud. Z up. Avatar faces -Y (front camera sits at -Y).
# Every shape, colour, size, placement and the seed lives in PARAMS below; a JSON file passed as
# the 3rd arg is deep-merged over it (only the keys you give change). Writes PNG renders and
# stats_<which>.json (tris, extents vs the Slender bounds box). NOT a final model: nothing is
# exported or uploaded.
#
# CONCEPT STAGE ONLY (quick look + culling ON/OFF proof renders). Its slab()/heart_outline()/icosphere code
# has the three bugs that build.py fixes (bmesh ear-clip folds slivers on concave caps, hearts sampled by t
# instead of arc length, create_icosphere into a shared bmesh). Never export from this script; build with build.py.
import bpy, bmesh, math, sys, os, json, random
from mathutils import Vector, Matrix

# ------------------------------------------------------------------ parameters
PARAMS = {
    "render": {"res": 800, "samples": 32, "background": [222, 222, 232], "sun_energy": 3.0},
    "attachments": {"NeckAttachment": [0, 0, 4.0], "BodyBackAttachment": [0, 0.5, 3.2]},
    # Slender bounds (smallest body scale) from create.roblox.com/docs/art/accessories/specifications.
    # min/max are relative to the attachment in Blender axes (x right, y back, z up).
    "bounds": {
        "Shoulder_Neck": {"min": [-3.025, -1.44, -1.695], "max": [3.025, 1.44, 1.695]},
        # Back depth is off-centre: Normal 1.623 front / 3.246 behind, scaled to Slender 4.32 depth.
        "Back": {"min": [-4.32, -1.44, -3.955], "max": [4.32, 2.88, 3.955]},
    },
    "A": {  # Holo Glitch Hearts - FLICKER trick
        "attachment": "NeckAttachment", "bounds": "Shoulder_Neck",
        "seed": 7, "jitter_deg": 4,
        "colors": {"layer0": [255, 150, 200], "layer1": [130, 235, 255], "sparkle": [255, 252, 240]},
        "emit": 0.25, "heart_segments": 32, "heart_thickness": 0.07, "samples": 1,
        # x, y, z (from attachment), size (width), roll deg
        "hearts": [[-1.35, -0.15, 1.0, 0.62, 14], [1.42, -0.05, 1.22, 0.66, -12], [-2.25, 0.1, 0.42, 0.48, 24],
                   [2.3, 0.05, 0.5, 0.52, -20], [-0.62, 0.05, 1.42, 0.34, 8], [0.72, 0.15, 1.42, 0.3, -10],
                   [-2.6, 0.25, -0.75, 0.36, 30], [2.62, 0.25, -0.55, 0.4, -28]],
        "sparkles": [[-0.1, 0.0, 1.5, 0.13], [-1.9, -0.1, 1.15, 0.12], [1.95, 0.0, 1.2, 0.14],
                     [-2.75, 0.2, 0.05, 0.1], [2.8, 0.2, 0.1, 0.11], [-1.0, -0.3, 0.55, 0.09]],
        "cameras": {"frame1": {"loc": [2.2, -10.5, 4.6], "target": [0, 0, 4.35], "lens": 60},
                    "frame2": {"loc": [-1.0, -6.0, 5.0], "target": [-1.1, 0, 4.85], "lens": 70,
                               "bob_deg": 1.5, "bob_z": 0.02}},
    },
    "B": {  # Dream Bubbles - SEE-THROUGH trick (whole shell inverted)
        "attachment": "NeckAttachment", "bounds": "Shoulder_Neck",
        "seed": 3, "jitter_deg": 6,
        "gradient": [[0.0, [150, 225, 255]], [0.5, [205, 180, 255]], [1.0, [255, 190, 225]]],
        "colors": {"star": [255, 222, 120], "heart": [255, 120, 175]},
        "bubble_subdiv": 3, "emit": 0.35, "core_scale": 0.5, "core_thick_k": 0.35,
        # x, y, z, radius, core
        "bubbles": [[-1.45, -0.1, 0.85, 0.52, "star"], [1.5, 0.0, 1.0, 0.47, "heart"],
                    [-2.55, 0.2, -0.2, 0.4, "heart"], [2.55, 0.15, 0.0, 0.42, "star"],
                    [0.92, -0.2, 1.42, 0.24, "star"]],
        "cameras": {"front": {"loc": [2.6, -9.2, 4.9], "target": [0, 0, 4.4], "lens": 50},
                    "backside": {"loc": [-8.0, 5.5, 7.0], "target": [0, 0, 4.4], "lens": 58}},
    },
    "C": {  # Phantom Crystal Wings - SEE-THROUGH trick (body-facing half of each crystal flipped)
        "attachment": "BodyBackAttachment", "bounds": "Back",
        "seed": 11, "jitter_deg": 3,
        "colors": {"outer": [205, 230, 255], "inner": [150, 120, 230], "core": [255, 140, 210]},
        "emit": {"outer": 0.2, "inner": 0.25, "core": 1.2},
        "sides": 6, "depth_k": 0.7, "core_k": 0.6, "core_subdiv": 2,
        "root": [0.35, 0.55, 0.45], "back_tilt": 0.18,
        # angle deg (from +X toward +Z), length, radius, y offset
        "feathers": [[78, 2.4, 0.30, -0.05], [58, 3.0, 0.36, 0.05], [38, 3.25, 0.38, 0.15], [18, 3.0, 0.34, 0.2],
                     [-2, 2.5, 0.3, 0.2], [-22, 1.9, 0.26, 0.15], [-42, 1.3, 0.22, 0.1]],
        "cameras": {"back": {"loc": [-5.5, 10.5, 6.2], "target": [0, 0.8, 3.9], "lens": 45},
                    "frontside": {"loc": [9.5, -6.0, 4.8], "target": [0, 0.6, 3.9], "lens": 45}},
    },
}

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) < 2 or argv[1] not in ("A", "B", "C", "all"):
    sys.exit("usage: blender -b --factory-startup -P concepts_render.py -- <out_dir> <A|B|C|all> [params.json]")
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
os.makedirs(OUT, exist_ok=True)
R = PARAMS["render"]
STATS = {}


def lin(c):
    return tuple((v / 255.0) ** 2.2 for v in c)


def att(name):
    return Vector(PARAMS["attachments"][name])


# ------------------------------------------------------------------ scene helpers
def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)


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
    sc.render.film_transparent = False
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
    bg.inputs[0].default_value = (*lin(R["background"]), 1)
    bg.inputs[1].default_value = 1.0
    ld = bpy.data.lights.new("Sun", "SUN")
    ld.energy = R["sun_energy"]
    sun = bpy.data.objects.new("Sun", ld)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    sc.collection.objects.link(sun)


def material(name, rgb, emit=0.0, rough=0.5, cull=False):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        try:
            m.use_nodes = True
        except Exception:
            pass
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*lin(rgb), 1)
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*lin(rgb), 1)
        b.inputs["Emission Strength"].default_value = emit
    # Roblox MeshPart with DoubleSided=false culls back faces; this makes the render match.
    m.use_backface_culling = cull
    return m


def gradient_material(name, stops, emit, cull):
    """Stand-in for a painted texture: vertical gradient over the object's generated Z."""
    m = material(name, stops[0][1], cull=cull)
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tc, sep, ramp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = stops[0][0], (*lin(stops[0][1]), 1)
    els[1].position, els[1].color = stops[-1][0], (*lin(stops[-1][1]), 1)
    for pos, rgb in stops[1:-1]:
        els.new(pos).color = (*lin(rgb), 1)
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = emit
    b.inputs["Roughness"].default_value = 0.35
    return m


def obj_from_bm(name, bm, mats, accessory=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if accessory:
        o.visible_shadow = False   # our accessory Handles ship with CastShadow = false
    return o


def box(name, center, size, mat, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(center)
    o = obj_from_bm(name, bm, [mat], accessory=False)
    if bevel:
        md = o.modifiers.new("bev", "BEVEL")
        md.width, md.segments = bevel, 3
    return o


def dummy():
    """Block R15 stand-in, ~5.2 studs tall (Head 1.2, UpperTorso 2x1.6x1, arms/legs 1x2x1)."""
    g = material("Dummy", (150, 150, 156), rough=0.8)
    eye = material("Eye", (40, 40, 48), rough=0.6)
    box("Head", (0, 0, 4.6), (1.2, 1.2, 1.2), g, bevel=0.22)
    box("UpperTorso", (0, 0, 3.2), (2, 1, 1.6), g, bevel=0.05)
    box("LowerTorso", (0, 0, 2.2), (2, 1, 0.4), g, bevel=0.05)
    for s in (-1, 1):
        box("Arm", (1.5 * s, 0, 3.0), (0.98, 0.98, 2), g, bevel=0.06)
        box("Leg", (0.5 * s, 0, 1.0), (0.98, 0.98, 2), g, bevel=0.06)
        box("Eye", (0.22 * s, -0.6, 4.72), (0.12, 0.04, 0.2), eye)


def camera(cfg):
    cd = bpy.data.cameras.new("Cam")
    cd.lens = cfg.get("lens", 50)
    c = bpy.data.objects.new("Cam", cd)
    bpy.context.scene.collection.objects.link(c)
    c.location = Vector(cfg["loc"])
    c.rotation_euler = (Vector(cfg["target"]) - c.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = c


def render(name):
    path = os.path.join(OUT, name)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("WROTE", path)


def acc_stats(key, objs, cfg):
    anchor = att(cfg["attachment"])
    bounds = PARAMS["bounds"][cfg["bounds"]]
    tris = 0
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        for v in me.vertices:
            w = o.matrix_world @ v.co - anchor
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
        ev.to_mesh_clear()
    fits = all(lo[i] >= bounds["min"][i] and hi[i] <= bounds["max"][i] for i in range(3))
    STATS[key] = {"tris": tris, "tri_limit_ok": tris <= 4000,
                  "min_from_attachment": [round(x, 3) for x in lo], "max_from_attachment": [round(x, 3) for x in hi],
                  "size_w_h_d": [round(hi.x - lo.x, 2), round(hi.z - lo.z, 2), round(hi.y - lo.y, 2)],
                  "bounds": cfg["bounds"], "fits_slender_bounds": fits}


# ------------------------------------------------------------------ 2D outlines + reusable trick builders
def heart_outline(n, size):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x / 32 * size, (y + 2.5) / 32 * size))
    return pts


def star_outline(points, r_out, r_in):
    return [(math.cos(math.pi / 2 + math.pi * i / points) * (r_out if i % 2 == 0 else r_in),
             math.sin(math.pi / 2 + math.pi * i / points) * (r_out if i % 2 == 0 else r_in)) for i in range(points * 2)]


def slab(bm, outline, thick, xf, mat_index=0, fan=True, flip_side_diag=False):
    """Closed (watertight) extrusion of a 2D outline (x, up), thickness along Y, faces -Y.
    fan=True: caps fanned around a centre vertex. fan=False: caps ear-clipped (no centre vertex).
    flip_side_diag picks the other diagonal for the side quads."""
    n = len(outline)
    fr = [bm.verts.new(xf @ Vector((x, -thick / 2, y))) for x, y in outline]
    br = [bm.verts.new(xf @ Vector((x, thick / 2, y))) for x, y in outline]
    faces = []
    if fan:
        cx, cy = sum(p[0] for p in outline) / n, sum(p[1] for p in outline) / n
        cf, cb = bm.verts.new(xf @ Vector((cx, -thick / 2, cy))), bm.verts.new(xf @ Vector((cx, thick / 2, cy)))
        for i in range(n):
            j = (i + 1) % n
            faces += [bm.faces.new((cf, fr[j], fr[i])), bm.faces.new((cb, br[i], br[j]))]
    else:
        caps = [bm.faces.new(list(reversed(fr))), bm.faces.new(br)]
        faces += bmesh.ops.triangulate(bm, faces=caps, quad_method="FIXED", ngon_method="EAR_CLIP")["faces"]
    for i in range(n):
        j = (i + 1) % n
        if flip_side_diag:
            faces += [bm.faces.new((fr[i], fr[j], br[i])), bm.faces.new((fr[j], br[j], br[i]))]
        else:
            faces += [bm.faces.new((fr[i], fr[j], br[j])), bm.faces.new((fr[i], br[j], br[i]))]
    for f in faces:
        f.material_index = mat_index
    return faces


def zfight_slab(bm, outline, thick, xf, mat_a, mat_b):
    """FLICKER trick: two identical closed slabs at offset 0, each its own colour, with DIFFERENT
    triangulation. Identical triangulation would give bit-identical depth (one colour wins, no
    flicker); mismatched triangles round depth differently -> per-triangle z-fight that re-rolls
    whenever the camera or avatar moves."""
    return slab(bm, outline, thick, xf, mat_a, fan=True) + slab(bm, outline, thick, xf, mat_b, fan=False, flip_side_diag=True)


def invert_shell(bm, faces):
    """SEE-THROUGH trick (whole shell): every normal points inward. Watertight, but the near half is
    always culled, so from any angle you see the far inner wall with whatever sits inside."""
    bmesh.ops.reverse_faces(bm, faces=faces)


def half_flip(bm, faces, away_dir):
    """SEE-THROUGH trick (angle-dependent): faces whose outward normal points along away_dir are
    flipped. From -away_dir the object looks solid; from +away_dir only its insides/core show;
    from the side you get a cutaway."""
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    flip = [f for f in faces if f.normal.dot(away_dir) > 0]
    bmesh.ops.reverse_faces(bm, faces=flip)
    return set(flip)


def place(loc, yaw=0.0, roll=0.0, pitch=0.0):
    return (Matrix.Translation(Vector(loc)) @ Matrix.Rotation(math.radians(yaw), 4, "Z")
            @ Matrix.Rotation(math.radians(pitch), 4, "X") @ Matrix.Rotation(math.radians(roll), 4, "Y"))


def new_faces(bm, before):
    return [f for f in bm.faces if f not in before]


# ------------------------------------------------------------------ concept A: flicker
def concept_A():
    P = PARAMS["A"]
    rng = random.Random(P["seed"])
    J = lambda: rng.uniform(-P["jitter_deg"], P["jitter_deg"])
    clear()
    setup_scene(samples=P["samples"])   # 1 sample: no temporal AA, so the z-fight is not averaged away
    dummy()
    C = P["colors"]
    mats = [material("Layer0", C["layer0"], P["emit"], 0.3), material("Layer1", C["layer1"], P["emit"], 0.3),
            material("Sparkle", C["sparkle"], 0.6, 0.3)]
    A = att(P["attachment"])
    bm = bmesh.new()
    for x, y, z, s, roll in P["hearts"]:
        xf = place(A + Vector((x, y, z)), yaw=-x * 9 + J(), roll=roll + J())
        zfight_slab(bm, heart_outline(P["heart_segments"], s), P["heart_thickness"], xf, 0, 1)
    for x, y, z, s in P["sparkles"]:
        slab(bm, star_outline(4, s, s * 0.32), 0.04, place(A + Vector((x, y, z)), yaw=-x * 9), 2)
    acc = obj_from_bm("GlitchHearts", bm, mats)
    acc_stats("A_holo_glitch_hearts", [acc], P)
    camera(P["cameras"]["frame1"])
    render("A_flicker_frame1.png")
    f2 = P["cameras"]["frame2"]   # camera moved + aura bobbed a little -> the z-fight pattern re-rolls
    acc.rotation_euler = (0, math.radians(f2["bob_deg"]), 0)
    acc.location = (0, 0, f2["bob_z"])
    camera(f2)
    render("A_flicker_frame2.png")


# ------------------------------------------------------------------ concept B: see-through bubbles
def concept_B(cull=True):
    P = PARAMS["B"]
    rng = random.Random(P["seed"])
    clear()
    setup_scene(samples=R["samples"])
    dummy()
    bub = gradient_material("BubbleInside", P["gradient"], P["emit"], cull)
    cores = {k: material(k, P["colors"][k], 0.45, 0.3, cull) for k in ("star", "heart")}
    A = att(P["attachment"])
    objs = []
    for i, (x, y, z, r, kind) in enumerate(P["bubbles"]):
        c = A + Vector((x, y, z))
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=P["bubble_subdiv"], radius=r)
        invert_shell(bm, bm.faces[:])
        o = obj_from_bm(f"Bubble{i}", bm, [bub])
        o.location = c
        for p in o.data.polygons:
            p.use_smooth = True
        objs.append(o)
        bm = bmesh.new()
        k = P["core_scale"]
        ol = star_outline(5, r * k, r * k * 0.45) if kind == "star" else heart_outline(24, r * k * 1.9)
        slab(bm, ol, r * P["core_thick_k"], place(c, yaw=-x * 10 + rng.uniform(-P["jitter_deg"], P["jitter_deg"]),
                                                     roll=x * 6), 0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])   # the core is a normal solid: normals OUT
        objs.append(obj_from_bm(f"Core{i}", bm, [cores[kind]]))
    tag = "" if cull else "_nocull"
    if cull:
        acc_stats("B_dream_bubbles", objs, P)
        for name, cam in P["cameras"].items():
            camera(cam)
            render(f"B_seethrough_{name}.png")
    else:
        camera(P["cameras"]["front"])
        render(f"B_seethrough_front{tag}.png")


# ------------------------------------------------------------------ concept C: phantom crystal wings
def crystal(bm, root, d, length, r, P):
    d = d.normalized()
    xa = Vector((0, 1, 0)).cross(d).normalized()
    ya = d.cross(xa).normalized()
    n = P["sides"]

    def ring(t, rad):
        return [bm.verts.new(root + d * (length * t) + xa * (math.cos(a) * rad) + ya * (math.sin(a) * rad * P["depth_k"]))
                for a in (2 * math.pi * k / n + math.pi / n for k in range(n))]
    tip0, r1, r2, tip1 = bm.verts.new(root), ring(0.22, r), ring(0.78, r * 0.82), bm.verts.new(root + d * length)
    faces = []
    for k in range(n):
        j = (k + 1) % n
        faces += [bm.faces.new((tip0, r1[j], r1[k])), bm.faces.new((r1[k], r1[j], r2[j], r2[k])),
                  bm.faces.new((r2[k], r2[j], tip1))]
    flipped = half_flip(bm, faces, Vector((0, -1, 0)))   # body-facing half flipped
    for f in faces:
        f.material_index = 1 if f in flipped else 0
    before = set(bm.faces)
    bmesh.ops.create_icosphere(bm, subdivisions=P["core_subdiv"], radius=r * P["depth_k"] * P["core_k"],
                               matrix=Matrix.Translation(root + d * (length * 0.5)))
    for f in new_faces(bm, before):
        f.material_index = 2


def concept_C(cull=True):
    P = PARAMS["C"]
    rng = random.Random(P["seed"])
    clear()
    setup_scene(samples=R["samples"])
    dummy()
    C, E = P["colors"], P["emit"]
    mats = [material("CrystalOuter", C["outer"], E["outer"], 0.15, cull),
            material("CrystalInner", C["inner"], E["inner"], 0.3, cull),
            material("Core", C["core"], E["core"], 0.3, cull)]
    bm = bmesh.new()
    B = att(P["attachment"])
    for s in (-1, 1):
        root = B + Vector((P["root"][0] * s, P["root"][1], P["root"][2]))
        for ang, L, r, yoff in P["feathers"]:
            a = math.radians(ang + rng.uniform(-P["jitter_deg"], P["jitter_deg"]))
            d = Vector((math.cos(a) * s, P["back_tilt"], math.sin(a))).normalized()
            crystal(bm, root + d * 0.25 + Vector((0, yoff, 0)), d, L, r, P)
    o = obj_from_bm("PhantomWings", bm, mats)
    if cull:
        acc_stats("C_phantom_crystal_wings", [o], P)
        for name, cam in P["cameras"].items():
            camera(cam)
            render(f"C_seethrough_{name}.png")
    else:
        camera(P["cameras"]["frontside"])
        render("C_seethrough_frontside_nocull.png")


if WHICH in ("A", "all"):
    concept_A()
if WHICH in ("B", "all"):
    concept_B(cull=True)
    concept_B(cull=False)
if WHICH in ("C", "all"):
    concept_C(cull=True)
    concept_C(cull=False)
with open(os.path.join(OUT, f"stats_{WHICH}.json"), "w") as fh:
    json.dump(STATS, fh, indent=2)
print("STATS", json.dumps(STATS))
