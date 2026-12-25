# GaxiaRbxTools_Blender.py - Blender add-on bridging to the Gaxia RBX Tools Blender server.
# Location: install into <Blender>/scripts/addons/ (legacy add-on; works on 4.5 + 5.0).
# Purpose: long-poll http://127.0.0.1:8766/poll on a daemon thread, drain commands
#          on the main thread via bpy.app.timers, run the handlers, POST results
#          to /result/<id>. bpy is touched ONLY on the main thread.
#
# Commands arrive as {type: <tool name>, payload: {action, ...}} and dispatch to
# HANDLERS[tool][action]. See blender/tools.mjs for the public schemas.
bl_info = {
    "name": "Gaxia RBX Tools Blender Bridge",
    "author": "Gaxia RBX Tools",
    "version": (8, 17, 1),
    "blender": (4, 5, 0),
    "location": "View3D > Sidebar > Gaxia RBX Tools",
    "description": "Bridge Blender to the Gaxia RBX Tools Blender server (port 8766).",
    "category": "Object",
}

import ast
import base64
import builtins
import contextlib
import io
import json
import math
import os
import queue
import random
import re
import threading
import time
import urllib.error
import urllib.request

import bpy  # first: outside Blender's own interpreter, bmesh only exists after bpy loads
import bmesh
import mathutils
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

ADDON_VERSION = "8.17.1"

# -- Config ------------------------------------------------------------------
PORT = int(os.environ.get("BLENDER_MCP_PORT", "8766"))
SERVER_URL = f"http://127.0.0.1:{PORT}"
AUTH_TOKEN = os.environ.get("BLENDER_MCP_TOKEN", "").strip()
BACKGROUND = bpy.app.background  # read here: the poll thread never touches bpy
POLL_INTERVAL = 0.5
ROBLOX_TRIANGLE_LIMIT = 20000
ROBLOX_TEXTURE_LIMIT = 1024
# create.roblox.com/docs/art/modeling/texture-specifications: "Resolution" says 4096, "UV mapping" and the PBR budget 1024
TEXTURE_LIMIT_NOTE = "Roblox takes images up to 4096x4096, but its docs give 1024x1024 as the most for a mesh's texture map"
ROBLOX_INFLUENCE_LIMIT = 4  # bones per vertex
EDITABLE_MESH_VERTEX_LIMIT = 60000  # what the import without Open Cloud builds; no limit is documented for files
MIN_WEIGHT = 0.001  # what counts as moved by a bone, in bind and check
HEAVY_BONES = 64  # used by one mesh: our advice, Roblox documents no limit

_work = queue.Queue()  # (request_id, command_dict) from the poll thread
_running = False
_thread = None
_last_poll_ok = 0.0


# -- HTTP helpers (daemon thread only - never touch bpy here) -----------------
def _headers():
    # The mode tells the server a window from a Blender it started without one.
    h = {"Content-Type": "application/json", "x-blender-mode": "background" if BACKGROUND else "window"}
    if AUTH_TOKEN:
        h["x-mcp-token"] = AUTH_TOKEN
    return h


def _poll_once():
    req = urllib.request.Request(SERVER_URL + "/poll", headers=_headers(), method="GET")
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.read().decode("utf-8")


def _json_default(v):
    if isinstance(v, (Vector, Euler, Quaternion, mathutils.Color)):
        return [round(x, 4) for x in v]
    if isinstance(v, (set, tuple)):
        return list(v)
    return str(v)


def _encode(result):
    try:
        return json.dumps(result, default=_json_default)
    except Exception as e:  # never leave the server waiting for a result
        return json.dumps({"error": f"result could not be encoded: {e}"})


def _post_result(rid, result):
    data = _encode(result).encode("utf-8")
    req = urllib.request.Request(SERVER_URL + "/result/" + rid, data=data, headers=_headers(), method="POST")
    for wait in (0.5, 1, 2, None):  # the server drops a result it already has
        try:
            urllib.request.urlopen(req, timeout=15).read()
            return
        except Exception as e:
            print(f"[Gaxia RBX Tools Blender] post failed: {e}")
            if wait is None or isinstance(e, urllib.error.HTTPError):  # it answered: no use to repeat
                return
            time.sleep(wait)


def _post_result_async(rid, result):
    # Never block the main thread on network I/O - fire the POST on a short-lived daemon.
    threading.Thread(target=_post_result, args=(rid, result), daemon=True).start()


def _poll_loop():
    global _last_poll_ok
    print(f"[Gaxia RBX Tools Blender] polling {SERVER_URL}")
    while _running:
        try:
            body = _poll_once()
            _last_poll_ok = time.time()
            if body and body not in ("", "{}"):
                cmd = json.loads(body)
                if cmd.get("id"):
                    _work.put((cmd["id"], cmd))
        except urllib.error.URLError:
            time.sleep(2.0)  # bridge down - back off
        except Exception as e:
            print(f"[Gaxia RBX Tools Blender] poll error: {e}")
            time.sleep(1.0)
        time.sleep(POLL_INTERVAL)
    print("[Gaxia RBX Tools Blender] poll loop stopped")


# -- General helpers (main thread) --------------------------------------------
class UserError(Exception):
    """A problem with the request; reported to the caller as {error}."""


def _is_scale_ref(o):
    return bool(o.get("gaxia_scale_ref"))


def _obj(name):
    o = bpy.data.objects.get(name) if isinstance(name, str) else None
    if o is None:
        raise UserError(f"object not found: {name}")
    if _is_scale_ref(o):
        raise UserError(f"{name} is the scale reference: show or hide it with blender_view dummy")
    return o


def _mesh(name):
    o = _obj(name)
    if o.type != "MESH":
        raise UserError(f"{name} is a {o.type}, not a mesh")
    return o


def _names(p):
    names = p.get("names")
    if not names and p.get("name"):
        names = [p["name"]]
    if not names:
        raise UserError("names required")
    return list(names)


def _vec(v, n=3, default=None):
    if v is None:
        return default
    if isinstance(v, (int, float)):
        return Vector([float(v)] * n)
    if isinstance(v, (list, tuple)) and len(v) >= n:
        return Vector([float(x) for x in v[:n]])
    raise UserError(f"expected a list of {n} numbers, got {v!r}")


def _rad(v):
    return Euler([math.radians(float(a)) for a in v], "XYZ")


def _r(x, nd=3):
    return round(float(x), nd)


def _vlist(v, nd=3):
    return [_r(c, nd) for c in v]


def _link(obj):
    coll = bpy.context.collection or bpy.context.scene.collection
    coll.objects.link(obj)


def _new_mesh_object(name, bm):
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    _link(obj)
    return obj


@contextlib.contextmanager
def _ctx(objs, active=None):
    """Context override so bpy.ops act on exactly `objs`."""
    objs = [o for o in objs if o is not None]
    active = active or (objs[0] if objs else None)
    kwargs = dict(object=active, active_object=active, selected_objects=objs, selected_editable_objects=objs)
    win = bpy.context.window or (bpy.context.window_manager.windows[0] if bpy.context.window_manager.windows else None)
    if win is not None:
        kwargs["window"] = win
    with bpy.context.temp_override(**kwargs):
        yield


def _apply_modifier(obj, mod_name):
    with _ctx([obj]):
        bpy.ops.object.modifier_apply(modifier=mod_name)


def _tri_count(obj):
    # Evaluated mesh (modifiers applied) - what the exporters emit.
    if obj.type != "MESH":
        return 0
    dg = bpy.context.evaluated_depsgraph_get()
    eobj = obj.evaluated_get(dg)
    me = eobj.to_mesh()
    try:
        me.calc_loop_triangles()
        return len(me.loop_triangles)
    finally:
        eobj.to_mesh_clear()


def _world_bounds(objs):
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    found = False
    for o in objs:
        if o.type not in ("MESH", "CURVE", "SURFACE", "META", "FONT", "EMPTY"):
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            if not all(map(math.isfinite, w)):
                continue
            lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
            found = True
    return (lo, hi) if found else (None, None)


def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _linear_to_srgb(c):
    c = max(0.0, min(1.0, c))
    return c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055


def _hex_srgb(h):
    """'#RRGGBB' / '#RRGGBBAA' / [r,g,b(,a)] (0-1 or 0-255) -> sRGB floats (r, g, b, a)."""
    if isinstance(h, (list, tuple)):
        vals = [float(x) for x in h]
        if any(v > 1 for v in vals[:3]):
            vals = [v / 255 for v in vals[:3]] + vals[3:]
        if len(vals) == 3:
            vals.append(1.0)
        return tuple(vals[:4])
    s = str(h).strip().lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) not in (6, 8):
        raise UserError(f"bad color {h!r}; use \"#RRGGBB\"")
    try:
        vals = [int(s[i:i + 2], 16) / 255 for i in range(0, len(s), 2)]
    except ValueError:
        raise UserError(f"bad color {h!r}; use \"#RRGGBB\"")
    if len(vals) == 3:
        vals.append(1.0)
    return tuple(vals)


def _srgb_hex(rgb):
    return "#" + "".join(f"{max(0, min(255, round(c * 255))):02X}" for c in rgb[:3])


def _workspace_path(path, sub):
    if os.path.isabs(path):
        return path
    base = os.environ.get("BLENDER_WORKSPACE_DIR") or os.path.join(
        os.environ.get("LOCALAPPDATA") or bpy.app.tempdir, "Roblox-MCP", "blender")
    return os.path.join(base, sub, path)


def _uv_layer(me):
    return me.uv_layers.active or me.uv_layers.new(name="UVMap")


def _principled(mat):
    try:
        mat.use_nodes = True
    except Exception:
        pass  # Blender 5: materials always use nodes
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None) or nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return bsdf


def _input(node, *names):
    for n in names:
        s = node.inputs.get(n)
        if s is not None:
            return s
    return None


def _material_srgb(mat):
    """(r,g,b,a) sRGB of a material's base color (texture-less view)."""
    if mat is None:
        return (0.8, 0.8, 0.8, 1.0)
    if mat.node_tree:
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is not None:
            c = bsdf.inputs["Base Color"].default_value
            a = _input(bsdf, "Alpha")
            return (_linear_to_srgb(c[0]), _linear_to_srgb(c[1]), _linear_to_srgb(c[2]), a.default_value if a else 1.0)
    c = mat.diffuse_color
    return (_linear_to_srgb(c[0]), _linear_to_srgb(c[1]), _linear_to_srgb(c[2]), c[3])


def _material_images(mat):
    if not mat or not mat.node_tree:
        return []
    return [n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]


def _palette_material(name, colors):
    """One material + a small nearest-filtered texture holding `colors` (sRGB tuples).
    Returns (material, uv_of(index) -> (u, v))."""
    n = max(1, len(colors))
    cell = 4
    width, height = n * cell, cell
    img = bpy.data.images.get(name + "_Tex")
    if img is not None and (img.size[0] != width or img.size[1] != height):
        bpy.data.images.remove(img)
        img = None
    if img is None:
        img = bpy.data.images.new(name + "_Tex", width=width, height=height, alpha=True)
    px = [0.0] * (width * height * 4)
    for i, c in enumerate(colors):
        for y in range(height):
            for x in range(cell):
                k = (y * width + i * cell + x) * 4
                px[k:k + 4] = [c[0], c[1], c[2], c[3] if len(c) > 3 else 1.0]
    img.pixels = px
    img.pack()
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    bsdf = _principled(mat)
    nt = mat.node_tree
    tex = next((nd for nd in nt.nodes if nd.type == "TEX_IMAGE"), None) or nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.8

    def uv_of(i):
        return ((i * cell + cell / 2) / width, 0.5)

    return mat, uv_of


