"""r6_clips.py - author R6 animations as code in headless Blender and write KeyframeSequence files.

    blender -b --factory-startup --python-exit-code 1 --python r6_clips.py -- --out <folder> [--sheets <folder>] [--blend <file>]

Copy this file into the game's repo (for example tools/animations/) and replace the example clips.
  --out     <Clip>.rbxmx, one per clip: put the folder under a Rojo $path and `script sync` builds them
  --sheets  <Clip>.png, a contact sheet per clip: side view on top, a high game camera below
  --blend   the same motion keyed on box rigs, to scrub in Blender

Space: everything is posed in the rig root's Roblox axes (studs; -Z forward, +X right, +Y up; the
floor is y = -3). A limb is posed by the direction it points, not by joint angles; legs reach for
foot targets, so planted feet stay planted. R6 limbs can't bend: a limb slides a little into the
body instead. The joint Transforms Roblox needs are solved from the poses at the end.
Guide: skills/animation/references/scripted-r6-clips.md.
"""
import argparse
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

FPS = 30
FLOOR = -3.0
V = Vector


# ── Curves ──────────────────────────────────────────────────────────────────
def curve(keys, loop=None):
    """Monotone cubic through [(t, value or tuple)]: no overshoot, rests only at extremes."""
    keys = [(t, v if isinstance(v, (tuple, list)) else (v,)) for t, v in keys]
    if loop:
        keys = [(t - loop, v) for t, v in keys] + keys + [(t + loop, v) for t, v in keys]
    n = len(keys)
    dims = len(keys[0][1])
    ts = [k[0] for k in keys]

    def slopes(d):
        ys = [k[1][d] for k in keys]
        s = [(ys[i + 1] - ys[i]) / (ts[i + 1] - ts[i]) for i in range(n - 1)]
        m = [0.0] * n
        for i in range(1, n - 1):
            if s[i - 1] * s[i] > 0:
                m[i] = 2 * s[i - 1] * s[i] / (s[i - 1] + s[i])
        return ys, m

    data = [slopes(d) for d in range(dims)]

    def at(t):
        if t <= ts[0]:
            out = keys[0][1]
        elif t >= ts[-1]:
            out = keys[-1][1]
        else:
            i = max(k for k in range(n - 1) if ts[k] <= t)
            h = ts[i + 1] - ts[i]
            u = (t - ts[i]) / h
            out = [(2 * u**3 - 3 * u**2 + 1) * ys[i] + (u**3 - 2 * u**2 + u) * h * m[i]
                   + (-2 * u**3 + 3 * u**2) * ys[i + 1] + (u**3 - u**2) * h * m[i + 1] for ys, m in data]
        return out[0] if dims == 1 else V(out)

    return at


def wave(t, period, peak, amp, mid=0.0):
    """A sine that peaks at `peak`."""
    return mid + amp * math.cos(2 * math.pi * (t - peak) / period)


# ── Rig (standard R6 joints; check yours with `animation joints` and add extra ones) ──
def rx(a): return Matrix.Rotation(math.radians(a), 3, "X")
def ry(a): return Matrix.Rotation(math.radians(a), 3, "Y")
def rz(a): return Matrix.Rotation(math.radians(a), 3, "Z")
def rot(pitch, yaw, roll): return ry(yaw) @ rx(pitch) @ rz(roll)


def cf(pos, r=None):
    m = (r or Matrix.Identity(3)).to_4x4()
    m.translation = V(pos)
    return m


ROOT_Q = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))  # CFrame.Angles(-90, 180, 0) family: RootJoint, Neck
JOINTS = {  # part: (parent, C0, C1)
    "Torso": ("Root", cf((0, 0, 0), ROOT_Q), cf((0, 0, 0), ROOT_Q)),
    "Head": ("Torso", cf((0, 1, 0), ROOT_Q), cf((0, -0.5, 0), ROOT_Q)),
    "Left Arm": ("Torso", cf((-1, 0.5, 0), ry(-90)), cf((0.5, 0.5, 0), ry(-90))),
    "Right Arm": ("Torso", cf((1, 0.5, 0), ry(90)), cf((-0.5, 0.5, 0), ry(90))),
    "Left Leg": ("Torso", cf((-1, -1, 0), ry(-90)), cf((-0.5, 1, 0), ry(-90))),
    "Right Leg": ("Torso", cf((1, -1, 0), ry(90)), cf((0.5, 1, 0), ry(90))),
}
# A prop held in the left hand but jointed to the torso: part -> (parent, C0, C1). Its pose is solved from
# the hand, so it follows the arm. Give a clip `prop: True` to key it; replace this with your prop or drop it.
PROP = {"Prop": ("Torso", cf((-1.5, -1, 0)), cf((0, 0, 0)))}
SIZES = {"Torso": (2, 2, 1), "Head": (1.2, 1.2, 1.2), "Left Arm": (1, 2, 1), "Right Arm": (1, 2, 1),
         "Left Leg": (1, 2, 1), "Right Leg": (1, 2, 1), "Prop": (0.25, 3, 0.25)}
