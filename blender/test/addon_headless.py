"""Headless tests for blender/addon/GaxiaRbxTools_Blender.py.

Runs every add-on handler inside Blender's Python module, without the network
bridge or a Blender window. Needs the `bpy` package (Python 3.11):

    python3.11 -m venv .venv-bpy && .venv-bpy/bin/pip install bpy==4.5.14
    .venv-bpy/bin/python blender/test/addon_headless.py

or inside an installed Blender:

    blender --background --factory-startup --python blender/test/addon_headless.py

Also passes with bpy 5.0.x. Not part of CI (the bpy wheel is ~400 MB).
An optional argument (after `--` under Blender) points at another add-on file.
"""
import importlib.util, json, os, sys, tempfile, base64, struct, zlib
from types import SimpleNamespace
import bpy

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
ADDON = ARGS[0] if ARGS and ARGS[0].endswith(".py") else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "addon", "GaxiaRbxTools_Blender.py")
spec = importlib.util.spec_from_file_location("mcp_addon", ADDON)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
D = m.dispatch
TMP = tempfile.mkdtemp()
os.environ["BLENDER_WORKSPACE_DIR"] = TMP
results = {"pass": 0, "fail": 0}

def check(name, cond, detail=None):
    if cond:
        results["pass"] += 1
    else:
        results["fail"] += 1
        print("FAIL", name, "" if detail is None else json.dumps(detail, default=str)[:600])

def near(a, b, tol=1e-3):
    return all(abs(x - y) < tol for x, y in zip(a, b))

def png(path, w=8, h=8, rgb=(255, 0, 0)):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    open(path, "wb").write(data)
    return path

r = D("__info", {}); check("info", r.get("version") == "8.7.0", r)
r = D("blender_scene", {"action": "clear", "confirm": True}); check("clear", r.get("ok"), r)
r = D("blender_scene", {"action": "list"}); check("list empty", r.get("count") == 0, r)

# primitives at exact size
for kind in ["cube", "sphere", "ico_sphere", "cylinder", "cone", "torus", "monkey"]:
    r = D("blender_model", {"action": "primitive", "kind": kind, "size": [4, 2, 1], "name": "P_" + kind})
    check(f"primitive {kind}", r.get("ok") and near(r["size"], [4, 2, 1]), r)
r = D("blender_model", {"action": "primitive", "kind": "plane", "name": "Floor"})
check("plane default size", r.get("ok") and near(r["size"], [2, 2, 0]), r)
r = D("blender_model", {"action": "primitive", "kind": "cube", "name": "Box", "location": [0, 0, 5], "rotation": [0, 0, 45]})
check("cube tris", r.get("triangles") == 12, r)

# scene ops
r = D("blender_scene", {"action": "transform", "names": ["Box"], "size": [2, 4, 6]})
check("transform size", near(r["objects"][0]["size"], [2, 4, 6]), r)
r = D("blender_scene", {"action": "inspect", "name": "Box"})
check("inspect not applied", r.get("scale_applied") is False and r.get("rotation_applied") is False, r)
r = D("blender_scene", {"action": "apply_transform", "names": ["Box"]}); check("apply", r.get("ok"), r)
r = D("blender_scene", {"action": "inspect", "name": "Box"})
check("inspect applied", r.get("scale_applied") and r.get("rotation_applied"), r)
r = D("blender_scene", {"action": "origin", "names": ["Box"], "to": "bottom"})
b = D("blender_scene", {"action": "inspect", "name": "Box"})
check("origin bottom", abs(b["location"][2] - b["bounds"]["min"][2]) < 1e-3, b)
r = D("blender_scene", {"action": "duplicate", "name": "Box", "new_name": "Box2", "offset": [10, 0, 0]})
check("duplicate", r.get("name") == "Box2", r)
r = D("blender_scene", {"action": "join", "names": ["Box", "Box2"], "new_name": "Boxes"})
check("join", r.get("name") == "Boxes" and r.get("triangles") == 24, r)
r = D("blender_scene", {"action": "rename", "name": "Boxes", "new_name": "Crates"}); check("rename", r.get("name") == "Crates", r)
r = D("blender_scene", {"action": "parent", "names": ["P_cube"], "parent": "Crates"}); check("parent", r.get("parent") == "Crates", r)
r = D("blender_scene", {"action": "delete", "names": ["P_monkey"]}); check("delete", r.get("deleted") == ["P_monkey"], r)
r = D("blender_scene", {"action": "inspect", "name": "Nope"}); check("missing object error", "error" in r, r)

