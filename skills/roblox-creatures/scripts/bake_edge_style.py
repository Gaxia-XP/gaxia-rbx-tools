# Bake the "edge style" into a per-mesh texture so it shows in Roblox (which renders smooth shading only):
# the mesh's own texture (resampled, so painted details survive), a light line along every convex edge and a dark line along every concave edge,
# each line as strong as the edge's bend. This is what Blender's Workbench cavity draws in preview_tiles.py.
# See docs/Design-EdgeStyle.md.
#
# blender -b --python tools/blender/bake_edge_style.py -- <outdir> [--res 1024] [--ridge 0.35] [--valley 0.2]
#         [--width 0.006] [--max-width 0.12] [--glow 0.8] [--spread 4] [--full 24] [--min-bend 2] [--valley-min 10]
#         [--min-face 10] [--smooth] a.glb b.glb ...
#   --width  line half-width as a fraction of the model's largest dimension, capped at --max-width studs and
#            at what keeps each face's halo within half its width (never thinner than 1.25 texels)
#   --glow / --spread  a soft halo around each line: its strength relative to the core, and its radius as a
#            multiple of the core half-width (the halo is what makes the lines read soft rather than drawn)
#   --smooth keep smooth shading; by default the mesh is exported flat-shaded so each face catches light on its own
#   --min-bend  edges bent less than this many degrees get no line (raise it for dense, smooth meshes)
#   --full   edge bend in degrees that gets the full line strength (weaker bends fade toward --min-bend; at least
#            --min-bend + 15)
#   --valley-min  concave bends below this many degrees get no dark line (shallow ones read as dirt streaks)
#   --min-face  faces narrower than this many texels get no lines (thin tubes and dense rings read as rope otherwise)
# Round/organic meshes: --min-bend 25 --ridge 0.2 (the default lines every row edge and reads as a waffle grid).
# Lines never bring a colour within 40 RGB of a locked gameplay colour (docs/MAP-Design.md) unless its source was already that close.
# Writes <outdir>/<name>.glb (one mesh, one UV, embedded texture) and <outdir>/<name>_Edge.png.
import bpy, bmesh, sys, math
import numpy as np
from pathlib import Path

argv = sys.argv[sys.argv.index("--") + 1:]
opts = {"--res": 1024, "--ridge": 0.35, "--valley": 0.2, "--width": 0.006, "--max-width": 0.12, "--glow": 0.8,
        "--spread": 4.0, "--full": 24.0, "--min-bend": 2.0, "--valley-min": 10.0, "--min-face": 10.0}
# resolve: image saves and renders treat a relative path as relative to the (unsaved) .blend, i.e. the drive root
outdir, files, i, SMOOTH = Path(argv[0]).resolve(), [], 1, False
while i < len(argv):
    if argv[i] == "--smooth":
        SMOOTH = True; i += 1
    elif argv[i] in opts:
        opts[argv[i]] = type(opts[argv[i]])(argv[i + 1]); i += 2
    else:
        files.append(argv[i]); i += 1
outdir.mkdir(parents=True, exist_ok=True)
RES, RIDGE, VALLEY, WIDTH, FULL = opts["--res"], opts["--ridge"], opts["--valley"], opts["--width"], math.radians(opts["--full"])
VMIN = math.radians(opts["--valley-min"])
GLOW, SPREAD = opts["--glow"], opts["--spread"]
LOW = math.radians(opts["--min-bend"])
# The fade needs room above --min-bend. Before 2026-10-17 a --min-bend at or above --full (the dense preset, 25 vs 24)
# made every line strength negative, so those bakes have no lines at all (same output as --ridge 0 --valley 0).
FULL = max(FULL, LOW + math.radians(15))
MIN_PX = 1.25
MAX_SPLIT = 48  # most colour groups that get their own UV islands
EDGE_PX = 1.5  # faces also paint texels this close outside them, unless another face covers that texel
MIN_FACE = opts["--min-face"]
# Locked gameplay colours (docs/MAP-Design.md), sRGB 0-1 like the image pixels; lines keep texels this far from them.
LOCKED = np.array([[int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)] for h in
                   ("0000FE",)], dtype=np.float32)  # Free UGC Obby has no locked decor colours yet (Fable Runners list removed 2026-10-22): guard is a no-op
LOCK_DIST = 41 / 255  # 40 plus a margin for 8-bit rounding in the saved PNG


