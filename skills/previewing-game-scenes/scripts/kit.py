"""Low-poly scene kit for concept pictures, run inside headless Blender by render.py. 1 unit = 1 stud, +Z up, +Y = north.

A scene file:
    from kit import *
    @picture                          # one function per picture; its name is the file name
    def arrival():
        sky([(-1, '#3aa6cf'), (0, '#c9eef6'), (1, '#1f6fd0')]); fog('#b8e6f4', 140, 1100)
        cyl((0, 0, -3), (0, 0, 0), 300, 300, mat('grass', '#5fb54a'), n=60); figure((0, 0, 0))
        sun((.4, .6, -1), '#fff0cf', 4); game_camera((0, 0, 0))
    run()
Every picture runs in its own Blender, so nothing leaks from one to the next.
"""
import bpy, bmesh, json, math, random, sys
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Matrix, Vector as V, noise

ARGS = sys.argv[sys.argv.index('--') + 1:]          # picture, out.png, scale, samples, width, height, view
R = random.Random(7)                                # the kit's dice: R.seed(n) for another layout
MATS, LABELS, PICTURES = {}, [], {}
FOG = None


def picture(fn):
    PICTURES[fn.__name__] = fn
    return fn


def hexc(h):
    h = h.lstrip('#')
    return tuple((x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4) for x in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))) + (1,)


def pol(r, deg, z=0):
    """Point at radius r and angle deg round the origin (0 = east, 90 = north)."""
    return V((r * math.cos(math.radians(deg)), r * math.sin(math.radians(deg)), z))


# ---------- materials ----------
def fog(color, start, end, most=.8):
    """Haze by distance from the camera (Roblox Atmosphere). Call before the first mat()."""
    global FOG
    assert not MATS, 'call fog() before the first mat()'
    FOG = (color, start, end, most)


def mat(name, color=None, emit=0.0, rough=.85):
    """Matte colour; emit > 0 = also glows a little. mat('grass') alone returns the one made before."""
    if name in MATS:
        return MATS[name]
    assert color, f"mat('{name}') has no colour yet: the first call needs one"
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; N, L = nt.nodes.new, nt.links.new
    b, out, c = nt.nodes['Principled BSDF'], nt.nodes['Material Output'], hexc(color)
    b.inputs['Base Color'].default_value = c
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = .25
    if emit:
        b.inputs['Emission Color'].default_value = c
        b.inputs['Emission Strength'].default_value = emit
    if FOG:
        cd, mr, em, mx = N('ShaderNodeCameraData'), N('ShaderNodeMapRange'), N('ShaderNodeEmission'), N('ShaderNodeMixShader')
        mr.inputs[1].default_value, mr.inputs[2].default_value, mr.inputs[4].default_value = FOG[1:]
        em.inputs[0].default_value = hexc(FOG[0])
        L(cd.outputs['View Distance'], mr.inputs[0]); L(mr.outputs[0], mx.inputs[0])
        L(b.outputs[0], mx.inputs[1]); L(em.outputs[0], mx.inputs[2]); L(mx.outputs[0], out.inputs['Surface'])
    MATS[name] = m
    return m


