# Build one hair with one technique (headless Blender 5.2).
#   blender -b --factory-startup --python build.py -- --style ../styles/messy_short_black.json --tech clump [--seed 7] [--res 1024] [--no-bake]
# Outputs (in the work folder):  <tech>/<tech>.blend, textures/<tech>_base.png, textures/<tech>.png (final, AO baked in),
#   export/<tech>.glb + .fbx (bbox-centred copy), <tech>/report.json
# Techniques: clump  = big sculpted anime clumps (closed lens tubes) + painted strands/sheen + baked AO
#             strand = many thin tapered triangle-tube strands (curve-tube best-seller pipeline) + streak texture + AO
#             card   = alpha strand cards (SurfaceAppearance AlphaMode Transparency route) over a few opaque under-clumps
import bpy, bmesh, sys, os, json, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import head as H
import hairlib as L

ROOT = os.path.dirname(HERE)
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(k, d=None):
    return argv[argv.index(k) + 1] if k in argv else d
STYLE = os.path.abspath(os.path.join(HERE, arg("--style", "../styles/messy_short_black.json")))
TECH = arg("--tech", "clump")
VARIANT = arg("--variant", "alpha")           # hybrids only: alpha (cards with alpha strands) | opaque (cards cut into strand fingers)
SEED = int(arg("--seed", "7"))
RES = int(arg("--res", "1024"))
BAKE = "--no-bake" not in argv
for _o in list(bpy.data.objects): bpy.data.objects.remove(_o, do_unlink=True)
st = json.load(open(STYLE))
L.FLOW_RR = st.get("flow_round", 0.36)
_bp = st.get("body_proxy")
L.BODY = _bp if (_bp and _bp.get("enabled", True)) else None    # round 3: neck + upper back the long locks drape onto
# Round 4 hybrids: --tech clump_card / strand_card = a base technique + a strand-card layer on top (style['hybrids'])
HYB = st.get("hybrids", {}).get(TECH)
if HYB:
    NAME = f"{TECH}_{VARIANT}"; BASE_TECH = HYB["base"]; ALPHA = VARIANT == "alpha"
    tp = dict(st["tech"][BASE_TECH])
else:
    NAME = TECH; BASE_TECH = TECH; ALPHA = TECH == "card"
    tp = st["tech"][TECH]
NAME = arg("--name", NAME)                  # round 6: texture-only variants of one geometry get their own output name
rng = np.random.default_rng(SEED)
OUTD = os.path.join(ROOT, NAME); os.makedirs(OUTD, exist_ok=True)
TEXD = os.path.join(ROOT, "textures"); os.makedirs(TEXD, exist_ok=True)
EXPD = os.path.join(ROOT, "export"); os.makedirs(EXPD, exist_ok=True)


def rings_for(C):
    ln = float(np.linalg.norm(np.diff(C, axis=0), axis=1).sum())
    return int(np.clip(round(ln * tp["rings_per_stud"]), tp["rings_min"], tp["rings_max"])), ln


