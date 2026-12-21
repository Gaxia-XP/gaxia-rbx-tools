# blender -b --factory-startup -P render.py -- <dir> <name> <persp x,y,z> <ortho>   (run.py calls this)
# Paints the square marks into the baked textures, rounds or smooths each part as the creature script asked,
# exports <dir>/<name>_softfacet.glb and renders six views to <dir>/renders/. The preview light is not Roblox's.
import bpy, sys, json, math
import numpy as np
from mathutils import Vector, Matrix
D, name, pv, ortho = sys.argv[sys.argv.index("--") + 1:]; J = json.load(open(f"{D}/raw/{name}.json"))
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; obs = []; tris = 0
for part in J["parts"]:
    bpy.ops.import_scene.gltf(filepath=f"{D}/baked/{name}_{part}.glb"); o = bpy.context.selected_objects[0]; obs.append(o); me = o.data
    img = next(n.image for n in me.materials[0].node_tree.nodes if n.type == "TEX_IMAGE"); R = img.size[0]
    ms = [m for m in J["marks"] if m["part"] == part]; me.calc_loop_triangles(); pass
    if ms:
        a = np.array(img.pixels[:], np.float32).reshape(R, R, 4); uv = me.uv_layers[0].data; M = o.matrix_world
        for m in ms: m.update({k: np.array(m[k]) for k in ("c", "n", "u", "w", "color")})
        for t in me.loop_triangles:
            co = np.array([M @ me.vertices[v].co for v in t.vertices]); nr = np.cross(co[1] - co[0], co[2] - co[0]); nr /= np.linalg.norm(nr) + 1e-9; ce = co.mean(0); rad = np.linalg.norm(co - ce, axis=1).max()
            near = [m for m in ms if nr @ m["n"] > .25 and np.linalg.norm(ce - m["c"]) < rad + m["r"] * 2 and abs((ce - m["c"]) @ m["n"]) < rad + .5]
            if not near: continue
            p = np.array([uv[l].uv for l in t.loops]) * R; x0, y0 = np.maximum(np.floor(p.min(0)).astype(int) - 2, 0); x1, y1 = np.minimum(np.ceil(p.max(0)).astype(int) + 2, R - 1)
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5); d = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
            if abs(d) < 1e-9: continue
            l1 = ((p[1, 1] - p[2, 1]) * (gx - p[2, 0]) + (p[2, 0] - p[1, 0]) * (gy - p[2, 1])) / d; l2 = ((p[2, 1] - p[0, 1]) * (gx - p[2, 0]) + (p[0, 0] - p[2, 0]) * (gy - p[2, 1])) / d; l3 = 1 - l1 - l2
            e = 1.6 / max(1, min(x1 - x0, y1 - y0)); ins = (l1 > -e) & (l2 > -e) & (l3 > -e); q = l1[..., None] * co[0] + l2[..., None] * co[1] + l3[..., None] * co[2]
            px = math.sqrt(abs(d) / (np.linalg.norm(np.cross(co[1] - co[0], co[2] - co[0])) + 1e-9)); reg = a[y0:y1 + 1, x0:x1 + 1]
            for m in near:
                v = q - m["c"]; h = np.maximum(abs(v @ m["u"]), abs(v @ m["w"])); s = 1 / px
                o1 = np.clip((m["r"] - h) / s + .5, 0, 1); i1 = np.clip((m["r"] - m["line"] - h) / s + .5, 0, 1); k = (o1 - i1) * m["alpha"] * ins
                if m["fill"]: f = (i1 * .6 * ins)[..., None]; reg[..., :3] = reg[..., :3] * (1 - f) + np.array(m["fill"]) * f
                reg[..., :3] = reg[..., :3] * (1 - k[..., None]) + m["color"] * k[..., None]
        img.pixels.foreach_set(a.ravel()); img.update(); img.filepath_raw = f"{D}/baked/{name}_{part}_Edge.png"; img.file_format = "PNG"; img.save(); img.pack()
soft = J["soft"]; tris = 0
for part, o in zip(J["parts"], obs):     # round the facet edges after the bake, keep the big faces flat
    if part in soft:
        me = o.data; import bmesh; bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(me); bm.free()
        bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action="DESELECT"); o.select_set(True)
        if me.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
        bpy.ops.object.shade_smooth()
        if soft[part] < 0:                  # leaves and pleats: smooth along their length, crisp along the ridges
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(-soft[part])); o.data.calc_loop_triangles(); k = len(o.data.loop_triangles); tris += k; print("PART", part, k); continue
        b = o.modifiers.new("b", "BEVEL"); b.width = soft[part]; b.segments = 2; b.limit_method = "ANGLE"; b.angle_limit = math.radians(9); b.use_clamp_overlap = True; b.loop_slide = True
        n = o.modifiers.new("n", "WEIGHTED_NORMAL"); n.keep_sharp = False; n.weight = 80
        bpy.ops.object.modifier_apply(modifier="b"); bpy.ops.object.modifier_apply(modifier="n")
    o.data.calc_loop_triangles(); k = len(o.data.loop_triangles); tris += k; print("PART", part, k)
bpy.ops.object.select_all(action="DESELECT")
for o in obs: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=f"{D}/{name}_softfacet.glb", use_selection=True, export_format="GLB"); print("TOTAL TRIS", tris)
for o in obs:
    m = o.data.materials[0]; nt = m.node_tree; tx = next(n for n in nt.nodes if n.type == "TEX_IMAGE"); ou = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[1].default_value = .38; df = nt.nodes.new("ShaderNodeBsdfDiffuse"); ad = nt.nodes.new("ShaderNodeAddShader")
    for x, y in ((tx.outputs[0], em.inputs[0]), (tx.outputs[0], df.inputs[0]), (em.outputs[0], ad.inputs[0]), (df.outputs[0], ad.inputs[1]), (ad.outputs[0], ou.inputs[0])): nt.links.new(x, y)
for e in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try: sc.render.engine = e; break
    except TypeError: pass
sc.view_settings.view_transform = "Standard"; w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = (.88, .86, .92, 1); bg.inputs[1].default_value = .40
su = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); su.data.energy = 1.2; su.data.angle = .6; sc.collection.objects.link(su)
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); cam.data.type = "ORTHO"; cam.data.ortho_scale = float(ortho); sc.collection.objects.link(cam); sc.camera = cam
sc.render.resolution_x = sc.render.resolution_y = 1000; sc.render.film_transparent = True
pts = [o.matrix_world @ v.co for o in obs for v in o.data.vertices]; mid = Vector([(min(p[i] for p in pts) + max(p[i] for p in pts)) / 2 for i in range(3)])
print("SIZE", [round(max(p[i] for p in pts) - min(p[i] for p in pts), 2) for i in range(3)])
for k, d, up in (("persp", tuple(map(float, pv.split(","))), (0, 0, 1)), ("side", (-1, 0, 0), (0, 0, 1)), ("front", (0, -1, 0), (0, 0, 1)), ("top", (0, 0, 1), (1, 0, 0)), ("bottom", (0, 0, -1), (-1, 0, 0)), ("back", (0, 1, 0), (0, 0, 1))):
    z = Vector(d).normalized(); x = Vector(up).cross(z).normalized(); y = z.cross(x); Q = Matrix((x, y, z)).transposed(); M = Q.to_4x4(); M.translation = mid + z * 60; cam.matrix_world = M
    su.matrix_world = (Q @ Vector((-.35, .85, .62))).to_track_quat("Z", "Y").to_matrix().to_4x4(); sc.render.filepath = f"{D}/renders/{name}_{k}.png"; bpy.ops.render.render(write_still=True)
