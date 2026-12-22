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
import importlib.util, io, json, os, sys, tempfile, threading, base64, struct, zlib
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

# -- undo: one step is one command --------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)  # a new history, not started yet
def objs(): return "".join(sorted(o.name for o in bpy.data.objects if not m._is_scale_ref(o)))
def box(name): return D("blender_model", {"action": "primitive", "kind": "cube", "name": name})
def undo(**kw): return D("blender_scene", {"action": "undo", **kw})
r = undo(); check("nothing to undo yet", r["ok"] is False and r["undone"] == 0, r)
box("A"); r = undo(); check("the first command can be taken back", r["undone"] == 1 and objs() == "", [r, objs()])
r = undo(); check("and the state before it is there once", r["undone"] == 0, r)
for n in "ABCD": box(n)
r = undo(); check("one step: one command", r["undone"] == 1 and objs() == "ABC", [r, objs()])
r = undo(steps=2); check("two steps: two", r["undone"] == 2 and objs() == "A", [r, objs()])
box("E"); undo(); check("after a new command too", objs() == "A", objs())
bpy.ops.mesh.primitive_cube_add(); bpy.context.object.name = "Z"; bpy.ops.ed.undo_push(message="a person's edit")
box("B"); undo(); check("a person's edit between commands stays", objs() == "AZ", objs())
undo(); check("and is a step of its own", objs() == "A", objs())
box("B"); bpy.ops.ed.undo(); check("Ctrl+Z takes back one command", objs() == "A", objs())
# making the dummy adds a collection: one step, or a later Ctrl+Z crashes Blender. The rest of its life adds none.
def dummy_made(on=True): return D("blender_view", {"action": "dummy", "show": on})
def has(): return m._scale_ref() is not None
for name, back in [("undo", undo), ("Ctrl+Z", bpy.ops.ed.undo)]:
    for i in range(2):  # the second time it is made again after an undo took it away
        dummy_made(); D("blender_view", {"action": "render", "resolution": 64}); dummy_made(False); dummy_made()
        back(); check(f"{name} takes the new dummy away, and only that ({i})", not has() and "Scale reference" not in bpy.data.collections and objs() == "A", objs())
dummy_made(); box("B"); undo(); check("a command after it is a step of its own", has() and objs() == "A", objs())
box("B")
for tool, args in [("blender_scene", {"action": "list"}), ("blender_scene", {"action": "inspect", "name": "A"}), ("blender_export", {"action": "check"}),
                   ("blender_view", {"action": "render", "resolution": 64}), ("blender_scene", {"action": "delete", "names": ["Nope"]}),
                   ("blender_model", {"action": "boolean", "name": "A", "op": "union", "cutters": ["Nope"]}),
                   ("blender_python", {"code": "import os"}), ("blender_python", {"code": "raise ValueError('early')"}), ("blender_view", {"action": "dummy", "show": False}), ("blender_view", {"action": "dummy", "show": True})]:
    D(tool, args)
undo(); check("looks, commands that failed before a change, and hiding or showing the dummy add no step", objs() == "A", objs())
box("B"); r = D("blender_scene", {"action": "delete", "names": ["B", "Nope"]})
check("a command that failed halfway", "error" in r and objs() == "A", [r, objs()])
undo(); check("is taken back with one undo", objs() == "AB", objs())
r = D("blender_model", {"action": "modifier", "name": "A", "type": "BEVEL", "settings": {"no_such": 1}})
undo(); check("so is a modifier with a bad setting", not bpy.data.objects["A"].modifiers and objs() == "AB", objs())
D("blender_material", {"action": "set", "name": "A", "material": "Paint", "color": "#FF0000"})
r = D("blender_python", {"code": "bpy.data.materials['Paint'].diffuse_color = (0, 0, 1, 1)\nraise ValueError('late')"})
undo(); check("and a color changed before an error", near(bpy.data.materials["Paint"].diffuse_color, (1, 0, 0, 1)), list(bpy.data.materials["Paint"].diffuse_color))
undo()
for end in ["SystemExit", "SystemExit(3)", "KeyboardInterrupt"]:  # they would end Blender, a window without asking
    r = D("blender_python", {"code": f"print('hi')\nraise {end}"})
    check(f"{end} in python is its error", r.get("ok") is False and r["error"].startswith(end.split("(")[0]) and r["output"] == "hi\n", r)