# ---------------- geometry
def make_paths(rng):
    """guides + full centre lines (slow part, done once; retries only re-sweep).
    Round 2: if the style has 'physics', the centre lines are only the start pose; a verlet sim
    (gravity, root->tip stiffness, damping, collision with the head proxy) makes the final drape."""
    ph = dict(st.get("physics", {})); ph.update(tp.get("physics", {}))
    use_ph = bool(ph) and ph.get("enabled", True) and "--no-physics" not in argv
    under_g = []
    if TECH == "card":   # opaque under-volume first
        for g in L.make_guides(st, {"rings": tp["under_rings"], "width": tp["under_width"]}, rng):
            g["off_body"] *= 0.6; g["flare"] *= 0.3
            under_g.append(g)
    main_g = L.make_guides(st, tp, rng) + L.make_group_guides(st, tp, rng)
    for g in main_g:      # hybrid card layer: sits off_add above the base layer, tips no lower than tz_floor
        g["off_body"] += tp.get("off_add", 0.0)
        if "tz_floor" in tp: g["tz"] = max(g["tz"], tp["tz_floor"])
    if use_ph:   # a few locks cross their neighbours
        for g in main_g:
            if rng.uniform() < ph.get("cross_frac", 0.0):
                g["sweep"] += rng.choice([-1, 1]) * ph.get("cross_deg", 20)
    if use_ph and "start_gravity" in ph:      # stiffer, less draped start pose: the sim adds the drape
        st["gravity"] = ph["start_gravity"]
    if use_ph:   # start-pose flare: how far the tips stick out before gravity takes them
        for g in under_g + main_g: g["flare"] *= ph.get("start_flare", 1.0); g["flick"] = g.get("flick", 0.0) * ph.get("start_flare", 1.0)
    post = (not use_ph) or ph.get("start_flared", True)    # physics: start from the stiff flared pose and let it fall
    under = [(g, L.centerline(g, st, post=post)) for g in under_g]
    main = [(g, L.centerline(g, st, post=post)) for g in main_g]
    spikes = [(sp, L.spike_centerline(sp["az"], sp["s"], np.array(sp["dir"]), sp["len"], off=st.get("spike_off", 0.04)))
              for sp in (st.get("spikes", []) if not tp.get("no_spikes") else [])]
    if not use_ph:
        return under, main, spikes
    rnd = ph.get("rand", {})
    items = []
    def item(C, off, kind):
        return {"C": C, "off": off,
                "stiff": (ph.get("spike_stiff", 1.0) if kind == "spike" else 1.0) * max(0.2, 1 + rng.normal(0, rnd.get("stiff", 0.3))),
                "grav": max(0.2, 1 + rng.normal(0, rnd.get("gravity", 0.3))),
                "lift": float(np.clip(ph.get("root_lift", 0.3) * (ph.get("spike_lift", 2.0) if kind == "spike" else 1.0) + rng.normal(0, rnd.get("lift", 0.08)), 0.0, 0.9)),
                "wave": abs(rng.normal(0, ph.get("wave_amp", 0.03))), "cycles": rng.uniform(*ph.get("wave_cycles", [0.6, 1.4]))}
    for g, C in under: items.append(item(C, g["off_body"], "under"))
    for g, C in main: items.append(item(C, g["off_body"], "lock"))
    for sp, C in spikes: items.append(item(C, st.get("spike_off", 0.04) + 0.06, "spike"))
    sim = L.simulate(items, ph, rng)
    print(f"INFO physics: {len(items)} guides simulated, {L.simulate.last_rejected} kept their start pose (guard)")
    if "--debug" in argv:
        for d_ in L.simulate.debug: print("INFO dbg", d_)
    nu, nm = len(under), len(main)
    su, sm, ss_ = sim[:nu], sim[nu:nu + nm], sim[nu + nm:]
    conv = ph.get("converge", 0.0)
    if conv > 0 and nm > 1:
        groups = L.root_groups([C[-1] for C in sm], int(ph.get("clump_size", 3)), rng)
        sm = L.converge_tips(sm, groups, conv)
    fl = ph.get("tip_flick", 0.0)
    sm = [L.tip_flick(C, fl, rng) for C in sm]
    mu = st.get("mullet")
    if mu and mu.get("enabled", True) and (mu.get("tip_out", 0) > 0 or mu.get("tip_up", 0) > 0):   # back tips flick out / up
        out_ = []
        for (g, _), C in zip(main, sm):
            w = float(L.ss(mu["start_az"], mu["full_az"], abs(float(L.wrap_deg(g["taz"])))))
            w *= mu.get("tip_inner", 0.4) + (1 - mu.get("tip_inner", 0.4)) * float(L.ss(0.15, 0.5, g.get("depth", 1.0)))   # inner rows stay on the back
            out_.append(L.tip_curl(C, mu.get("tip_out", 0) * w, mu.get("tip_up", 0) * w) if w > 0.01 else C)
        sm = out_
    return ([(g, C) for (g, _), C in zip(under, su)], [(g, C) for (g, _), C in zip(main, sm)],
            [(sp, C) for (sp, _), C in zip(spikes, ss_)])