# modifiers
r = D("blender_model", {"action": "modifier", "name": "P_cube", "type": "bevel", "settings": {"width": 0.1, "segments": 2}})
check("bevel modifier", r.get("ok") and r.get("applied") and r["triangles"] > r["triangles_before"], r)
r = D("blender_model", {"action": "modifier", "name": "P_cube", "type": "NOPE"})
check("bad modifier type", "error" in r and "BEVEL" in r["error"], r)
r = D("blender_model", {"action": "modifier", "name": "P_cylinder", "type": "BEVEL", "settings": {"limit_method": "angle", "angle_limit": 30, "width": 0.05}})
check("angle setting in degrees", r.get("ok"), r)
r = D("blender_model", {"action": "modifier", "name": "P_cone", "type": "MIRROR", "settings": {"mirror_object": "Floor", "use_axis": [True, False, False]}, "apply": False})
check("object setting by name", r.get("ok") and not r.get("applied"), r)
r = D("blender_model", {"action": "modifier", "name": "P_cone", "type": "ARRAY", "settings": {"no_such": 1}})
check("bad setting reported", r.get("ok") is False and r.get("errors"), r)

# boolean
D("blender_model", {"action": "primitive", "kind": "cube", "name": "Wall", "size": [8, 1, 6]})
D("blender_model", {"action": "primitive", "kind": "cube", "name": "Door", "size": [2, 3, 4], "location": [0, 0, -1]})
r = D("blender_model", {"action": "boolean", "name": "Wall", "op": "difference", "cutters": ["Door"]})
check("boolean", r.get("ok") and r["triangles"] > 12 and bpy.data.objects.get("Door") is None, r)

