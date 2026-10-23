# Render one built hair (headless Blender 5.2, EEVEE, backface culling like Roblox).
#   blender -b <work>/<tech>/<tech>.blend --python render.py -- --tech clump [--res 700] [--quick]
# Writes renders/<tech>_catalog.png (hair alone, transparent bg, catalog-like front 3/4 framing),
#        renders/<tech>_front.png / _34.png / _side.png / _back.png (grey R15 dummy head + neck + upper torso, light-grey bg),
#        renders/<tech>_thumb150.png (catalog view at 150 px on the sheet grey).
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import head as H
ROOT = os.path.dirname(HERE)
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(k, d=None):
    return argv[argv.index(k) + 1] if k in argv else d
TECH = arg("--tech", "clump"); RES = int(arg("--res", "700")); QUICK = "--quick" in argv
PREFIX = arg("--prefix", TECH)
OUT = os.path.join(ROOT, arg("--outdir", "renders")); os.makedirs(OUT, exist_ok=True)
SHEET_GREY = (0.58, 0.58, 0.60)   # linear -> ~0.78 sRGB on screen
EXPOSURE = float(arg("--exposure", "-2.0"))
AMB = float(arg("--amb", "0.25")); KEY = float(arg("--key", "2.0"))
sc = bpy.context.scene
hair = [o for o in sc.objects if o.type == "MESH" and o.name.startswith("Hair_") and not o.name.endswith("export")][0]
for m in hair.data.materials:
    m.use_backface_culling = True


def setup(transparent):
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = RES
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"; sc.view_settings.look = "None"
    sc.view_settings.exposure = EXPOSURE      # calibrated so a texture value renders like Roblox catalog thumbnails
    try: sc.eevee.taa_render_samples = 24 if QUICK else 64
    except Exception: pass
    w = sc.world or bpy.data.worlds.new("World"); sc.world = w; w.use_nodes = True
    nt = w.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld"); lp = nt.nodes.new("ShaderNodeLightPath")
    amb = nt.nodes.new("ShaderNodeBackground"); amb.inputs["Color"].default_value = (1, 1, 1, 1); amb.inputs["Strength"].default_value = AMB
    cam = nt.nodes.new("ShaderNodeBackground"); cam.inputs["Color"].default_value = (*SHEET_GREY, 1); cam.inputs["Strength"].default_value = 2.0 ** -EXPOSURE
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0]); nt.links.new(amb.outputs[0], mix.inputs[1]); nt.links.new(cam.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])


def clear(prefix):
    for o in [o for o in bpy.data.objects if o.name.startswith(prefix)]:
        bpy.data.objects.remove(o, do_unlink=True)


def area(name, energy, loc, target, size, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA"); ld.energy = energy; ld.size = size; ld.color = color
    lo = bpy.data.objects.new(name, ld); lo.location = loc
    lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(lo)


def lights(center, yaw):
    """catalog-like: soft key from upper camera-left, broad fill, cool rim; rotates with the camera."""
    clear("Lgt_")
    y = math.radians(yaw)
    rot = lambda v: Vector((v[0] * math.cos(y) - v[1] * math.sin(y), v[0] * math.sin(y) + v[1] * math.cos(y), v[2]))
    c = Vector(center)
    area("Lgt_Key", 160 * KEY, c + rot((2.8, -4.2, 3.4)), c, 3.5, (1.0, 0.98, 0.95))
    area("Lgt_Fill", 60, c + rot((-4.0, -3.0, 0.5)), c, 4.0, (0.92, 0.95, 1.0))
    area("Lgt_Rim", 120, c + rot((-1.5, 4.5, 3.2)), c, 2.5, (0.9, 0.95, 1.0))
    area("Lgt_Top", 60 * KEY, c + Vector((0, 0, 4.5)), c, 3.0)


def shot(path, yaw, el, center, dist, lens, ortho_scale=None):
    clear("Cam_")
    yr, er = math.radians(yaw), math.radians(el)
    d = Vector((math.sin(yr) * math.cos(er), -math.cos(yr) * math.cos(er), math.sin(er)))
    cd = bpy.data.cameras.new("Cam_"); cd.lens = lens
    if ortho_scale: cd.type = "ORTHO"; cd.ortho_scale = ortho_scale
    co = bpy.data.objects.new("Cam_", cd); co.location = Vector(center) + d * dist
    co.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(co); sc.camera = co
    lights(center, yaw)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path, check_existing=False)
    px = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(px); bpy.data.images.remove(im)
    a = px.reshape(-1, 4)
    print(f"INFO render {os.path.basename(path)} alpha_cov={float((a[:, 3] > 0.5).mean()):.3f} max={float(a[:, :3].max()):.3f}")