# -- blender_scene --------------------------------------------------------------
def _obj_summary(o):
    out = {"name": o.name, "type": o.type, "size": _vlist(o.dimensions)}
    if o.parent:
        out["parent"] = o.parent.name
    if o.type == "MESH":
        out["triangles"] = _tri_count(o)
        mats = [s.material.name for s in o.material_slots if s.material]
        if mats:
            out["materials"] = mats
        if o.modifiers:
            out["modifiers"] = [m.type for m in o.modifiers]
    return out


def scene_list(p):
    objs = [o for o in bpy.context.scene.objects if not _is_scale_ref(o)]
    ref = _scale_ref()
    return {"objects": [_obj_summary(o) for o in objs[:200]], "count": len(objs),
            "truncated": len(objs) > 200 or None,
            "scale_reference": None if ref is None else "hidden" if ref.users_collection[0].hide_render else "shown"}


def scene_inspect(p):
    o = _obj(p["name"])
    out = _obj_summary(o)
    lo, hi = _world_bounds([o])
    out.update({
        "location": _vlist(o.location),
        "rotation": _vlist([math.degrees(a) for a in o.rotation_euler], 2),
        "scale": _vlist(o.scale),
        "rotation_applied": all(abs(a) < 1e-5 for a in o.rotation_euler),
        "scale_applied": all(abs(s - 1) < 1e-5 for s in o.scale),
        "children": [c.name for c in o.children] or None,
    })
    if lo is not None:
        out["bounds"] = {"min": _vlist(lo), "max": _vlist(hi)}
    if o.type == "MESH":
        me = o.data
        out["vertices"] = len(me.vertices)
        out["faces"] = len(me.polygons)
        out["ngons"] = sum(1 for poly in me.polygons if len(poly.vertices) > 4)
        out["uv_maps"] = [uv.name for uv in me.uv_layers]
        out["vertex_groups"] = [g.name for g in o.vertex_groups][:50] or None
        imgs = []
        for s in o.material_slots:
            for img in _material_images(s.material):
                imgs.append({"image": img.name, "size": list(img.size)})
        if imgs:
            out["textures"] = imgs
    return out


def scene_transform(p):
    done = []
    for name in _names(p):
        o = _obj(name)
        if p.get("location") is not None:
            o.location = _vec(p["location"])
        if p.get("rotation") is not None:
            o.rotation_euler = _rad(p["rotation"])
        if p.get("scale") is not None:
            o.scale = _vec(p["scale"])
        if p.get("size") is not None:
            o.dimensions = _vec(p["size"])
        if p.get("offset") is not None:
            o.location = o.location + _vec(p["offset"])
        done.append(o.name)
    bpy.context.view_layer.update()
    return {"ok": True, "objects": [{"name": n, "size": _vlist(_obj(n).dimensions), "location": _vlist(_obj(n).location)} for n in done]}


def scene_apply_transform(p):
    objs = [_obj(n) for n in _names(p)]
    with _ctx(objs):
        bpy.ops.object.transform_apply(location=bool(p.get("apply_location")), rotation=True, scale=True)
    return {"ok": True, "applied": [o.name for o in objs]}


def _set_origin(o, target_world):
    """Move the origin of mesh `o` to `target_world` without moving the geometry."""
    if o.type != "MESH":
        raise UserError(f"{o.name}: origin only works on meshes")
    mw = o.matrix_world.copy()
    local = mw.inverted() @ target_world
    o.data.transform(Matrix.Translation(-local))
    o.matrix_world = mw @ Matrix.Translation(local)


def scene_origin(p):
    to = p.get("to", "bottom")
    moved = []
    for name in _names(p):
        o = _obj(name)
        lo, hi = _world_bounds([o])
        if lo is None:
            raise UserError(f"{name}: no geometry")
        if to == "bottom":
            target = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
        elif to == "center":
            target = (lo + hi) / 2
        else:
            target = _vec(to)
        _set_origin(o, target)
        moved.append({"name": o.name, "origin": _vlist(o.location)})
    return {"ok": True, "objects": moved}


def scene_duplicate(p):
    o = _obj(p["name"])
    c = o.copy()
    if o.data is not None:
        c.data = o.data.copy()
    c.name = p.get("new_name") or (o.name + "_copy")
    if p.get("offset") is not None:
        c.location = o.location + _vec(p["offset"])
    for coll in o.users_collection:
        coll.objects.link(c)
    return {"ok": True, "name": c.name}


def scene_join(p):
    objs = [_mesh(n) for n in p["names"]]
    if len(objs) < 2:
        raise UserError("join needs at least two meshes")
    with _ctx(objs, active=objs[0]):
        bpy.ops.object.join()
    if p.get("new_name"):
        objs[0].name = p["new_name"]
    return {"ok": True, "name": objs[0].name, "triangles": _tri_count(objs[0])}


def scene_rename(p):
    o = _obj(p["name"])
    o.name = p["new_name"]
    return {"ok": True, "name": o.name}


def scene_parent(p):
    parent = _obj(p["parent"]) if p.get("parent") else None
    for name in _names(p):
        o = _obj(name)
        mw = o.matrix_world.copy()
        o.parent = parent
        if parent is not None:
            o.matrix_parent_inverse = parent.matrix_world.inverted()
        o.matrix_world = mw
    return {"ok": True, "parent": parent.name if parent else None}


def scene_delete(p):
    deleted = []
    for name in _names(p):
        o = _obj(name)
        deleted.append(o.name)
        bpy.data.objects.remove(o, do_unlink=True)
    return {"ok": True, "deleted": deleted}


def scene_clear(p):
    if p.get("confirm") is not True:
        raise UserError("pass confirm: true")
    objs = [o for o in bpy.data.objects if not _is_scale_ref(o)]
    n = len(objs)
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.actions):
        for item in list(block):
            if item.users == 0:
                block.remove(item)
    return {"ok": True, "deleted": n}


def scene_undo(p):
    steps = max(1, min(50, int(p.get("steps", 1))))
    # Blender can crash in an undo when a collection was added since the newest step. The dummy's
    # has its own step; for anything else without one, the scene as it is goes on top, and off
    # again first.
    _undo_push("MCP before undo")
    done = -1
    for _ in range(steps + 1):
        try:
            bpy.ops.ed.undo()
            done += 1
        except Exception:
            break
    done = max(0, done)
    return {"ok": done > 0, "undone": done}


def scene_save(p):
    path = _workspace_path(p["path"], "blend")
    if not path.lower().endswith(".blend"):
        path += ".blend"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=path, copy=True)
    return {"ok": True, "path": path}


# -- blender_model ------------------------------------------------------------------
def _make_torus(bm, segments):
    major, minor = 0.375, 0.125
    ring = max(6, segments // 2)
    grid = []
    for i in range(segments):
        u = 2 * math.pi * i / segments
        row = []
        for j in range(ring):
            v = 2 * math.pi * j / ring
            r = major + minor * math.cos(v)
            row.append(bm.verts.new((r * math.cos(u), r * math.sin(u), minor * math.sin(v))))
        grid.append(row)
    for i in range(segments):
        for j in range(ring):
            a = grid[i][j]
            b = grid[(i + 1) % segments][j]
            c = grid[(i + 1) % segments][(j + 1) % ring]
            d = grid[i][(j + 1) % ring]
            bm.faces.new((a, b, c, d))


def model_primitive(p):
    kind = p["kind"]
    seg = max(3, int(p.get("segments", 16)))
    if seg > MAX_SEGMENTS:
        raise UserError(f"segments is {MAX_SEGMENTS} at most")
    size = _vec(p.get("size"), default=Vector((2, 2, 0)) if kind == "plane" else Vector((2, 2, 2)))
    bm = bmesh.new()
    if kind == "cube":
        bmesh.ops.create_cube(bm, size=1.0)
    elif kind == "sphere":
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(3, seg // 2), radius=0.5)
    elif kind == "ico_sphere":
        bmesh.ops.create_icosphere(bm, subdivisions=1 if seg <= 8 else 2 if seg <= 16 else 3, radius=0.5)
    elif kind == "cylinder":
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=0.5, radius2=0.5, depth=1.0)
    elif kind == "cone":
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=0.5, radius2=0.0, depth=1.0)
    elif kind == "plane":
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1.0)
    elif kind == "torus":
        _make_torus(bm, seg)
    elif kind == "monkey":
        bmesh.ops.create_monkey(bm)
    else:
        bm.free()
        raise UserError(f"unknown kind: {kind}")
    # Scale the geometry to exactly `size` so the object keeps scale 1.
    lo = Vector((min(v.co.x for v in bm.verts), min(v.co.y for v in bm.verts), min(v.co.z for v in bm.verts)))
    hi = Vector((max(v.co.x for v in bm.verts), max(v.co.y for v in bm.verts), max(v.co.z for v in bm.verts)))
    center = (lo + hi) / 2
    ext = hi - lo
    factor = Vector([(size[i] / ext[i]) if ext[i] > 1e-9 else 1.0 for i in range(3)])
    for v in bm.verts:
        d = v.co - center
        v.co = Vector((d.x * factor.x, d.y * factor.y, d.z * factor.z))
    bm.normal_update()
    obj = _new_mesh_object(p.get("name") or kind.capitalize(), bm)
    if p.get("location") is not None:
        obj.location = _vec(p["location"])
    if p.get("rotation") is not None:
        obj.rotation_euler = _rad(p["rotation"])
    return {"ok": True, "name": obj.name, "size": _vlist(obj.dimensions), "triangles": _tri_count(obj)}


def _set_rna(owner, key, value):
    """Set owner.key from JSON: objects/collections by name, ANGLE props in degrees."""
    prop = owner.bl_rna.properties.get(key)
    if prop is None:
        raise UserError(f"{owner.bl_rna.identifier} has no setting {key!r}")
    if prop.type == "POINTER":
        kind = prop.fixed_type.identifier
        if value in (None, ""):
            setattr(owner, key, None)
        elif kind == "Object":
            setattr(owner, key, _obj(value))
        elif kind == "Collection":
            coll = bpy.data.collections.get(value)
            if coll is None:
                raise UserError(f"collection not found: {value}")
            setattr(owner, key, coll)
        else:
            raise UserError(f"{key}: can't set a {kind} from JSON")
        return
    if prop.type == "FLOAT" and prop.subtype in ("ANGLE", "EULER"):
        if isinstance(value, (list, tuple)):
            value = [math.radians(float(v)) for v in value]
        else:
            value = math.radians(float(value))
    if prop.type == "ENUM" and isinstance(value, str) and not getattr(prop, "is_enum_flag", False):
        valid = [e.identifier for e in prop.enum_items]
        if value not in valid:
            match = next((e for e in valid if e.lower() == value.lower()), None)
            if match is None:
                raise UserError(f"{key}: {value!r} is not one of {', '.join(valid)}")
            value = match
    if prop.type == "ENUM" and getattr(prop, "is_enum_flag", False) and isinstance(value, (list, tuple)):
        value = set(value)
    setattr(owner, key, value)