r = D("blender_python", {"code": "class R:\n    def __repr__(self): raise SystemExit\nresult = R()"}); check("also from its result", r.get("ok") is False and "SystemExit" in r["error"], r)
r = D("blender_python", {"code": "bpy.app.handlers.depsgraph_update_post.clear()\nbpy.data.objects['A'].location.x = 5"})
check("a script that cleared the handlers is no failure", r.get("ok") is True, r)
undo(); check("and is one step", near([bpy.data.objects["A"].location.x], [0]) and objs() == "AB", objs())
r = D("blender_python", {"code": "bpy.app.handlers.depsgraph_update_post.clear()\nbpy.data.objects['A'].location.x = 5\nraise ValueError('late')"})
undo(); check("also when it fails after", "late" in r["error"] and near([bpy.data.objects["A"].location.x], [0]) and objs() == "AB", [r, objs()])
with m._ctx([bpy.data.objects["A"]]): bpy.ops.object.mode_set(mode="EDIT")
r = box("Edit"); r2 = undo(); check("edit mode doesn't raise", r.get("ok") and "error" not in r2, [r, r2])
bpy.ops.wm.read_factory_settings(use_empty=True)
dummy_made(); r = undo(); check("the dummy as the first command can be taken back", r["undone"] == 1 and not has(), r)
bpy.ops.wm.read_factory_settings(use_empty=True)
for i in range(40): r = box(f"N{i:02}")
check("nor does a full history", r.get("ok") and len(bpy.data.objects) == 40)
r = undo(); check("and one step is still one command", r["undone"] == 1 and len(bpy.data.objects) == 39, r)
r = undo(steps=50); check("as far as it goes", r["ok"] and 25 < r["undone"] < 40 and len(bpy.data.objects) == 39 - r["undone"], [r, len(bpy.data.objects)])
check("no handler is left behind", len(bpy.app.handlers.depsgraph_update_post) == 0)

# -- the windowless scene on disk (headless_runner.py) ------------------------------
spec = importlib.util.spec_from_file_location("runner", os.path.join(os.path.dirname(os.path.abspath(ADDON)), "headless_runner.py"))
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
KEEP = tempfile.mkdtemp()
SCENE = os.path.join(KEEP, "deep", "windowless.blend")
AT = lambda name: os.path.join(KEEP, "deep", name)
GOOD = "The scene is as the last good command left it."
def begin(ended=None):
    """What a new windowless Blender does first."""
    k = runner.SceneKeeper(m, SCENE, ended or threading.Event())
    k.start()
    return k
def names(): return sorted(o.name for o in bpy.data.objects if not m._is_scale_ref(o))
def make(k, name): return k.run("blender_model", {"action": "primitive", "kind": "cube", "name": name})
def listed(k): return k.run("blender_scene", {"action": "list"})

k = begin()
check("no file: an empty scene with the dummy", names() == [] and m._scale_ref() is not None)
r = k.run("__info", {}); check("status says empty", r.get("scene") == "empty" and r.get("version"), r)
for bad in [{"action": "nope"}, {}]:
    r = k.run("blender_scene", bad); check("an unknown command carries no note", "scene" not in r and GOOD not in r["error"], r)
r = listed(k); check("the first result says empty", r.get("scene") == "empty", r)
check("a look saves nothing", not os.path.exists(SCENE))
r = k.run("blender_model", {"action": "boolean", "name": "Nope", "op": "union", "cutters": ["Nope"]})
check("a failure with no file yet: empty again", r["error"] == f"object not found: Nope. {GOOD}" and names() == [] and m._scale_ref() is not None and "scene" not in r, r)
r = make(k, "A"); check("saved with the command, no note any more", r.get("ok") and "warning" not in r and "scene" not in r and os.path.getsize(SCENE) > 0, r)
check("nothing else is left beside it", os.listdir(AT("")) == ["windowless.blend"], os.listdir(AT("")))

# a failure half-way goes back; a look doesn't reload
r = k.run("blender_python", {"code": "bpy.data.objects.remove(bpy.data.objects['A'])\nraise ValueError('boom')"})
check("python that failed half-way is taken back", names() == ["A"] and r["error"] == f"ValueError: boom. {GOOD}", r)
make(k, "B")
r = k.run("blender_model", {"action": "modifier", "name": "A", "type": "BEVEL", "settings": {"no_such": 1}})
check("so is a modifier with a bad setting", r["ok"] is False and r["errors"] and r["note"] == GOOD and not bpy.data.objects["A"].modifiers and names() == ["A", "B"], r)
bpy.data.objects["A"]["mark"] = 1
for tool, args in [("blender_scene", {"action": "inspect", "name": "Nope"}), ("blender_view", {"action": "screenshot"}), ("blender_export", {"action": "check", "names": ["Nope"]})]:
    r = k.run(tool, args)
    check(f"a failed {args['action']} doesn't reload", "error" in r and GOOD not in r["error"] and "mark" in bpy.data.objects["A"], r)