def glow(name, color=None, strength=1.0, alpha=1.0, fresnel=0.0, fade=None):
    """Light only, no shading (Neon, a Beam, mist). alpha < 1 = see-through; fresnel > 0 = bright rim (shield), < 0 = bright
    middle (light shaft, spray); fade = (z0, z1): alpha 0 at z0 to 1 at z1 in the object's own space. Glass: alpha ~.25 with
    fresnel 1. glow('neon') alone returns the one made before."""
    if name in MATS:
        return MATS[name]
    assert color, f"glow('{name}') has no colour yet: the first call needs one"
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear(); N, L = nt.nodes.new, nt.links.new
    out, em = N('ShaderNodeOutputMaterial'), N('ShaderNodeEmission')
    em.inputs[0].default_value, em.inputs[1].default_value = hexc(color), strength
    if alpha >= 1 and not fresnel and not fade:
        L(em.outputs[0], out.inputs[0])
    else:
        def calc(op, a, b):
            x = N('ShaderNodeMath'); x.operation = op
            for i, v in enumerate((a, b)):
                if isinstance(v, (int, float)): x.inputs[i].default_value = v
                else: L(v, x.inputs[i])
            return x.outputs[0]
        mix, tr = N('ShaderNodeMixShader'), N('ShaderNodeBsdfTransparent')
        L(tr.outputs[0], mix.inputs[1]); L(em.outputs[0], mix.inputs[2]); L(mix.outputs[0], out.inputs[0])
        fac = calc('MULTIPLY', alpha, 1.0)
        if fresnel:
            lw = N('ShaderNodeLayerWeight'); lw.inputs[0].default_value = .5; f = lw.outputs['Facing']
            fac = calc('MULTIPLY', fac, calc('POWER', f if fresnel > 0 else calc('SUBTRACT', 1, f), abs(fresnel)))
        if fade:
            tc, sp, mr = N('ShaderNodeTexCoord'), N('ShaderNodeSeparateXYZ'), N('ShaderNodeMapRange')
            L(tc.outputs['Object'], sp.inputs[0]); L(sp.outputs[2], mr.inputs[0])
            mr.inputs[1].default_value, mr.inputs[2].default_value = fade
            fac = calc('MULTIPLY', fac, mr.outputs[0])
        L(fac, mix.inputs[0])
    MATS[name] = m
    return m


# ---------- shapes ----------
def obj(name, verts, faces, m, loc=(0, 0, 0), rot=(0, 0, 0), smooth=False, shadow=True):
    """Any mesh. rot = degrees (x, y, z) or a Matrix."""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    if smooth: me.shade_smooth()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); me.materials.append(m)
    q = rot.to_4x4() if isinstance(rot, Matrix) else Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    o.matrix_world = Matrix.Translation(loc) @ q
    o.visible_shadow = shadow
    return o