def model_modifier(p):
    o = _obj(p["name"])
    mtype = str(p["type"]).upper()
    before = _tri_count(o)
    try:
        mod = o.modifiers.new(name="MCP_" + mtype.title(), type=mtype)
    except TypeError:
        valid = [e.identifier for e in bpy.types.Modifier.bl_rna.properties["type"].enum_items]
        raise UserError(f"unknown modifier type {mtype}; valid: {', '.join(valid)}")
    if mod is None:
        raise UserError(f"{o.name} ({o.type}) can't take a {mtype} modifier")
    errors = []
    for key, value in (p.get("settings") or {}).items():
        try:
            _set_rna(mod, key, value)
        except (UserError, TypeError, ValueError, AttributeError) as e:
            errors.append(f"{key}: {e}")
    if mtype == "BOOLEAN":
        try:
            mod.solver = "EXACT"
        except Exception:
            pass
    applied = False
    if p.get("apply", True) and not errors:
        _apply_modifier(o, mod.name)
        applied = True
    out = {"ok": not errors, "name": o.name, "modifier": mod.name if not applied else mtype, "applied": applied,
           "triangles_before": before, "triangles": _tri_count(o)}
    if errors:
        out["errors"] = errors
        out["note"] = "the modifier was added but not applied because of the errors"
    return out


def model_boolean(p):
    o = _mesh(p["name"])
    op = {"union": "UNION", "difference": "DIFFERENCE", "intersect": "INTERSECT"}[p["op"]]
    cutters = [_mesh(n) for n in p["cutters"]]
    for c in cutters:
        mod = o.modifiers.new(name="MCP_Boolean", type="BOOLEAN")
        mod.operation = op
        mod.solver = "EXACT"
        mod.object = c
        _apply_modifier(o, mod.name)
    for c in cutters:
        if p.get("keep_cutters"):
            with contextlib.suppress(Exception):
                c.hide_set(True)
        else:
            bpy.data.objects.remove(c, do_unlink=True)
    return {"ok": True, "name": o.name, "triangles": _tri_count(o)}


# Six faces of a unit voxel: (neighbor offset, corner offsets in CCW order seen from outside).
_VOXEL_FACES = [
    ((1, 0, 0), [(1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)]),
    ((-1, 0, 0), [(0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)]),
    ((0, 1, 0), [(0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)]),
    ((0, -1, 0), [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)]),
    ((0, 0, 1), [(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)]),
    ((0, 0, -1), [(0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)]),
]


def _voxel_cells(p, palette):
    cells, unknown = {}, set()

    def put(key, ch):
        if ch in " .":
            return
        if ch not in palette:
            unknown.add(ch)
            return
        cells[key] = ch

    if p.get("layers"):
        for layer_i, rows in enumerate(p["layers"]):
            rows = [rows] if isinstance(rows, str) else list(rows)
            for r, row in enumerate(rows):
                for c, ch in enumerate(str(row)):
                    # top row = back (+Y), bottom row = front (-Y)
                    put((c, len(rows) - 1 - r, layer_i), ch)
    else:
        rows = list(p.get("grid") or [])
        for r, row in enumerate(rows):
            for c, ch in enumerate(str(row)):
                put((c, 0, len(rows) - 1 - r), ch)
    return cells, unknown


def model_voxels(p):
    palette = {}
    for key, value in (p.get("palette") or {}).items():
        if len(str(key)) != 1:
            raise UserError(f"palette key {key!r} must be one character")
        palette[str(key)] = _hex_srgb(value.get("color") if isinstance(value, dict) else value)
    cells, unknown = _voxel_cells(p, palette)
    if not cells:
        raise UserError("no voxels (every cell is empty or missing from the palette)")
    if len(cells) > 200000:
        raise UserError(f"{len(cells)} voxels is too many (max 200000)")
    used = sorted(set(cells.values()))
    color_index = {ch: i for i, ch in enumerate(used)}
    name = p.get("name") or "VoxelModel"
    mat, uv_of = _palette_material(name + "_Palette", [palette[ch] for ch in used])
    s = float(p.get("voxel_size", 1) or 1)

    xs = [k[0] for k in cells]
    ys = [k[1] for k in cells]
    zs = [k[2] for k in cells]
    # Origin at the bottom center of the model.
    cx = (min(xs) + max(xs) + 1) / 2
    cy = (min(ys) + max(ys) + 1) / 2
    cz = min(zs)

    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    verts = {}

    def vert(ix, iy, iz):
        key = (ix, iy, iz)
        v = verts.get(key)
        if v is None:
            v = bm.verts.new(((ix - cx) * s, (iy - cy) * s, (iz - cz) * s))
            verts[key] = v
        return v

    for (x, y, z), ch in cells.items():
        u, v_ = uv_of(color_index[ch])
        for (dx, dy, dz), corners in _VOXEL_FACES:
            if (x + dx, y + dy, z + dz) in cells:
                continue
            f = bm.faces.new([vert(x + a, y + b, z + c) for a, b, c in corners])
            for loop in f.loops:
                loop[uv].uv = (u, v_)
    before = len(bm.faces)
    # Merge flat same-color areas (UV seams keep the colors apart). Face normals
    # must be current or nothing counts as flat.
    bm.normal_update()
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.0), use_dissolve_boundaries=False,
                             verts=list(bm.verts), edges=list(bm.edges), delimit={"UV"})
    obj = _new_mesh_object(name, bm)
    obj.data.materials.append(mat)
    if p.get("location") is not None:
        obj.location = _vec(p["location"])
    out = {"ok": True, "name": obj.name, "voxels": len(cells), "colors": len(used), "faces_before_merge": before,
           "triangles": _tri_count(obj), "size": _vlist(obj.dimensions), "origin": "bottom center"}
    if unknown:
        out["warning"] = "characters not in the palette were left empty: " + " ".join(sorted(unknown))
    return out


def _shade(o, mode, angle=30.0):
    me = o.data
    if mode == "flat":
        for poly in me.polygons:
            poly.use_smooth = False
        return
    for poly in me.polygons:
        poly.use_smooth = True
    if mode == "auto":
        if hasattr(me, "set_sharp_from_angle"):
            me.set_sharp_from_angle(angle=math.radians(angle))
        elif hasattr(me, "use_auto_smooth"):
            me.use_auto_smooth = True
            me.auto_smooth_angle = math.radians(angle)


def model_lowpoly(p):
    o = _mesh(p["name"])
    before = _tri_count(o)
    mod = o.modifiers.new(name="MCP_Decimate", type="DECIMATE")
    if p.get("planar_angle") is not None:
        mod.decimate_type = "DISSOLVE"
        mod.angle_limit = math.radians(float(p["planar_angle"]))
    else:
        ratio = float(p.get("ratio", 0.5))
        if not 0 < ratio <= 1:
            raise UserError("ratio must be between 0 and 1")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
    _apply_modifier(o, mod.name)
    if p.get("triangulate"):
        tri = o.modifiers.new(name="MCP_Triangulate", type="TRIANGULATE")
        _apply_modifier(o, tri.name)
    _shade(o, "flat")
    return {"ok": True, "name": o.name, "triangles_before": before, "triangles": _tri_count(o)}


def model_shade(p):
    o = _mesh(p["name"])
    _shade(o, p["mode"], float(p.get("angle", 30)))
    return {"ok": True, "name": o.name, "mode": p["mode"]}


def model_cleanup(p):
    o = _mesh(p["name"])
    bm = bmesh.new()
    bm.from_mesh(o.data)
    v0 = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=float(p.get("merge_distance", 0.0001)))
    merged = v0 - len(bm.verts)
    loose_edges = [e for e in bm.edges if not e.link_faces]
    loose_verts = [v for v in bm.verts if not v.link_edges]
    if loose_edges:
        bmesh.ops.delete(bm, geom=loose_edges, context="EDGES")
    loose_verts = [v for v in bm.verts if not v.link_faces]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    return {"ok": True, "name": o.name, "merged_vertices": merged, "removed_loose": len(loose_edges) + len(loose_verts),
            "triangles": _tri_count(o)}


# -- blender_material -------------------------------------------------------------
def _select_faces(o, sel):
    me = o.data
    polys = list(me.polygons)
    if sel in (None, "all"):
        return [poly.index for poly in polys]
    nmat = o.matrix_world.to_3x3().inverted().transposed()
    mw = o.matrix_world

    def wn(poly):
        return (nmat @ poly.normal).normalized()

    if sel == "top":
        return [poly.index for poly in polys if wn(poly).z > 0.7]
    if sel == "bottom":
        return [poly.index for poly in polys if wn(poly).z < -0.7]
    if sel == "sides":
        return [poly.index for poly in polys if abs(wn(poly).z) <= 0.7]
    if isinstance(sel, dict):
        if "normal" in sel:
            want = _vec(sel["normal"]).normalized()
            limit = math.cos(math.radians(float(sel.get("within", 30))))
            return [poly.index for poly in polys if wn(poly).dot(want) >= limit]
        if "above" in sel:
            return [poly.index for poly in polys if (mw @ poly.center).z >= float(sel["above"])]
        if "below" in sel:
            return [poly.index for poly in polys if (mw @ poly.center).z <= float(sel["below"])]
        if "material" in sel:
            idx = [i for i, s in enumerate(o.material_slots) if s.material and s.material.name == sel["material"]]
            return [poly.index for poly in polys if poly.material_index in idx]
    raise UserError(f"unknown faces selector {sel!r}")


def material_set(p):
    o = _mesh(p["name"])
    faces = _select_faces(o, p.get("faces", "all"))
    mname = p.get("material") or f"{o.name}_Mat"
    if mname in [name for name, _ in SCALE_REF_MATERIALS]:
        raise UserError(f"{mname} belongs to the scale reference: show or hide it with blender_view dummy")
    mat = bpy.data.materials.get(mname) or bpy.data.materials.new(mname)
    bsdf = _principled(mat)
    if p.get("color") is not None:
        c = _hex_srgb(p["color"])
        lin = (_srgb_to_linear(c[0]), _srgb_to_linear(c[1]), _srgb_to_linear(c[2]), 1.0)
        bsdf.inputs["Base Color"].default_value = lin
        mat.diffuse_color = lin
    if p.get("roughness") is not None:
        bsdf.inputs["Roughness"].default_value = float(p["roughness"])
    if p.get("metallic") is not None:
        bsdf.inputs["Metallic"].default_value = float(p["metallic"])
    if p.get("emission") is not None:
        e = _hex_srgb(p["emission"])
        sock = _input(bsdf, "Emission Color", "Emission")
        if sock is not None:
            sock.default_value = (_srgb_to_linear(e[0]), _srgb_to_linear(e[1]), _srgb_to_linear(e[2]), 1.0)
        strength = _input(bsdf, "Emission Strength")
        if strength is not None:
            strength.default_value = float(p.get("emission_strength", 1.0))
    if p.get("alpha") is not None:
        a = float(p["alpha"])
        sock = _input(bsdf, "Alpha")
        if sock is not None:
            sock.default_value = a
        for attr, value in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(mat, attr, value if a < 1 else ("DITHERED" if attr == "surface_render_method" else "OPAQUE"))
                break
            except Exception:
                continue
    me = o.data
    whole = len(faces) == len(me.polygons)
    if len(me.materials) == 0 and not whole:
        base = bpy.data.materials.get(f"{o.name}_Base") or bpy.data.materials.new(f"{o.name}_Base")
        _principled(base)
        me.materials.append(base)
    if whole and len(me.materials) <= 1:
        me.materials.clear()
    names = [m.name if m else None for m in me.materials]
    if mat.name in names:
        slot = names.index(mat.name)
    else:
        me.materials.append(mat)
        slot = len(me.materials) - 1
    for i in faces:
        me.polygons[i].material_index = slot
    me.update()
    return {"ok": True, "material": mat.name, "faces": len(faces), "slots": [m.name for m in me.materials if m]}


