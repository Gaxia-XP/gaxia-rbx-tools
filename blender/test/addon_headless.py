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

r = D("__info", {}); check("info", r.get("version") == "8.14.1", r)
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

# what the model instances counts as well, as a render draws it
layers = bpy.context.view_layer.layer_collection.children
def collection(name, parent=None):
    c = bpy.data.collections.new(name); (parent or bpy.context.scene.collection).children.link(c); return c
def move(o, coll):
    for c in list(o.users_collection): c.objects.unlink(o)
    coll.objects.link(o)
def instance(coll, at, into=None):
    e = bpy.data.objects.new("Instancer", None); e.instance_type, e.instance_collection, e.location = "COLLECTION", coll, at
    (into or bpy.context.scene.collection).objects.link(e); return e
src = only("A", [2, 2, 2], [0, 0, 1]); parts = collection("Parts"); inner = collection("Inner", parts); move(src, inner)
layers["Parts"].exclude = True
render(); stands("the source's collection is out of the scene: nothing to stand beside", [-4, 0, 0])
e = instance(parts, (-10, 4, 0)); r = render(); stands("a collection instance is a model", [-14, 4, 0])
e.rotation_euler = (0, 0, 0.7853982); e.scale = (2, 2, 2); render(); stands("turned and scaled as the instance is", [-10 - 2 * 1.4142135 - 3, 4, 0])
e.rotation_euler = (0, 0, 0); e.scale = (1, 1, 1)
m2 = src.modifiers.new("Array", "ARRAY"); m2.count = 3; m2.relative_offset_displace = (-1, 0, 0)
render(); stands("with the source's modifiers", [-18, 4, 0]); src.modifiers.remove(m2)
for what, thing in [("source", src), ("source's collection", inner), ("instanced collection", parts), ("instancer", e)]:
    thing.hide_render = True; render(); stands(f"{what} left out of renders: not counted", [-4, 0, 0]); thing.hide_render = False
outer = collection("Outer"); move(e, outer); layers["Outer"].exclude = True
far = instance(outer, (-20, 0, 0)); render(); stands("an instance in an instance", [-34, 4, 0])
e.hide_render = True; render(); stands("whose inner one is left out of renders", [-4, 0, 0]); e.hide_render = False
bpy.data.objects.remove(far); bpy.data.objects.remove(e)
e = instance(dummy.users_collection[0], (-30, 0, 0)); render(); stands("an instance of the dummy isn't the model", [-4, 0, 0]); bpy.data.objects.remove(e)
def scatter(host, node, source=None):
    """`host` becomes one instance at x -10 of a 1-stud mesh cube, or of `source` as its node takes it."""
    g = bpy.data.node_groups.new("Scatter", "GeometryNodeTree"); g.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    line, on, of, out = (g.nodes.new(n) for n in ("GeometryNodeMeshLine", "GeometryNodeInstanceOnPoints", node, "NodeGroupOutput"))
    line.inputs["Count"].default_value = 1; line.inputs["Start Location"].default_value = (-10, 0, 0)
    if source: of.inputs[source.bl_rna.identifier].default_value = source; of.inputs["As Instance"].default_value = True
    g.links.new(line.outputs[0], on.inputs["Points"]); g.links.new(of.outputs["Geometry" if source else "Mesh"], on.inputs["Instance"]); g.links.new(on.outputs[0], out.inputs[0])
    host.modifiers.new("Scatter", "NODES").node_group = g
host = cube("Host", [1, 1, 1], [0, 0, 0]); scatter(host, "GeometryNodeMeshCube")
r = render(); stands("a mesh instanced by geometry nodes", [-13.5, 0, -0.5])
host.modifiers.clear(); scatter(host, "GeometryNodeObjectInfo", src); src.location = (0, 0, 0)
render(); stands("an object instanced by geometry nodes", [-14, 0, -1])
src.hide_render = True; render(); stands("that source is drawn also when it is left out of renders itself", [-14, 0, -1]); src.hide_render = False
host.hide_render = True; render(); stands("not when the host is", [-4, 0, 0])

# a render without `names` frames and shades what is instanced, as it does the scene's own meshes
def framing(**kw):
    """The box the camera is pointed at, and whether textures are drawn."""
    seen, box = [], m._frame_box
    def spy(*a): seen.append(box(*a)); return seen[-1]
    m._frame_box = spy
    try: r = render(**kw)
    finally: m._frame_box = box
    return r, [round(c, 3) for v in seen[-1][:2] for c in v] if r.get("ok") else r.get("error")
show(False); host.hide_render = False
bpy.data.objects.remove(host); bpy.data.objects.remove(src)
r, box = framing(); check("nothing at all: nothing to render", box == "nothing to render", box)
src = only("A", [2, 2, 2], [0, 0, 1]); parts = collection("Parts2"); move(src, parts); layers["Parts2"].exclude = True
e = instance(parts, (-10, 4, 0))
r, box = framing(); check("an all-instances model is framed", box == [-11, 3, 0, -9, 5, 2], box)
r, box = framing(view="iso"); check("from any side", box == [-11, 3, 0, -9, 5, 2], box)
show(); r, box = framing(); check("with the dummy shown: both", box[0] < -15 and box[3:] == [-9, 5, 5], box)
bpy.data.objects.remove(e); r, box = framing(); alone = [round(float(c), 3) for v in m._world_bounds([dummy]) for c in v]
check("only the dummy: framed as before", box == alone, [box, alone]); show(False)
host = cube("Host", [1, 1, 1], [0, 0, 0]); scatter(host, "GeometryNodeMeshCube")
r, box = framing(); check("a geometry nodes instance is framed", box[0] == -10.5, box)
r, box = framing(names=["Host"]); own = [round(float(c), 3) for v in m._world_bounds([host]) for c in v]
check("names frame only what they say", box == own, [box, own])
D("blender_material", {"action": "texture", "name": "A", "image": pngp}); bpy.data.objects.remove(host); e = instance(parts, (-10, 4, 0))
check("an instance's texture counts", m._textured([]) is True); src.data.materials.clear(); check("and none is none", m._textured([]) is False)
bpy.data.objects.remove(e)
a = only("A", [2, 2, 2], [3, 0, 1]); a.rotation_euler = (0, 0, 0.5); cube("B", [1, 1, 1], [-4, 0, 0.5]); r, box = framing()
own = [round(float(c), 3) for v in m._world_bounds(m._targets({})) for c in v]; check("an ordinary scene is framed as before", box == own, [box, own])
show()