def sample(img, u, v):
    """Nearest-texel lookup in an (h, w, 3) array; u, v arrays wrap like a repeating texture."""
    h, w = img.shape[:2]
    x = np.clip(((u % 1.0) * w).astype(int), 0, w - 1); y = np.clip(((v % 1.0) * h).astype(int), 0, h - 1)
    return img[y, x]


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / L2, 0.0, 1.0) if L2 > 0 else np.zeros_like(px)
    return np.hypot(px - (ax + t * dx), py - (ay + t * dy))


def layout_area(me, uv):
    """Total UV area of all polygons for a flat (u, v, u, v, ...) loop array."""
    uv = uv.reshape(-1, 2); total = 0.0
    for p in me.polygons:
        P = uv[p.loop_start:p.loop_start + p.loop_total]
        total += 0.5 * abs(np.dot(P[:, 0], np.roll(P[:, 1], -1)) - np.dot(P[:, 1], np.roll(P[:, 0], -1)))
    return total


def dilate(rgb, filled, steps):
    """Grow each island outward so texture filtering at island borders doesn't pull in background."""
    for _ in range(steps):
        new = filled.copy()
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            src_f = np.roll(filled, (dy, dx), axis=(0, 1))
            src_c = np.roll(rgb, (dy, dx), axis=(0, 1))
            take = src_f & ~new
            rgb[take] = src_c[take]
            new |= take
        filled = new
    return rgb