def material_palette(p):
    o = _mesh(p["name"])
    me = o.data
    mats = [s.material for s in o.material_slots]
    if not mats:
        raise UserError(f"{o.name} has no materials; color it with blender_material set first")
    textured = [m.name for m in mats if _material_images(m)]
    colors = [_material_srgb(m) for m in mats]
    pal, uv_of = _palette_material(f"{o.name}_Palette", colors)
    uv = _uv_layer(me)
    for poly in me.polygons:
        u, v = uv_of(min(poly.material_index, len(colors) - 1))
        for li in poly.loop_indices:
            uv.data[li].uv = (u, v)
    me.materials.clear()
    me.materials.append(pal)
    for poly in me.polygons:
        poly.material_index = 0
    me.update()
    out = {"ok": True, "material": pal.name, "colors": [_srgb_hex(c) for c in colors],
           "texture": f"{len(colors) * 4}x4"}
    if textured:
        out["warning"] = "these materials had textures and became flat colors: " + ", ".join(textured)
    return out


def _cube_project(o, scale=1.0):
    me = o.data
    uv = _uv_layer(me)
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                u, v = co.y, co.z
            elif ax == 1:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            uv.data[li].uv = (u * scale, v * scale)


def material_texture(p):
    o = _mesh(p["name"])
    path = p["image"]
    if not os.path.isfile(path):
        raise UserError(f"image not found: {path}")
    img = bpy.data.images.load(path, check_existing=True)
    mat = bpy.data.materials.get(f"{o.name}_Tex") or bpy.data.materials.new(f"{o.name}_Tex")
    bsdf = _principled(mat)
    nt = mat.node_tree
    tex = next((n for n in nt.nodes if n.type == "TEX_IMAGE"), None) or nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest" if p.get("pixelated") else "Linear"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    method = p.get("unwrap", "smart")
    unwrap_note = None
    if method == "smart":
        try:
            with _ctx([o]):
                bpy.ops.object.mode_set(mode="EDIT")
                bpy.ops.mesh.select_all(action="SELECT")
                bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
                bpy.ops.object.mode_set(mode="OBJECT")
        except Exception as e:
            with contextlib.suppress(Exception), _ctx([o]):
                bpy.ops.object.mode_set(mode="OBJECT")
            _cube_project(o, 1.0 / max(o.dimensions.length, 1e-6))
            unwrap_note = f"smart unwrap unavailable here ({e}); used a cube projection"
    elif method == "cube":
        _cube_project(o, 1.0 / max(o.dimensions.length, 1e-6))
    me = o.data
    me.materials.clear()
    me.materials.append(mat)
    for poly in me.polygons:
        poly.material_index = 0
    out = {"ok": True, "material": mat.name, "image": img.name, "size": list(img.size)}
    if max(img.size) > ROBLOX_TEXTURE_LIMIT:
        out["warning"] = TEXTURE_LIMIT_NOTE
    if unwrap_note:
        out["note"] = unwrap_note
    return out


def material_list(p):
    o = _mesh(p["name"])
    out = []
    for i, s in enumerate(o.material_slots):
        m = s.material
        entry = {"slot": i, "material": m.name if m else None}
        if m:
            entry["color"] = _srgb_hex(_material_srgb(m))
            imgs = _material_images(m)
            if imgs:
                entry["textures"] = [{"image": im.name, "size": list(im.size)} for im in imgs]
            entry["faces"] = sum(1 for poly in o.data.polygons if poly.material_index == i)
        out.append(entry)
    return {"name": o.name, "materials": out}


# -- blender_animation ----------------------------------------------------------------
R15_BONES = [
    # name, head, tail, parent  (for a 5.2-stud character; scaled to `height`)
    ("Root", (0, 0, 0), (0, 0, 0.5), None),
    ("HumanoidRootPart", (0, 0, 2.0), (0, 0, 2.6), "Root"),
    ("LowerTorso", (0, 0, 2.0), (0, 0, 2.6), "HumanoidRootPart"),
    ("UpperTorso", (0, 0, 2.6), (0, 0, 3.9), "LowerTorso"),
    ("Head", (0, 0, 3.9), (0, 0, 5.0), "UpperTorso"),
    ("LeftUpperArm", (1.5, 0, 3.9), (1.5, 0, 3.0), "UpperTorso"),
    ("LeftLowerArm", (1.5, 0, 3.0), (1.5, 0, 2.3), "LeftUpperArm"),
    ("LeftHand", (1.5, 0, 2.3), (1.5, 0, 1.95), "LeftLowerArm"),
    ("RightUpperArm", (-1.5, 0, 3.9), (-1.5, 0, 3.0), "UpperTorso"),
    ("RightLowerArm", (-1.5, 0, 3.0), (-1.5, 0, 2.3), "RightUpperArm"),
    ("RightHand", (-1.5, 0, 2.3), (-1.5, 0, 1.95), "RightLowerArm"),
    ("LeftUpperLeg", (0.5, 0, 2.0), (0.5, 0, 1.1), "LowerTorso"),
    ("LeftLowerLeg", (0.5, 0, 1.1), (0.5, 0, 0.25), "LeftUpperLeg"),
    ("LeftFoot", (0.5, 0, 0.25), (0.5, -0.4, 0.05), "LeftLowerLeg"),
    ("RightUpperLeg", (-0.5, 0, 2.0), (-0.5, 0, 1.1), "LowerTorso"),
    ("RightLowerLeg", (-0.5, 0, 1.1), (-0.5, 0, 0.25), "RightUpperLeg"),
    ("RightFoot", (-0.5, 0, 0.25), (-0.5, -0.4, 0.05), "RightLowerLeg"),
]


def _bone_tree(arm):
    lines = []

    def walk(b, depth):
        lines.append("  " * depth + b.name)
        for c in b.children:
            walk(c, depth + 1)

    for b in arm.data.bones:
        if b.parent is None:
            walk(b, 0)
    return "\n".join(lines)


def anim_armature(p):
    name = p["name"]
    if bpy.data.objects.get(name):
        raise UserError(f"an object named {name} already exists")
    if p.get("template") == "r15":
        k = float(p.get("height", 5)) / 5.2
        spec = [{"name": n, "head": [c * k for c in h], "tail": [c * k for c in t], "parent": par} for n, h, t, par in R15_BONES]
    else:
        spec = list(p.get("bones") or [])
        if not spec:
            raise UserError("give template: r15 or bones")
    data = bpy.data.armatures.new(name + "Data")
    arm = bpy.data.objects.new(name, data)
    _link(arm)
    view_layer = bpy.context.view_layer
    previous = view_layer.objects.active
    view_layer.objects.active = arm
    arm.select_set(True)
    with _ctx([arm]):
        bpy.ops.object.mode_set(mode="EDIT")
        try:
            made = {}
            for b in spec:
                eb = data.edit_bones.new(b["name"])
                eb.head = _vec(b["head"])
                eb.tail = _vec(b["tail"])
                made[b["name"]] = eb
            for b in spec:
                if b.get("parent"):
                    parent = made.get(b["parent"])
                    if parent is None:
                        raise UserError(f"bone {b['name']}: parent {b['parent']} not in the list")
                    made[b["name"]].parent = parent
                    made[b["name"]].use_connect = bool(b.get("connect", False))
        finally:
            bpy.ops.object.mode_set(mode="OBJECT")
    arm.select_set(False)
    if previous is not None and previous.name in view_layer.objects:
        view_layer.objects.active = previous
    arm.show_in_front = True
    return {"ok": True, "name": arm.name, "bones": len(data.bones), "tree": _bone_tree(arm)}


def anim_bind(p):
    arm = _obj(p["name"])
    if arm.type != "ARMATURE":
        raise UserError(f"{arm.name} is not an armature")
    meshes = [_mesh(n) for n in p["meshes"]]
    kind = "ARMATURE_AUTO" if p.get("mode", "auto") == "auto" else "ARMATURE_NAME"
    with _ctx(meshes + [arm], active=arm):
        bpy.ops.object.parent_set(type=kind)
    report = []
    bone_names = {b.name for b in arm.data.bones}
    for m in meshes:
        weighted = set()
        groups = {g.index: g.name for g in m.vertex_groups}
        for v in m.data.vertices:
            for g in v.groups:
                if g.weight > MIN_WEIGHT:
                    weighted.add(groups.get(g.group))
        unweighted = sorted(n for n in bone_names if n not in weighted)
        report.append({"mesh": m.name, "bones_without_weights": unweighted[:30] or None})
    return {"ok": True, "armature": arm.name, "meshes": report}


def _action_fcurves(action):
    fcurves = getattr(action, "fcurves", None)
    if fcurves is not None:
        try:
            return list(fcurves)
        except Exception:
            pass
    out = []
    for layer in getattr(action, "layers", []):
        for strip in layer.strips:
            for bag in getattr(strip, "channelbags", []):
                out.extend(bag.fcurves)
    return out


def anim_keyframe(p):
    frame = int(p["frame"])
    interp = p.get("interpolation", "BEZIER")
    prefs = bpy.context.preferences.edit
    old = prefs.keyframe_new_interpolation_type
    prefs.keyframe_new_interpolation_type = interp
    keyed = 0
    try:
        if p.get("bones"):
            arm = _obj(p.get("name"))
            if arm.type != "ARMATURE":
                raise UserError(f"{arm.name} is not an armature")
            for bname, spec in p["bones"].items():
                pb = arm.pose.bones.get(bname)
                if pb is None:
                    raise UserError(f"no bone {bname} in {arm.name}")
                if spec.get("rotation") is not None:
                    pb.rotation_mode = "XYZ"
                    pb.rotation_euler = _rad(spec["rotation"])
                    pb.keyframe_insert("rotation_euler", frame=frame)
                    keyed += 1
                if spec.get("location") is not None:
                    pb.location = _vec(spec["location"])
                    pb.keyframe_insert("location", frame=frame)
                    keyed += 1
        for oname, spec in (p.get("objects") or {}).items():
            o = _obj(oname)
            if spec.get("location") is not None:
                o.location = _vec(spec["location"])
                o.keyframe_insert("location", frame=frame)
                keyed += 1
            if spec.get("rotation") is not None:
                o.rotation_euler = _rad(spec["rotation"])
                o.keyframe_insert("rotation_euler", frame=frame)
                keyed += 1
            if spec.get("scale") is not None:
                o.scale = _vec(spec["scale"])
                o.keyframe_insert("scale", frame=frame)
                keyed += 1
    finally:
        prefs.keyframe_new_interpolation_type = old
    return {"ok": True, "frame": frame, "keyed": keyed}