# a layer collection's `exclude` is its own
only("A", [2, 2, 2], [-6, 0, 1]); up = collection("Up"); down = collection("Down", up)
move(cube("InUp", [2, 2, 2], [-40, 0, 1]), up); move(cube("InDown", [2, 2, 2], [-20, 0, 1]), down)
layers["Up"].exclude = True; layers["Up"].children["Down"].exclude = False
render(); stands("an excluded collection's child still counts, its own objects don't", [-24, 0, 0])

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

# several views in one render, and a posed frame
def pixels(b64, mime="image/png"):
    path = os.path.join(TMP, "seen." + mime.split("/")[1]); open(path, "wb").write(base64.b64decode(b64))
    img = bpy.data.images.load(path)
    try: return tuple(img.size), m.np.array(img.pixels[:])
    finally: bpy.data.images.remove(img)
def settings():
    s = bpy.context.scene; out = s.render.image_settings; shade = s.display.shading
    return (s.frame_current, s.frame_subframe, s.camera, s.world, s.render.engine, s.render.resolution_x, s.render.resolution_y,
            s.render.resolution_percentage, s.render.filepath, getattr(out, "media_type", None), out.file_format, out.color_mode,
            out.color_depth, shade.light, shade.color_type, [k.camera for k in s.timeline_markers], s.cycles.device, s.cycles.samples, s.cycles.use_denoising)
def everything():
    data = (bpy.data.objects, bpy.data.cameras, bpy.data.lights, bpy.data.worlds, bpy.data.meshes, bpy.data.scenes)
    return ([sorted(d.keys()) for d in data], sorted(i.name for i in bpy.data.images if i.name != "Render Result"),
            [(o.name, [round(v, 4) for row in o.matrix_world for v in row], o.select_get()) for o in bpy.context.scene.objects],
            bpy.context.view_layer.objects.active, settings())
a = only("A", [2, 4, 6], [0, 0, 3])
scene = bpy.context.scene; scene.render.engine = "CYCLES"; scene.cycles.samples = 77; scene.cycles.use_denoising = True; scene.world = bpy.data.worlds.new("Mine")
if hasattr(scene.render.image_settings, "media_type"): scene.render.image_settings.media_type = "VIDEO"
else: scene.render.image_settings.file_format = "FFMPEG"
scene.render.filepath = "//mine"; scene.display.shading.light = "MATCAP"; scene.display.shading.color_type = "OBJECT"
own = bpy.data.objects.new("OwnCam", bpy.data.cameras.new("OwnCam")); scene.collection.objects.link(own); scene.camera = own
scene.frame_set(7); render(); before = everything()
def views(*names, **kw): return D("blender_view", {"action": "render", "views": list(names), **kw})
r = views("front", "right", "back", "iso", resolution=96); err = {k: v for k, v in r.items() if k != "images"}
check("four views, in order", r.get("ok") and r["views"] == ["front", "right", "back", "iso"] == [i["view"] for i in r["images"]] and "view" not in r and "image_base64" not in r, err)
seen = [pixels(i["image_base64"]) for i in r["images"]]
check("each its own picture at the resolution", all(i["mime"] == "image/png" for i in r["images"]) and all(size == (96, 96) for size, _ in seen)
      and all(abs(seen[i][1] - seen[j][1]).max() > 0.1 for i in range(4) for j in range(i)), [size for size, _ in seen])
check("the views change nothing", everything() == before, [before, everything()])
r = views("top"); check("one view; 512 by default", [i["view"] for i in r.get("images", [])] == ["top"] and r["resolution"] == 512 and pixels(r["images"][0]["image_base64"])[0] == (512, 512), r.get("error"))
r = render(resolution=96); check("view alone keeps its shape", sorted(r) == ["engine", "image_base64", "mime", "ok", "ortho", "resolution", "view"], sorted(r))
check("and the same picture", abs(pixels(r["image_base64"])[1] - seen[0][1]).max() < 0.05)
for what, kw, text in [("no views", {"views": []}, "1 to 4"), ("five views", {"views": ["front"] * 5}, "1 to 4"), ("an unknown view", {"views": ["front", "bottom"]}, "front, back"),
                       ("views as text", {"views": "front"}, "1 to 4"), ("view and views", {"views": ["front"], "view": "top"}, "not both"),
                       ("too large", {"views": ["front"], "resolution": 1025}, "1024"), ("half a frame", {"frame": 1.5}, "whole number"), ("a frame of true", {"frame": True}, "whole number"),
                       ("a frame out of range", {"frame": 10 ** 7}, "whole number")]:
    r = D("blender_view", {"action": "render", **kw}); check(f"refused: {what}", text in r.get("error", "") and "Error:" not in r["error"], r)

a.keyframe_insert("location", frame=1); a.keyframe_insert("rotation_euler", frame=1)
a.location.x = -10; a.rotation_euler.y = 1.2; a.keyframe_insert("location", frame=20); a.keyframe_insert("rotation_euler", frame=20)
a["pull"] = 0.0; a.keyframe_insert('["pull"]', frame=1); a["pull"] = 1.0; a.keyframe_insert('["pull"]', frame=20)
marker = scene.timeline_markers.new("cut", frame=15); marker.camera = own
scene.frame_set(1); scene.camera = None; show()
a.location.x = 3; a["pull"] = 0.25; bpy.context.view_layer.update()  # moved by hand, not keyed
before = everything()
r = render(resolution=96, frame=1); rest = pixels(r["image_base64"])[1]; check("frame in the result", r.get("frame") == 1, r.get("error"))
r = views("front", "iso", resolution=96, frame=20); posed = pixels(r["images"][0]["image_base64"])[1]
check("a posed frame differs from the rest frame, also with a camera bound to the timeline", r.get("frame") == 20 and abs(posed - rest).max() > 0.1, r.get("error"))
check("after it all is as it was: frame, camera, dummy, what isn't keyed yet", everything() == before and a["pull"] == 0.25, [before, everything()])
place, stood = m._place_scale_ref, []
m._place_scale_ref = lambda: (place(), stood.append(dummy.matrix_world.translation.x))
views("front", resolution=64, frame=20); m._place_scale_ref = place
check("the dummy stands beside the posed model", len(stood) == 1 and stood[0] < -14, stood)
real, tries = m._read_png, []
def broken(path):
    tries.append(path)
    if len(tries) == 2: raise OSError("no picture")
    return real(path)
