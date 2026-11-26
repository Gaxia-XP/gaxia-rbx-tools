"""Rocks and a fallen log (original procedural art) for the forest floor.

- textures/rock_color.png / rock_normal.png: 1024 atlas, 2x2 cells of 512, no tiling inside a cell:
  0 bare granite, 1 granite with patchy moss, 2 moss cushion over rock, 3 darker damp granite (undersides).
- rockA.glb (boulder, ~7 x 3.9 x 5.7) and rockB.glb (low slab pair, ~5 x 2.3 x 3.6): a noisy icosphere,
  chiselled by random planar cuts (flat broken faces with sharp edges), bottom flattened into the ground.
  Box mapping per triangle (dominant normal axis, whole rock fits one cell); the cell follows the face's
  slope, so moss sits only on top. Normals smoothed under 35 deg, hard at the cut edges.
- log.glb: fallen spruce log ~14 long along +Y, slight bend and taper, uneven radius, jagged broken ends,
  3 broken branch stubs. UV u along the log, v around it (6 studs per tile), for the PineBark images
  (plates run along image X), so no new texture is needed.
Run: py make_rocks.py   (imports write_glb from make_canopy.py)
"""
import math
import os
import random

import numpy as np
from PIL import Image

from make_canopy import write_glb

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, "textures")


# ---------- textures ----------
def noise(n, rng, scale, power):
    f = np.sqrt(np.fft.fftfreq(n)[None, :] ** 2 + np.fft.fftfreq(n)[:, None] ** 2) * n / scale
    f[0, 0] = 1
    amp = 1 / f ** power
    amp[0, 0] = 0
    field = np.real(np.fft.ifft2(amp * np.exp(1j * rng.uniform(0, 2 * np.pi, (n, n)))))
    return (field - field.min()) / (field.max() - field.min())


def textures():
    rng = np.random.default_rng(21)
    n = 512
    cells_c, cells_h = [], []
    big, mid, fine = noise(n, rng, 120, 1.5), noise(n, rng, 30, 1.2), noise(n, rng, 4, 0.9)
    cracks = noise(n, rng, 60, 1.3)
    crack = np.clip(1 - np.abs(cracks - 0.5) * 30, 0, 1)  # thin dark lines along a noise level set
    speck = (noise(n, rng, 2, 0.5) > 0.82).astype(np.float32)  # dark mica/feldspar specks
    lich = np.clip((noise(n, rng, 20, 1.2) - 0.7) * 6, 0, 1)
    h_rock = big * 0.4 + mid * 0.35 + fine * 0.25 - crack * 0.5
    g = 0.42 + 0.22 * big + 0.16 * mid + 0.12 * fine
    rock = np.dstack([g * 0.98, g * 0.96, g * 0.92]) * 255  # light warm grey granite
    rock = rock * (1 - 0.55 * crack[..., None]) * (1 - 0.35 * speck[..., None])
    rock = rock * (1 - lich[..., None] * 0.3) + np.array([150, 160, 120]) * lich[..., None] * 0.3
    rock *= 0.56  # granite reads too bright in-game otherwise
    moss_n = noise(n, rng, 10, 1.0)
    moss_col = (np.array([34, 50, 20]) + (np.array([78, 98, 36]) - np.array([34, 50, 20])) * moss_n[..., None])
    patches = noise(n, rng, 80, 1.6)
    for k, cover in enumerate((0.0, 0.45, 0.85, 0.0)):
        if cover == 0:
            m = np.zeros((n, n))
        else:
            m = np.clip((patches + cover - 1.0) * 6 + (moss_n - 0.5), 0, 1)
        col = rock * (1 - m[..., None]) + moss_col * m[..., None]
        h = h_rock * (1 - m) + (0.6 + 0.4 * moss_n) * m
        if k == 3:
            col = col * 0.62 + np.array([10, 12, 8])  # damp underside
        cells_c.append(col)
        cells_h.append(h)
    atlas = np.zeros((1024, 1024, 3))
    hgt = np.zeros((1024, 1024))
    for k in range(4):
        y, x = (k // 2) * n, (k % 2) * n
        atlas[y:y + n, x:x + n] = cells_c[k]
        hgt[y:y + n, x:x + n] = cells_h[k]
    Image.fromarray(np.clip(atlas, 0, 255).astype(np.uint8)).save(os.path.join(TEX, "rock_color.png"))
    s = 5.0
    gx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * s
    gy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * s
    nrm = np.dstack([-gx, gy, np.ones_like(hgt)])
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(TEX, "rock_normal.png"))


