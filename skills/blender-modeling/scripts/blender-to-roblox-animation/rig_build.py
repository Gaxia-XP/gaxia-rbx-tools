"""rig_build.py - rebuild a Roblox jointed rig in Blender as joint Empties.

One `blender_python` call: edit the CALL section at the bottom, then send the whole file as `code`.
RIG_JSON is the string that rig_export.luau returns from `script run`.

Axes. Roblox is Y-up with the front at -Z. A Roblox mesh import turns a model 180 degrees about the
vertical, so the Blender front is -Y and Blender +X is Roblox -X:
    M = [[-1,0,0],[0,0,1],[0,1,0]]   (M is its own transpose and inverse)
    v_blender = M v_roblox            R_blender = M R_roblox M

Rig. Each joint becomes an Empty "<prefix>J_<Part1>" at the joint frame F = Part0.CFrame * C0,
parented to the Empty of Part0 with an identity parent inverse, so its matrix_local is the joint's
local matrix. That rest value is kept in the custom property "rest". The root part gets an Empty
too, which is never animated. Meshes (or boxes) hang under their joint Empty at F * C1^-1.
Re-running with the same prefix replaces the Empties and boxes and keeps your meshes in place.
"""
import json

from mathutils import Matrix, Vector

M3 = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))
M4 = M3.to_4x4()


def cf_to_matrix(c):
    """12 CFrame numbers (x, y, z, r00..r22) in Roblox axes -> a 4x4 matrix in Blender axes."""
    x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22 = c
    m = Matrix(((r00, r01, r02, x), (r10, r11, r12, y), (r20, r21, r22, z), (0, 0, 0, 1)))
    return M4 @ m @ M4


def flat(m):
    return [v for row in m for v in row]


def box_mesh(name, dims):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * dims[0], v.co.y * dims[1], v.co.z * dims[2]))
    bm.to_mesh(me)
    bm.free()
    return me


def build_rig(rig, prefix="R_", base=(0, 0, 0), meshes=None, boxes=False, empty_size=0.4):
    """rig: the decoded RIG_JSON. base: Blender position of the root part's center.
    meshes: {PartName: Blender object name} to hang existing meshes (they keep their place).
    boxes: True adds a box of Part.Size per part, for rigs with no Blender meshes (an R15 dummy)."""
    root = rig["root"]
    parts = rig["parts"]
    motors = {m["p1"]: m for m in rig["motors"]}
    coll = bpy.data.collections.get(prefix + "Rig")
    if coll:
        for o in list(coll.objects):
            if o.type == "EMPTY" or o.get("bra_box"):
                bpy.data.objects.remove(o, do_unlink=True)
            else:
                world = o.matrix_world.copy()
                o.parent = None
                o.matrix_world = world
    else:
        coll = bpy.data.collections.new(prefix + "Rig")
        bpy.context.scene.collection.children.link(coll)

    root_world = Matrix.Translation(base)
    part_world = {n: root_world @ cf_to_matrix(p["cf"]) for n, p in parts.items()}

    def joint_world(part):
        if part == root:
            return root_world
        m = motors[part]
        return part_world[m["p0"]] @ cf_to_matrix(m["c0"])

    def make(part):
        e = bpy.data.objects.new(prefix + "J_" + part, None)
        e.empty_display_type = "SPHERE" if part == root else "ARROWS"
        e.empty_display_size = empty_size
        e.rotation_mode = "YZX"
        e["part"] = part
        coll.objects.link(e)
        return e

    empties = {root: make(root)}
    empties[root].matrix_basis = root_world
    empties[root]["rest"] = flat(root_world)

    # parents before children
    done, pending = {root}, set(motors)
    while pending:
        ready = sorted(p for p in pending if motors[p]["p0"] in done)
        if not ready:
            raise RuntimeError("joints not connected to the root: %s" % sorted(pending))
        for p1 in ready:
            m = motors[p1]
            e = make(p1)
            e.parent = empties[m["p0"]]
            e.matrix_parent_inverse = Matrix()
            local = joint_world(m["p0"]).inverted() @ joint_world(p1)
            e.matrix_basis = local
            e["rest"] = flat(local)
            e["p0"] = m["p0"]
            e["motor"] = m["name"]
            empties[p1] = e
            done.add(p1)
            pending.discard(p1)
    bpy.context.view_layer.update()

    hung = 0
    for name, p in parts.items():
        holder = empties.get(name)
        if holder is None:
            continue
        if meshes and name in meshes:
            ob = bpy.data.objects[meshes[name]]
            world = ob.matrix_world.copy()
            ob.parent = holder
            ob.matrix_parent_inverse = holder.matrix_world.inverted()
            ob.matrix_world = world
            hung += 1
        elif boxes:
            sx, sy, sz = p["size"]
            mesh = bpy.data.meshes.get(prefix + "box_" + name) or box_mesh(prefix + "box_" + name, (sx, sz, sy))
            ob = bpy.data.objects.new(prefix + "P_" + name, mesh)
            ob["bra_box"] = True
            coll.objects.link(ob)
            ob.parent = holder
            ob.matrix_parent_inverse = Matrix()
            ob.matrix_world = part_world[name]
            hung += 1
    bpy.context.view_layer.update()
    return {"collection": coll.name, "root": root, "joints": sorted(motors), "parts_attached": hung}


# ---- CALL: edit, then send the whole file -------------------------------------------------
RIG_JSON = r"""{"root":"HumanoidRootPart","parts":{},"motors":[]}"""  # paste rig_export's output here
bpy.context.scene.render.fps = 30
result = build_rig(json.loads(RIG_JSON), prefix="R_", base=(0, 0, 0), boxes=True)