PROP_GRIP = V((0, 0, 0))  # the grip, from the prop part's center


def aim(direction, side):
    """Rotation of a limb whose -Y points along `direction`, its X as close to `side` as possible."""
    y = -V(direction).normalized()
    x = (V(side) - y * V(side).dot(y)).normalized()
    z = x.cross(y)
    return Matrix((x, y, z)).transposed()


def solve(p):
    """Pose dict -> {part: 4x4 in root space}.
    hips (x, z) and either feet={side: (x, y, z)} or legs={side: angle back(-)/forward(+)};
    torso/head = (pitch, yaw, roll); arm[side] = (direction, frame 'W'|'T', shoulder offset); prop = (pitch, yaw, roll)."""
    out = {}
    rt = rot(*p["torso"])
    hx, hz = p["hips"]
    if "feet" in p:
        height = 99.0
        for side, sx in (("Left", -0.5), ("Right", 0.5)):
            hip = V((hx, 0, hz)) + rt @ V((sx, 0, 0))
            f = V(p["feet"][side])
            flat = min(math.hypot(f.x - hip.x, f.z - hip.z), 1.9)
            height = min(height, f.y + math.sqrt(4 - flat**2) - hip.y)
        height -= p.get("crouch", 0)
    else:
        height = max(2 * math.cos(math.radians(a)) + 0.5 * abs(math.sin(math.radians(a))) for a in p["legs"].values())
    hips = V((hx, height, hz))
    out["Torso"] = cf(hips + rt @ V((0, 1, 0)), rt)
    neck = out["Torso"] @ V((0, 1, 0))
    rh = rot(*p["head"])
    out["Head"] = cf(neck + rh @ V((0, 0.5, 0)), rh)
    for side, sx in (("Left", -0.5), ("Right", 0.5)):
        hip = hips + rt @ V((sx, 0, 0))
        if "feet" in p:
            f = V(p["feet"][side])
            d = f - hip
            tip = f
        else:
            a = math.radians(p["legs"][side])
            d = V((0, -math.cos(a), -math.sin(a)))
            tip = hip + d * 2
        r = aim(d, ry(p.get("toes", {}).get(side, p["torso"][1])) @ V((1, 0, 0)))
        out[side + " Leg"] = cf(tip - d.normalized(), r)
    for side, sx in (("Left", -1.5), ("Right", 1.5)):
        d, frame, off = p["arm"][side]
        d = V(d).normalized()
        if frame == "T":
            d = rt @ d
        shoulder = out["Torso"] @ (V((sx, 0.5, 0)) + V(off))
        out[side + " Arm"] = cf(shoulder + d * 0.5, aim(d, rt @ V((1, 0, 0))))
    if "prop" in p:
        rb = rot(*p["prop"])
        grip = out["Left Arm"] @ V((0, -0.95, 0))
        out["Prop"] = cf(grip - rb @ PROP_GRIP, rb)
    for m in out.values():
        m.translation.y += FLOOR
    return out


# ── Clips ───────────────────────────────────────────────────────────────────
GUARD_FEET = {"Left": V((-0.45, 0, -0.95)), "Right": V((0.55, 0, 0.8))}
GUARD = 3.0