def box(c, s, m, rot=(0, 0, 0), bev=.12, jit=0.0, taper=1.0):
    """Bevelled block: c = centre, s = size. bev = part of the smallest side; jit = chisel noise; taper = top / bottom size."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.z > 0 else 1
        v.co = V((v.co.x * s[0] * k, v.co.y * s[1] * k, v.co.z * s[2]))
        if jit: v.co += V([R.uniform(-1, 1) * jit * min(s) for _ in range(3)])
    if bev: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bev * min(s), segments=1, affect='EDGES', profile=.5)
    bm.verts.index_update()
    vs, fs = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]; bm.free()
    return obj('box', vs, fs, m, c, rot)


def between(a, b, w, d, m, **k):
    """Block from a to b (beam, plank, rail)."""
    a, b = V(a), V(b)
    return box((a + b) / 2, (w, d, (b - a).length), m, rot=(b - a).to_track_quat('Z', 'Y').to_matrix(), **k)


def _ico(sub):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1); bm.verts.index_update()
    r = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]; bm.free()
    return r


def ball(c, s, m, sub=2, jit=0.0, smooth=False, shadow=True):
    """Faceted ball: s = radius or (x, y, z) radii. jit .05-.15 = leaves, bushes, clouds. Glowing things: shadow=False."""
    s = s if hasattr(s, '__len__') else (s, s, s)
    P, fs = _ico(sub); off = V((R.uniform(-99, 99),) * 3); vs = []
    for p in P:
        q = p * (1 + jit * noise.noise(p * 2 + off) * 2); vs.append((q.x * s[0], q.y * s[1], q.z * s[2]))
    return obj('ball', vs, fs, m, c, smooth=smooth, shadow=shadow)


def rock(c, s, m, rot=(0, 0, 0), jit=.10, sub=2):
    """Chunky stone, s = full size: a rounded box of flat faces. Many overlapping ones make a cliff."""
    P, fs = _ico(sub); off = V([R.uniform(-99, 99) for _ in range(3)]); vs = []
    for p in P:
        q = p / (abs(p.x) ** 4 + abs(p.y) ** 4 + abs(p.z) ** 4) ** .25 * (1 + jit * noise.noise(p * 1.7 + off) * 2)
        vs.append((q.x * s[0] / 2, q.y * s[1] / 2, q.z * s[2] / 2))
    return obj('rock', vs, fs, m, c, rot)


def cyl(a, b, r0, r1, m, n=8, cap=True, smooth=False, shadow=True):
    """Cylinder or cone from a (radius r0) to b (radius r1). Flat ground = cyl((0, 0, -3), (0, 0, 0), 300, 300, m, n=60)."""
    a, b = V(a), V(b); h = (b - a).length; an = [2 * math.pi * i / n for i in range(n)]
    vs = [V((r * math.cos(t), r * math.sin(t), z)) for r, z in ((r0, -h / 2), (r1, h / 2)) for t in an]
    fs = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    if cap: fs += [list(range(n))[::-1], list(range(n, 2 * n))]
    return obj('cyl', vs, fs, m, (a + b) / 2, (b - a).to_track_quat('Z', 'Y').to_matrix(), smooth, shadow)


def tube(pts, m, n=7, steps=6, jit=.12):
    """Root, horn, vine, rope: smooth tube through pts = [(x, y, z, radius), ...]."""
    P = [V(p) for p in pts]; P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]; S = []
    for i in range(1, len(P) - 2):
        for k in range(steps):
            t = k / steps; a, b, c, d = P[i - 1:i + 3]
            S.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    S.append(P[-2]); vs, fs, x = [], [], None
    for i, s in enumerate(S):
        t = (S[min(i + 1, len(S) - 1)] - S[max(i - 1, 0)]).to_3d().normalized()
        if x is None: x = t.cross(V((0, 0, 1)) if abs(t.z) < .9 else V((1, 0, 0)))
        x = (x - t * x.dot(t)).normalized(); y = t.cross(x)
        for j in range(n):
            an = 2 * math.pi * j / n; r = max(s[3], .02) * (1 + R.uniform(-jit, jit))
            vs.append(s.to_3d() + x * math.cos(an) * r + y * math.sin(an) * r)
    for i in range(len(S) - 1):
        for j in range(n): fs.append([i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j])
    return obj('tube', vs, fs + [list(range(n))[::-1], list(range((len(S) - 1) * n, len(S) * n))], m)


def ring(c, r0, r1, m, h=.3, n=64, face=(0, 0, 1), shadow=False):
    """Flat ring at c with its axis along `face`: a floor marker (0, 0, 1) or a hoop to pass through (0, 1, 0)."""
    vs, fs = [], []
    for i in range(n):
        t = 2 * math.pi * i / n
        for r, z in ((r0, 0), (r1, 0), (r1, h), (r0, h)): vs.append(V((r * math.cos(t), r * math.sin(t), z)))
    for i in range(n):
        a, b = i * 4, ((i + 1) % n) * 4
        for j in range(4): fs.append([a + j, b + j, b + (j + 1) % 4, a + (j + 1) % 4])
    return obj('ring', vs, fs, m, c, V(face).to_track_quat('Z', 'Y').to_matrix(), shadow=shadow)


def dome(c, r, m, doors=(), open_above=None, jit=.05, sub=4):
    """Hollow rock: a cave, hall or crater, seen from inside and out. c = middle of its floor, r = radius or (x, y, z) radii;
    doors = [(x, y, z, radius)], each leaves a hole there (mouth, skylight); open_above = height where a plan cuts it open."""
    r = r if hasattr(r, '__len__') else (r, r, r); P, fs = _ico(sub); off = V((R.uniform(-99, 99),) * 3); Q = []
    for p in P:
        q = p * (1 + jit * noise.noise(p * 3 + off) * 2); Q.append(V(c) + V((q.x * r[0], q.y * r[1], q.z * r[2])))
    gone = [q.z < c[2] - 4 or (open_above is not None and q.z > open_above) or any((q - V(d[:3])).length < d[3] for d in doors) for q in Q]
    return obj('dome', Q, [f for f in fs if not any(gone[i] for i in f)], m)


def carve(o, *cutters):
    """Cuts shapes out of o (eye sockets, windows, a doorway) and hides them. Use jit=0 cutters that pass right through."""
    for k in cutters:
        k.hide_render = True; b = o.modifiers.new('carve', 'BOOLEAN'); b.object = k; b.operation = 'DIFFERENCE'; b.solver = 'EXACT'
    return o


def ground(height, m, size=400, n=90, c=(0, 0)):
    """Uneven ground: height(x, y) -> z. Flat where players walk, hills beside it."""
    vs = []
    for j in range(n + 1):
        for i in range(n + 1):
            x, y = c[0] + (i / n - .5) * size, c[1] + (j / n - .5) * size; vs.append((x, y, height(x, y)))
    return obj('ground', vs, [[a, a + 1, a + n + 2, a + n + 1] for j in range(n) for a in range(j * (n + 1), j * (n + 1) + n)], m)


def water(z, color, size=2600, n=150, amp=1.1, c=(0, 900)):
    """Sea or river with low waves. Its far edge must lie beyond the fog's end, or the horizon looks cut off."""
    return ground(lambda x, y: z + amp * 1.6 * noise.noise(V((x * .05, y * .05, 3))), mat('water' + color, color, rough=.25), size, n, c)