def build_geometry(paths, rng, with_cap=True):
    under, main, spikes = paths
    parts = []
    kind = {"clump": "clump", "strand": "strand", "card": "card"}[TECH]
    for g, C in under:
        m, _ = rings_for(C); C, _ = L.resample(C, m + 1)
        p = L.sweep_closed(C, g["width"], tp["under_thick"], 5, "clump", inner=0.4)
        p["seed"] = g["seed"]; p["depth"] = 0.0; p["kind"] = "under"; parts.append(p)
    for g, C in main:
        m, ln = rings_for(C)
        C, _ = L.resample(C, m + 1, tip_bias=0.9)
        if TECH == "card" and tp.get("fingers"):     # opaque card: the card cut into closed flat strand fingers
            for fp in L.sweep_fingers(C, g["width"], tp["fingers"], rng):
                fp["seed"] = int(rng.integers(1 << 30)); fp["depth"] = g["depth"]; fp["tex"] = tp["fingers"].get("tex", "strand")
                parts.append(fp)
            continue
        if TECH == "card":
            p = L.sweep_card(C, g["width"], across=tp["across"], bulge=tp["bulge"])
        else:
            p = L.sweep_closed(C, g["width"], tp["thick"] * (0.8 + 0.4 * g["depth"]), tp["sides"], kind, inner=tp["inner"],
                               twist=rng.normal(0, 0.25) if TECH == "strand" else 0.0)
        p["seed"] = g["seed"]; p["depth"] = g["depth"]; parts.append(p)
    for sp, C in spikes:
        m, _ = rings_for(C); C, _ = L.resample(C, m + 1)
        if TECH == "card":
            p = L.sweep_closed(C, tp["spike_width"], 0.03, 4, "strand", inner=0.6)
        else:
            p = L.sweep_closed(C, tp["spike_width"] * sp.get("w", 1.0), tp.get("thick", 0.04) * 0.7, tp.get("spike_sides", tp["sides"]), "strand" if TECH == "strand" else "clump", inner=tp["inner"])
        p["seed"] = int(rng.integers(1 << 30)); p["depth"] = 1.0; parts.append(p)
    if with_cap:
        cap = L.cap_part(st, n_az=st.get("cap_az", 16), n_s=st.get("cap_rings", 3)); cap["seed"] = 1; parts.append(cap)
    return parts


def build_layer(tech, tpl, budget, seed, with_cap=True):
    """paths (+ physics) and sweep for one technique, lowering rings_per_stud until it fits `budget` tris."""
    global TECH, tp
    keep = (TECH, tp); TECH, tp = tech, tpl
    paths = make_paths(np.random.default_rng(seed))
    for attempt in range(18):
        parts = build_geometry(paths, np.random.default_rng(seed + 99), with_cap)
        tris = L.tri_count(parts)
        if tris <= budget: break
        tp["rings_per_stud"] *= 0.92          # fewer rings until the mesh fits the budget
        print(f"INFO {tech}: over budget ({tris} > {budget}), rings_per_stud -> {tp['rings_per_stud']:.2f}")
    TECH, tp = keep
    return parts, tris


SPLIT = None
if HYB:
    tb = dict(st["tech"][BASE_TECH]); tb.update(HYB.get("base_over", {}))
    tc = dict(st["tech"]["card"]); tc.update(HYB.get("card_over", {}))
    if VARIANT == "opaque": tc.update(HYB.get("opaque_over", {}))
    parts_b, tri_b = build_layer(BASE_TECH, tb, HYB["budget_base"], SEED)
    parts_c, tri_c = build_layer("card", tc, HYB["budget_cards"], SEED + HYB.get("card_seed_add", 500), with_cap=False)
    for p in parts_b: p["layer"] = 0
    for p in parts_c: p["layer"] = 1
    parts = parts_b + parts_c
    SPLIT = {"base_tech": BASE_TECH, "base_tris": tri_b, "base_pieces": len(parts_b), "card_tris": tri_c, "card_pieces": len(parts_c),
             "budget_base": HYB["budget_base"], "budget_cards": HYB["budget_cards"], "variant": VARIANT}
    print(f"INFO hybrid split: base {BASE_TECH} {tri_b} tris / cards {tri_c} tris ({VARIANT})")
else:
    parts, _ = build_layer(TECH, tp, int(tp.get("tri_budget", 3990)), SEED)
    for p in parts: p["layer"] = 1 if p["kind"] == "card" else 0
tris = L.tri_count(parts)
print(f"INFO tech={NAME} parts={len(parts)} tris={tris}")
if tris > 4000:
    raise SystemExit(f"TOO MANY TRIS {tris}")