# voxels: a 3x3 sprite with 2 colors
r = D("blender_model", {"action": "voxels", "name": "Heart", "grid": ["R.R", "RRR", ".G."], "palette": {"R": "#E53935", "G": "#43A047"}, "voxel_size": 0.5})
check("voxels ok", r.get("ok") and r["voxels"] == 6 and r["colors"] == 2, r)
check("voxels size", near(r["size"], [1.5, 0.5, 1.5]), r)
h = bpy.data.objects["Heart"]
check("voxels one material", len(h.data.materials) == 1 and h.data.materials[0].node_tree, None)
img = next(n.image for n in h.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE")
check("palette texture packed", img.packed_file is not None and tuple(img.size) == (8, 4), list(img.size))
r2 = D("blender_model", {"action": "voxels", "name": "Block", "layers": [["AA", "AA"], ["AA", "AA"]], "palette": {"A": "#888888"}})
check("voxel cube merges to 12 tris", r2.get("triangles") == 12, r2)
r3 = D("blender_model", {"action": "voxels", "name": "Bad", "grid": ["xx"], "palette": {"A": "#888888"}})
check("voxels empty error", "error" in r3, r3)

# lowpoly / shade / cleanup
r = D("blender_model", {"action": "lowpoly", "name": "P_sphere", "ratio": 0.3, "triangulate": True})
check("lowpoly reduces", r.get("ok") and r["triangles"] < r["triangles_before"], r)
for mode in ["flat", "smooth", "auto"]:
    r = D("blender_model", {"action": "shade", "name": "P_torus", "mode": mode}); check("shade " + mode, r.get("ok"), r)
r = D("blender_model", {"action": "cleanup", "name": "P_torus"}); check("cleanup", r.get("ok"), r)

# materials
D("blender_model", {"action": "primitive", "kind": "cube", "name": "Grassy", "size": [4, 4, 4]})
r = D("blender_material", {"action": "set", "name": "Grassy", "material": "Dirt", "color": "#7A5230"})
check("material all", r.get("faces") == 6 and r["slots"] == ["Dirt"], r)
r = D("blender_material", {"action": "set", "name": "Grassy", "material": "Grass", "color": "#43A047", "faces": "top"})
check("material top", r.get("faces") == 1 and r["slots"] == ["Dirt", "Grass"], r)
mat = bpy.data.materials["Grass"]
bc = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value
check("color stored linear", abs(bc[1] - m._srgb_to_linear(0x43 / 255 * 0 + 0xA0 / 255)) < 1e-3, list(bc))
r = D("blender_material", {"action": "list", "name": "Grassy"})
check("material list", [x["color"] for x in r["materials"]] == ["#7A5230", "#43A047"], r)
r = D("blender_material", {"action": "palette", "name": "Grassy"})
check("palette bake", r.get("ok") and r["colors"] == ["#7A5230", "#43A047"] and len(bpy.data.objects["Grassy"].data.materials) == 1, r)
r = D("blender_material", {"action": "set", "name": "Grassy", "faces": {"normal": [1, 0, 0], "within": 10}, "material": "Side", "color": "#112233", "alpha": 0.5, "emission": "#FF0000"})
check("material normal selector", r.get("faces") == 1, r)
pngp = png(os.path.join(TMP, "tex.png"))
r = D("blender_material", {"action": "texture", "name": "P_cylinder", "image": pngp, "pixelated": True})
check("texture", r.get("ok") and r["size"] == [8, 8], r)
r = D("blender_material", {"action": "texture", "name": "P_cylinder", "image": "/nope.png"}); check("texture missing", "error" in r, r)

# animation
r = D("blender_animation", {"action": "armature", "name": "Rig", "template": "r15", "height": 5})
check("armature r15", r.get("ok") and r["bones"] == 17 and "LeftUpperArm" in r["tree"], r)
D("blender_model", {"action": "primitive", "kind": "cylinder", "name": "Body", "size": [2, 1, 5], "location": [0, 0, 2.5], "segments": 12})
r = D("blender_animation", {"action": "bind", "name": "Rig", "meshes": ["Body"]})
check("bind", r.get("ok"), r)
r = D("blender_animation", {"action": "keyframe", "name": "Rig", "frame": 1, "bones": {"LeftUpperArm": {"rotation": [0, 0, 0]}}})
r = D("blender_animation", {"action": "keyframe", "name": "Rig", "frame": 12, "bones": {"LeftUpperArm": {"rotation": [45, 0, 0]}}, "interpolation": "LINEAR"})
check("keyframe", r.get("keyed") == 1, r)
r = D("blender_animation", {"action": "info", "name": "Rig"})
check("anim info", r.get("keyframes") == [1.0, 12.0] and "Body" in r.get("meshes", []), r)
r = D("blender_animation", {"action": "keyframe", "frame": 5, "objects": {"Wall": {"location": [0, 0, 1], "rotation": [0, 0, 90]}}})
check("object keyframe", r.get("keyed") == 2, r)
r = D("blender_animation", {"action": "timeline", "fps": 30, "frame_range": [1, 24]})
check("timeline", r.get("fps") == 30 and r["frame_range"] == [1, 24] and r["actions"], r)
r = D("blender_animation", {"action": "keyframe", "name": "Rig", "frame": 3, "bones": {"Nope": {"rotation": [0, 0, 0]}}})
check("bad bone", "error" in r, r)

# view
r = D("blender_view", {"action": "reference", "image": pngp, "view": "front", "height": 5, "opacity": 0.4})
check("reference", r.get("ok") and bpy.data.objects[r["name"]].empty_display_type == "IMAGE", r)
r = D("blender_view", {"action": "screenshot"})
check("screenshot headless error", "error" in r, r)
r = D("blender_view", {"action": "render", "names": ["Heart"], "view": "front", "ortho": True, "resolution": 128})
check("render", r.get("ok") and len(base64.b64decode(r.get("image_base64", ""))) > 100, {k: v for k, v in r.items() if k != "image_base64"})

# scale dummy
check("poll header", m._headers()["x-blender-mode"] == "background", m._headers())
r = D("blender_scene", {"action": "list"}); check("no dummy yet", r.get("scale_reference", 0) is None, r)
r = D("blender_view", {"action": "dummy", "show": False}); check("hide before the first show makes none", r.get("shown") is False and "Scale reference" not in bpy.data.objects, r)
r = D("blender_view", {"action": "dummy", "show": "yes"}); check("dummy show must be true or false", "error" in r, r)
count = D("blender_scene", {"action": "list"})["count"]
r = D("blender_view", {"action": "dummy", "show": True})
dummy = bpy.data.objects["Scale reference"]
at = dummy.location.copy()
check("dummy shown", r["ok"] and r["shown"] is True and r["height"] == 5 and near(r["location"], at), r)
lo, hi = m._world_bounds([dummy])
check("dummy 5 studs tall, 4 wide, its origin between its feet", near([lo.x - at.x, hi.x - at.x, lo.z - at.z, hi.z - at.z], [-2, 2, 0, 5]), [list(lo), list(hi)])
check("dummy faces -Y", near([lo.y - at.y, hi.y - at.y], [-0.65, 0.6]), [list(lo), list(hi)])
check("dummy marked, in its own collection", dummy["gaxia_scale_ref"] is True and [c.name for c in dummy.users_collection] == ["Scale reference"])
check("dummy materials", [s.material.name for s in dummy.material_slots] == ["ScaleRef_Grey", "ScaleRef_Face"]
      and [m._srgb_hex(m._material_srgb(s.material)) for s in dummy.material_slots] == ["#A3A2A5", "#1B2A35"])
r = D("blender_view", {"action": "dummy", "show": True}); check("one dummy", r.get("ok") and sum(1 for o in bpy.data.objects if m._is_scale_ref(o)) == 1, r)
r = D("blender_scene", {"action": "list"})
check("list leaves the dummy out", r["count"] == count and all(o["name"] != "Scale reference" for o in r["objects"]) and r.get("scale_reference") == "shown", r)
for tool, args in [("blender_scene", {"action": "transform", "names": ["Scale reference"], "offset": [1, 0, 0]}),
                   ("blender_scene", {"action": "delete", "names": ["Scale reference"]}),
                   ("blender_scene", {"action": "inspect", "name": "Scale reference"}),
                   ("blender_scene", {"action": "join", "names": ["Heart", "Scale reference"]}),
                   ("blender_scene", {"action": "parent", "names": ["Heart"], "parent": "Scale reference"}),
                   ("blender_model", {"action": "shade", "name": "Scale reference", "mode": "smooth"}),
                   ("blender_material", {"action": "set", "name": "Scale reference", "color": "#FF0000"}),
                   ("blender_view", {"action": "reference", "image": pngp, "name": "Scale reference"}),
                   ("blender_export", {"action": "check", "names": ["Scale reference"]}),
                   ("blender_export", {"action": "export", "names": ["Heart", "Scale reference"], "path": "ref.glb"})]:
    r = D(tool, args)
    check(f"{tool} {args['action']} refuses the dummy", "scale reference: show or hide it with blender_view dummy" in r.get("error", ""), r)
for name in ["ScaleRef_Grey", "ScaleRef_Face"]:
    r = D("blender_material", {"action": "set", "name": "Heart", "material": name, "color": "#FF0000"})
    check(f"material set refuses {name}", "scale reference: show or hide it with blender_view dummy" in r.get("error", ""), r)
check("the dummy keeps its colors", [m._srgb_hex(m._material_srgb(s.material)) for s in dummy.material_slots] == ["#A3A2A5", "#1B2A35"])
check("the dummy is unchanged", near(dummy.location, at) and len(dummy.data.polygons) == 42, len(dummy.data.polygons))
r = D("blender_export", {"action": "check"})
check("check without names skips the dummy", r.get("objects") and all(o["name"] != "Scale reference" for o in r["objects"]), r)
check("default render targets include it while shown", dummy in m._targets({}))
r = D("blender_view", {"action": "render", "view": "front", "resolution": 128})
check("render with the dummy", r.get("ok") and len(base64.b64decode(r.get("image_base64", ""))) > 100, {k: v for k, v in r.items() if k != "image_base64"})
r = D("blender_view", {"action": "dummy", "show": False})
check("dummy hidden", r.get("shown") is False and dummy.users_collection[0].hide_render and dummy.users_collection[0].hide_viewport, r)
check("a hidden dummy isn't rendered", dummy not in m._targets({}))
r = D("blender_scene", {"action": "list"}); check("list says hidden", r.get("scale_reference") == "hidden", r)

# export
r = D("blender_export", {"action": "check", "names": ["Heart", "Grassy", "Body"]})
check("check report", "objects" in r and len(r["objects"]) == 3, r)
body = next(o for o in r["objects"] if o["name"] == "Body")
check("check notes skinned", any("armature" in n for n in (body.get("notes") or [])), body)
for fmt in ["glb", "fbx", "obj"]:
    r = D("blender_export", {"action": "export", "names": ["Heart"], "path": "heart_test", "format": fmt})
    check("export " + fmt, r.get("ok") and os.path.isfile(r["path"]) and os.path.getsize(r["path"]) > 100, r)
r = D("blender_export", {"action": "export", "names": ["Body"], "path": "body.fbx", "format": "fbx", "animation": True})
check("export fbx anim", r.get("ok") and os.path.isfile(r["path"]), r)
r = D("blender_export", {"action": "export", "names": ["Heart"], "path": "x.glb", "max_triangles": 2})
check("export budget", r.get("reason") == "triangle_budget_exceeded", r)

# python
r = D("blender_python", {"code": "print('hi')\nresult = {'n': len(bpy.data.objects)}"})
check("python ok", r.get("ok") and "hi" in r["output"] and r["result"]["n"] > 0, r)
r = D("blender_python", {"code": "position = 1\nimport math\nprint(math.cos(0), position)"})
check("python allows position/cos", r.get("ok") and "1.0 1" in r["output"], r)
for bad in ["import os", "import sys", "open('x')", "eval('1')", "().__class__", "getattr(bpy, '__dict__')",
            "x = 'a'\ngetattr(bpy, x)", "__import__('os')", "from subprocess import run", "bpy.ops.wm.quit_blender()"]:
    r = D("blender_python", {"code": bad})
    check("python blocks " + bad.split("\n")[-1], r.get("ok") is False and "Blocked" in r.get("error", ""), r)
r = D("blender_python", {"code": "import importlib"}); check("python blocks importlib", r.get("ok") is False, r)
# Blender's own script runners would run code the check never saw.
for bad in ["t = bpy.data.texts.new('x')\nt.from_string('import os')\nt.as_module()",
            "bpy.utils.execfile('x.py')", "bpy.ops.text.run_script()", "getattr(bpy.types.Text, 'as_module')"]:
    r = D("blender_python", {"code": bad})
    check("python blocks " + bad.split("\n")[-1], r.get("ok") is False and "Blocked" in r.get("error", ""), r)
check("no text block was created", "x" not in bpy.data.texts)
r = D("blender_python", {"code": "raise ValueError('boom')"}); check("python error", "ValueError: boom" in r.get("error", ""), r)
r = D("blender_python", {"code": "print('x'"}); check("python syntax", "SyntaxError" in r.get("error", ""), r)
r = D("blender_python", {"code": "input = 3\nprint(input)"}); check("python input as name", r.get("ok"), r)
r = D("blender_python", {"code": "import bmesh\nfrom mathutils import Vector\nprint(Vector((1,2,3)).length)"}); check("python imports", r.get("ok"), r)

r = D("blender_nope", {"action": "x"}); check("unknown command", r.get("error", "").startswith("unknown command"), r)
r = D("blender_scene", {"action": "nope"}); check("unknown action", r.get("error", "").startswith("unknown command"), r)
json.dumps(D("blender_scene", {"action": "list"}), default=m._json_default)
D("blender_view", {"action": "dummy", "show": True})
r = D("blender_export", {"action": "export", "names": ["Heart"], "path": "beside_dummy", "format": "obj"})
check("export beside a shown dummy leaves it out", r.get("ok") and "Scale" not in open(r["path"]).read(), r)
r = D("blender_scene", {"action": "clear", "confirm": True})
check("clear keeps the dummy", r.get("ok") and [o.name for o in bpy.data.objects] == ["Scale reference"]
      and all(s.material for s in bpy.data.objects["Scale reference"].material_slots), r)
r = D("blender_scene", {"action": "list"}); check("list after clear", r["count"] == 0 and r["scale_reference"] == "shown", r)

# where the dummy stands: 1 stud clear of the left edge of everything rendered
dummy = bpy.data.objects["Scale reference"]
def show(on=True): return D("blender_view", {"action": "dummy", "show": on})
def render(**kw): return D("blender_view", {"action": "render", "view": "front", "resolution": 64, **kw})
def cube(name, size, at):
    r = D("blender_model", {"action": "primitive", "kind": "cube", "name": name, "size": size, "location": at})
    assert r.get("ok"), r
    return bpy.data.objects[name]
def only(name, size, at):
    D("blender_scene", {"action": "clear", "confirm": True})
    return cube(name, size, at)
def stands(name, where, r=None):
    check(name, near(dummy.matrix_world.translation, where) and (r is None or near(r["location"], where)), [list(dummy.location), r and r.get("location")])

stands("empty scene: at x -4", [-4, 0, 0], show())
r = render(); stands("a render of the dummy alone leaves it there", [-4, 0, 0]); check("the dummy alone renders", r.get("ok"), r.get("error"))
only("A", [4, 4, 4], [0, 0, 2]); stands("4-stud cube: x -5", [-5, 0, 0], show())
only("A", [8, 2, 3], [3, 5, 1.5]); stands("off-centre model: 1 stud clear, at its middle y", [-4, 5, 0], show())
lo, hi = m._world_bounds([dummy]); check("exactly 1 stud of clear space", near([hi.x], [-2]), list(hi))
only("A", [4, 4, 4], [0, 0, -3]); stands("a model below the ground: feet at its bottom", [-5, 0, -5], show())
only("A", [2, 2, 2], [0, 0, 9]); stands("a floating model: feet on the ground", [-4, 0, 0], show())

a = only("A", [2, 2, 2], [0, 0, 1])
b = cube("B", [1, 1, 1], [3, 1, 0.5])
def state():
    return ([(o.name, [list(row) for row in o.matrix_world], o.select_get()) for o in (a, b)],
            bpy.context.view_layer.objects.active.name, bpy.context.scene.frame_current)
a.select_set(True); b.select_set(False); bpy.context.view_layer.objects.active = b; bpy.context.scene.frame_set(7)
arr = a.modifiers.new("Array", "ARRAY"); arr.count = 3; arr.relative_offset_displace = (-1, 0, 0)
bpy.context.view_layer.update()
before = state()
r = render(); stands("a modifier moves it at the next render", [-8, 0.25, 0]); check("that render works", r.get("ok"), r.get("error"))
check("a render moves, selects and activates nothing else, same frame", state() == before, [before, state()])
a.scale.x = 2; r = render(names=["B"]); stands("so does a scale, also in a render of another object", [-13, 0.25, 0])
b.location.x = -30; b.hide_render = True; render(); stands("an object left out of renders doesn't count", [-13, 0, 0])
b.hide_render = False; hid = bpy.data.collections.new("Hidden"); bpy.context.scene.collection.children.link(hid); hid.objects.link(b)
for c in list(b.users_collection):
    if c is not hid: c.objects.unlink(b)
hid.hide_render = True; render(); stands("nor one in a collection left out of renders", [-13, 0, 0])
hid.hide_render = False; bpy.context.view_layer.update(); b.hide_viewport = True; render(); stands("one hidden only in the viewport counts", [-33.5, 0.25, 0])

a = only("A", [2, 2, 2], [0, 0, 1])
a.rotation_euler = (0, 0, 0.7853982); render(); stands("a turned model: its real edge", [-1.4142135 - 3, 0, 0])
a.rotation_euler = (0, 0, 0)
a.keyframe_insert("location", frame=1); a.location.x = -10; a.keyframe_insert("location", frame=20)
bpy.context.scene.frame_set(20); render(); stands("where the model is at the current frame", [-14, 0, 0])
bpy.context.scene.frame_set(1)
dummy.location = (0, 0, 0); dummy.scale = (2, 2, 2); dummy.rotation_euler = (0, 0, 1)
stands("a dummy moved by hand goes back", [-4, 0, 0], show())
lo, hi = m._world_bounds([dummy]); check("at its own size and facing", near([hi.x - lo.x, lo.y, hi.z], [4, -0.65, 5]), [list(lo), list(hi)])
r = show(False); at = dummy.location.copy(); a.animation_data_clear(); a.location.x = 40
render(); check("hidden: a render leaves it where it was", near(dummy.location, at) and near(r["location"], at), list(dummy.location))
r = show(False); check("hiding it again moves nothing", near(dummy.location, at) and near(r["location"], at), r)
stands("shown again: beside the model", [36, 0, 0], show())

a = only("A", [4, 4, 4], [0, 0, 2])
bpy.context.scene.collection.objects.link(bpy.data.objects.new("Empty", bpy.data.meshes.new("Empty")))
bad = bpy.data.meshes.new("Bad"); bad.from_pydata([(float("nan"), 0, 0), (float("inf"), 0, 0), (-6, 0, 0)], [], [])
bpy.context.scene.collection.objects.link(bpy.data.objects.new("Bad", bad))
r = render(); stands("empty meshes and broken vertices are left out", [-9, 0, 0]); check("they don't break a render", r.get("ok"), r.get("error"))
bpy.data.objects.remove(a, do_unlink=True); bpy.data.objects.remove(bpy.data.objects["Bad"], do_unlink=True)
stands("only an empty mesh: at x -4", [-4, 0, 0], show())

a = only("A", [4, 4, 4], [0, 0, 2]); dummy.location = (0, 0, 0)  # as the first version left it in a file
find, r3d = m._find_view3d, SimpleNamespace(view_location=None, view_distance=None, view_rotation=None)
m._find_view3d = lambda: (None, SimpleNamespace(spaces=SimpleNamespace(active=SimpleNamespace(region_3d=r3d))), None)
D("blender_view", {"action": "screenshot"})  # no viewport here: it stops after framing
m._find_view3d = find
stands("a screenshot places it too", [-5, 0, 0]); check("before the view is framed", near([r3d.view_location.x], [-2.5]), str(r3d.view_location))

print(f"{results['pass']} passed, {results['fail']} failed")
sys.exit(1 if results["fail"] else 0)