m._read_png = broken; r = views("front", "back", "top", resolution=64, frame=20); m._read_png = real
check("a failure half way puts it all back", "no picture" in r.get("error", "") and everything() == before, r)
r = views("front", frame=20, names=["Nope"]); check("so does an unknown name", "object not found" in r.get("error", "") and everything() == before, r)

# a pose with no key yet: a render without `frame` shows it, frames it and keeps it
scene.timeline_markers.clear(); show(False)
a = only("A", [2, 2, 2], [0, 0, 1])
D("blender_animation", {"action": "armature", "name": "PoseRig", "bones": [{"name": "Root", "head": [0, 0, 0], "tail": [0, 0, 1]}]})
rig = bpy.data.objects["PoseRig"]; bone = rig.pose.bones["Root"]
limb = cube("Limb", [1, 1, 1], [0, 5, 0.5]); limb.modifiers.new("Rig", "ARMATURE").object = rig
limb.vertex_groups.new(name="Root").add(range(8), 1.0, "REPLACE")
for frame, x in ((1, 0), (20, 6)):
    a.location.x = bone.location.x = x; a.keyframe_insert("location", frame=frame); bone.keyframe_insert("location", frame=frame)
strip = cube("Strip", [1, 1, 1], [0, -5, 0.5])
for frame, x in ((1, 0), (20, 6)): strip.location.x = x; strip.keyframe_insert("location", frame=frame)
own = strip.animation_data.action; strip.animation_data.action = None; strip.animation_data.nla_tracks.new().strips.new("Own", 1, own)
curves = [c for action in bpy.data.actions for c in m._action_fcurves(action)]
next(c for c in curves if c.array_index == 1).mute = True
scene.frame_set(1); a.location.x = 1.5; bone.location.x = -2.5; strip.location.x = 3.5; bpy.context.view_layer.update()
where = lambda: [round(v, 4) for v in (a.location.x, bone.location.x, strip.location.x)]
muted = lambda: [c.mute for c in curves]
was, frames = muted(), []
def spy(p, objs): lo, hi = box_of(p, objs); frames.append([round(c, 3) for c in (*lo, *hi)]); return lo, hi
box_of, m._frame_box = m._frame_box, spy
for what, kw in [("view", {"view": "front"}), ("views", {"views": ["front", "iso"]}), ("frame", {"view": "front", "frame": 1})]:
    r = D("blender_view", {"action": "render", "resolution": 96, **kw}); bpy.context.view_layer.update()
    check(f"{what}: what isn't keyed yet stays, object, bone and strip", r.get("ok") and where() == [1.5, -2.5, 3.5] and muted() == was, [where(), r.get("error")])
    if what == "view": shot = pixels(r["image_base64"])[1]
m._frame_box = box_of
r = render(resolution=96, names=["Nope"]); bpy.context.view_layer.update(); check("also when the render fails", "error" in r and where() == [1.5, -2.5, 3.5] and muted() == was, where())
still = {o: o.animation_data.action for o in (a, rig)}; track = strip.animation_data.nla_tracks[0]; track.mute = True
for o in still: o.animation_data.action = None
a.location.x = 1.5; bone.location.x = -2.5; strip.location.x = 3.5; bpy.context.view_layer.update()
r = render(resolution=96); posed = pixels(r["image_base64"])[1]
check("the picture is of that pose", abs(shot - posed).max() < 0.05, float(abs(shot - posed).max()))
a.location.x = bone.location.x = strip.location.x = 0; bpy.context.view_layer.update(); r = render(resolution=96); check("not of the keyed one", abs(shot - pixels(r["image_base64"])[1]).max() > 0.1)
for o, action in still.items(): o.animation_data.action = action
scene.frame_set(1)

# many instances of one mesh: quick, and as exact as few
src = only("A", [2, 2, 2], [0, 0, 1]); parts = collection("Many"); move(src, parts); layers["Many"].exclude = True
rng = m.random.Random(3); many = []
for i in range(300):
    e = instance(parts, [rng.uniform(-30, 30) for _ in range(3)]); e.rotation_euler = [rng.uniform(0, 6) for _ in range(3)]; e.scale = [rng.uniform(-2, 2) for _ in range(3)]; many.append(e)
bpy.context.view_layer.update()
corners = [e.matrix_world @ v.co for e in many for v in [type("V", (), {"co": src.matrix_basis @ v.co}) for v in src.data.vertices]]
want = [f(c[i] for c in corners) for f in (min, max) for i in range(3)]
lo, hi = m._model_bounds(); check("300 turned instances: the exact box", near([*lo, *hi], want, 1e-3), [list(lo), list(hi), want])
for e in many: bpy.data.objects.remove(e)

for bad in ["big", True, float("nan"), float("inf"), [512]]:
    for kw in ({}, {"views": ["front"]}):
        r = D("blender_view", {"action": "render", "resolution": bad, **kw}); check(f"resolution {bad} is refused", r.get("error") == "resolution must be a number of pixels", r)
show()

noise = bpy.data.images.new("Noise", 1024, 1024); noise.pixels.foreach_set(m.np.random.default_rng(1).random(1024 * 1024 * 4, dtype=m.np.float32))
at = os.path.join(TMP, "noise.png"); noise.filepath_raw = at; noise.file_format = "PNG"; noise.save(); bpy.data.images.remove(noise)
out, mime = m._reply_images([at] * 4); size = sum(map(len, out))
check("four pictures of pure noise at 1024 still fit the bridge's 8 MB", len(out) == 4 and mime == "image/jpeg" and size < 7.5 * 1024 * 1024 and not [i for i in bpy.data.images if i.name.startswith("noise")], [size, mime])
check("and are whole JPEGs", base64.b64decode(out[3])[:2] == b"\xff\xd8" and pixels(out[3], mime)[0] == (1024, 1024))
out, mime = m._reply_images([at]); check("what fits stays PNG", mime == "image/png")
limit, m.MAX_IMAGE_CHARS = m.MAX_IMAGE_CHARS, 1000
try: m._reply_images([at]); said = ""
except m.UserError as e: said = str(e)
m.MAX_IMAGE_CHARS = limit; check("still too large as JPEG: said plainly", "too large to send" in said and "resolution" in said, said)
own = bpy.data.objects["OwnCam"] if "OwnCam" in bpy.data.objects else None
if own: bpy.data.objects.remove(own)
scene.timeline_markers.clear(); bpy.context.scene.frame_set(1)