for g in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(Path(g).resolve()))
    obs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    me = ob.data
    size = max(ob.dimensions)
    # Weld coincident vertices: a flat-shaded GLB arrives with every face split off (glTF splits vertices on normals),
    # and split faces share no edges, so the bend pass below would find no edges and draw no lines. UVs are per loop,
    # so the source texture lookup is unchanged.
    # glTF also splits at UV seams (every swatch boundary), so --smooth meshes need it too; custom normals are per loop
    # and survive the weld.
    bm = bmesh.new(); bm.from_mesh(me)
    n_before = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4 * size)
    welded = n_before - len(bm.verts)
    bm.to_mesh(me); bm.free(); me.update()
    half_w = min(WIDTH * size, opts["--max-width"])

    # Source colour per material: its texture as an (h, w, 3) array, or a 1x1 of the flat base colour.
    pal = {}
    for k, m in enumerate(me.materials):
        tex = next((n.image for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image), None) if m and m.use_nodes else None
        if tex:
            w, h, ch = tex.size[0], tex.size[1], tex.channels
            pal[k] = np.array(tex.pixels[:], dtype=np.float32).reshape(h, w, ch)[..., :3]
        else:
            bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m and m.use_nodes else None
            c = bsdf.inputs["Base Color"].default_value if bsdf else (1, 1, 1, 1)
            pal[k] = np.array([[[c[0], c[1], c[2]]]], dtype=np.float32)
    white = np.ones((1, 1, 3), dtype=np.float32)

    # Source colour of every face (sampled at its UV centre), grouped per material and 8-bit colour.
    src_uv = me.uv_layers[0].data
    groups, face_group = {}, np.zeros(len(me.polygons), dtype=np.int64)
    for p in me.polygons:
        cu, cv = np.mean([src_uv[l].uv for l in p.loop_indices], axis=0)
        c = sample(pal.get(p.material_index, white), np.array([cu]), np.array([cv]))[0]
        face_group[p.index] = groups.setdefault((p.material_index,) + tuple(np.round(c * 255).astype(int)), len(groups))
    loop_face = np.zeros(len(me.loops), dtype=np.int64)
    for p in me.polygons:
        loop_face[p.loop_start:p.loop_start + p.loop_total] = p.index

    # Unique UV layout for the baked texture.
    bake_uv = me.uv_layers.new(name="Bake")
    me.uv_layers.active = bake_uv
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    # correct_aspect off: otherwise islands get squashed to the old (non-square) palette texture's aspect.
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.006, correct_aspect=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    smart = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers["Bake"].data.foreach_get("uv", smart)
    # Split the islands wherever the source colour changes, by moving each colour group to its own UV tile before the
    # repack (the packer finds islands by shared UVs). Inside one island a colour boundary is a row of texel steps,
    # which shows as teeth up close; on its own island each colour ends at the face edge, like the palette original.
    split = smart.reshape(-1, 2).copy()
    split[:, 0] += 2.0 * face_group[loop_face]
    # A painted (non-palette) texture gives nearly every face its own colour; splitting those would shred the layout.
    do_split = 1 < len(groups) <= MAX_SPLIT
    if not do_split:
        split = smart.reshape(-1, 2)
    layouts = [] if do_split else [smart]
    # Repack with free rotation, which usually fills 1.5-2x more of the texture. Also keep an axis-aligned pack and,
    # without a split, smart project's own layout: the free packer did worse on a lily pad and a mushroom cap.
    for kw in (dict(rotate=True, rotate_method="ANY", shape_method="CONCAVE"), dict(rotate=False, shape_method="AABB")):
        me.uv_layers["Bake"].data.foreach_set("uv", split.ravel())
        bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.pack_islands(margin=0.003, **kw)
        bpy.ops.object.mode_set(mode="OBJECT")
        packed = np.empty_like(smart)
        me.uv_layers["Bake"].data.foreach_get("uv", packed)
        layouts.append(packed)
    me.uv_layers["Bake"].data.foreach_set("uv", max(layouts, key=lambda uv: layout_area(me, uv)))

    # Signed bend per edge: + convex (ridge, light), - concave (valley, dark). Boundary edges get none.
    bm = bmesh.new(); bm.from_mesh(me); bm.edges.ensure_lookup_table()
    bend = {}
    for e in bm.edges:
        if len(e.link_faces) == 2:
            bend[e.index] = e.calc_face_angle_signed(0.0)
    bm.free()
    n_lines = sum(1 for a in bend.values() if abs(a) >= LOW)
    edge_key = {tuple(sorted(ek)): ei for ei, ek in enumerate(me.edge_keys)}

    rgb = np.zeros((RES, RES, 3), dtype=np.float32)
    filled = np.zeros((RES, RES), dtype=bool)
    owned = np.zeros((RES, RES), dtype=bool)  # texels whose centre lies inside a face
    tris_by_poly = {}
    me.calc_loop_triangles()
    for t in me.loop_triangles:
        tris_by_poly.setdefault(t.polygon_index, []).append(t.loops)
    # Fetch layer data only after the edit-mode round trip: it reallocates mesh data, so older handles go stale.
    buv = me.uv_layers["Bake"].data
    uv0 = me.uv_layers[0].data
    widths, guarded = [], 0
    for p in me.polygons:
        loops = list(p.loop_indices)
        P = np.array([buv[l].uv for l in loops], dtype=np.float64) * RES  # polygon in pixel space
        uv_area = 0.5 * abs(np.dot(P[:, 0], np.roll(P[:, 1], -1)) - np.dot(P[:, 1], np.roll(P[:, 0], -1)))
        if uv_area <= 1e-9 or p.area <= 1e-12:
            continue
        px_per_stud = math.sqrt(uv_area / p.area)
        # Narrow faces (thin tubes, dense grids) get thinner lines: the halo may cover at most half the face's
        # width, otherwise every face is all line and the surface reads as rope or knitting.
        co = [me.vertices[v].co for v in p.vertices]
        longest = max((co[k] - co[(k + 1) % len(co)]).length for k in range(len(co)))
        face_w = 2.0 * p.area / longest if longest > 0 else 0.0
        hw = max(min(half_w, 0.5 * face_w / SPREAD), MIN_PX / px_per_stud)
        face_px = face_w * px_per_stud
        widths.append(face_px)
        # Faces only a few texels wide (thin tubes, dense ring grids) get no lines at all: even the thinnest line
        # fills them, so they read as rope or knitting. Flat shading still shows their facets.
        draw = face_px >= MIN_FACE
        src = pal.get(p.material_index, white)
        x0, y0 = np.floor(P.min(0)).astype(int) - 1; x1, y1 = np.ceil(P.max(0)).astype(int) + 1
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, RES - 1), min(y1, RES - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        inside = np.zeros(gx.shape, dtype=bool); exact = np.zeros(gx.shape, dtype=bool)
        col = np.zeros(gx.shape + (3,), dtype=np.float32)
        lidx = {l: n for n, l in enumerate(loops)}
        for tl in tris_by_poly.get(p.index, []):
            a, b, c = (P[lidx[l]] for l in tl)
            d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(d) < 1e-12: continue
            l1 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / d
            l2 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / d
            l3 = 1 - l1 - l2
            # Distance outside each edge in texels. A texel belongs to the face its centre lies in; the margin only covers
            # island borders, so filtering there reads the island's own colour. (The margin used to be in barycentric
            # units, which grows with the triangle, so big faces painted several texels over their neighbours.)
            ha, hb, hc = (abs(d) / max(np.hypot(*(q - r)), 1e-12) for q, r in ((b, c), (c, a), (a, b)))
            m = np.minimum(np.minimum(l1 * ha, l2 * hb), l3 * hc)
            tri = (m >= -EDGE_PX) & ~inside
            if not tri.any(): continue
            exact |= tri & (m >= 0)
            # Interpolate the original UV inside the triangle and resample the source texture there.
            ua, ub, uc = (np.array(uv0[l].uv) for l in tl)
            u = l1[tri] * ua[0] + l2[tri] * ub[0] + l3[tri] * uc[0]
            v = l1[tri] * ua[1] + l2[tri] * ub[1] + l3[tri] * uc[1]
            col[tri] = sample(src, u, v)
            inside |= tri
        if not inside.any():
            continue
        light = np.zeros(gx.shape); dark = np.zeros(gx.shape)
        n = len(loops)
        for k in range(n):
            vi, vj = p.vertices[k], p.vertices[(k + 1) % n]
            ang = bend.get(edge_key.get(tuple(sorted((vi, vj)))), 0.0)
            if not draw or abs(ang) < LOW or (ang < 0 and -ang < VMIN): continue
            s = min(1.0, (abs(ang) - LOW) / (FULL - LOW))
            dist = seg_dist(gx, gy, P[k][0], P[k][1], P[(k + 1) % n][0], P[(k + 1) % n][1]) / px_per_stud
            core = np.clip(1.0 - dist / hw, 0.0, 1.0) ** 1.5
            halo = GLOW * np.exp(-3.0 * (dist / (hw * SPREAD)) ** 2)
            prof = np.maximum(core, halo) * s
            if ang > 0: light = np.maximum(light, prof)
            else: dark = np.maximum(dark, prof)
        # Locked-colour guard: a line may not push a texel to within LOCK_DIST of a gameplay colour (a light line on
        # gold lands right on the safe-floor check colour). Weaken the line on those texels until it clears. Texels whose
        # source colour is already that close to a locked colour (palette pumpkin, cream, ink) keep their full lines toward it:
        # holding them to their source distance erased the approved creases on the pumpkins.
        best = np.zeros(gx.shape, dtype=np.float32); done = np.zeros(gx.shape, dtype=bool)
        src_near = np.linalg.norm(col[..., None, :] - LOCKED, axis=-1) < LOCK_DIST  # per locked colour
        for t in (1.0, 0.85, 0.7, 0.55, 0.4, 0.25, 0.1, 0.0):
            c = col * (1.0 - VALLEY * t * dark[..., None])
            c = c + (1.0 - c) * (RIDGE * t * light[..., None])
            ok = ((np.linalg.norm(c[..., None, :] - LOCKED, axis=-1) >= LOCK_DIST) | src_near).all(axis=-1)
            take = ok & ~done
            best[take] = t; done |= take
        guarded += int((inside & (best < 1.0) & ((light > 0) | (dark > 0))).sum())
        col = col * (1.0 - VALLEY * best[..., None] * dark[..., None])
        col = col + (1.0 - col) * (RIDGE * best[..., None] * light[..., None])
        sl = (slice(y0, y1 + 1), slice(x0, x1 + 1))
        put = exact | (inside & ~owned[sl])
        rgb[sl][put] = col[put]
        owned[sl] |= exact
        filled[sl] |= inside
    coverage = filled.mean()
    rgb = dilate(rgb, filled, 8)

    name = Path(g).stem
    img = bpy.data.images.new(name + "_Edge", RES, RES)
    rgba = np.concatenate([rgb, np.ones((RES, RES, 1), dtype=np.float32)], axis=2)
    img.pixels.foreach_set(rgba.ravel())
    png = outdir / (name + "_Edge.png")
    img.filepath_raw = str(png); img.file_format = "PNG"; img.save()

    fm = bpy.data.materials.new(name + "_Edge"); fm.use_nodes = True
    nt = fm.node_tree; bsdf = nt.nodes["Principled BSDF"]; bsdf.inputs["Roughness"].default_value = 0.8
    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = img
    nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
    me.materials.clear(); me.materials.append(fm)
    for f in me.polygons: f.material_index = 0
    me.uv_layers.remove(me.uv_layers[0])
    if not SMOOTH:
        # Imported custom normals would override the shading, so clear them before going flat.
        bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
        bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.shade_flat()
    bpy.ops.export_scene.gltf(filepath=str(outdir / (name + ".glb")), export_format="GLB")
    w = np.array(widths)
    print("BAKED", name, len(me.polygons), "faces, %d colours, %d vertices welded, %d edges past --min-bend, line half-width %.3f studs, texture coverage %.0f%%, face width p25/p50 %.1f/%.1f px, %.0f%% of faces wide enough for lines, %d line texels weakened by the locked-colour guard ->"
          % (len(groups), welded, n_lines, half_w, coverage * 100, np.percentile(w, 25), np.percentile(w, 50), (w >= MIN_FACE).mean() * 100, guarded), png)