def cloud(c, s, color='#ffffff'):
    for _ in range(6):
        ball((c[0] + R.uniform(-1.5, 1.5) * s, c[1] + R.uniform(-.5, .5) * s, c[2] + R.uniform(-.12, .25) * s),
             (s * R.uniform(.6, 1), s * R.uniform(.5, .8), s * R.uniform(.3, .5)), glow('cloud' + color, color, .98, .95), jit=.05, smooth=True, shadow=False)


# ---------- the player ----------
def group(build, at, face=90, scale=1.0, pitch=0, bank=0):
    """Runs build() (it models something at the origin, looking to +Y) and moves what it made. face = heading, 90 = +Y."""
    before = set(bpy.data.objects); build(); bpy.context.view_layer.update()
    T = Matrix.Translation(at) @ Matrix.Rotation(math.radians(face - 90), 4, 'Z') @ Matrix.Rotation(math.radians(pitch), 4, 'X') \
        @ Matrix.Rotation(math.radians(bank), 4, 'Y') @ Matrix.Scale(scale, 4)
    for o in set(bpy.data.objects) - before: o.matrix_world = T @ o.matrix_world


POSES = {'stand': ((-4, 4), (-6, 6), 6), 'walk': ((-34, 34), (38, -38), 0), 'run': ((-50, 42), (60, -60), 0), 'jump': ((55, -25), (150, 150), 18),
         'attack': ((-24, 24), (100, -20), 0), 'cheer': ((-4, 4), (165, 165), 14)}          # legs, arms (degrees forward), arms out


def figure(at, face=90, shirt='#ff4b3e', pants='#2f3f73', hair='#3a2216', skin='#f2c79b', pose='stand', **k):
    """A blocky 5.6-stud avatar, feet at `at`: the ruler of every picture."""
    def build():
        sk, sh, pa, ha, eye = [mat('f' + c, c, emit=.15) for c in (skin, shirt, pants, hair, '#16181f')]
        legs, arms, out = POSES[pose]

        def limb(x, z, size, a, m, side=0, drop=0):
            o = box((0, 0, 0), size, m, bev=.1)
            o.matrix_world = Matrix.Translation((x, 0, z)) @ Matrix.Rotation(math.radians(side), 4, 'Y') @ Matrix.Rotation(math.radians(a), 4, 'X') @ Matrix.Translation((0, 0, drop))
        for i, x in enumerate((-.52, .52)): limb(x, 1.75, (.98, .98, 2), legs[i], pa, 0, -.75)
        box((0, 0, 3), (2.05, 1.05, 2.05), sh, bev=.08)
        for i, x in enumerate((-1.52, 1.52)):
            s = out * (1 if x < 0 else -1)
            limb(x, 3.75, (.95, .95, 2), arms[i], sk, s, -.75); limb(x, 3.75, (1.05, 1.05, .95), arms[i], sh, s, -.2)
        box((0, 0, 4.72), (1.35, 1.3, 1.3), sk, bev=.22)
        box((0, -.16, 5.28), (1.6, 1.5, .62), ha, bev=.3); box((0, -.62, 4.85), (1.56, .55, 1.15), ha, bev=.3)
        for x in (-.3, .3): box((x, .67, 4.82), (.17, .06, .34), eye, bev=0)
        box((0, .67, 4.4), (.5, .06, .09), eye, bev=0)
    group(build, at, face, **k)


