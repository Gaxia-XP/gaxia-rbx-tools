"""Builds the realistic conifer canopy (original procedural mesh) as a GLB of alpha branch cards.

v5 (owner: branches must hang by gravity): see branch(). v4 layout (owner: v3 looked messy): ordered spruce tiers. Each tier spreads its branches evenly and is turned
by the golden angle from the tier below; a shorter tier sits halfway between, offset by half a branch. Every
branch is one smooth drooping curve carrying 1-3 consecutive sprays (no random twist), each spray a card
folded into a shallow V along its centre line so it has volume from the side. A ring of cards around the
trunk hides it; the spire is small sprays pointing up. UVs: one 2x2 atlas cell of textures/needles.png per
spray (spray base at the cell's left = trunk end). Normals lean up and out for soft volume shading.
Bounds about 19 x 28 x 21, so ForestScatter keeps its placement.
Run: py -I make_canopy.py  -> canopy.glb (+ prints triangle count and bounds)
"""
import json
import math
import os
import random
import struct

OUT = os.path.dirname(os.path.abspath(__file__))
HEIGHT = 26.0
BASE_R = 7.5
WHORLS = 15
SEED = 2411
GOLDEN = math.radians(137.5)
FOLD = math.radians(22)


def norm(v):
    l = math.sqrt(sum(c * c for c in v)) or 1
    return [c / l for c in v]