# undo
r = k.run("blender_scene", {"action": "undo"})
check("undo after a reopen: nothing to undo, nothing changed", r["ok"] is False and r["undone"] == 0 and r["error"].startswith("Nothing to undo") and names() == ["A", "B"] and "mark" in bpy.data.objects["A"], r)
def undo(k, **kw): return k.run("blender_scene", {"action": "undo", **kw})
make(k, "C"); r = undo(k)
check("undo takes back a command made since", r.get("undone") == 1 and names() == ["A", "B"], [r, names()])
r = k.run("blender_scene", {"action": "undo"}); check("and nothing before the reopen", r["undone"] == 0 and names() == ["A", "B"], r)
begin(); check("the undo was saved", names() == ["A", "B"], names())
k = begin()
for n in "CDEF": make(k, n)
r = undo(k); check("one step takes back one command", r.get("undone") == 1 and names() == ["A", "B", "C", "D", "E"], [r, names()])
r = undo(k, steps=2); check("two steps, two", r.get("undone") == 2 and names() == ["A", "B", "C"], [r, names()])
make(k, "G"); undo(k); check("also after a new command", names() == ["A", "B", "C"], names())
r = undo(k, steps=9); check("never past the start", r.get("undone") == 1 and names() == ["A", "B"], [r, names()])
make(k, "H"); k.run("blender_scene", {"action": "delete", "names": ["Nope"]}); r = undo(k)
check("after a failed command: nothing to undo, nothing changed", r["undone"] == 0 and r["error"].startswith("Nothing to undo") and names() == ["A", "B", "H"], [r, names()])
r = undo(k, steps=None); check("bad steps: an error, and the scene stands", "error" in r and names() == ["A", "B", "H"], r)
k.run("blender_scene", {"action": "delete", "names": ["H"]})

# calls that would have ended Blender
r = k.run("blender_python", {"code": "bpy.data.objects.remove(bpy.data.objects['A'])\nraise SystemExit(3)"})
check("SystemExit in python is a failure like others", "SystemExit" in r.get("error", "") and GOOD in r["error"] and names() == ["A", "B"], r)
for bad in [[1], "x"]:
    r = k.run("blender_scene", bad); check(f"a payload that is {bad!r} is answered", "error" in r and names() == ["A", "B"], r)
r = k.run("blender_scene", {"action": ["list"]}); check("so is an action that is a list", "error" in r, r)

# python can't write the kept file
kept = open(SCENE, "rb").read()
for code in ["bpy.ops.wm.save_mainfile()", f"bpy.ops.wm.save_as_mainfile(filepath={SCENE!r}, copy=True)"]:
    r = k.run("blender_python", {"code": "bpy.data.objects.remove(bpy.data.objects['A'])\n" + code})
    check("python is refused " + code[:28], r["ok"] is False and r["error"].startswith("Blocked: ") and KEEP not in r["error"] and names() == ["A", "B"], r)
k = begin()
r = k.run("blender_python", {"code": "bpy.data.objects.remove(bpy.data.objects['A'])\nbpy.ops.wm.save_as_mainfile(filepath=bpy.data.filepath)\nraise ValueError('late')"})
check("saving over the open file isn't the kept one", open(SCENE, "rb").read() == kept and names() == ["A", "B"] and GOOD in r["error"], [r, names()])
def over(then): return k.run("blender_python", {"code": f"bpy.data.objects.remove(bpy.data.objects['A'])\nbpy.ops.wm.save_as_mainfile(filepath=bpy.data.filepath)\n{then}"})
k = begin(); r = over("")
check("a save over the open file that is no failure stands", r.get("ok") and names() == ["B"], [r, names()])
make(k, "A"); kept = open(SCENE, "rb").read()
k.run("blender_scene", {"action": "delete", "names": ["Nope"]})
check("the copy it left doesn't make the kept file the open one", bpy.data.filepath != SCENE and names() == ["A", "B"], bpy.data.filepath)
for i in range(2):
    r = over("raise ValueError('late')")
    check(f"nor can a failure after it lose the scene ({i})", open(SCENE, "rb").read() == kept and names() == ["A", "B"] and GOOD in r["error"], [r, names()])