# ---------- light, sky, camera ----------
def _light(kind, c, color, w, to=None, shadow=True, **kw):
    d = bpy.data.lights.new('l', kind); d.energy = w; d.color = hexc(color)[:3]; d.use_shadow = shadow
    for k, v in kw.items(): setattr(d, k, v)
    o = bpy.data.objects.new('l', d); o.location = c; bpy.context.scene.collection.objects.link(o)
    if to is not None: o.rotation_euler = (V(to) - V(c)).to_track_quat('-Z', 'Y').to_euler()
    return o


def sun(to, color, w=4, soft=3):
    """`to` = the direction the light travels. From behind the camera = bright and flat; from the side = shape."""
    return _light('SUN', (0, 0, 0), color, w, to, angle=math.radians(soft))


def point(c, color, w, size=1.0, shadow=True):
    """Lamp, crystal, fire. w in watts: ~3,000 lights 10 studs round, ~4e5 a large hall."""
    return _light('POINT', c, color, w, shadow=shadow, shadow_soft_size=size)


def spot(c, to, color, w, ang=50, size=3):
    return _light('SPOT', c, color, w, to, spot_size=math.radians(ang), spot_blend=.6, shadow_soft_size=size)


def sky(stops, w=.95):
    """stops = [(height, color)]: height -1 = straight down, 0 = horizon, 1 = straight up. Horizon colour = fog colour."""
    wd = bpy.data.worlds.new('w'); bpy.context.scene.world = wd; wd.use_nodes = True
    nt = wd.node_tree; nt.nodes.clear(); N, L = nt.nodes.new, nt.links.new
    tc, sp, mr = N('ShaderNodeTexCoord'), N('ShaderNodeSeparateXYZ'), N('ShaderNodeMapRange')
    cr, bg, out = N('ShaderNodeValToRGB'), N('ShaderNodeBackground'), N('ShaderNodeOutputWorld')
    mr.inputs[1].default_value = -1; bg.inputs[1].default_value = w; e = cr.color_ramp.elements
    while len(e) > 1: e.remove(e[0])
    e[0].position, e[0].color = (stops[0][0] + 1) / 2, hexc(stops[0][1])
    for h, c in stops[1:]: e.new((h + 1) / 2).color = hexc(c)
    L(tc.outputs['Generated'], sp.inputs[0]); L(sp.outputs[2], mr.inputs[0]); L(mr.outputs[0], cr.inputs[0]); L(cr.outputs[0], bg.inputs[0]); L(bg.outputs[0], out.inputs[0])


def camera(c, to, fov=70):
    """Free camera; fov = vertical degrees, as Camera.FieldOfView."""
    d = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', d); bpy.context.scene.collection.objects.link(o)
    o.location = c; o.rotation_euler = (V(to) - V(c)).to_track_quat('-Z', 'Y').to_euler()
    d.clip_end = 60000; d.sensor_fit = 'VERTICAL'; d.angle_y = math.radians(fov); bpy.context.scene.camera = o
    return o


def game_camera(feet, face=90, zoom=12.5, down=14, side=0.0, turn=0.0, fov=70):
    """What the player really sees: `zoom` studs behind a figure whose feet are at `feet`, looking `down` degrees. Roblox's
    default is zoom 12.5, fov 70. side > 0 = over the shoulder (studs to the right); turn = the view turned to the right."""
    a, p = math.radians(face - turn), math.radians(down)
    f = V((math.cos(a) * math.cos(p), math.sin(a) * math.cos(p), -math.sin(p)))
    c = V(feet) + V((0, 0, 4.5)) - f * zoom + V((math.sin(a), -math.cos(a), 0)) * side
    return camera(c, c + f * 100, fov)