# ---------------- fit into the Normal Hair box (0.05 margin) by uniform scale about the attachment
allv = np.concatenate([p["verts"] for p in parts])
lo, hi = allv.min(0), allv.max(0)
lim_lo = np.array([-1.87 / 2, -0.9375, -1.875]) + 0.05
lim_hi = np.array([1.87 / 2, 1.25, 1.25]) - 0.05
# soft clamp: only the outermost tips are squeezed (tanh) into the box; nothing moves toward the head
def softclamp(x, lim, knee=0.14):
    s0 = lim - knee
    over = np.abs(x) > s0
    y = x.copy()
    y[over] = np.sign(x[over]) * (s0 + knee * np.tanh((np.abs(x[over]) - s0) / knee))
    return y


def fit_box(v):
    v = v.copy()
    v[:, 0] = softclamp(v[:, 0], lim_hi[0])
    neg = v[:, 1] < 0
    v[neg, 1] = softclamp(v[neg, 1], -lim_lo[1]); v[~neg, 1] = softclamp(v[~neg, 1], lim_hi[1])
    v[:, 2] = np.minimum(v[:, 2], softclamp(v[:, 2], lim_hi[2]))
    return v


moved = 0.0
for p in parts:
    nv = fit_box(p["verts"]); moved = max(moved, float(np.abs(nv - p["verts"]).max())); p["verts"] = nv
    if p.get("C") is not None: p["C"] = fit_box(p["C"])
scale = 1.0
print(f"INFO fit_softclamp_max_move={moved:.3f}")

# ---------------- atlas + painted texture
for p in parts:
    if p["kind"] == "under": p["kind"] = "lock_under"
tex_tech = BASE_TECH
texel = L.pack(parts, pad_px=6, res=RES)
for p in parts:
    if p["kind"] == "lock_under": p["kind"] = "under"
paint_parts = []
for p in parts:
    q = dict(p)
    if q["kind"] == "under": q["kind"] = "clump"
    paint_parts.append(q)
img = L.paint_atlas(paint_parts, st, tex_tech, RES, np.random.default_rng(SEED + 1))
if BASE_TECH == "card":   # under-clumps painted as locks (opaque) with the strand recipe
    sub = [q for q, p in zip(paint_parts, parts) if p["kind"] == "under"]
    under_img = L.paint_atlas(sub, st, "strand", RES, np.random.default_rng(SEED + 2))
    for q in sub:
        x, y, w, h = q["rect"]
        a, b = max(int(y * RES) - 2, 0), int((y + h) * RES) + 3; c, d = max(int(x * RES) - 2, 0), int((x + w) * RES) + 3
        img[a:b, c:d] = under_img[a:b, c:d] * np.array([0.8, 0.8, 0.8, 1.0])
# depth shading: inner layers a little darker (cheap fake occlusion, used where AO bake can't see alpha)
base_png = os.path.join(TEXD, f"{NAME}_base.png")


def save_png(arr, path, alpha=True):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(os.path.basename(path), w, h, alpha=alpha)
    im.pixels.foreach_set(np.ascontiguousarray(arr.astype(np.float32)).ravel())
    im.filepath_raw = path; im.file_format = "PNG"; im.save()
    return im


save_png(img, base_png)

# ---------------- Blender mesh
verts, faces, uvs, mats = [], [], [], []
off = 0
for p in parts:
    verts.append(p["verts"]); faces += [tuple(i + off for i in f) for f in p["faces"]]; uvs += p["uv_atlas"]; off += len(p["verts"])
V = np.concatenate(verts)
me = bpy.data.meshes.new(f"Hair_{NAME}")
me.from_pydata(V.tolist(), [], faces)
uvl = me.uv_layers.new(name="UVMap")
flat = [c for f in uvs for c in f]
uvl.data.foreach_set("uv", np.array(flat, np.float32).ravel())
me.validate(clean_customdata=False); me.update()
for poly in me.polygons: poly.use_smooth = True
lay = me.attributes.new("hair_layer", "INT", "FACE")
lay.data.foreach_set("value", np.concatenate([np.full(len(p["faces"]), p["layer"], np.int32) for p in parts]))
ob = bpy.data.objects.new(f"Hair_{NAME}", me)
bpy.context.scene.collection.objects.link(ob)
# weld nothing (pieces are separate shells); triangulate for exact counts on export
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.triangulate(bm, faces=bm.faces[:])
_ly = bm.faces.layers.int.get("hair_layer")
bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f[_ly] == 0])   # closed pieces only; double-skin cards keep their winding
bm.to_mesh(me); bm.free()
for poly in me.polygons: poly.use_smooth = True


