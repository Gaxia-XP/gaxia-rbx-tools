"""Poses the rig from build/clips.json and renders frames.
blender -b build/dragon.blend -P render.py -- <out> <px> <view dx,dy,dz> <scale> <cx,cy,cz> Clip:t[,t..] ...   (t 0..1, or 'all' for every 2nd frame)"""
import bpy, sys, os, json
from mathutils import Vector, Matrix, Quaternion
a = sys.argv[sys.argv.index("--") + 1:]; out, px, vw, scl, ce = a[0], int(a[1]), a[2], float(a[3]), a[4]; J = json.load(open("build/clips.json")); sc = bpy.context.scene; rig = bpy.data.objects["Rig"]; NM = J["bones"]
R0 = rig.data.bones["Root"].matrix_local.to_3x3().to_quaternion(); os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
def pose(c, t):
    d = J["clips"][c]; i = min(round(t * (len(d["rot"]) - 1)), len(d["rot"]) - 1)
    for n, q in zip(NM, d["rot"][i]):
        b = rig.pose.bones[n]; b.rotation_mode = "QUATERNION"; b.rotation_quaternion = R0.inverted() @ Quaternion(q) @ R0
    rig.pose.bones["Body"].location = R0.inverted() @ Vector(d["pos"][i])
for e in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try: sc.render.engine = e; break
    except TypeError: pass
sc.eevee.taa_render_samples = 16; sc.view_settings.view_transform = "Standard"; w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; b = w.node_tree.nodes["Background"]; b.inputs[0].default_value = (.90, .93, .97, 1); b.inputs[1].default_value = .70
s = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); s.data.energy = 2.0; s.data.angle = .3; s.data.color = (1, .98, .95); sc.collection.objects.link(s)
c = bpy.data.objects.new("c", bpy.data.cameras.new("c")); c.data.type = "ORTHO"; c.data.ortho_scale = scl; sc.collection.objects.link(c); sc.camera = c; sc.render.resolution_x = px; sc.render.resolution_y = int(px * .7)
if os.environ.get("GROUND", "1") == "1":
    m = bpy.data.meshes.new("g"); m.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new("g", m); sc.collection.objects.link(g); mt = bpy.data.materials.new("g"); mt.use_nodes = True; mt.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.78, .83, .87, 1); mt.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1; m.materials.append(mt)
z = Vector(tuple(map(float, vw.split(",")))).normalized(); x = Vector((0, 0, 1)).cross(z).normalized(); y = z.cross(x); Q = Matrix((x, y, z)).transposed(); M = Q.to_4x4(); M.translation = Vector(tuple(map(float, ce.split(",")))) + z * 60; c.matrix_world = M
if os.environ.get("WHITE"): sc.render.film_transparent = True
s.matrix_world = (Q @ Vector((-.35, .85, .6))).to_track_quat("Z", "Y").to_matrix().to_4x4(); sc.render.image_settings.file_format = "JPEG"; k = 0
for q in a[5:]:
    n, ts = q.split(":"); N = len(J["clips"][n]["rot"]) - 1; ts = [i / N for i in range(0, N + (0 if J["clips"][n]["loop"] else 1), max(2, N // 20))] if ts == "all" else [float(v) for v in ts.split(",")]
    for t in ts: pose(n, t); sc.render.filepath = os.path.abspath(f"{out}_{k:03}.jpg"); bpy.ops.render.render(write_still=True); k += 1