# ---------- rock mesh ----------
def icosphere(sub):
    t = (1 + 5 ** 0.5) / 2
    v = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
         (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    v = [np.array(p, float) / np.linalg.norm(p) for p in v]
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6),
         (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10),
         (8, 6, 7), (9, 8, 1)]
    for _ in range(sub):
        cache, nf = {}, []

        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache:
                p = v[a] + v[b]
                v.append(p / np.linalg.norm(p))
                cache[k] = len(v) - 1
            return cache[k]
        for a, b, c in f:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            nf += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        f = nf
    return np.array(v), f


def rock(seed, size, cuts, bottom=0.35):
    rng = random.Random(seed)
    v, faces = icosphere(4)
    waves = [(np.array([rng.gauss(0, 1) for _ in range(3)]), rng.uniform(1.5, 4.5), rng.uniform(0, 6.3)) for _ in range(9)] + [(np.array([rng.gauss(0, 1) for _ in range(3)]), rng.uniform(7, 12), rng.uniform(0, 6.3)) for _ in range(6)]
    out = []
    for p in v:
        d = sum(math.sin(float(np.dot(w / np.linalg.norm(w), p)) * fq + ph) / fq for w, fq, ph in waves)
        out.append(p * (1 + 0.3 * d))
    v = np.array(out)
    for _ in range(cuts):  # chisel: flatten everything beyond a random plane onto it
        nrm = np.array([rng.gauss(0, 1), rng.uniform(-0.2, 1.0), rng.gauss(0, 1)])
        nrm /= np.linalg.norm(nrm)
        dist = rng.uniform(0.45, 0.8)
        s = v @ nrm
        v -= np.outer(np.clip(s - dist, 0, None) * 0.97, nrm)
    v *= np.array(size) / 2 / np.abs(v).max(axis=0)
    floor = v[:, 1].min() + size[1] * bottom
    v[:, 1] = np.maximum(v[:, 1], floor)  # flat bottom, sunk into the ground
    v[:, 1] -= floor
    return v, faces