def make_mat(image, alpha):
    m = bpy.data.materials.new(f"HairMat_{NAME}"); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes["Principled BSDF"]
    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = image; tn.name = "HairTex"; tn.interpolation = "Linear"
    nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.55
    try: bsdf.inputs["Specular IOR Level"].default_value = 0.35
    except KeyError: pass
    if alpha:   # Roblox AlphaMode Transparency with Part.Transparency 0 = hard-edged cut-out
        gt = nt.nodes.new("ShaderNodeMath"); gt.operation = "GREATER_THAN"; gt.inputs[1].default_value = 0.5
        nt.links.new(tn.outputs["Alpha"], gt.inputs[0]); nt.links.new(gt.outputs[0], bsdf.inputs["Alpha"])
        try: m.surface_render_method = "DITHERED"
        except Exception: pass
    m.use_backface_culling = True
    return m, tn


base_im = bpy.data.images.load(base_png)
mat, texnode = make_mat(base_im, ALPHA)
me.materials.append(mat)

# ---------------- AO bake (Cycles) -> multiply into the painted texture
final_png = os.path.join(TEXD, f"{NAME}.png")
tx = st["texture"][BASE_TECH]
if BAKE:
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 96
    w = sc.world or bpy.data.worlds.new("W"); sc.world = w
    try: w.light_settings.distance = 0.22
    except Exception: pass
    ao_im = bpy.data.images.new("AO", RES, RES, alpha=False, float_buffer=True)
    ao_im.colorspace_settings.name = "Non-Color"
    an = mat.node_tree.nodes.new("ShaderNodeTexImage"); an.image = ao_im
    for n in mat.node_tree.nodes: n.select = False
    an.select = True; mat.node_tree.nodes.active = an
    for o in sc.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    sc.render.bake.margin = 6
    bpy.ops.object.bake(type="AO", margin=6, use_clear=True)
    ao = np.empty(RES * RES * 4, np.float32); ao_im.pixels.foreach_get(ao); ao = ao.reshape(RES, RES, 4)[..., 0]
    k = tx["ao_min"] + (1 - tx["ao_min"]) * np.clip(ao, 0, 1) ** tx["ao_gamma"]
    out = img.copy(); out[..., :3] *= k[..., None]
    mat.node_tree.nodes.remove(an); mat.node_tree.nodes.active = texnode
    save_png(np.clip(out, 0, 1), final_png)
    sc.render.engine = "BLENDER_EEVEE"
else:
    save_png(img, final_png)
fin = bpy.data.images.load(final_png); texnode.image = fin
bpy.data.images.remove(base_im)

# ---------------- checks + export
co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
lo, hi = co.min(0), co.max(0)
bm = bmesh.new(); bm.from_mesh(me)
tris = len(bm.faces)
open_edges = sum(1 for e in bm.edges if e.is_boundary)
nonmani = sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary)
zero = sum(1 for f in bm.faces if f.calc_area() < 1e-9)
loose = sum(1 for v in bm.verts if not v.link_faces)
uvla = bm.loops.layers.uv.active
uv_out = sum(1 for f in bm.faces for l in f.loops if not (0 <= l[uvla].uv.x <= 1 and 0 <= l[uvla].uv.y <= 1))
bm.free()
dh = H.sdf_head(co)
# body check against the plain R15 dummy (no smooth fill): verts poking into the neck / upper torso, and how far
# the hair below the shoulder line sits off the back (floating check)
body_chk = {}
if L.BODY is not None:
    B_ = L.BODY
    d_b = L.sdf_body(co)
    low = co[:, 2] < B_["torso_top"] - 0.05
    body_chk = {"verts_inside_body": int(((d_b < 0) & (dh > 0)).sum()),
                "below_shoulder_verts": int(low.sum()),
                "below_shoulder_gap_to_body_p10_p50_p90": [round(float(np.percentile(d_b[low], q)), 3) for q in (10, 50, 90)] if low.any() else None,
                "lowest_z": round(float(lo[2]), 3)}