def guard_idle(t):
    """Side-on stance with a prop: breath (half period), weight shift (full period), a look around.
    The hands lag the chest by 0.1 s."""
    look = curve([(0, -8), (0.7, 14), (1.2, 14), (1.9, -26), (2.4, -26)], GUARD)(t)
    breath, sway = wave(t, GUARD / 2, 0, 1), wave(t, GUARD, 0, 1)
    lift = 0.07 * wave(t, GUARD / 2, 0.1, 1)
    return dict(
        hips=(0, 0.09 * sway), crouch=0.08 - 0.05 * breath, feet=GUARD_FEET, toes={"Left": -15, "Right": -65},
        torso=(-4 + 2 * breath, -40 + 3 * sway, 1.5 * sway), head=(-4 + 2 * breath, look, 0),
        arm={"Left": ((-0.1, -0.55 + lift, -0.83), "W", (0, 0, 0)), "Right": ((-0.4, -0.65 + lift, -0.7), "T", (0, 0, 0))},
        prop=(-18 + 3 * sway, 0, 20 + 3 * breath))


# Walk: each foot is on the floor for 60 % of the loop, moving back at constant speed.
STANCE, STEP = 0.6, 1.1  # share of the loop; studs in front of / behind the hips
WALK_STRIDE = 2 * STEP / STANCE  # studs per loop: play the track at speed = studs per second / WALK_STRIDE (x model scale)


def foot(ph, x, lift):
    ph %= 1
    if ph < STANCE:
        z, y = -STEP + 2 * STEP * ph / STANCE, 0
    else:
        u = (ph - STANCE) / (1 - STANCE)
        # leaves and lands with the floor's own speed
        v = 2 * STEP * (1 - STANCE) / STANCE
        z = (2 * u**3 - 3 * u**2 + 1) * STEP + (u**3 - 2 * u**2 + u) * v + (-2 * u**3 + 3 * u**2) * -STEP + (u**3 - u**2) * v
        y = lift * math.sin(math.pi * u) ** 1.5
    return V((x, y + 0.45 * abs(z) / 2, z))  # a tilted boot stands on its heel or toe


def shamble_walk(t):
    ph = t
    lean = wave(ph, 1, 0.3, 1)  # +1 over the left foot
    drop = wave(ph, 0.5, 0.08, 1)  # +1 just after each foot lands
    return dict(
        hips=(-0.2 * lean, 0), feet={"Left": foot(ph, -0.6, 0.55), "Right": foot(ph + 0.5, 0.6, 0.2)},
        crouch=0.06 + 0.06 * drop,
        torso=(-15 - 5 * drop, wave(ph, 1, 0.5, 13), 9 * lean),
        head=(-4 + wave(ph, 0.5, 0.2, 7), wave(ph, 1, 0.65, 10), 12 + wave(ph, 1, 0.42, 13)),
        arm={"Left": ((0.12, wave(ph, 1, 0.2, 0.2, 0.08), -1), "W", (0, 0, 0)),
             "Right": ((-0.1 + wave(ph, 1, 0.4, 0.12), wave(ph, 1, 0.75, 0.24, -0.5), -1), "W", (0, 0, 0))})


FALL = 1.0
D = dict(
    pitch=curve([(0, -14), (.05, -10), (.15, 24), (.21, 20), (.33, -6), (.42, -13), (.52, -38), (.62, -92), (.70, -83), (.78, -90), (1, -90)]),
    yaw=curve([(0, 0), (.13, 22), (.33, 8), (.62, -5), (1, -7)]),
    roll=curve([(0, 0), (.15, -8), (.33, 6), (.45, 8), (.62, 0), (1, 0)]),
    head=curve([(0, (-4, 0, 12)), (.06, (-22, 0, 8)), (.17, (48, 24, -12)), (.30, (5, 10, 10)), (.42, (-42, 0, 16)), (.62, (-74, -4, 10)),
                (.70, (-62, -9, 8)), (.79, (-88, -12, 0)), (1, (-88, -12, 0))]),
    legl=curve([(0, 14), (.12, 9), (.20, -8), (.32, -74), (.42, -77), (.62, -92), (.70, -86), (.78, -90), (1, -90)]),
    legr=curve([(0, -14), (.12, -20), (.20, -14), (.34, -70), (.42, -75), (.62, -90), (.70, -90), (1, -90)]),
    hz=curve([(0, 0), (.15, .5), (.33, .15), (.45, 0), (.62, -.35), (.78, -.5), (1, -.5)]),
    al=curve([(0, (.1, .08, -1)), (.12, (-.75, .75, -.45)), (.20, (-.85, .55, .15)), (.34, (-.4, -.9, .15)), (.44, (-.3, -.92, -.25)),
              (.62, (-.75, .1, -.75)), (.70, (-.8, .22, -.7)), (.79, (-.8, 0, -.7)), (1, (-.8, 0, -.7))]),
    ar=curve([(0, (-.1, -.5, -1)), (.12, (.8, .45, -.4)), (.21, (.9, .5, .3)), (.35, (.4, -.9, .2)), (.45, (.3, -.92, -.2)),
              (.62, (.5, .15, -.9)), (.70, (.5, .28, -.9)), (.79, (.5, 0, -.9)), (1, (.5, 0, -.9))]),
)