def rock_mesh(v, faces):
    """Split vertices per triangle (box mapping), smooth normals under 35 deg."""
    fn = []
    for a, b, c in faces:
        n = np.cross(v[b] - v[a], v[c] - v[a])
        l = np.linalg.norm(n)
        fn.append(n / l if l > 1e-9 else np.array([0, 1, 0.0]))
    adj = {}
    for i, f in enumerate(faces):
        for k in f:
            adj.setdefault(k, []).append(i)
    lo, hi = v.min(axis=0), v.max(axis=0)
    span = (hi - lo).max()
    pos, nrm, uv, idx = [], [], [], []
    rng = np.random.default_rng(5)
    waves = [(rng.normal(size=3), rng.uniform(0.6, 1.6), rng.uniform(0, 6.3)) for _ in range(5)]
    for i, (a, b, c) in enumerate(faces):
        n = fn[i]
        ctr = (v[a] + v[b] + v[c]) / 3
        wob = sum(math.sin(float(w @ ctr) * f + ph) for w, f, ph in waves) / 5
        ny = n[1] + 0.35 * wob  # moss edge follows the slope but wanders
        cell = 2 if ny > 0.6 else (1 if ny > 0.25 else (3 if n[1] < -0.35 else 0))
        ax = int(np.argmax(np.abs(n)))
        cu, cv = (cell % 2) * 0.5, (cell // 2) * 0.5
        for k in (a, b, c):
            p = v[k]
            sm = sum(fn[j] for j in adj[k] if np.dot(fn[j], n) > math.cos(math.radians(35)))
            sm = sm / np.linalg.norm(sm)
            q = (p - lo) / span
            u, w = {0: (q[2], q[1]), 1: (q[0], q[2]), 2: (q[0], q[1])}[ax]
            pos.append(list(p))
            nrm.append(list(sm))
            uv.append([cu + 0.02 + 0.46 * u, cv + 0.02 + 0.46 * (1 - w)])
        base = len(pos) - 3
        idx += [base, base + 1, base + 2]
    return pos, nrm, uv, idx


# ---------- log mesh ----------
def log_mesh():
    rng = random.Random(14)
    L, R, sides, rings = 14.0, 0.8, 14, 22
    pos, nrm, uv, idx = [], [], [], []
    bumps = [(rng.uniform(0, 6.28), rng.uniform(1, 3), rng.uniform(0.03, 0.07)) for _ in range(5)]

    def centre(t):  # gentle bend in x
        return np.array([0.35 * math.sin(math.pi * t), 0.0, 0.0])

    def radius(t, a):
        r = R * (1.08 - 0.22 * t)
        r *= 1 + sum(amp * math.sin(a * k + ph + t * 6) for ph, k, amp in bumps)
        return r
    # jagged broken ends: each side's ring position along the log varies
    end0 = [rng.uniform(0.0, 0.025) for _ in range(sides)]
    end1 = [rng.uniform(0.975, 1.0) for _ in range(sides)]
    grid = []
    for i in range(rings + 1):
        row = []
        for j in range(sides + 1):
            jj = j % sides
            t = i / rings
            t = end0[jj] + (end1[jj] - end0[jj]) * t if i in (0, rings) else t
            a = 2 * math.pi * j / sides
            c = centre(t)
            r = radius(t, a)
            p = c + np.array([math.cos(a) * r, (t - 0.5) * L, math.sin(a) * r])
            n = np.array([math.cos(a), 0, math.sin(a)])
            pos.append(list(p))
            nrm.append(list(n))
            uv.append([t * L / 6, j / sides * (2 * math.pi * R) / 6])
            row.append(len(pos) - 1)
        grid.append(row)
    for i in range(rings):
        for j in range(sides):
            a, b, c, d = grid[i][j], grid[i][j + 1], grid[i + 1][j], grid[i + 1][j + 1]
            idx += [a, c, b, b, c, d]
    # end caps: dark broken wood, fan to a recessed centre
    for i, sgn in ((0, -1), (rings, 1)):
        ring = grid[i][:sides]
        cpos = np.mean([pos[k] for k in ring], axis=0) + np.array([0, -sgn * 0.15, 0])
        base = len(pos)
        pos.append(list(cpos))
        nrm.append([0, sgn, 0])
        uv.append([0.05, 0.05])
        for k in ring:
            pos.append(pos[k])
            nrm.append([0, sgn, 0])
            uv.append([0.05 + rng.uniform(0, 0.08), 0.05 + rng.uniform(0, 0.08)])
        for j in range(sides):
            a, b = base + 1 + j, base + 1 + (j + 1) % sides
            idx += [base, b, a] if sgn > 0 else [base, a, b]
    # broken branch stubs
    for t, a in ((0.3, 1.2), (0.55, 3.6), (0.75, 0.4)):
        c = centre(t) + np.array([0, (t - 0.5) * L, 0])
        d = np.array([math.cos(a), 0.35, math.sin(a)])
        d /= np.linalg.norm(d)
        side = np.cross(d, [0, 1, 0])
        side /= np.linalg.norm(side)
        up = np.cross(side, d)
        r0, ln = 0.16, rng.uniform(0.6, 1.0)
        base = len(pos)
        for s in range(2):
            for j in range(7):
                ang = 2 * math.pi * j / 6
                rr = r0 * (1 - 0.35 * s)
                off = side * math.cos(ang) * rr + up * math.sin(ang) * rr
                p = c + d * (R * 0.7 + ln * s) + off
                pos.append(list(p))
                nrm.append(list(off / rr))
                uv.append([j / 6 * 0.3, s * 0.3])
        for j in range(6):
            a0, b0, a1, b1 = base + j, base + j + 1, base + 7 + j, base + 7 + j + 1
            idx += [a0, a1, b0, b0, a1, b1]
    return pos, nrm, uv, idx


if __name__ == "__main__":
    textures()
    for name, (seed, size, cuts) in (("rockA", (3, (7.0, 3.9, 5.7), 7)), ("rockB", (8, (5.0, 2.3, 3.6), 9))):
        v, f = rock(seed, size, cuts)
        p, n, u, i = rock_mesh(v, f)
        mins, maxs = write_glb(os.path.join(HERE, name + ".glb"), p, n, u, i)
        print(name, "tris", len(i) // 3, "bounds", [round(maxs[k] - mins[k], 2) for k in range(3)])
    p, n, u, i = log_mesh()
    mins, maxs = write_glb(os.path.join(HERE, "log.glb"), p, n, u, i)
    print("log tris", len(i) // 3, "bounds", [round(maxs[k] - mins[k], 2) for k in range(3)])