def anim_timeline(p):
    scene = bpy.context.scene
    if p.get("fps") is not None:
        scene.render.fps = int(p["fps"])
    if p.get("frame_range") is not None:
        fr = p["frame_range"]
        scene.frame_start, scene.frame_end = int(fr[0]), int(fr[1])
    actions = [{"name": a.name, "frames": _vlist(a.frame_range, 1), "users": a.users} for a in bpy.data.actions]
    return {"ok": True, "fps": scene.render.fps, "frame_range": [scene.frame_start, scene.frame_end], "actions": actions}


def anim_info(p):
    o = _obj(p["name"])
    out = {"name": o.name, "type": o.type}
    if o.type == "ARMATURE":
        out["bones"] = len(o.data.bones)
        out["tree"] = _bone_tree(o)
        out["meshes"] = [m.name for m in bpy.data.objects if m.type == "MESH" and
                         (m.parent == o or any(md.type == "ARMATURE" and md.object == o for md in m.modifiers))]
    ad = o.animation_data
    if ad and ad.action:
        frames = set()
        for fc in _action_fcurves(ad.action):
            for kp in fc.keyframe_points:
                frames.add(round(kp.co.x, 2))
        out["action"] = ad.action.name
        out["keyframes"] = sorted(frames)
    return out


# -- blender_view -----------------------------------------------------------------
VIEW_EULERS = {
    "front": (90, 0, 0),
    "back": (90, 0, 180),
    "left": (90, 0, -90),
    "right": (90, 0, 90),
    "top": (0, 0, 0),
    "iso": (60, 0, 45),
}


MAX_VIEWS_RESOLUTION = 1024  # of each image when a render takes several views
MAX_IMAGE_CHARS = 7 * 1024 * 1024  # base64 in one reply: the bridge takes 8 MB
MAX_FRAME = 1048574  # Blender's own limit
MAX_SEGMENTS = 128  # 512 on a sphere takes Blender 20 s


def _targets(p):
    if p.get("names"):
        return [_obj(n) for n in p["names"]]
    return [o for o in bpy.context.scene.objects if o.type == "MESH" and o.visible_get()]


def _frame_box(p, objs):
    """World bounds of what a view shows: `objs`, and without `names` also what the model instances."""
    lo, hi = _world_bounds(objs)
    if p.get("names"):
        return lo, hi
    more_lo, more_hi = _model_bounds(instances_only=True)
    if more_lo is None:
        return lo, hi
    if lo is None:
        return Vector(more_lo), Vector(more_hi)
    return Vector(np.minimum(lo, more_lo)), Vector(np.maximum(hi, more_hi))


def _textured(objs, instances=True):
    def has(o):
        return o.type == "MESH" and any(_material_images(s.material) for s in o.material_slots)
    return any(map(has, objs)) or (instances and any(has(inst.object) for inst in _instances()))


def _find_view3d():
    wm = bpy.context.window_manager
    for win in wm.windows:
        for area in win.screen.areas:
            if area.type == "VIEW_3D":
                region = next((r for r in area.regions if r.type == "WINDOW"), None)
                if region:
                    return win, area, region
    return None, None, None


def _read_png(path):
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


@contextlib.contextmanager
def _picture(render):
    """Settings for writing PNGs and nothing else, put back after. The owner's compositor may have
    File Output nodes, and a stamp puts the path of the open .blend in the image's metadata."""
    off = ["use_compositing", "use_sequencer", *(n for n in render.bl_rna.properties.keys() if n.startswith("use_stamp"))]
    out = render.image_settings
    with _put_back((render, ["filepath", *off]), (out, ["media_type", "file_format", "color_mode", "color_depth"])):
        for name in off:
            setattr(render, name, False)
        if hasattr(out, "media_type"):  # Blender 5: PNG isn't offered while it is VIDEO
            out.media_type = "IMAGE"
        out.file_format = "PNG"
        out.color_depth = "8"
        yield


def _write_to(render, path):
    """Where the next picture goes; an old one there must not pass for it."""
    if os.path.exists(path):
        os.remove(path)
    render.filepath = path


def _shot(p, objs, view):
    """The box a picture frames, and whether the scale dummy is left out of it: it stands between
    the model and the `left` camera, and isn't one of the `names`."""
    out = view == "left" or bool(p.get("names"))
    lo, hi = _frame_box(p, [o for o in objs if not _is_scale_ref(o)] if out else objs)
    if lo is None and out and not p.get("names"):  # there is nothing but the dummy
        return *_frame_box(p, objs), False
    return lo, hi, out


def _draw_viewport(win, area, region):
    with bpy.context.temp_override(window=win, area=area, region=region):
        bpy.ops.render.opengl(write_still=True, view_context=True)


def view_screenshot(p):
    win, area, region = _find_view3d()
    if area is None or BACKGROUND:
        raise UserError("no 3D viewport window (Blender is running without a UI); use blender_view render")
    r3d = area.spaces.active.region_3d
    objs = _targets(p)
    _place_scale_ref()
    view = p.get("view", "iso")
    if view in VIEW_EULERS:
        r3d.view_rotation = Euler([math.radians(a) for a in VIEW_EULERS[view]], "XYZ").to_quaternion()
    lo, hi, no_dummy = _shot(p, objs, view)
    if lo is not None:
        r3d.view_location = (lo + hi) / 2
        r3d.view_distance = max((hi - lo).length, 1.0) * 1.4
    path = os.path.join(bpy.app.tempdir, "mcp_shot.png")
    render, ref = bpy.context.scene.render, _scale_ref()
    dummy = ref.users_collection[:1] if ref and no_dummy else ()
    with _put_back(*((coll, ["hide_viewport"]) for coll in dummy)), _picture(render):
        for coll in dummy:
            coll.hide_viewport = True
        bpy.context.view_layer.update()
        _write_to(render, path)
        _draw_viewport(win, area, region)
        data = _read_png(path)
    return {"ok": True, "view": view, "image_base64": data, "mime": "image/png"}


@contextlib.contextmanager
def _put_back(*kept):
    """Sets each (owner, names of its properties) back as it was, in this order."""
    kept = [(owner, name, getattr(owner, name)) for owner, names in kept for name in names if hasattr(owner, name)]
    try:
        yield
    finally:
        for owner, name, value in kept:
            with contextlib.suppress(Exception):
                setattr(owner, name, value)


def _animated_values():
    """(owner, name, value) of every animated property as it is now, also when that isn't keyed."""
    out = []
    for data in bpy.data.user_map():
        for block in (data, getattr(data, "node_tree", None)):
            anim = getattr(block, "animation_data", None)
            if anim is None:
                continue
            actions = {anim.action, *(strip.action for track in anim.nla_tracks for strip in track.strips)} - {None}
            for path in {fc.data_path for action in actions for fc in _action_fcurves(action)}:
                with contextlib.suppress(Exception):  # a path this block doesn't have
                    if path.endswith('"]'):  # a custom property
                        owner, name = path[:path.rindex('["')], path[path.rindex('["'):]
                    else:
                        owner, _, name = path.rpartition(".")
                    owner = block.path_resolve(owner) if owner else block
                    out.append((owner, name, _plain(owner.path_resolve(name))))
    return out


def _plain(value):
    return value if isinstance(value, (bool, int, float, str)) else tuple(value)


@contextlib.contextmanager
def _at_frame(scene, frame):
    """The scene posed at `frame`; then the frame, the dummy and what wasn't keyed yet go back.

    Without a frame, as it is now: a render applies the keys again, so they are muted for it and a pose
    that has no key yet is drawn and kept."""
    current, subframe = scene.frame_current, scene.frame_subframe
    ref = _scale_ref() if frame is not None else None
    stood = ref and ref.matrix_world.copy()
    values = _animated_values()
    muted = [] if frame is not None else [fc for action in bpy.data.actions for fc in _action_fcurves(action) if not fc.mute]
    try:
        if frame is not None:
            scene.frame_set(frame)
        for fc in muted:
            with contextlib.suppress(Exception):  # a linked action
                fc.mute = True
        yield
    finally:
        for fc in muted:
            with contextlib.suppress(Exception):
                fc.mute = False
        if frame is not None:
            scene.frame_set(current, subframe=subframe)
        elif muted:
            bpy.context.view_layer.update()  # applies the keys, before the values below go back
        for owner, name, value in values:
            with contextlib.suppress(Exception):
                if _plain(owner.path_resolve(name)) == value:
                    continue
                if name.startswith("["):
                    owner[name[2:-2]] = value
                else:
                    setattr(owner, name, value)
        if ref:
            ref.matrix_world = stood
        bpy.context.view_layer.update()


def _reply_images(paths):
    """The base64 of the PNGs, or of JPEGs of them when the bridge wouldn't take the PNGs. And the MIME type."""
    data = [_read_png(path) for path in paths]
    if sum(map(len, data)) <= MAX_IMAGE_CHARS:
        return data, "image/png"
    data = []
    for path in paths:
        img = bpy.data.images.load(path)
        try:
            img.pixels[0]  # reads the file, which sets file_format
            img.file_format = "JPEG"
            img.save(filepath=path + ".jpg", quality=80)
        finally:
            bpy.data.images.remove(img)
        data.append(_read_png(path + ".jpg"))
    if sum(map(len, data)) > MAX_IMAGE_CHARS:
        raise UserError("the images are too large to send: use a lower resolution or fewer views")
    return data, "image/jpeg"


def _resolution(p, default):
    res = p.get("resolution", default)
    if type(res) not in (int, float) or not math.isfinite(res):
        raise UserError("resolution must be a number of pixels")
    return max(64, int(res))