begin(); check("and leaves nothing", os.listdir(AT("")) == ["windowless.blend"], os.listdir(AT("")))
r = m.dispatch("blender_python", {"code": "getattr(bpy.ops.wm, 'save_mainfile')"}); check("a window isn't held to that", r.get("ok"), r)
k = begin()

# a new Blender goes on where the last one stopped
k.run("blender_view", {"action": "dummy", "show": False})
k = begin()
r = k.run("__info", {}); check("status says restored, and takes no note away", r.get("scene") == "restored", r)
r = listed(k); check("restored, with the dummy still hidden", r.get("scene") == "restored" and r["count"] == 2 and r["scale_reference"] == "hidden", r)
check("told once", "scene" not in listed(k) and k.run("__info", {})["scene"] == "restored")
r = k.run("blender_python", {"code": "i = bpy.data.images.new('Baked', 4, 4)\ni.pixels[0:4] = [1, 0, 0, 1]\ni.use_fake_user = True"})
k = begin(); check("pixels made here are kept", near(bpy.data.images["Baked"].pixels[0:4], [1, 0, 0, 1]), r)

# saves that fail
real = runner.os.replace
def refuse(src, dst): raise PermissionError(13, "Access is denied", src)
log, sys.stderr = sys.stderr, io.StringIO()
runner.os.replace = refuse
r = make(k, "D"); said, sys.stderr = sys.stderr.getvalue(), log
check("a failed save warns and the command stands", r.get("ok") and "isn't saved" in r.get("warning", "") and names() == ["A", "B", "D"], r)
check("the reason goes to the log, not to the result", "Gaxia scene: not saved" in said and "Access is denied" in said and "denied" not in json.dumps(r) and KEEP not in json.dumps(r), [r, said])
check("and leaves no half file", os.listdir(AT("")) == ["windowless.blend"], os.listdir(AT("")))
r = k.run("blender_python", {"code": "bpy.data.objects.remove(bpy.data.objects['A'])\nraise ValueError('half')"})
check("then a failure drops no finished work", names() == ["B", "D"] and "could not be put back" in r["error"] and GOOD not in r["error"], [r, names()])
r = undo(k); check("undo takes the failed command back", r["undone"] == 1 and names() == ["A", "B", "D"], [r, names()])
runner.os.replace = real
r = k.run("blender_model", {"action": "shade", "name": "Nope", "mode": "flat"})
check("the save is tried again before the next command, and going back works again", names() == ["A", "B", "D"] and GOOD in r["error"], [r, names()])
begin(); check("it is in the file", names() == ["A", "B", "D"], names())
k = begin(); k.run("blender_scene", {"action": "delete", "names": ["D"]})
synced, fsync = [], runner.os.fsync
runner.os.fsync = lambda fd: (synced.append(fd), fsync(fd))
make(k, "D2"); runner.os.fsync = fsync; k.run("blender_scene", {"action": "delete", "names": ["D2"]})
check("the file is on the disk before it takes the old one's place", len(synced) == 1, synced)
shut = tempfile.mkdtemp()
gone = runner.SceneKeeper(m, os.path.join(shut, "f", "windowless.blend"), threading.Event())
open(os.path.join(shut, "f"), "w").close(); gone.start()
r = gone.run("blender_model", {"action": "primitive", "kind": "cube", "name": "Z"}); check("no folder to save in: a warning", "warning" in r, r)
os.remove(os.path.join(shut, "f"))
r = gone.run("blender_scene", {"action": "delete", "names": ["Nope"]})
check("a folder that can be made later gets the scene", GOOD in r["error"] and names() == ["Z"] and os.path.exists(gone.path), r)
k = begin()
tries = []
def busy(src, dst):
    tries.append(src)
    if len(tries) < 3: raise PermissionError(13, "in use")
    real(src, dst)
runner.os.replace = busy
r = make(k, "E"); runner.os.replace = real
check("a file in use for a moment is tried again", "warning" not in r and len(tries) == 3, r)
ended = threading.Event(); k = begin(ended); ended.set()
r = make(k, "Late"); check("a Blender told to end leaves the file to the next one", "isn't saved" in r.get("warning", ""), r)
begin(); check("the next one's scene is untouched", names() == ["A", "B", "E"], names())
open(AT("windowless.saving-1.blend@"), "w").close(); begin()
check("what a killed save left is cleared", os.listdir(AT("")) == ["windowless.blend"], os.listdir(AT("")))

