"""rig_keys.py - key a clip on a rig_build.py rig and sample it into `animation create` arguments.

One `blender_python` call per clip: send this whole file as `code`, with your clip below the
CALL line. Names do not survive between calls, which is why each call carries the helpers.

key(prefix, part, frame, r=(x, y, z) degrees, p=(x, y, z) studs) keys Motor6D.Transform of the
joint whose Part1 is `part`, in Roblox joint terms. r turns about the joint's Roblox X, then Y,
then Z, as CFrame.Angles(x, y, z) does; `animation create` reads rotations as
CFrame.fromOrientation instead, so the two agree only when one axis is non-zero. sample() does
the exact conversion, so keep keying with key() and never copy r values into a create call.

sample() returns {name, looped, priority, keyframes}: every frame as Linear keys, rotation in
degrees for CFrame.fromOrientation and position in studs, which is what `animation create`
takes. Every pose carries a position, so create adds no automatic shoulder lift.
"""
import math

from mathutils import Matrix, Vector

M3 = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))
M4 = M3.to_4x4()


def rig_empties(prefix):
    return [o for o in bpy.data.collections[prefix + "Rig"].objects if o.type == "EMPTY"]


def rest_local(e):
    r = list(e["rest"])
    return Matrix((r[0:4], r[4:8], r[8:12], r[12:16]))


def is_identity(m3):
    return all(abs(m3[i][j] - (1.0 if i == j else 0.0)) < 1e-5 for i in range(3) for j in range(3))


def key(prefix, part, frame, r=(0, 0, 0), p=(0, 0, 0)):
    """Keys the joint `part` at `frame` (see the module note for r and p)."""
    e = bpy.data.objects[prefix + "J_" + part]
    rest = rest_local(e)
    e.rotation_mode = "YZX"
    if is_identity(rest.to_3x3()):
        # exact Euler values, so turns past 180 degrees keep their direction
        e.rotation_euler = (math.radians(-r[0]), math.radians(r[2]), math.radians(r[1]))
        e.location = rest.translation + M3 @ Vector(p)
    else:
        turn = (Matrix.Rotation(math.radians(r[0]), 4, "X") @ Matrix.Rotation(math.radians(r[1]), 4, "Y")
                @ Matrix.Rotation(math.radians(r[2]), 4, "Z"))
        basis = rest @ (M4 @ (Matrix.Translation(Vector(p)) @ turn) @ M4)
        e.location = basis.translation
        e.rotation_euler = basis.to_3x3().to_euler("YZX", e.rotation_euler)
    e.keyframe_insert("rotation_euler", frame=frame)
    e.keyframe_insert("location", frame=frame)


def periodic(points, ph):
    """Periodic Catmull-Rom spline through [(phase 0..1, value)], read at phase ph."""
    pts = sorted((q % 1.0, v) for q, v in points)
    n = len(pts)
    if n == 1:
        return pts[0][1]
    ph %= 1.0
    i = max(k for k in range(-1, n) if k == -1 or pts[k][0] <= ph)

    def at(k):
        q, v = pts[k % n]
        return q + math.floor(k / n), v

    p0, p1, p2, p3 = at(i - 1), at(i), at(i + 1), at(i + 2)
    x = ph if ph >= p1[0] else ph + 1
    span = p2[0] - p1[0]
    t = 0 if span <= 0 else (x - p1[0]) / span
    m1 = (p2[1] - p0[1]) / (p2[0] - p0[0]) * span
    m2 = (p3[1] - p1[1]) / (p3[0] - p1[0]) * span
    t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2


CHANNELS = ("rx", "ry", "rz", "px", "py", "pz")