a = only("A", [4, 4, 4], [0, 0, 2]); dummy.location = (0, 0, 0)  # as the first version left it in a file
find, r3d = m._find_view3d, SimpleNamespace(view_location=None, view_distance=None, view_rotation=None)
m._find_view3d = lambda: (None, SimpleNamespace(spaces=SimpleNamespace(active=SimpleNamespace(region_3d=r3d))), None)
m.BACKGROUND = False
D("blender_view", {"action": "screenshot"})  # no viewport here: it stops after framing
m.BACKGROUND = True
m._find_view3d = find
stands("a screenshot places it too", [-5, 0, 0]); check("before the view is framed", near([r3d.view_location.x], [-2.5]), str(r3d.view_location))

# what the check says of skins, UVs, textures and heavy meshes
show(False)
def report(name="S"):
    r = D("blender_export", {"action": "check", "names": [name]})
    assert "objects" in r, r
    return r["objects"][0]
def says(name, field, text, yes=True):
    """`text` is in the report's issues or notes, and nowhere in the other one."""
    r = report(); other = "notes" if field == "issues" else "issues"
    found, wrong = ([t for t in r[f] or [] if text in t] for f in (field, other))
    check(name, len(found) == int(yes) and not wrong and r["ready"] == (not r["issues"]), r)
    return found[0] if found else ""
def skinned(bones=5, weights=None):
    """Cube S on armature Rig: each vertex weighted to the bones `weights` gives for its index."""
    s = only("S", [2, 2, 2], [0, 0, 1])
    for o in [o for o in bpy.data.objects if o.type == "ARMATURE"]: bpy.data.objects.remove(o)
    D("blender_animation", {"action": "armature", "name": "Rig", "bones": [{"name": f"B{i}", "head": [0, 0, i], "tail": [0, 0, i + 1]} for i in range(bones)]})
    rig = bpy.data.objects["Rig"]; s.modifiers.new("Rig", "ARMATURE").object = rig
    for v in range(8):
        for b in (weights or (lambda v: [0]))(v):
            (s.vertex_groups.get(f"B{b}") or s.vertex_groups.new(name=f"B{b}")).add([v], 0.2, "REPLACE")
    bpy.context.view_layer.update()
    return s, rig

s, rig = skinned(weights=lambda v: range(5) if v < 3 else range(4))
found = says("five bones on a vertex", "issues", "more than 4 bones"); check("how many of them", found.startswith("3 vertices"), found)
said = found[found.index("bpy.ops"):found.index("; a cloud")]; bpy.context.view_layer.objects.active = s; s.select_set(True)
s.location.x = 1; s.keyframe_insert("location", frame=1); s.location.x = 3; bpy.context.view_layer.update()
r = D("blender_python", {"code": said}); says("what it says to do fixes it", "issues", "more than 4 bones", False); check("a check keeps a pose with no key", s.location.x == 3, s.location.x)
s.animation_data_clear(); s.vertex_groups["B4"].add([0, 1, 2], 0.2, "REPLACE"); s.vertex_groups["B0"].add([0, 1, 2], 0.2, "REPLACE"); says("back to five", "issues", "more than 4 bones")
s.vertex_groups["B4"].add([0, 1, 2], 0.0, "REPLACE"); says("a zero weight isn't a bone", "issues", "more than 4 bones", False)
s.vertex_groups.remove(s.vertex_groups["B4"]); s.vertex_groups.new(name="Mask").add(range(8), 1.0, "REPLACE"); says("nor is a group no bone is named after", "issues", "more than 4 bones", False)
check("a clean skin is ready", report()["ready"] and not any("bone" in n for n in report()["notes"] or []), report())
sub = s.modifiers.new("Sub", "SUBSURF"); s.modifiers.move(1, 0); s.vertex_groups.clear()
for v in range(8): s.vertex_groups.new(name=f"B{v}").add([v, (v + 1) % 8], 0.5, "REPLACE")
D("blender_scene", {"action": "delete", "names": ["Rig"]}); D("blender_animation", {"action": "armature", "name": "Rig", "bones": [{"name": f"B{i}", "head": [0, 0, i], "tail": [0, 0, i + 1]} for i in range(8)]})
s.modifiers["Rig"].object = bpy.data.objects["Rig"]; bpy.context.view_layer.update()
check("two bones on each vertex before the modifier", all(len(v.groups) == 2 for v in s.data.vertices))
says("a modifier that blends weights counts, as in the file", "issues", "more than 4 bones")

s, rig = skinned(weights=lambda v: [] if v < 2 else [0])
found = says("vertices with no bone", "notes", "no bone weight"); check("how many have none", found.startswith("2 vertices"), found)
skinned(); says("all weighted", "notes", "no bone weight", False)
only("S", [2, 2, 2], [0, 0, 1]); says("a mesh with no rig needs no weights", "notes", "no bone weight", False)

skinned(70, lambda v: range(v * 4, v * 4 + 4)); says("a rig of 70 with 32 of them used", "notes", "bones move this mesh", False)
s, rig = skinned(70); s.data.materials.clear(); D("blender_model", {"action": "modifier", "name": "S", "type": "SUBSURF", "settings": {"levels": 2, "render_levels": 2}, "apply": True})
s.vertex_groups.clear()
for i in range(65): s.vertex_groups.new(name=f"B{i}").add([i], 1.0, "REPLACE")
bpy.context.view_layer.update(); found = says("65 bones used", "notes", "bones move this mesh"); check("how many bones", found.startswith("65 bones"), found)
s.vertex_groups.remove(s.vertex_groups["B64"]); says("64 used", "notes", "bones move this mesh", False)

s, rig = skinned(); rig.scale = (1, 1, 2); bpy.context.view_layer.update(); found = says("an uneven armature", "issues", "uneven scale"); check("which one", "Rig" in found, found)
D("blender_scene", {"action": "apply_transform", "names": ["Rig"]}); says("applied", "issues", "uneven scale", False)
rig.scale = (2, 2, 2); bpy.context.view_layer.update(); says("an even one", "issues", "uneven scale", False)
rig.scale = (-1, 1, 1); bpy.context.view_layer.update(); says("a mirrored one", "issues", "mirrored scale")