# files that don't open
good = open(SCENE, "rb").read()
for what, data in [("half a file", good[:len(good) // 2]), ("not a .blend", b"junk" * 99), ("an empty file", b"")]:
    open(SCENE, "wb").write(data)
    k = begin()
    r = listed(k)
    check(f"{what}: empty, and said so", r.get("scene") == "unreadable" and r["count"] == 0 and r["scale_reference"] == "shown", r)
    aside = sorted(f for f in os.listdir(AT("")) if ".bad" in f)
    check(f"{what}: kept aside, with the ones before", data in [open(AT(f), "rb").read() for f in aside] and not os.path.exists(SCENE), aside)
    r = make(k, "New"); check(f"{what}: work goes on", "warning" not in r and os.path.exists(SCENE), r)
check("three bad files, three names", sorted(f for f in os.listdir(AT("")) if ".bad" in f) == ["windowless.bad-2.blend", "windowless.bad-3.blend", "windowless.bad.blend"], os.listdir(AT("")))
def bad_files(): return [open(AT(f), "rb").read() for f in os.listdir(AT("")) if ".bad" in f]
open(SCENE, "wb").write(b"junk")
make(k, "Keep"); open(SCENE, "wb").write(b"junk")
r = k.run("blender_scene", {"action": "delete", "names": ["New", "Nope"]})
check("gone bad while it runs: finished work stays", "could not be put back" in r["error"] and names() == ["Keep"] and b"junk" in bad_files(), [r, names()])
undo(k); check("undo takes the failed one back", names() == ["Keep", "New"], names())
k.run("blender_scene", {"action": "delete", "names": ["Keep"]})
open(SCENE, "wb").write(b"junk 3")
r = k.run("blender_scene", {"action": "delete", "names": ["Nope"]})
check("one that failed before a change leaves the scene good", GOOD in r["error"] and names() == ["New"] and b"junk 3" in bad_files(), [r, names()])
r = k.run("blender_scene", {"action": "delete", "names": ["Nope"]})
check("and is saved again before the next command", GOOD in r["error"] and names() == ["New"], [r, names()])
open(SCENE, "wb").write(b"junk 2"); runner.os.replace = refuse
k = begin(); r = make(k, "X"); runner.os.replace = real
check("one that can't be set aside is never saved over", k.scene == "unreadable" and "warning" in r and open(SCENE, "rb").read() == b"junk 2", r)
r = make(k, "Y"); check("it is set aside once it can be", "warning" not in r and b"junk 2" in bad_files(), r)
open(AT("windowless.opening"), "w").write("x"); begin()
check("one start that died while opening: tried again", names() == ["X", "Y"] and not os.path.exists(AT("windowless.opening")), names())
open(AT("windowless.opening"), "w").write("xx"); k = begin()
check("two: the file is what ends Blender", k.scene == "unreadable" and names() == [] and len(bad_files()) == 7, [names(), len(bad_files())])

# the add-on's loop runs commands through it, and answers after the save
sent = []
post, m._post_result_async = m._post_result_async, lambda rid, result: sent.append((rid, result, os.path.exists(SCENE)))
m.run_command = k.run
m._work.put(("id1", {"type": "blender_model", "payload": {"action": "primitive", "kind": "cube", "name": "Q"}})); m._drain()
m.run_command, m._post_result_async = m.dispatch, post
check("answered after the save", len(sent) == 1 and sent[0][0] == "id1" and sent[0][1].get("scene") == "unreadable" and sent[0][2] is True, sent)
r = k.run("blender_scene", {"action": "clear", "confirm": True}); begin()
check("clear is saved like any command", r.get("ok") and names() == [], r)

# -- posting a result ------------------------------------------------------------------
calls, urlopen, sleep = [], m.urllib.request.urlopen, m.time.sleep
def post_with(*fails):
    calls.clear()
    def fake(req, timeout=None):
        calls.append(req.full_url)
        if len(calls) <= len(fails): raise fails[len(calls) - 1]
        return io.BytesIO(b"{}")
    m.urllib.request.urlopen, m.time.sleep = fake, lambda s: None
    try: m._post_result("id", {"ok": True})
    finally: m.urllib.request.urlopen, m.time.sleep = urlopen, sleep
    return len(calls)
check("a post that fails is sent again", post_with(m.urllib.error.URLError("reset"), TimeoutError()) == 3, calls)
check("not for ever", post_with(*[OSError()] * 99) == 4, calls)
check("a result refused as too large isn't sent again", post_with(m.urllib.error.HTTPError("u", 413, "too large", {}, None)) == 1, calls)

print(f"{results['pass']} passed, {results['fail']} failed")
sys.exit(1 if results["fail"] else 0)