def build():
    rng = random.Random(SEED)
    pos, nrm, uv, idx = [], [], [], []

    def spray(yaw, pts, width, fold):
        """One spray card along centre-line points pts = [(r, y), ...] going outward along `yaw`; the two
        sides hang below the centre line by `fold` (twigs pulled down by their weight, like a roof)."""
        ax, az = math.sin(yaw), -math.cos(yaw)
        sx, sz = math.cos(yaw), math.sin(yaw)
        cell = rng.randrange(4)
        cu, cv = (cell % 2) * 0.5, (cell // 2) * 0.5
        cf, sf = math.cos(fold), math.sin(fold)
        n = norm([ax * 0.45, 0.85, az * 0.45])
        base = len(pos)
        segs = len(pts) - 1
        for i, (r, y) in enumerate(pts):
            t = i / segs
            for s in (-1, 0, 1):
                half = width * 0.5 * s
                pos.append([ax * r + sx * half * cf, y - abs(half) * sf, az * r + sz * half * cf])
                nrm.append(n)
                uv.append([cu + 0.5 * (0.01 + 0.98 * t), cv + 0.5 * (0.5 - 0.47 * s)])
        for i in range(segs):
            for j in range(2):
                a = base + i * 3 + j
                idx.extend([a, a + 3, a + 1, a + 1, a + 3, a + 4])

    def branch(yaw, y0, length, f, curtains=2):
        """A branch under its own weight. It leaves the trunk at an angle from 12 deg down (old, low) to
        35 deg up (young, high), sags like a cantilever beam under uniform load
        (SAG * L^4 * (t^4 - 4t^3 + 6t^2) / 3) and, like a real spruce, lifts its tip again (+0.6 * sag * t^4).
        1-3 consecutive sprays (8% overlap) lie along the curve, sides hanging down; `curtains` hanging
        spray cards under it fill the space down to the next tier (owner compared to real spruce photos)."""
        ang = math.radians(-12 + 47 * f)
        sag = 0.0004 * length ** 4
        def at(t):
            return (0.2 + length * math.cos(ang) * t,
                    y0 + length * math.sin(ang) * t - sag * (t ** 4 - 4 * t ** 3 + 6 * t ** 2) / 3 + 0.6 * sag * t ** 4)
        pieces = 1 if length < 3.5 else (2 if length < 6.5 else 3)
        fold = math.radians(30 + min(15, sag * 5))
        for k in range(pieces):
            a = max(0.0, k / pieces - 0.08)
            b = (k + 1) / pieces
            seg_len = length * (b - a)
            segs = 2 if seg_len > 3.0 else 1
            pts = [at(a + (b - a) * i / segs) for i in range(segs + 1)]
            spray(yaw, pts, seg_len * (1.25 - 0.15 * k), fold)
        for c in range(curtains):
            t = 0.35 + 0.45 * (c + rng.uniform(0.2, 0.8)) / curtains
            r, y = at(t)
            hl = min(3.4, 1.1 + length * 0.3) * rng.uniform(0.85, 1.15)
            hang(yaw + rng.uniform(-0.1, 0.1), r, y + 0.15, hl, hl * 1.1, c % 2 == 0)

    def hang(yaw, r, y, length, width, along):
        """Twigs hanging under a branch like a curtain (spray base at the branch, tip pointing down). The
        card's width runs along the branch (along=True) or across it, so curtains show from every side."""
        ax, az = math.sin(yaw), -math.cos(yaw)
        sx, sz = math.cos(yaw), math.sin(yaw)
        wx, wz = (ax, az) if along else (sx, sz)
        cell = rng.randrange(4)
        cu, cv = (cell % 2) * 0.5, (cell // 2) * 0.5
        cx, cz = ax * r, az * r
        base = len(pos)
        for i, (dy, out) in enumerate(((0.0, 0.0), (-length, length * 0.15))):
            for s_ in (-1, 1):
                pos.append([cx + ax * out + wx * width * 0.5 * s_, y + dy, cz + az * out + wz * width * 0.5 * s_])
                nrm.append(norm([ax, 0.5, az]))
                uv.append([cu + 0.5 * (0.01 + 0.98 * i), cv + 0.5 * (0.5 - 0.47 * s_)])
        idx.extend([base, base + 2, base + 1, base + 1, base + 2, base + 3])

    def wrap(yaw, y0, h, radius=1.2, w=2.6):
        """Upright card tangent to the trunk at `radius`, leaning out at the top."""
        ax, az = math.sin(yaw), -math.cos(yaw)
        tx, tz = math.cos(yaw), math.sin(yaw)
        cell = rng.randrange(4)
        cu, cv = (cell % 2) * 0.5, (cell // 2) * 0.5
        base = len(pos)
        for i, (y, r) in enumerate(((y0, radius), (y0 + h, radius + h * 0.27))):
            for s in (-1, 1):
                pos.append([ax * r + tx * w * 0.5 * s, y, az * r + tz * w * 0.5 * s])
                nrm.append(norm([ax, 0.4, az]))
                uv.append([cu + 0.5 * (0.5 + 0.49 * s), cv + 0.5 * (0.03 + 0.94 * i)])
        idx.extend([base, base + 2, base + 1, base + 1, base + 2, base + 3])

    top = HEIGHT - 3.0  # tiers stop here; the spire covers the rest
    step = (top - 0.8) / (WHORLS - 1)
    phase = 0.0
    for k in range(WHORLS):
        f = k / (WHORLS - 1)                     # 0 bottom .. 1 top
        y0 = 0.8 + f * (top - 0.8)
        reach = BASE_R * (1 - f) ** 0.95 + 1.0
        count = max(6, round(10 - 4 * f))
        phase += GOLDEN
        for b in range(count):
            yaw = phase + b * 2 * math.pi / count + rng.uniform(-0.15, 0.15)
            ln = reach * rng.uniform(0.78, 1.08)  # uneven, like a real crown edge
            branch(yaw, y0 + rng.uniform(-0.15, 0.15), ln, f, 3 if ln > 5 else (2 if ln > 2.5 else 1))
        if k < WHORLS - 1:  # shorter tier halfway up, between the branches above
            mid = max(3, count - 2)
            for b in range(mid):
                yaw = phase + (b + 0.5) * 2 * math.pi / mid + rng.uniform(-0.15, 0.15)
                branch(yaw, y0 + step * 0.5, reach * rng.uniform(0.5, 0.7), f, 1)
        if f < 0.8:  # ring around the trunk
            for b in range(3):
                wrap(phase + b * 2 * math.pi / 3, y0 - 0.9, 2.2)
    # spire: small sprays pointing up, turning by the golden angle, narrowing to the tip
    for k in range(6):
        y0 = top - 1.0 + k * 0.6
        size = 2.1 - k * 0.3
        for b in range(4):
            yaw = k * GOLDEN + b * math.pi / 2
            ln = size * 0.6
            spray(yaw, [(0.05, y0), (0.05 + ln * 0.55, y0 + ln * 0.85)], size * 0.55, math.radians(12))
    return pos, nrm, uv, idx


def write_glb(path, pos, nrm, uv, idx):
    mins = [min(p[i] for p in pos) for i in range(3)]
    maxs = [max(p[i] for p in pos) for i in range(3)]
    blob = b"".join(struct.pack("<3f", *p) for p in pos)
    o_n = len(blob)
    blob += b"".join(struct.pack("<3f", *n) for n in nrm)
    o_t = len(blob)
    blob += b"".join(struct.pack("<2f", *t) for t in uv)
    o_i = len(blob)
    blob += struct.pack("<%dI" % len(idx), *idx)
    while len(blob) % 4:
        blob += b"\0"
    nv = len(pos)
    gltf = {
        "asset": {"version": "2.0", "generator": "make_canopy.py"},
        "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "PineCanopy"}],
        "materials": [{"name": "Needles", "doubleSided": True, "alphaMode": "MASK",
                       "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 1}}],
        "meshes": [{"name": "PineCanopy", "primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
                                                          "indices": 3, "material": 0}]}],
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": o_n, "target": 34962},
            {"buffer": 0, "byteOffset": o_n, "byteLength": o_t - o_n, "target": 34962},
            {"buffer": 0, "byteOffset": o_t, "byteLength": o_i - o_t, "target": 34962},
            {"buffer": 0, "byteOffset": o_i, "byteLength": len(idx) * 4, "target": 34963},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": nv, "type": "VEC3", "min": mins, "max": maxs},
            {"bufferView": 1, "componentType": 5126, "count": nv, "type": "VEC3"},
            {"bufferView": 2, "componentType": 5126, "count": nv, "type": "VEC2"},
            {"bufferView": 3, "componentType": 5125, "count": len(idx), "type": "SCALAR"},
        ],
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    while len(js) % 4:
        js += b" "
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        fh.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        fh.write(struct.pack("<II", len(blob), 0x004E4942) + blob)
    return mins, maxs


if __name__ == "__main__":  # make_understory.py imports write_glb
    pos, nrm, uv, idx = build()
    mins, maxs = write_glb(os.path.join(OUT, "canopy.glb"), pos, nrm, uv, idx)
    print("tris", len(idx) // 3, "verts", len(pos))
    print("bounds", [round(maxs[i] - mins[i], 2) for i in range(3)], "min", [round(m, 2) for m in mins])