def textured(image, linked=True):
    s = only("S", [2, 2, 2], [0, 0, 1]); mat = bpy.data.materials.new("Tex"); s.data.materials.append(mat); bsdf = m._principled(mat)
    node = mat.node_tree.nodes.new("ShaderNodeTexImage"); node.image = image
    if linked: mat.node_tree.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    uv = m._uv_layer(s.data).uv; uv.foreach_set("vector", [0.0, 0.0, 1.0, 1.0] * (len(uv) // 2)); s.data.update(); bpy.context.view_layer.update()
    return s
def image(w, h, name="Pic"): return bpy.data.images.new(name, w, h)
s = textured(image(64, 64)); says("UVs on the edges of 0-1", "notes", "outside 0-1", False)
s.data.uv_layers[0].uv[0].vector = (1.5, 0); s.data.uv_layers[0].uv[1].vector = (0, -2); s.data.update(); bpy.context.view_layer.update()
found = says("UVs outside", "notes", "outside 0-1"); check("how many UVs", found.startswith("2 UVs"), found)
check("they don't make it unready", report()["ready"], report())
s.data.materials.clear(); bpy.context.view_layer.update(); says("no texture: its UVs don't matter", "notes", "outside 0-1", False)
for w, h, yes in [(64, 64, False), (1024, 1024, False), (64, 32, True), (100, 100, True), (1, 1, False)]:
    textured(image(w, h)); says(f"a texture of {w}x{h}", "notes", "not a square power of two", yes)
gone = os.path.join(TMP, "gone.png"); png(gone); img = bpy.data.images.load(gone); os.remove(gone)
textured(img); says("a texture whose file is gone", "issues", "no pixels"); check("and not also a size of 0x0", not any("0x0" in n for n in report()["notes"] or []), report())
textured(img, linked=False); says("one no shader uses", "issues", "no pixels", False)
png(gone); textured(bpy.data.images.load(gone)); says("one on disk", "issues", "no pixels", False)
img = bpy.data.images.load(png(os.path.join(TMP, "packed.png"))); img.pack(); os.remove(os.path.join(TMP, "packed.png")); textured(img); says("a packed one", "issues", "no pixels", False)
textured(image(8, 8)); says("one made here", "issues", "no pixels", False)

# only what reaches the file counts
def gone_image():
    png(gone); img = bpy.data.images.load(gone); os.remove(gone); return img
lost = gone_image()
def shader(build, output="Base Color"):
    """Cube S whose material gets the lost image through what `build(tree, image node)` returns, a socket."""
    s = textured(lost, linked=False); tree = s.data.materials[0].node_tree; node = next(n for n in tree.nodes if n.type == "TEX_IMAGE")
    socket = build(tree, node)
    if socket: tree.links.new(socket, m._principled(s.data.materials[0]).inputs[output])
    bpy.context.view_layer.update(); return s, tree
def mixed(tree, node): n = tree.nodes.new("ShaderNodeInvert"); tree.links.new(node.outputs["Color"], n.inputs["Color"]); return n.outputs["Color"]
shader(mixed); says("an image behind another node", "issues", "no pixels")
shader(lambda tree, node: mixed(tree, node) and None); says("connected, but to nothing that is output", "issues", "no pixels", False)
def other_output(tree, node):
    out = tree.nodes.new("ShaderNodeOutputMaterial"); out.is_active_output = False; e = tree.nodes.new("ShaderNodeEmission")
    tree.links.new(node.outputs["Color"], e.inputs["Color"]); tree.links.new(e.outputs[0], out.inputs["Surface"])
    next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL" and n != out).is_active_output = True
shader(other_output); says("connected to an output that isn't the active one", "issues", "no pixels", False)
def group(through):
    g = bpy.data.node_groups.new("G", "ShaderNodeTree"); inp, out = g.nodes.new("NodeGroupInput"), g.nodes.new("NodeGroupOutput")
    for name, way in (("Used", "INPUT"), ("Spare", "INPUT"), ("Color", "OUTPUT"), ("Other", "OUTPUT")): g.interface.new_socket(name, in_out=way, socket_type="NodeSocketColor")
    if through: g.links.new(inp.outputs["Used"], out.inputs["Color"])
    else: n = g.nodes.new("ShaderNodeTexImage"); n.image = lost; g.links.new(n.outputs["Color"], out.inputs["Color"])
    return g
def grouped(g, into=None, out="Color"):
    def build(tree, node):
        n = tree.nodes.new("ShaderNodeGroup"); n.node_tree = g
        if into: tree.links.new(node.outputs["Color"], n.inputs[into])
        return n.outputs[out]
    return build
shader(grouped(group(False))); says("an image inside a node group", "issues", "no pixels")
shader(grouped(group(False), out="Other")); says("not when another output of the group is used", "issues", "no pixels", False)
shader(grouped(group(True), "Used")); says("an image that goes through a group", "issues", "no pixels")
shader(grouped(group(True), "Spare")); says("not into an input the group doesn't use", "issues", "no pixels", False)
s, tree = shader(lambda tree, node: node.outputs["Color"]); s.data.materials.append(bpy.data.materials.new("Plain")); says("the slot faces use", "issues", "no pixels")
for f in s.data.polygons: f.material_index = 1
s.data.update_tag(); bpy.context.view_layer.update(); says("a slot no face uses", "issues", "no pixels", False)

s = textured(lost); cube("Fine", [1, 1, 1], [5, 0, 0]); scene_check = lambda: D("blender_export", {"action": "check"})
r = scene_check(); check("a visible bad mesh fails the scene", r["ready"] is False and all("hidden" not in o for o in r["objects"]), r)
for what, view, rendered, counted in [("hidden in both", True, True, False), ("in the viewport only", True, False, True), ("in renders only", False, True, True)]:
    s.hide_viewport, s.hide_render = view, rendered; bpy.context.view_layer.update(); r = scene_check(); bad = next(o for o in r["objects"] if o["name"] == "S")
    check(f"hidden {what}", r["ready"] is not counted and bad["ready"] is False and bad.get("hidden") == (None if counted else True) and len(r["objects"]) == 2, r)
s.hide_viewport = s.hide_render = True; bpy.context.view_layer.update(); r = D("blender_export", {"action": "check", "names": ["S", "Fine"]}); check("named, it is judged", r["ready"] is False and "hidden" not in r["objects"][0], r)
fine = bpy.data.objects["Fine"]; fine.hide_viewport = fine.hide_render = True; bpy.context.view_layer.update(); r = scene_check(); check("with nothing visible at all, all are judged", r["ready"] is False, r)
s.hide_viewport = s.hide_render = fine.hide_viewport = fine.hide_render = False
parts = collection("Sources"); move(s, parts); layers["Sources"].exclude = True; bpy.context.view_layer.update()
r = scene_check(); check("in an excluded collection", r["ready"] is True and next(o for o in r["objects"] if o["name"] == "S").get("hidden") is True, r)
e = instance(parts, (9, 0, 0)); bpy.context.view_layer.update(); r = scene_check(); check("unless an instance shows it", r["ready"] is False and all("hidden" not in o for o in r["objects"]), r); bpy.data.objects.remove(e)

s, rig = skinned(weights=lambda v: range(5)); s.vertex_groups["B4"].add(range(8), 0.0009, "REPLACE"); says("a weight under 0.001 isn't a bone", "issues", "more than 4 bones", False)
s.vertex_groups["B4"].add(range(8), 0.002, "REPLACE"); found = says("one over it is", "issues", "more than 4 bones")
check("it says what each format does, and who can fix it", all(t in found for t in ("glb export with animation: true keeps the 4 strongest", "fbx keeps them all", "a cloud session can't")), found)
s.vertex_groups["B4"].add(range(8), 0.2, "REPLACE"); s.vertex_groups["B0"].add(range(8), 0.05, "REPLACE"); s.parent = rig
r = D("blender_export", {"action": "export", "names": ["S"], "path": "four", "animation": True}); raw = open(r["path"], "rb").read()
size = struct.unpack("<I", raw[12:16])[0]; gltf = json.loads(raw[20:20 + size]); at = gltf["meshes"][0]["primitives"][0]["attributes"]
def values(name, form):
    a = gltf["accessors"][at[name]]; v = gltf["bufferViews"][a["bufferView"]]; return struct.unpack_from(form, raw, 28 + size + v.get("byteOffset", 0) + a.get("byteOffset", 0))
kept = {gltf["nodes"][gltf["skins"][0]["joints"][j]]["name"] for j in values("JOINTS_0", "<4B")}
check("the glb does keep the 4 strongest", "JOINTS_1" not in at and kept == {"B1", "B2", "B3", "B4"} and near([sum(values("WEIGHTS_0", "<4f"))], [1]), [at, kept])
r = D("blender_export", {"action": "export", "names": ["S"], "path": "five", "format": "fbx", "animation": True}); before = set(bpy.data.objects); bpy.ops.import_scene.fbx(filepath=r["path"])
new = [o for o in bpy.data.objects if o not in before]; back = next(o for o in new if o.type == "MESH"); check("the fbx keeps all 5", all(len(v.groups) == 5 for v in back.data.vertices), [len(v.groups) for v in back.data.vertices])
for o in new: bpy.data.objects.remove(o)

s, rig = skinned(); pa = bpy.data.objects.new("Holder", None); scene.collection.objects.link(pa); rig.parent = pa; pa.scale = (1, 1, 2); bpy.context.view_layer.update()
found = says("an armature uneven by its parent", "issues", "uneven scale"); check("the parent is named", "Holder" in found and "Rig" in found, found)
D("blender_scene", {"action": "apply_transform", "names": ["Holder"]}); says("applying the parent's scale doesn't help", "issues", "uneven scale")
D("blender_scene", {"action": "parent", "names": ["Rig"], "parent": ""}); D("blender_scene", {"action": "apply_transform", "names": ["Rig"]}); says("what it says to do does", "issues", "uneven scale", False)
s, rig = skinned(); rig.scale = (-1, 1, 1); bpy.context.view_layer.update(); found = says("a negative scale is called mirrored", "issues", "mirrored scale"); check("as it is set", "-1.0, 1.0, 1.0" in found and "uneven" not in found, found)
D("blender_scene", {"action": "apply_transform", "names": ["Rig"]}); says("and applied it is gone", "issues", "mirrored scale", False)

s, rig = skinned(); s.parent = rig; says("skinned", "notes", "skinned to an armature")
s.modifiers.clear(); s.parent_type = "BONE"; s.parent_bone = "B0"; bpy.context.view_layer.update()
says("a part on a bone isn't", "notes", "skinned to an armature", False); found = says("it is rigid", "notes", "one rigid piece"); check("on which bone", "B0" in found and "Rig" in found, found)
s.parent_type = "OBJECT"; bpy.context.view_layer.update(); says("a part only parented to the armature", "notes", "no bone moves it"); says("isn't skinned either", "notes", "skinned to an armature", False)

s = textured(image(64, 64)); s.data.uv_layers[0].uv[0].vector = (1.5, 0); s.data.update(); bpy.context.view_layer.update(); found = says("the UV note", "notes", "outside 0-1"); check("says what Roblox asks", "Roblox's docs ask for UVs within 0-1" in found, found)
textured(image(2048, 2048)); found = says("a texture of 2048", "notes", "2048x2048"); check("says what the docs say", "1024x1024" in found and "4096x4096" in found and "downsizes" not in found, found)

def grid(n, split):
    """n x n quads, flat (4 vertices each once split) or smooth (shared)."""
    s = only("S", [2, 2, 2], [0, 0, 1]); bm = m.bmesh.new(); m.bmesh.ops.create_grid(bm, x_segments=n, y_segments=n, size=5)
    for v in bm.verts: v.co.z = m.math.sin(v.co.x * 3) + m.math.cos(v.co.y * 2)
    for f in bm.faces: f.smooth = not split
    bm.to_mesh(s.data); bm.free(); s.data.update(); bpy.context.view_layer.update()
    return s
s = grid(130, True); found = says("flat faces split past 60,000", "notes", "60,000"); check("counted once split", 60000 < int((found or "0").split()[0]) <= 67600, found)
s = grid(130, False); says("the same mesh smooth: 17,161", "notes", "60,000", False)
uv = m._uv_layer(s.data).uv; uv.foreach_set("vector", m.np.random.default_rng(1).random(len(uv) * 2)); s.data.update(); bpy.context.view_layer.update()
says("until its UVs split it", "notes", "60,000")
check("the triangle issue keeps its text", any(i.startswith("33800 triangles: over Roblox's 20000 limit") for i in report()["issues"]), report())
r = D("blender_export", {"action": "export", "names": ["S"], "path": "heavy", "max_triangles": 40000}); check("export refuses none of this", r.get("ok"), r)
s, rig = skinned(weights=lambda v: range(5)); rig.scale = (1, 1, 2); r = D("blender_export", {"action": "export", "names": ["S"], "path": "skin", "format": "fbx"}); check("nor a bad skin", r.get("ok"), r)
show()

# -- a picture writes nothing else and tells no path of the PC -----------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene; r_ = scene.render
os.makedirs(os.path.join(TMP, "PrivateClient")); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(TMP, "PrivateClient", "secret-project.blend"))
def clean(data): return b"secret-project" not in data and b"PrivateClient" not in data and b"my note" not in data
A = cube("A", [3, 3, 4], [0, 0, 2])
OUT = os.path.join(TMP, "owner"); os.makedirs(OUT)
if hasattr(scene, "compositing_node_group"):
    tree = scene.compositing_node_group = bpy.data.node_groups.new("Comp", "CompositorNodeTree")
    node = tree.nodes.new("CompositorNodeOutputFile"); node.directory = OUT; node.file_name = "shot_####"; node.file_output_items.new("RGBA", "Image")
else:
    scene.use_nodes = True; tree = scene.node_tree
    node = tree.nodes.new("CompositorNodeOutputFile"); node.base_path = OUT; node.file_slots[0].path = "shot_####"
tree.links.new(tree.nodes.new("CompositorNodeRLayers").outputs[0], node.inputs[0])
cam = bpy.data.objects.new("OwnCam", bpy.data.cameras.new("OwnCam")); scene.collection.objects.link(cam); scene.camera = cam
r_.engine = "CYCLES"; scene.cycles.samples = 1; r_.resolution_x = r_.resolution_y = 16; r_.use_compositing = True
bpy.ops.render.render(); own_files = [os.path.join(OUT, f) for f in os.listdir(OUT)]
check("(the owner's own render writes the node's file)", len(own_files) == 1, own_files)
for f in own_files: open(f, "wb").write(b"OWNER FINAL")
r_.use_stamp = True; r_.use_stamp_note = True; r_.stamp_note_text = "my note"; r_.image_settings.file_format = "JPEG"; r_.filepath = "//out"
def settings(): return ({n: getattr(r_, n) for n in r_.bl_rna.properties.keys() if n.startswith("use_") or n == "filepath"},
                        [getattr(r_.image_settings, n) for n in ("file_format", "color_mode", "color_depth")])
before = settings()
check("(stamps and the compositor are on)", before[0]["use_stamp_filename"] and before[0]["use_compositing"] and before[0]["use_sequencer"], before)
for kw in ({"view": "front"}, {"views": ["front", "iso"], "frame": 1}):
    r = D("blender_view", {"action": "render", "resolution": 64, **kw})
    shots = [base64.b64decode(i["image_base64"]) for i in r.get("images", [r])]
    check(f"{len(shots)} pictures: no path or note in them", all(s[:4] == b"\x89PNG" and clean(s) for s in shots), r.get("error"))
    check("the owner's file is as it was", [open(f, "rb").read() for f in own_files] == [b"OWNER FINAL"] and len(os.listdir(OUT)) == 1, os.listdir(OUT))
    check("and the settings are put back", settings() == before, [before, settings()])
at = os.path.join(bpy.app.tempdir, "mcp_render_0.png")
limit, m.MAX_IMAGE_CHARS = m.MAX_IMAGE_CHARS, 1
try: m._reply_images([at])
except m.UserError: pass
m.MAX_IMAGE_CHARS = limit; jpeg = open(at + ".jpg", "rb").read()
check("nor in the JPEG of one", jpeg[:2] == b"\xff\xd8" and clean(jpeg))
r = D("blender_view", {"action": "screenshot"}); check("without a window: a screenshot says to use render", "use blender_view render" in r.get("error", ""), r)

# a screenshot, with the viewport played by a render
D("blender_view", {"action": "dummy", "show": True}); dummy = m._scale_ref(); coll = dummy.users_collection[0]
find, take, seen = m._find_view3d, m._draw_viewport, []
r3d = SimpleNamespace(view_location=None, view_distance=None, view_rotation=None)
def draw(*_):
    seen.append((coll.hide_viewport, os.path.exists(r_.filepath))); bpy.ops.render.render(write_still=True)
m._find_view3d, m._draw_viewport, m.BACKGROUND = (lambda: (None, SimpleNamespace(spaces=SimpleNamespace(active=SimpleNamespace(region_3d=r3d))), None)), draw, False
before = settings(); open(os.path.join(bpy.app.tempdir, "mcp_shot.png"), "wb").write(b"old")
for kw, hidden, x in [({"view": "front"}, False, None), ({"view": "left"}, True, 0), ({"view": "front", "names": ["A"]}, True, 0)]:
    r = D("blender_view", {"action": "screenshot", **kw}); data = base64.b64decode(r.get("image_base64", ""))
    check(f"screenshot {kw}: a clean PNG, not an old one", data[:4] == b"\x89PNG" and clean(data) and seen[-1][1] is False, [r.get("error"), seen])
    check(f"screenshot {kw}: the dummy is {'left out' if hidden else 'in'}, then back", seen[-1][0] is hidden and not coll.hide_viewport and (x is None or near([r3d.view_location.x], [x])), [seen, str(r3d.view_location)])
check("a screenshot changes no setting or file of the owner", settings() == before and open(own_files[0], "rb").read() == b"OWNER FINAL", [before, settings()])
def fails(*_): raise RuntimeError(f"Error: Cannot write {os.path.join(os.path.expanduser('~'), 'x.png')} or {os.path.expanduser('~').replace(os.sep, '/').upper()}/x")
m._draw_viewport = fails; r = D("blender_view", {"action": "screenshot", "view": "left"})
check("a failure hides the home folder and puts the dummy back", os.path.basename(os.path.expanduser("~")).lower() not in r["error"].lower() and "Cannot write ~" in r["error"] and not coll.hide_viewport, r)
m._draw_viewport = lambda *_: None; r = D("blender_view", {"action": "screenshot"})
check("a file error doesn't name the file", r.get("error", "").startswith("FileNotFoundError: ") and "mcp_shot" not in r["error"], r)
m._find_view3d, m._draw_viewport, m.BACKGROUND = find, take, True

# the dummy stands on the left camera's axis: it is left out of that shot, and of one of named objects
def picture(**kw):
    r = D("blender_view", {"action": "render", "resolution": 64, **kw}); assert r.get("ok"), r
    return [pixels(i["image_base64"])[1] for i in r.get("images", [r])]
def same(got, want): return float(m.np.abs(got - want).mean()) < 0.002  # a Cycles render isn't the same to the last bit
calls = [{"view": "left"}, {"view": "left", "names": ["A"], "ortho": True}, {"view": "front", "names": ["A"]}, {"views": ["front", "left", "iso"]}]
with_it = [picture(**kw) for kw in calls]
check("and is shown again after", not coll.hide_render)
D("blender_view", {"action": "dummy", "show": False}); without = [picture(**kw) for kw in calls]
check("a hidden dummy stays hidden", coll.hide_render)
for kw, got, want in zip(calls[:3], with_it, without): check(f"render {kw}: as without the dummy", same(got[0], want[0]))
check("views: only the left one is without it", [same(g, w) for g, w in zip(with_it[3], without[3])] == [False, True, False])
D("blender_view", {"action": "dummy", "show": True}); D("blender_scene", {"action": "clear", "confirm": True}); r = D("blender_view", {"action": "render", "view": "left", "resolution": 64})
check("the dummy alone can be seen from the left", r.get("ok"), r.get("error"))
r = D("blender_model", {"action": "primitive", "kind": "sphere", "segments": 129}); check("segments has a limit", "128" in r.get("error", "") and not [o for o in bpy.data.objects if o.type == "MESH" and o != dummy], r)
r = D("blender_model", {"action": "primitive", "kind": "sphere", "segments": 128, "name": "Ball"}); check("128 is fine", r.get("ok"), r)
cube("Up", [1, 1, 1], [5, 0, 0]); D("blender_scene", {"action": "parent", "name": "Ball", "parent": "Up"}); r = D("blender_scene", {"action": "parent", "name": "Ball", "parent": ""})
check("an empty parent clears it", r.get("ok") and bpy.data.objects["Ball"].parent is None and near(bpy.data.objects["Ball"].matrix_world.translation, [0, 0, 0]), r)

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
# a render mutes keys and puts values back, a check tags meshes: neither is a change, for a step or for a failure
def blocks(): return {(kind, item.name) for kind in ("objects", "meshes", "cameras", "lights", "worlds", "collections", "images", "materials", "actions")
                      for item in getattr(bpy.data, kind) if item.name != "Render Result"}
D("blender_scene", {"action": "rename", "name": "B", "new_name": "Turn"})
for frame in (1, 9): D("blender_animation", {"action": "keyframe", "frame": frame, "objects": {"Turn": {"location": [frame - 1, 0, 0]}}})
D("blender_python", {"code": "bpy.data.objects['Turn'].location.x = 3"})  # a pose without a key
before = blocks()
for what, call in [("a render", {"action": "render", "resolution": 64}), ("two views at a frame", {"action": "render", "views": ["front", "top"], "frame": 5, "resolution": 64}),
                   ("a refused render", {"action": "render", "views": ["nope"]}), ("a check", None)]:
    r = D("blender_view", call) if call else D("blender_export", {"action": "check"})
    check(f"{what} leaves no data behind and keeps the pose", ("error" in r) == ("refused" in what) and blocks() == before and near([bpy.data.objects["Turn"].location.x], [3]), [r.get("error"), blocks() ^ before])
    D("blender_scene", {"action": "delete", "names": ["Nope"]})
    check(f"{what} isn't taken for a change of the command after it", m.left_halfway is False)
r = undo(steps=4); check("and adds no step: four undos, four commands", any(k == "actions" for k, _ in before) and r["undone"] == 4 and objs() == "AB", [r, objs()])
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
make(k, "H")
for tool, args in [("blender_scene", {"action": "delete", "names": ["Nope"]}), ("blender_python", {"code": "import os"}), ("blender_view", {"action": "dummy", "show": "yes"})]:
    r = k.run(tool, args); check(f"{tool} failed before a change: said as before", GOOD in r["error"] and names() == ["A", "B", "H"], r)
r = undo(k); check("and the undo history is still there", r.get("undone") == 1 and names() == ["A", "B"], [r, names()])
make(k, "H"); bpy.data.objects["A"]["own"] = 1; k.run("blender_python", {"code": "bpy.data.objects['A']['own'] = 2\nraise ValueError"})
check("a script that ran is always taken back: Blender doesn't tell of a custom property", "own" not in bpy.data.objects["A"])
k.run("blender_scene", {"action": "delete", "names": ["A", "Nope"]}); r = undo(k)
check("after a command that failed halfway: nothing to undo, nothing changed", r["undone"] == 0 and r["error"].startswith("Nothing to undo") and names() == ["A", "B", "H"], [r, names()])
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
r = k.run("blender_python", {"code": "bpy.data.objects['A']['tag'] = 1\nraise ValueError('half')"})
check("nor is a change Blender doesn't tell of called undone", "if the script changed something" in r["error"] and GOOD not in r["error"] and names() == ["A", "B", "D"], r)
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
check("one that failed before a change leaves the scene and the file alone", GOOD in r["error"] and names() == ["New"] and open(SCENE, "rb").read() == b"junk 3", [r, names()])
r = k.run("blender_scene", {"action": "rename", "name": "New", "new_name": "New2"}); begin()
check("the next good command saves the whole scene", r.get("ok") and names() == ["New2"], [r, names()])
open(SCENE, "wb").write(b"junk 2"); runner.os.replace = refuse
k = begin(); r = make(k, "X"); runner.os.replace = real
check("one that can't be set aside is never saved over", k.scene == "unreadable" and "warning" in r and open(SCENE, "rb").read() == b"junk 2", r)
r = make(k, "Y"); check("it is set aside once it can be", "warning" not in r and b"junk 2" in bad_files(), r)
open(AT("windowless.opening"), "w").write("x"); begin()
check("one start that died while opening: tried again", names() == ["X", "Y"] and not os.path.exists(AT("windowless.opening")), names())
open(AT("windowless.opening"), "w").write("xx"); k = begin()
check("two: the file is what ends Blender", k.scene == "unreadable" and names() == [] and len(bad_files()) == 6, [names(), len(bad_files())])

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