def fall_forward(t):
    d = {k: c(t) for k, c in D.items()}
    return dict(hips=(0, d["hz"]), legs={"Left": d["legl"], "Right": d["legr"]}, torso=(d["pitch"], d["yaw"], d["roll"]),
                head=tuple(d["head"]), arm={"Left": (d["al"], "W", (0, 0, 0)), "Right": (d["ar"], "W", (0, 0, 0))})


# name: (pose function, length, loop, AnimationPriority value (Idle 0, Movement 1, Action 2), markers)
CLIPS = {
    "GuardIdle": (guard_idle, GUARD, True, 0, []),
    "ShambleWalk": (shamble_walk, 1.0, True, 1, []),
    "FallForward": (fall_forward, FALL, False, 2, [("Land", 0.6)]),
}


# ── Output ──────────────────────────────────────────────────────────────────
def transforms(world, joints):
    out = {}
    for part, (parent, c0, c1) in joints.items():
        p0 = Matrix.Identity(4) if parent == "Root" else world[parent]
        out[part] = c0.inverted() @ p0.inverted() @ world[part] @ c1
    return out


def cframe_xml(m):
    rows = "".join(f"<R{i}{j}>{m[i][j]:.5f}</R{i}{j}>" for i in range(3) for j in range(3))
    return f'<CoordinateFrame name="CFrame"><X>{m[0][3]:.4f}</X><Y>{m[1][3]:.4f}</Y><Z>{m[2][3]:.4f}</Z>{rows}</CoordinateFrame>'


def write_rbxmx(folder, name, frames, joints, loop, priority, markers):
    ref = iter(range(10**6))

    def item(cls, item_name, props, children=""):
        return (f'<Item class="{cls}" referent="R{next(ref)}"><Properties><string name="Name">{item_name}</string>{props}'
                f"</Properties>{children}</Item>")

    def pose(part, tf, children=""):
        m = tf.get(part, Matrix.Identity(4))
        return item("Pose", part, cframe_xml(m) + '<token name="EasingDirection">0</token><token name="EasingStyle">0</token>'
                    '<float name="Weight">1</float>', children)

    body = []
    for t, tf in frames:
        limbs = "".join(pose(part, tf) for part in joints if part != "Torso")
        marks = "".join(item("KeyframeMarker", n, '<string name="Value"></string>') for n, at in markers if abs(at - t) < 1e-4)
        body.append(item("Keyframe", "Keyframe", f'<float name="Time">{t:.5f}</float>',
                         pose("HumanoidRootPart", {}, pose("Torso", tf, limbs)) + marks))
    xml = '<roblox version="4">' + item("KeyframeSequence", name,
        f'<bool name="Loop">{str(loop).lower()}</bool><token name="Priority">{priority}</token>', "\n".join(body)) + "</roblox>\n"
    with open(os.path.join(folder, name + ".rbxmx"), "w", encoding="utf-8", newline="\n") as f:
        f.write(xml)


B = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # Roblox axes <-> Blender axes
COLORS = {"Torso": (.35, .25, .18, 1), "Head": (.9, .75, .3, 1), "Left Arm": (.25, .55, .8, 1), "Right Arm": (.8, .3, .25, 1),
          "Left Leg": (.15, .3, .5, 1), "Right Leg": (.5, .18, .15, 1), "Prop": (.95, .6, .1, 1)}