def view_render(p):
    views, frame = p.get("views"), p.get("frame")
    if views is None:
        shots = [p.get("view", "iso")]
        res = min(2048, _resolution(p, 768))
    else:
        if not isinstance(views, list) or not 1 <= len(views) <= 4 or any(v not in VIEW_EULERS for v in views):
            raise UserError(f"views must be a list of 1 to 4 of {', '.join(VIEW_EULERS)}")
        if p.get("view") is not None:
            raise UserError("give view or views, not both")
        shots = views
        res = _resolution(p, 512)
        if res > MAX_VIEWS_RESOLUTION:
            raise UserError(f"with views, resolution is {MAX_VIEWS_RESOLUTION} at most; render one `view` for a larger image")
    if frame is not None and (type(frame) is not int or abs(frame) > MAX_FRAME):
        raise UserError(f"frame must be a whole number, {-MAX_FRAME} to {MAX_FRAME}")
    scene = bpy.context.scene
    render, shading = scene.render, scene.display.shading
    paths = [os.path.join(bpy.app.tempdir, f"mcp_render_{i}.png") for i in range(len(shots))]
    ref = _scale_ref()
    dummy = [coll for coll in ref.users_collection[:1] if not coll.hide_render] if ref else []
    cam_data = bpy.data.cameras.new("MCP_RenderCam")
    cam = bpy.data.objects.new("MCP_RenderCam", cam_data)
    try:
        with _put_back(
            *((marker, ["camera"]) for marker in scene.timeline_markers),  # sets scene.camera too: first
            (scene, ["camera"]),
            (render, ["engine", "resolution_x", "resolution_y", "resolution_percentage"]),
            (shading, ["light", "color_type"]),
            *((coll, ["hide_render"]) for coll in dummy),
        ), _picture(render), _at_frame(scene, frame):
            objs = _targets(p)
            _place_scale_ref()
            boxes = [_shot(p, objs, view) for view in shots]
            if boxes[0][0] is None:
                raise UserError("nothing to render")
            _link(cam)
            scene.camera = cam
            for marker in scene.timeline_markers:  # a camera bound to one goes before scene.camera
                marker.camera = None
            render.resolution_x = render.resolution_y = res
            render.resolution_percentage = 100
            render.engine = "BLENDER_WORKBENCH"
            shading.color_type = "TEXTURE" if _textured(objs, instances=not p.get("names")) else "MATERIAL"
            shading.light = "STUDIO"
            # Headless Blender has no GPU context for Workbench: render on the CPU.
            engine = "cycles" if bpy.app.background else "workbench"
            with _cycles(scene) if engine == "cycles" else contextlib.nullcontext():
                for view, (lo, hi, no_dummy), path in zip(shots, boxes, paths):
                    center = (lo + hi) / 2
                    radius = max((hi - lo).length / 2, 0.1)
                    if p.get("ortho"):
                        cam_data.type = "ORTHO"
                        cam_data.ortho_scale = radius * 2.2
                        dist = radius * 4
                    else:
                        cam_data.lens = 50
                        dist = radius / math.sin(cam_data.angle / 2) * 1.1
                    cam_data.clip_end = max(1000.0, dist * 4)
                    for coll in dummy:
                        coll.hide_render = no_dummy
                    rot = Euler([math.radians(a) for a in VIEW_EULERS.get(view, VIEW_EULERS["iso"])], "XYZ")
                    cam.location = center - rot.to_matrix() @ Vector((0, 0, -1)) * dist
                    cam.rotation_euler = rot
                    _write_to(render, path)
                    bpy.ops.render.render(write_still=True)
            images, mime = _reply_images(paths)
    finally:
        bpy.data.objects.remove(cam, do_unlink=True)
        bpy.data.cameras.remove(cam_data)
    out = {"ok": True, "ortho": bool(p.get("ortho")), "resolution": res, "engine": engine}
    if frame is not None:
        out["frame"] = frame
    if views is None:
        return {**out, "view": shots[0], "image_base64": images[0], "mime": mime}
    return {**out, "views": shots,
            "images": [{"view": view, "image_base64": data, "mime": mime} for view, data in zip(shots, images)]}


@contextlib.contextmanager
def _cycles(scene):
    """Low-sample CPU renders with a temporary sun and a gray world."""
    sun_data = bpy.data.lights.new("MCP_Sun", type="SUN")
    sun_data.energy = 3.0
    sun = bpy.data.objects.new("MCP_Sun", sun_data)
    sun.rotation_euler = _rad((45, 0, 30))
    _link(sun)
    world = bpy.data.worlds.new("MCP_World")
    world.color = (0.18, 0.18, 0.2)
    try:
        with _put_back((scene, ["world"]), (scene.render, ["engine"]), (scene.cycles, ["device", "samples", "use_denoising"])):
            scene.world = world
            scene.render.engine = "CYCLES"
            scene.cycles.device = "CPU"
            scene.cycles.samples = 16
            with contextlib.suppress(Exception):
                scene.cycles.use_denoising = False
            yield
    finally:
        bpy.data.objects.remove(sun, do_unlink=True)
        bpy.data.lights.remove(sun_data)
        bpy.data.worlds.remove(world)


REFERENCE_EULERS = {"front": (90, 0, 0), "back": (90, 0, 180), "left": (90, 0, -90), "right": (90, 0, 90), "top": (0, 0, 0)}


def view_reference(p):
    path = p["image"]
    if not os.path.isfile(path):
        raise UserError(f"image not found: {path}")
    img = bpy.data.images.load(path, check_existing=True)
    view = p.get("view", "front")
    if view not in REFERENCE_EULERS:
        raise UserError("reference view must be front, back, left, right, or top")
    name = p.get("name") or f"Ref_{view}"
    if bpy.data.objects.get(name) is not None:
        bpy.data.objects.remove(_obj(name), do_unlink=True)
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "IMAGE"
    empty.data = img
    w, h = img.size[0] or 1, img.size[1] or 1
    height = float(p.get("height", 5))
    empty.empty_display_size = height * max(1.0, w / h)
    empty.empty_image_offset = (-0.5, 0.0) if view != "top" else (-0.5, -0.5)
    empty.empty_image_depth = "BACK"
    empty.use_empty_image_alpha = True
    empty.color[3] = max(0.05, min(1.0, float(p.get("opacity", 0.5))))
    empty.rotation_euler = _rad(REFERENCE_EULERS[view])
    empty.location = _vec(p.get("location"), default=Vector((0, 0, 0)))
    empty.hide_select = True
    empty.hide_render = True
    _link(empty)
    return {"ok": True, "name": empty.name, "view": view, "image": img.name, "image_size": [w, h],
            "note": "drawn behind the geometry; excluded from renders and exports"}


# The scale dummy: a blocky R15 figure, 5 studs tall, facing -Y, its origin between its feet.
SCALE_REF_LOCATION = (-4, 0, 0)  # with no model to stand beside; SCALE_REF_BOXES are built there
SCALE_REF_OFFSET = 3  # from the model's left edge to the dummy's middle: half its width + 1 stud
SCALE_REF_MATERIALS = [("ScaleRef_Grey", "#A3A2A5"), ("ScaleRef_Face", "#1B2A35")]
SCALE_REF_BOXES = [
    # size, center in the world, material
    ((1, 1, 2), (-4.5, 0, 1), 0), ((1, 1, 2), (-3.5, 0, 1), 0),  # legs
    ((2, 1, 2), (-4, 0, 3), 0),  # torso
    ((1, 1, 2), (-5.5, 0, 3), 0), ((1, 1, 2), (-2.5, 0, 3), 0),  # arms
    ((1.2, 1.2, 1), (-4, 0, 4.5), 0),  # head
    ((0.6, 0.05, 0.3), (-4, -0.625, 4.6), 1),  # face plate
]


def _scale_ref():
    return next((o for o in bpy.context.scene.objects if _is_scale_ref(o)), None)


def _rendered_objects():
    """The scene's objects a render draws, instances left out, without the scale dummy."""
    def walk(layer):
        if layer.collection.hide_render:
            return
        if not layer.exclude:  # its own objects only: a child has its own switch
            yield from layer.collection.objects
        for child in layer.children:
            yield from walk(child)
    objs = dict.fromkeys(walk(bpy.context.view_layer.layer_collection))
    return [o for o in objs if not o.hide_render and not _is_scale_ref(o)]


def _instanced(collection, drawn=True):
    """(object, whether a render draws it) for all that an instance of the collection holds."""
    drawn = drawn and not collection.hide_render
    for o in collection.objects:
        shown = drawn and not o.hide_render
        yield o, shown
        if o.instance_type == "COLLECTION" and o.instance_collection:
            yield from _instanced(o.instance_collection, shown)
    for child in collection.children:
        yield from _instanced(child, drawn)


def _points(mesh):
    co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def _instances():
    """Each mesh the model instances, as a depsgraph instance: read it before the next one."""
    hidden = {}  # what draws instances -> the objects in its collection that a render leaves out
    for o in _rendered_objects():
        held = {}
        if o.instance_type == "COLLECTION" and o.instance_collection:
            for source, shown in _instanced(o.instance_collection):
                held[source] = held.get(source, False) or shown
        hidden[o] = {source for source, shown in held.items() if not shown}
    for inst in bpy.context.evaluated_depsgraph_get().object_instances:
        if not inst.is_instance or inst.object.type != "MESH":
            continue
        source, instancer = inst.object.original, inst.parent.original
        # Geometry nodes draw an object they instance also when it is left out of renders itself.
        if instancer not in hidden or source in hidden[instancer] or _is_scale_ref(source):
            continue
        yield inst