def loop_keys(prefix, part, frames, start=0, **channels):
    """Keys a seamless cycle of `frames` frames on `part`. Each channel (rx/ry/rz degrees,
    px/py/pz studs) is a list of (phase 0..1, value) or one number. Keys land on every control
    phase plus 0 and 1 (equal values); a periodic spline fills between them, so Bezier + Cycles
    loops without a seam."""
    chans = {c: (channels[c] if isinstance(channels.get(c), list) else [(0, channels.get(c, 0))]) for c in CHANNELS}
    phases = {0.0, 1.0}
    for pts in chans.values():
        for q, _ in pts:
            phases.add(round(q % 1.0, 4))
    for ph in sorted(phases):
        v = {c: periodic(chans[c], ph if ph < 1 else 0.0) for c in CHANNELS}
        key(prefix, part, start + ph * frames, (v["rx"], v["ry"], v["rz"]), (v["px"], v["py"], v["pz"]))


def clear(prefix):
    """Removes every key and puts each joint back at rest. Call it before keying a new clip."""
    for e in rig_empties(prefix):
        e.animation_data_clear()
        e.matrix_basis = rest_local(e)


def fcurves(ad):
    act = ad.action
    if hasattr(act, "fcurves") and len(getattr(act, "fcurves", [])):
        return list(act.fcurves)
    out = []  # layered actions (Blender 4.4 and later)
    for layer in getattr(act, "layers", []):
        for strip in layer.strips:
            bag = strip.channelbag(ad.action_slot) if ad.action_slot else None
            if bag:
                out.extend(bag.fcurves)
    return out


def finish(prefix, cyclic=False, interp="BEZIER", handle="AUTO_CLAMPED"):
    """Sets interpolation and handles on every key; cyclic adds a Cycles modifier to each curve."""
    for e in rig_empties(prefix):
        ad = e.animation_data
        if not ad or not ad.action:
            continue
        for fc in fcurves(ad):
            for kp in fc.keyframe_points:
                kp.interpolation = interp
                kp.handle_left_type = handle
                kp.handle_right_type = handle
            if cyclic and not any(m.type == "CYCLES" for m in fc.modifiers):
                fc.modifiers.new("CYCLES")
            fc.update()


def go_to(scn, f):
    """frame_set takes a whole frame plus a subframe: a 0.45 s clip ends at frame 13.5."""
    i = math.floor(f)
    scn.frame_set(int(i), subframe=f - i)


def poses_now(joints, rests):
    out = {}
    for e in joints:
        t = M4 @ (rests[e["part"]] @ e.matrix_local) @ M4
        o = t.to_3x3().normalized().to_euler("ZXY")  # = CFrame.fromOrientation(x, y, z)
        out[e["part"]] = {"rotation": [round(math.degrees(a), 3) for a in (o.x, o.y, o.z)],
                          "position": [round(v, 4) for v in t.translation]}
    return out


def sample(prefix, name, start, end, fps=30, loop=False, priority="Action", step=1):
    """Samples frames start..end (fractional end allowed) into `animation create` arguments."""
    scn = bpy.context.scene
    joints = [e for e in rig_empties(prefix) if "p0" in e]
    rests = {e["part"]: rest_local(e).inverted() for e in joints}
    keyframes = []
    f = start
    while f <= end + 1e-6:
        go_to(scn, f)
        keyframes.append({"time": round((f - start) / fps, 4), "easing": "Linear", "poses": poses_now(joints, rests)})
        f += step
    if keyframes[-1]["time"] < round((end - start) / fps, 4) - 1e-6:
        go_to(scn, end)
        keyframes.append({"time": round((end - start) / fps, 4), "easing": "Linear", "poses": poses_now(joints, rests)})
    return {"name": name, "looped": loop, "priority": priority, "keyframes": keyframes}


# ---- CALL: your clip below, then send the whole file --------------------------------------
# clear("R_")
# key("R_", "RightUpperArm", 0, r=(0, 0, 0))
# key("R_", "RightUpperArm", 15, r=(90, 0, 0))
# key("R_", "RightUpperArm", 30, r=(0, 0, 0))
# finish("R_", cyclic=True)
# result = sample("R_", "ArmSwing", 0, 30, loop=True, priority="Action")