BOX = {"Normal": dict(w=1.87, up=1.25, down=1.875, front=0.9375, back=1.25),
       "Slender": dict(w=1.78, up=1.25, down=1.875, front=0.892, back=1.189)}
boxes = {}
for kname, b in BOX.items():
    llo = np.array([-b["w"] / 2, -b["front"], -b["down"]]) + 0.05
    lhi = np.array([b["w"] / 2, b["back"], b["up"]]) - 0.05
    sl = float(np.concatenate([lhi - hi, lo - llo]).min())
    axes = {"left": lhi[0] - hi[0], "right": lo[0] - llo[0], "back": lhi[1] - hi[1], "front": lo[1] - llo[1], "up": lhi[2] - hi[2], "down": lo[2] - llo[2]}
    boxes[kname] = {"pass_margin_0.05": sl >= 0, "worst_slack": round(sl, 3), "slack_per_side": {k: round(float(v), 3) for k, v in axes.items()}}
center = (lo + hi) / 2
ex = ob.copy(); ex.data = me.copy(); ex.name = f"Hair_{NAME}_export"; bpy.context.scene.collection.objects.link(ex)
ex.data.vertices.foreach_set("co", (co - center).ravel()); ex.data.update()
for x in bpy.context.scene.objects: x.select_set(False)
ex.select_set(True); bpy.context.view_layer.objects.active = ex
glb = os.path.join(EXPD, f"hair_{NAME}.glb"); fbx = os.path.join(EXPD, f"hair_{NAME}.fbx")
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_animations=False)
bpy.ops.export_scene.fbx(filepath=fbx, use_selection=True, object_types={"MESH"}, apply_unit_scale=True, apply_scale_options="FBX_SCALE_NONE",
                         axis_forward="-Z", axis_up="Y", mesh_smooth_type="FACE", path_mode="COPY", embed_textures=True, bake_anim=False, add_leaf_bones=False)
bpy.data.objects.remove(ex, do_unlink=True)
# hybrid: how close the card layer comes to the base layer (coplanar check: nearest base vertex per card vertex)
layer_chk = None
if SPLIT:
    fl = np.empty(len(me.polygons), np.int32); me.attributes["hair_layer"].data.foreach_get("value", fl)
    vl = np.zeros(len(co), np.int32)
    for poly, l_ in zip(me.polygons, fl):
        if l_ == 1: vl[list(poly.vertices)] = 1
    cv, bv = co[vl == 1], co[vl == 0]
    dmin = np.full(len(cv), 9.0)
    for k0 in range(0, len(bv), 2000):
        dmin = np.minimum(dmin, np.sqrt(((cv[:, None, :] - bv[None, k0:k0 + 2000, :]) ** 2).sum(-1)).min(1))
    layer_chk = {"card_verts": int(len(cv)), "card_verts_within_0.004_of_base": int((dmin < 0.004).sum()),
                 "card_to_base_nearest_p1_p50": [round(float(np.percentile(dmin, 1)), 4), round(float(np.percentile(dmin, 50)), 4)]}
rep = {"technique": NAME, "hybrid_split": SPLIT, "layer_check": layer_chk, "style": st["name"], "seed": SEED, "tris": tris, "tri_limit": 4000, "pieces": len(parts),
       "texture": {"file": final_png, "size": RES, "alpha": ALPHA, "texel_scale": round(float(texel), 4)},
       "open_edges": open_edges, "non_manifold_edges": nonmani, "zero_area_faces": zero, "loose_verts": loose, "uv_out_of_0_1": uv_out,
       "fit_softclamp_max_move": round(moved, 3), "bounds_blender_min": lo.round(3).tolist(), "bounds_blender_max": hi.round(3).tolist(),
       "dims_roblox_WxHxD": [round(float(hi[0] - lo[0]), 3), round(float(hi[2] - lo[2]), 3), round(float(hi[1] - lo[1]), 3)],
       "hair_box": boxes, "verts_inside_head": int((dh < 0).sum()), "body": body_chk, "top_above_head": round(float(hi[2]), 3),
       "export_centre_offset_blender": center.round(3).tolist(), "glb": glb, "fbx": fbx}
json.dump(rep, open(os.path.join(OUTD, "report.json"), "w"), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUTD, f"{NAME}.blend"))
print("INFO REPORT", json.dumps(rep))