def sunset(direction, sky_color='#ffb469', w=3.5, disc=60):
    """A low sun the player looks towards: the disc, its warm light, and a soft fill from behind so nothing turns black.
    direction = (x, y) from the player to the sun. Use the sky's horizon colour; also for dawn and a bright moon."""
    d = V((*direction, 0)).normalized()
    ball(d * 1800 + V((0, 0, 150)), disc, glow('sundisc', '#fff3b0', 1.6), smooth=True, shadow=False)
    sun(-d - V((0, 0, .15)), sky_color, w); sun(d * .9 + V((0, 0, -.5)), '#ffd9c0', w * .45, 20)


def top_camera(c, width):
    """Plan view straight down, north up; width = studs across the picture. No fog() in a plan: it would hide everything."""
    o = camera((c[0], c[1], 2000), (c[0], c[1], 0)); o.rotation_euler = (0, 0, 0)
    o.data.type = 'ORTHO'; o.data.sensor_fit = 'HORIZONTAL'; o.data.ortho_scale = width
    return o


# ---------- notes on a plan ----------
def label(text, at, pin=None, color='#10262e', shift=0):
    """A name tag over the picture at a point of the scene, in any language; pin = the spot it points to, with a line;
    shift = lines of text to move it down (-1.5 = just above the point)."""
    LABELS.append((text, V(at), None if pin is None else V(pin), color, shift))


def walk(points, m, speed=16, gap=6, size=1.2, lift=0):
    """Dots along a way (x, y, z points) and returns its time in seconds: on foot (16 studs/s = Roblox's default) or at a
    vehicle's `speed`. lift = draw the dots that much higher, over roofs; the time stays that of the points."""
    up = V((0, 0, lift))
    far = left = 0.0
    for a, b in zip(points, points[1:]):
        a, b = V(a), V(b); d = (b - a).length
        while left <= d:
            cyl(a.lerp(b, left / d) + up, a.lerp(b, left / d) + up + V((0, 0, .4)), size, size, m, n=12, shadow=False); left += gap
        left -= d; far += d
    return far / speed


def scale_bar(at, studs, text=None):
    """A white bar `studs` long, starting at `at`, with its length written over it."""
    a = V((at[0], at[1], at[2] + 300)); m = glow('scalebar', '#ffffff')          # over everything: a plan has no perspective
    bar = box(a + V((studs / 2, 0, 0)), (studs, studs * .03, 1), m, bev=0); bar.visible_shadow = False
    for x in (0, studs): box(a + V((x, 0, 0)), (studs * .03, studs * .12, 1), m, bev=0).visible_shadow = False
    label(text or f'{studs} studs', a + V((studs / 2, 0, 0)), shift=-1.5)


def run():
    name, out, scale, samples, w, h, view = ARGS
    if name == '?':
        print('PICTURES ' + json.dumps(list(PICTURES)))
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PICTURES[name]()
    if view:          # --view: the same picture from a free camera, to find what overlaps or floats
        c, to = [[float(v) for v in p.split(',')] for p in view.split('>')]; camera(c, to); LABELS.clear()
    s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles
    c.samples = int(samples); c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'
    c.max_bounces, c.transparent_max_bounces, c.sample_clamp_indirect = 5, 24, 4
    pr = bpy.context.preferences.addons['cycles'].preferences
    device = 'CPU'
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            pr.compute_device_type = kind; pr.get_devices()
        except Exception:
            continue
        on = [d for d in pr.devices if d.type == kind]
        if on:
            for d in pr.devices: d.use = d in on
            c.device = 'GPU'; device = on[0].name
            break
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = round(int(w) * float(scale)), round(int(h) * float(scale)), 100
    s.view_settings.view_transform = 'Standard'; s.render.image_settings.file_format = 'PNG'; s.render.filepath = out
    bpy.context.view_layer.update()
    tags = []
    for text, at, pin, color, shift in LABELS:
        tag = {'text': text, 'color': color, 'shift': shift}
        for k, p in (('at', at), ('pin', pin)):
            if p is not None:
                x, y, _ = world_to_camera_view(s, s.camera, p); tag[k] = (x, 1 - y)
        tags.append(tag)
    with open(out + '.json', 'w', encoding='utf-8') as f: json.dump(tags, f, ensure_ascii=False)
    bpy.ops.render.render(write_still=True)
    print('INFO', device + ',', len(bpy.data.objects), 'objects')