def _model_bounds(instances_only=False):
    """World bounds of every rendered mesh as it looks now: modifiers, pose, current frame, instances."""
    placed = {}  # mesh -> its points and the matrix of each place it stands: many instances share one
    if not instances_only:
        depsgraph = bpy.context.evaluated_depsgraph_get()
        for o in _rendered_objects():
            if o.type == "MESH":
                ev = o.evaluated_get(depsgraph)
                try:
                    placed[o] = _points(ev.to_mesh()), [np.array(ev.matrix_world)]
                finally:
                    ev.to_mesh_clear()
    for inst in _instances():
        mesh = inst.object.data
        key = mesh.as_pointer()
        if key not in placed:
            placed[key] = _points(mesh), []
        placed[key][1].append(np.array(inst.matrix_world))

    lowest = np.full((2, 3), np.inf)  # of x, y, z and of -x, -y, -z
    for co, matrices in placed.values():
        co = co[np.isfinite(co).all(axis=1)].astype(np.float64)
        world = np.array(matrices)
        world = world[np.isfinite(world).all(axis=(1, 2))]
        if not len(co) or not len(world):
            continue
        middle, half = (co.max(axis=0) + co.min(axis=0)) / 2, (co.max(axis=0) - co.min(axis=0)) / 2
        step = max(1, 4_000_000 // len(co))
        for side, axis in np.ndindex(2, 3):
            row = world[:, axis] * (1, -1)[side]
            # No point is below its instance's box, so the instances with the lowest boxes decide.
            box = row[:, :3] @ middle + row[:, 3] - np.abs(row[:, :3]) @ half
            order = np.argsort(box)
            for i in range(0, len(order), step):
                part = order[i:i + step]
                if box[part[0]] >= lowest[side, axis]:
                    break
                found = ((row[part, :3] @ co.T).min(axis=1) + row[part, 3]).min()
                lowest[side, axis] = min(lowest[side, axis], found)
    return (lowest[0], -lowest[1]) if np.isfinite(lowest).all() else (None, None)


def _place_scale_ref():
    """Stand the dummy, while shown, beside the left edge of what a render draws."""
    ref = _scale_ref()
    if ref is None or ref.users_collection[0].hide_render:
        return
    lo, hi = _model_bounds()
    where = SCALE_REF_LOCATION if lo is None else (
        float(lo[0]) - SCALE_REF_OFFSET, float(lo[1] + hi[1]) / 2, min(0.0, float(lo[2])))
    ref.matrix_world = Matrix.Translation(where)
    bpy.context.view_layer.update()


def _make_scale_ref():
    bm = bmesh.new()
    for size, center, material in SCALE_REF_BOXES:
        matrix = Matrix.Translation(Vector(center) - Vector(SCALE_REF_LOCATION)) @ Matrix.Diagonal((*size, 1))
        verts = bmesh.ops.create_cube(bm, size=1.0, matrix=matrix)["verts"]
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = material
    mesh = bpy.data.meshes.new("Scale reference")
    bm.to_mesh(mesh)
    bm.free()
    for name, color in SCALE_REF_MATERIALS:
        mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        rgba = (*(_srgb_to_linear(c) for c in _hex_srgb(color)[:3]), 1.0)
        _principled(mat).inputs["Base Color"].default_value = rgba
        mat.diffuse_color = rgba
        mesh.materials.append(mat)
    o = bpy.data.objects.new("Scale reference", mesh)
    o.location = SCALE_REF_LOCATION
    o["gaxia_scale_ref"] = True
    coll = bpy.data.collections.new("Scale reference")
    bpy.context.scene.collection.children.link(coll)
    coll.objects.link(o)
    return o


def view_dummy(p):
    show = p["show"]
    if not isinstance(show, bool):
        raise UserError("show must be true or false")
    ref = _scale_ref()
    made = ref is None and show
    if made:
        ref = _make_scale_ref()
    if ref is not None:
        coll = ref.users_collection[0]
        coll.hide_render = coll.hide_viewport = not show
        bpy.context.view_layer.update()
        _place_scale_ref()
    if made:  # a new collection without a step crashes Blender at a later Ctrl+Z
        _undo_push("MCP scale dummy")
    return {"ok": True, "shown": show, "height": 5, "location": None if ref is None else _vlist(ref.matrix_world.translation)}


# -- blender_export ------------------------------------------------------------------
def _used_images(mat):
    """The images that feed the material's active output, also through node groups."""
    out = mat.node_tree and mat.node_tree.get_output_node("ALL")
    if not out:
        return []
    images, seen, todo = {}, set(), [(socket, ()) for socket in out.inputs]  # an input, and the group nodes it is in
    while todo:
        socket, groups = todo.pop()
        if (socket.as_pointer(), groups) in seen:
            continue
        seen.add((socket.as_pointer(), groups))
        for link in socket.links:
            node, name = link.from_node, link.from_socket.identifier
            if link.is_muted:
                continue
            if node.type == "GROUP" and node.node_tree and not node.mute:
                inside = [n for n in node.node_tree.nodes if n.type == "GROUP_OUTPUT" and n.is_active_output]
                todo += [(i, (*groups, node)) for n in inside for i in n.inputs if i.identifier == name]
            elif node.type == "GROUP_INPUT":
                if groups:
                    todo += [(i, groups[:-1]) for i in groups[-1].inputs if i.identifier == name]
            else:
                if node.type == "TEX_IMAGE" and node.image and not node.mute:
                    images[node.image] = True
                todo += [(i, groups) for i in node.inputs]
    return list(images)


def _split_vertices(me, uv):
    """Vertices in the file: one for each vertex, UV and normal that occur together."""
    corners = len(me.loops)
    vertex, normal = np.empty(corners, np.int32), np.empty(corners * 3, np.float32)
    me.loops.foreach_get("vertex_index", vertex)
    me.corner_normals.foreach_get("vector", normal)
    columns = list((normal.reshape(-1, 3) * 1e4).T)
    if uv is not None:
        columns += list((uv.astype(np.float64) * 1e6).T)
    key = vertex.astype(np.uint64)  # a hash of the row: far faster than comparing rows
    for column in columns:
        key = key * np.uint64(0x9E3779B97F4A7C15) + np.rint(np.nan_to_num(column)).astype(np.int64).astype(np.uint64)
    return len(np.unique(key))


def _mesh_facts(o, bones):
    """Counts from the evaluated mesh (modifiers applied), as the exporters write it. `bones`: names, or None."""
    if bones is not None:
        o.update_tag(refresh={"DATA"})  # Blender 5.0 doesn't notice a vertex group that Python removed
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    try:
        me.calc_loop_triangles()
        facts = {"triangles": len(me.loop_triangles), "vertices": 0, "uvs_outside": 0, "over": 0, "unweighted": 0, "bones": 0}
        slot = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get("material_index", slot)
        mats = [ev.material_slots[i].material for i in np.unique(slot) if i < len(ev.material_slots)]
        textured = facts["images"] = list(dict.fromkeys(img for mat in mats if mat for img in _used_images(mat.original)))
        many = len(me.loops) > EDITABLE_MESH_VERTEX_LIMIT  # there are no more vertices than corners
        layer = next((la for la in me.uv_layers if la.active_render), None) if textured or many else None
        uv = None
        if layer is not None:
            uv = np.empty(len(me.loops) * 2, np.float32)
            layer.uv.foreach_get("vector", uv)
            uv = uv.reshape(-1, 2)
            if textured:
                facts["uvs_outside"] = int((~((uv >= -1e-4) & (uv <= 1 + 1e-4)).all(axis=1)).sum())
        if many:
            facts["vertices"] = _split_vertices(me, uv)
        if bones is not None:
            groups = {g.index for g in ev.vertex_groups if g.name in bones}
            used = set()
            for v in me.vertices:
                on = [g.group for g in v.groups if g.weight > MIN_WEIGHT and g.group in groups]
                used.update(on)
                if not on:
                    facts["unweighted"] += 1
                elif len(on) > ROBLOX_INFLUENCE_LIMIT:
                    facts["over"] += 1
            facts["bones"] = len(used)
        return facts
    finally:
        ev.to_mesh_clear()


def _bad_scale(matrix):
    size = [abs(c) for c in matrix.to_scale()]
    if matrix.is_negative:
        return "a mirrored"
    return "an uneven" if min(size) <= 0 or max(size) - min(size) > 1e-3 * max(size) else None


def _readiness(o):
    issues, notes = [], []
    mats = [s.material for s in o.material_slots if s.material]
    arm = o.find_armature()
    facts = _mesh_facts(o, {b.name for b in arm.data.bones} if arm else None)
    tris = facts["triangles"]
    dims = o.dimensions
    if tris > ROBLOX_TRIANGLE_LIMIT:
        issues.append(f"{tris} triangles: over Roblox's {ROBLOX_TRIANGLE_LIMIT} limit (blender_model lowpoly, or split it)")
    elif tris > 5000:
        notes.append(f"{tris} triangles is heavy for a prop; most props fit in 500-3000")
    if any(abs(a) > 1e-5 for a in o.rotation_euler) or any(abs(s - 1) > 1e-5 for s in o.scale):
        issues.append("rotation/scale not applied (blender_scene apply_transform); the no-Open-Cloud import ignores them")
    if max(dims) > 2048:
        issues.append(f"{_r(max(dims))} studs is larger than Roblox's 2048-stud part limit")
    if min(dims) < 0.01:
        notes.append("flat in one axis; fine for a plane, otherwise check the scale")
    if len(mats) > 1:
        notes.append(f"{len(mats)} materials: each becomes its own MeshPart in Roblox; blender_material palette merges flat colors into one")
    imgs = [img for m in mats for img in _material_images(m)]
    for img in imgs:
        if max(img.size) > ROBLOX_TEXTURE_LIMIT:
            notes.append(f"texture {img.name} is {img.size[0]}x{img.size[1]}; {TEXTURE_LIMIT_NOTE}")
    if imgs and not o.data.uv_layers:
        issues.append("has a texture but no UV map")
    for img in facts["images"]:
        w, h = img.size
        if not w or not h:
            issues.append(f"texture {img.name} has no pixels: its file is missing; load it again (blender_material texture)")
        elif w != h or w & (w - 1):
            notes.append(f"texture {img.name} is {w}x{h}, not a square power of two; Roblox may resize it (a flat-color palette looks the same)")
    if facts["uvs_outside"]:
        notes.append(f"{facts['uvs_outside']} UVs are outside 0-1: Roblox's docs ask for UVs within 0-1, though a texture that repeats works; otherwise fit them in")
    if facts["vertices"] > EDITABLE_MESH_VERTEX_LIMIT:
        notes.append(f"{facts['vertices']} vertices once seams and hard edges are split: over the 60,000 an EditableMesh holds, which the import without Open Cloud builds")
    if facts["over"]:
        issues.append(
            f"{facts['over']} vertices have more than {ROBLOX_INFLUENCE_LIMIT} bones, which Studio doesn't support. "
            f"A glb export with animation: true keeps the {ROBLOX_INFLUENCE_LIMIT} strongest itself; fbx keeps them all. To fix the mesh: "
            "apply modifiers that blend weights, make it the active, selected object and run in blender_python "
            f"bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit={ROBLOX_INFLUENCE_LIMIT}); "
            "a cloud session can't, that needs a session on the PC")
    if facts["unweighted"]:
        notes.append(f"{facts['unweighted']} vertices have no bone weight, so no bone moves them")
    if facts["bones"] > HEAVY_BONES:
        notes.append(f"{facts['bones']} bones move this mesh, which is heavy; aim for {HEAVY_BONES} or fewer")
    if arm:
        kind = _bad_scale(arm.matrix_world)
        if kind and arm.parent and not _bad_scale(arm.matrix_basis):
            issues.append(f"armature {arm.name} has {kind} scale {_vlist(arm.matrix_world.to_scale())} from its parent {arm.parent.name}, which bends the skin wrongly: give {arm.parent.name} an even scale, or clear the parent and run blender_scene apply_transform on {arm.name}")
        elif kind:
            issues.append(f"armature {arm.name} has {kind} scale {_vlist(arm.scale)}, which bends the skin wrongly: blender_scene apply_transform on it")
    lo, hi = _world_bounds([o])
    origin = "other"
    if lo is not None:
        bottom = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
        center = (lo + hi) / 2
        loc = o.matrix_world.translation
        if (loc - bottom).length < 0.01 * max(1.0, max(dims)):
            origin = "bottom center"
        elif (loc - center).length < 0.01 * max(1.0, max(dims)):
            origin = "center"
    if o.parent and o.parent.type == "ARMATURE":
        if arm:
            notes.append("skinned to an armature: export fbx with animation and import it with Studio's 3D Importer")
        elif o.parent_type == "BONE":
            notes.append(f"not skinned: it follows bone {o.parent_bone} of {o.parent.name} as one rigid piece")
        else:
            notes.append(f"parented to armature {o.parent.name} but not skinned, so no bone moves it (blender_animation bind)")
    ngons = sum(1 for poly in o.data.polygons if len(poly.vertices) > 4)
    return {
        "name": o.name, "triangles": tris, "size": _vlist(dims), "origin": origin, "materials": len(mats),
        "ngons": ngons or None, "issues": issues or None, "notes": notes or None, "ready": not issues,
    }


def export_check(p):
    objs = [_mesh(n) for n in p["names"]] if p.get("names") else [
        o for o in bpy.context.scene.objects if o.type == "MESH" and not _is_scale_ref(o)]
    if not objs:
        raise UserError("no meshes to check")
    report = [_readiness(o) for o in objs]
    counted = report
    if not p.get("names"):
        shown = {*_rendered_objects(), *(inst.object.original for inst in _instances())}
        hidden = [not o.visible_get() and o not in shown for o in objs]
        if not all(hidden):  # with nothing to see, the hidden ones are all there is to judge
            counted = [r for r, out in zip(report, hidden) if not out]
            for r, out in zip(report, hidden):
                if out:
                    r["hidden"] = True
    return {"ready": all(r["ready"] for r in counted), "objects": report}


def export_export(p):
    objs = [_obj(n) for n in p["names"]]
    fmt = p.get("format", "glb")
    path = _workspace_path(p["path"], "exports")
    ext = {"glb": ".glb", "fbx": ".fbx", "obj": ".obj"}[fmt]
    if not path.lower().endswith(ext):
        path += ext
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    limit = int(p.get("max_triangles", ROBLOX_TRIANGLE_LIMIT))
    tris = {o.name: _tri_count(o) for o in objs if o.type == "MESH"}
    over = {n: t for n, t in tris.items() if t > limit}
    if over:
        return {"ok": False, "reason": "triangle_budget_exceeded", "over": over, "limit": limit}
    sel = list(objs)
    if fmt == "fbx" or p.get("animation"):
        for o in objs:  # include the armature of skinned meshes
            if o.parent and o.parent.type == "ARMATURE" and o.parent not in sel:
                sel.append(o.parent)
    with _ctx(sel):
        for o in bpy.context.scene.objects:
            o.select_set(o in sel)
        if fmt == "glb":
            bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                                      export_yup=True, export_animations=bool(p.get("animation")))
        elif fmt == "fbx":
            bpy.ops.export_scene.fbx(filepath=path, use_selection=True, global_scale=float(p.get("fbx_scale", 0.01)),
                                     use_mesh_modifiers=True, add_leaf_bones=False, bake_anim=bool(p.get("animation")),
                                     axis_forward="-Z", axis_up="Y")
        else:
            bpy.ops.wm.obj_export(filepath=path, export_selected_objects=True, apply_modifiers=True)
    return {"ok": True, "path": path, "format": fmt, "triangles": tris, "total_triangles": sum(tris.values())}