def build_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    scn = bpy.context.scene
    scn.render.fps = FPS
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, FLOOR))
    bpy.context.object.name, bpy.context.object.color = "Floor", (.75, .75, .72, 1)
    boxes = {}
    for part, s in SIZES.items():
        bpy.ops.mesh.primitive_cube_add(size=1)
        o = bpy.context.object
        o.name, o.color, o.rotation_mode = part, COLORS[part], "QUATERNION"
        for v in o.data.vertices:
            v.co = V((v.co.x * s[0], v.co.y * s[2], v.co.z * s[1]))
        boxes[part] = o
    bpy.ops.mesh.primitive_cube_add(size=0.35)  # a nose, to read the facing
    nose = bpy.context.object
    nose.color, nose.parent, nose.location = (.1, .1, .1, 1), boxes["Head"], (0, -0.65, 0)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scn.collection.objects.link(cam)
    scn.camera = cam
    cam.data.type, cam.data.ortho_scale = "ORTHO", 8.5
    scn.render.engine = "BLENDER_WORKBENCH"
    scn.display.shading.color_type, scn.display.shading.show_cavity = "OBJECT", True
    scn.render.resolution_x = scn.render.resolution_y = 200
    return scn, boxes


def render(scn, view, path):
    scn.camera.location = view
    scn.camera.rotation_euler = (V((0, 0, -0.6)) - V(view)).to_track_quat("-Z", "Y").to_euler()
    scn.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(px)
    w, h = img.size
    bpy.data.images.remove(img)
    os.remove(path)
    px = px.reshape(h, w, 4)
    px[..., :3] = px[..., :3] * px[..., 3:] + 0.45 * (1 - px[..., 3:])  # over grey
    px[..., 3] = 1
    return px


def save_sheet(rows, path):
    """rows: lists of frames, top row first (Blender images start at the bottom)."""
    sheet = np.concatenate([np.concatenate(r, axis=1) for r in reversed(rows)], axis=0)
    img = bpy.data.images.new("sheet", sheet.shape[1], sheet.shape[0])
    img.pixels.foreach_set(sheet.ravel())
    img.filepath_raw, img.file_format = path, "PNG"
    img.save()
    bpy.data.images.remove(img)


def lowest(m, size):
    return min((m @ V((sx * size[0] / 2, sy * size[1] / 2, sz * size[2] / 2))).y
               for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)) - FLOOR


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--sheets")
    ap.add_argument("--blend")
    args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    out, sheets, blend = (os.path.abspath(p) if p else None for p in (args.out, args.sheets, args.blend))
    for d in (out, sheets):
        if d:
            os.makedirs(d, exist_ok=True)
    scn, boxes = build_scene()
    start = 1
    for name, (fn, length, loop, priority, markers) in CLIPS.items():
        n = round(length * FPS)
        assert abs(n / FPS - length) < 1e-6, f"{name}: the length must be a whole number of frames"
        for marker, at in markers:
            assert abs(at * FPS - round(at * FPS)) < 1e-6, f"{name}: marker {marker} is between two frames"
        joints = {**JOINTS, **(PROP if "prop" in fn(0) else {})}
        frames, side, game = [], [], []
        for i in range(n + 1):
            t = i / FPS
            world = solve(fn(t))
            frames.append((t, transforms(world, joints)))
            for part, o in boxes.items():
                o.hide_render = part not in world
                if part not in world:
                    continue
                m = B @ world[part] @ B
                o.location, o.rotation_quaternion = m.translation, m.to_quaternion()
                o.keyframe_insert("location", frame=start + i)
                o.keyframe_insert("rotation_quaternion", frame=start + i)
                low = lowest(world[part], SIZES[part])
                if low < -0.3:
                    print(f"  {name} t={t:.2f}: {part} is {-low:.2f} studs under the floor")
            if sheets and i % max(1, math.ceil(n / 11)) == 0:
                scn.frame_set(start + i)  # a render shows the keyed frame, not the live values
                tmp = os.path.join(sheets, "_frame.png")
                side.append(render(scn, (-20, 0, -0.6), tmp))
                game.append(render(scn, (-9, -5, 14), tmp))
        if sheets:
            save_sheet([side, game], os.path.join(sheets, name + ".png"))
        a, b = frames[0][1], frames[-1][1]
        gap = max((a[p].translation - b[p].translation).length
                  + a[p].to_quaternion().rotation_difference(b[p].to_quaternion()).angle for p in joints)
        assert not loop or gap < 1e-3, f"{name} does not loop: {gap}"
        write_rbxmx(out, name, frames, joints, loop, priority, markers)
        scn.timeline_markers.new(name, frame=start)
        print(f"{name}: {length} s, {len(frames)} keyframes")
        start += n + 10
    scn.frame_end = start
    if blend:
        for o in boxes.values():
            o.hide_render = False
        bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)


main()