def dummy():
    """grey R15 dummy: classic head (head.py profile), neck, upper torso + shoulders, dark dot eyes."""
    grey = bpy.data.materials.new("DummyGrey"); grey.use_nodes = True
    b = grey.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1); b.inputs["Roughness"].default_value = 0.6
    eye = bpy.data.materials.new("DummyEye"); eye.use_nodes = True
    eye.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.02, 0.02, 0.025, 1)
    s = np.linspace(0, H._S4, 60); r, z, _, _ = H.prof(s); r[0] = r[-1] = 0
    bm = bmesh.new(); seg = 96; rings = []
    for i in range(len(s)):
        if r[i] < 1e-6: rings.append([bm.verts.new((0, 0, z[i]))]); continue
        rings.append([bm.verts.new((r[i] * math.sin(a), -r[i] * math.cos(a), z[i])) for a in np.arange(seg) / seg * 2 * math.pi])
    for i in range(len(rings) - 1):
        A, B = rings[i], rings[i + 1]
        for k in range(seg):
            k2 = (k + 1) % seg
            if len(A) == 1: bm.faces.new((A[0], B[k], B[k2]))
            elif len(B) == 1: bm.faces.new((A[k], B[0], A[k2]))
            else: bm.faces.new((A[k], B[k], B[k2], A[k2]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("Dummy_Head"); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new("Dummy_Head", me); sc.collection.objects.link(o); me.materials.append(grey)
    # R15 proportions matching style['body_proxy'] (torso top -1.25 = shoulder line, 2 x 1 x 1.6 upper torso)
    for nm, size, loc in (("Dummy_Neck", (0.55, 0.55, 0.3), (0, 0, -1.3)), ("Dummy_Torso", (2.0, 1.0, 1.6), (0, 0, -2.05))):
        bpy.ops.mesh.primitive_cube_add(size=1, location=loc); t = bpy.context.active_object; t.name = nm; t.scale = size
        bpy.ops.object.transform_apply(scale=True)
        bv = t.modifiers.new("b", "BEVEL"); bv.width = 0.1; bv.segments = 4
        t.data.materials.append(grey)
        for p in t.data.polygons: p.use_smooth = True
    for sx in (-0.2, 0.2):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.065, location=(sx, -0.585, -0.58))
        e = bpy.context.active_object; e.name = "Dummy_Eye"; e.scale = (1, 0.35, 1.4); e.data.materials.append(eye)


co = np.array([hair.matrix_world @ v.co for v in hair.data.vertices])
lo, hi = co.min(0), co.max(0)
# 1) catalog view: hair alone, transparent, ortho framed on the projected extents (like the catalog thumbnails)
setup(True)
yaw, el = 12, 8
yr, er = math.radians(yaw), math.radians(el)
dn = np.array([math.sin(yr) * math.cos(er), -math.cos(yr) * math.cos(er), math.sin(er)])
rt = np.cross(dn, [0, 0, 1.0]); rt /= np.linalg.norm(rt); up = np.cross(rt, dn)
pu, pv = co @ rt, co @ up
c = rt * (pu.min() + pu.max()) / 2 + up * (pv.min() + pv.max()) / 2 + dn * float((co @ dn).mean())
shot(os.path.join(OUT, f"{PREFIX}_catalog.png"), yaw, el, c, 8, 50, ortho_scale=max(pu.ptp() if hasattr(pu, 'ptp') else np.ptp(pu), np.ptp(pv)) * 1.06)
if "--catalog-only" in argv:
    sys.exit(0)
# 2) dummy views
dummy()
setup(False)
C = (0, 0, -0.8)       # round 3: framed lower + further so the long back and the shoulders are in shot
for name, yaw, el in (("front", 0, 6), ("34", 40, 10), ("side", 90, 4), ("back", 180, 8)):
    shot(os.path.join(OUT, f"{PREFIX}_{name}.png"), yaw, el, C, 6.8, 85, ortho_scale=None)
print("INFO done")