# -- blender_python ---------------------------------------------------------------
ALLOWED_MODULES = {
    "bpy", "bmesh", "mathutils", "math", "random", "bpy_extras", "itertools", "functools", "collections",
    "json", "re", "statistics", "colorsys", "string", "copy", "operator", "typing", "dataclasses", "time",
    "gpu_extras", "idprop",
}
# Refused anywhere in the code.
BANNED_NAMES = {"eval", "exec", "compile", "__import__", "open", "breakpoint", "globals", "locals", "vars", "memoryview"}
# Also missing from the builtins the code runs with (usable as variable names).
REMOVED_BUILTINS = BANNED_NAMES | {"input", "exit", "quit", "help"}
ALLOWED_DUNDERS = {"__name__", "__doc__", "__len__", "__init__"}
# Blender APIs that run other code or change Blender itself: refused as
# attributes, as literal getattr names, and as plain strings (attrgetter).
BLOCKED_ATTRS = {
    "as_module", "execfile", "python_file_run", "run_script", "load_scripts", "modules_from_path",
    "driver_namespace", "quit_blender", "addon_install", "addon_enable", "package_install",
    "package_install_files", "extension_repo_add", "url_open", "read_homefile", "open_mainfile",
    "save_userpref", "read_factory_settings",
}


def _check_python(code):
    """Refuse code that reaches files, processes, other code, or the interpreter
    internals. This stops accidents and casual misuse; it is not a sandbox.
    Python has too many indirect routes for a static check to close them all,
    so the add-on is only as safe as the MCP clients allowed to talk to it."""
    try:
        tree = ast.parse(code, mode="exec")
    except SyntaxError as e:
        return f"SyntaxError: {e.msg} (line {e.lineno})"
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name.split(".")[0] not in ALLOWED_MODULES:
                    return f"import of {alias.name} is not allowed (allowed: {', '.join(sorted(ALLOWED_MODULES))})"
        elif isinstance(node, ast.ImportFrom):
            if node.level or (node.module or "").split(".")[0] not in ALLOWED_MODULES:
                return f"import from {node.module} is not allowed"
        elif isinstance(node, ast.Name) and node.id in BANNED_NAMES:
            return f"{node.id} is not allowed"
        elif isinstance(node, ast.Attribute) and node.attr.startswith("__") and node.attr not in ALLOWED_DUNDERS:
            return f"access to {node.attr} is not allowed"
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("getattr", "setattr", "delattr", "hasattr"):
            if len(node.args) >= 2:
                arg = node.args[1]
                if not (isinstance(arg, ast.Constant) and isinstance(arg.value, str)) or arg.value.startswith("__"):
                    return f"{node.func.id} needs a plain attribute name"
                if arg.value in BLOCKED_ATTRS:
                    return f"{arg.value} is not allowed"
        elif isinstance(node, ast.Attribute) and node.attr in BLOCKED_ATTRS:
            return f"{node.attr} is not allowed (it runs other code or changes Blender itself)"
        elif isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value in BLOCKED_ATTRS:
            return f"{node.value} is not allowed"
    return None


def _guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level or name.split(".")[0] not in ALLOWED_MODULES:
        raise ImportError(f"import of {name} is not allowed")
    return builtins.__import__(name, globals, locals, fromlist, level)


def _safe_builtins():
    safe = {k: v for k, v in vars(builtins).items() if k not in REMOVED_BUILTINS}
    safe["__import__"] = _guarded_import
    return safe


def run_python(p):
    code = p["code"]
    problem = _check_python(code)
    if problem:
        return {"ok": False, "error": f"Blocked: {problem}"}
    namespace = {
        "__builtins__": _safe_builtins(), "__name__": "__mcp__",
        "bpy": bpy, "bmesh": bmesh, "mathutils": mathutils, "math": math, "random": random,
        "Vector": Vector, "Matrix": Matrix, "Euler": Euler, "Quaternion": Quaternion,
    }
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            exec(compile(code, "<blender_python>", "exec"), namespace)
        out = {"ok": True, "output": buf.getvalue()[-20000:]}
        if "result" in namespace:
            try:
                json.dumps(namespace["result"], default=_json_default)
                out["result"] = namespace["result"]
            except Exception:
                out["result"] = str(namespace["result"])
        return out
    except BaseException as e:  # SystemExit would close Blender, a window without asking
        return {"ok": False, "error": f"{type(e).__name__}: {e}", "output": buf.getvalue()[-20000:]}


# -- Dispatch ------------------------------------------------------------------------
HANDLERS = {
    "blender_scene": {
        "list": scene_list, "inspect": scene_inspect, "transform": scene_transform,
        "apply_transform": scene_apply_transform, "origin": scene_origin, "duplicate": scene_duplicate,
        "join": scene_join, "rename": scene_rename, "parent": scene_parent, "delete": scene_delete,
        "clear": scene_clear, "undo": scene_undo, "save": scene_save,
    },
    "blender_model": {
        "primitive": model_primitive, "modifier": model_modifier, "boolean": model_boolean,
        "voxels": model_voxels, "lowpoly": model_lowpoly, "shade": model_shade, "cleanup": model_cleanup,
    },
    "blender_material": {"set": material_set, "palette": material_palette, "texture": material_texture, "list": material_list},
    "blender_animation": {"armature": anim_armature, "bind": anim_bind, "keyframe": anim_keyframe,
                          "timeline": anim_timeline, "info": anim_info},
    "blender_view": {"screenshot": view_screenshot, "render": view_render, "reference": view_reference,
                     "dummy": view_dummy},
    "blender_export": {"check": export_check, "export": export_export},
}

# Calls that don't change the scene get no undo step. The dummy pushes its own when it is made.
READ_ONLY = {
    ("blender_scene", "list"), ("blender_scene", "inspect"), ("blender_scene", "undo"), ("blender_scene", "save"),
    ("blender_material", "list"), ("blender_animation", "info"), ("blender_view", "screenshot"),
    ("blender_view", "render"), ("blender_view", "dummy"), ("blender_export", "check"), ("blender_export", "export"),
}


left_halfway = False  # the last changing command failed after it changed something


def _undo_push(message):
    with contextlib.suppress(Exception):
        bpy.ops.ed.undo_push(message=message)


def _start_undo_history():
    """Without a window Blender keeps no history until the first push: put the scene as it
    is there once. A window's history starts by itself when a file loads."""
    if bpy.app.background and not bpy.ops.ed.undo.poll():
        try:
            bpy.ops.ed.undo()  # can't run: its text tells no history from nothing to undo
        except RuntimeError as e:
            if "Undo disabled" in str(e):
                _undo_push("MCP start")


def _with_undo_step(message, handler, payload):
    """Run a handler. The scene it leaves is one undo step, as after any operator in Blender;
    one that fails gets a step only when it changed something first."""
    global left_halfway
    _start_undo_history()
    changed = []

    def seen(*_):
        changed.append(True)

    updated = bpy.app.handlers.depsgraph_update_post
    bpy.context.view_layer.update()  # what changed before isn't this command's
    updated.append(seen)
    good = False
    try:
        result = handler(payload)
        good = "error" not in result and result.get("ok") is not False  # a modifier with a bad setting
        return result
    finally:
        bpy.context.view_layer.update()
        if seen in updated:
            updated.remove(seen)
        else:  # a script cleared the handlers: what it changed after that went unseen
            changed.append(True)
        left_halfway = bool(changed) and not good
        if good or changed:
            _undo_push(message)


def _said(e):
    """An exception's text for a result, which may go to a cloud session: no file name, no home folder."""
    if isinstance(e, OSError) and e.strerror:
        return f"{type(e).__name__}: {e.strerror}"
    home = os.path.expanduser("~")
    text = str(e)
    for form in (home, home.replace("\\", "\\\\"), home.replace("\\", "/")):
        text = re.sub(re.escape(form), "~", text, flags=re.IGNORECASE)
    return f"{type(e).__name__}: {text}"


def dispatch(ctype, payload):
    """Run one command; always returns a JSON-able dict."""
    if ctype == "__info":
        return {"version": ADDON_VERSION, "blender": bpy.app.version_string, "background": bpy.app.background}
    if ctype == "blender_python":
        handler, action = run_python, None
    else:
        table = HANDLERS.get(ctype)
        if table is None:
            return {"error": f"unknown command: {ctype}"}
        action = payload.get("action")
        handler = table.get(action)
        if handler is None:
            return {"error": f"unknown command: {ctype} {action}"}
    try:
        if (ctype, action) not in READ_ONLY:
            return _with_undo_step(f"MCP {ctype} {action or ''}".strip(), handler, payload)
        if action == "dummy":
            _start_undo_history()
        return handler(payload)
    except UserError as e:
        return {"error": str(e)}
    except KeyError as e:
        return {"error": f"missing parameter {e}"}
    except Exception as e:
        return {"error": _said(e)}


# -- Main-thread drain (timer) ----------------------------------------------------------
run_command = dispatch  # headless_runner.py puts its own around it, to keep the scene on disk


def _drain():
    try:
        rid, cmd = _work.get_nowait()
    except queue.Empty:
        return POLL_INTERVAL
    result = run_command(cmd.get("type"), cmd.get("payload", {}) or {})
    _post_result_async(rid, result)  # POST off the main thread so the UI never blocks
    return 0.02  # check again quickly while busy


# -- Register ---------------------------------------------------------------------
class GAXIARBX_PT_panel(bpy.types.Panel):
    bl_label = "Gaxia RBX Tools"
    bl_idname = "GAXIARBX_PT_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Gaxia RBX Tools"

    def draw(self, context):
        col = self.layout.column()
        connected = (time.time() - _last_poll_ok) < 12.0 if _last_poll_ok else False
        col.label(text=f"Bridge: {SERVER_URL}")
        col.label(text="Status: " + ("connected" if connected else "waiting..."))
        col.label(text=f"Add-on v{ADDON_VERSION}")


def _start():
    global _running, _thread
    if _running:
        return
    _running = True
    _thread = threading.Thread(target=_poll_loop, daemon=True)
    _thread.start()
    if not bpy.app.timers.is_registered(_drain):
        bpy.app.timers.register(_drain, first_interval=0.5, persistent=True)


def _stop():
    global _running
    _running = False
    if bpy.app.timers.is_registered(_drain):
        bpy.app.timers.unregister(_drain)


def register():
    bpy.utils.register_class(GAXIARBX_PT_panel)
    _start()


def unregister():
    _stop()
    bpy.utils.unregister_class(GAXIARBX_PT_panel)


if __name__ == "__main__":
    register()
