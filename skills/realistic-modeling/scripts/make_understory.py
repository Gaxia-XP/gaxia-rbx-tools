"""Understory plants (fern v2: narrow separate pinnae, fountain shape) (original procedural art): a forest fern and a leafy shrub as alpha-card meshes.

- textures/understory.png: 1024 RGBA atlas, 2x2 cells of 512. Cells 0-1: one fern frond each (pinnate:
  pinnae alternate along the rachis, every pinna cut into rounded pinnules, lance-shaped outline), base at
  the cell's left. Cells 2-3: a leafy twig (ovate pointed leaves with a midrib, alternate along the twig).
- fern.glb: 18 fronds from one crown. Each frond leaves the crown steeply and arches over (elevation eases
  from ~60 deg to about -25 deg at the tip, longer fronds arch further), folded into a shallow V along the
  rachis; inner fronds shorter and more upright. About 6 x 2.5 x 6 studs like the old template.
- bush.glb: leafy twig cards from inside an ellipsoid pointing outward (with an upward bias and a droop),
  normals pointing out from the bush centre so it shades as one soft mass. About 6.5 x 3.8 x 4.5.
Run: py make_understory.py  (not -I: it imports make_canopy from this folder)
"""
import math
import os
import random

from PIL import Image, ImageDraw

from make_canopy import norm, write_glb

HERE = os.path.dirname(os.path.abspath(__file__))
S = 2048
C = S // 2


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def frond(d, rng, ox, oy, shade):
    """Fern frond in the cell at (ox, oy): rachis left -> right. Pinnae are narrow, separate combs with
    scalloped edges and clear gaps between them (owner: v1 read as one broad leaf from a distance)."""
    n = 20
    rach = [(ox + C * (0.03 + 0.94 * i / n), oy + C * (0.5 + 0.025 * math.sin(i / n * 2.4))) for i in range(n + 1)]
    dark, lite = (30, 56, 20), (110, 150, 52)
    for i in range(1, n):
        t = i / n
        env = math.sin(math.pi * (0.05 + 0.92 * t)) ** 0.7 * (1 - 0.3 * t)  # lance outline
        for side in (-1, 1):
            f = (i + (0.5 if side > 0 else 0)) / n  # alternate: one side half a step further
            x = ox + C * (0.03 + 0.94 * f)
            y = oy + C * (0.5 + 0.025 * math.sin(f * 2.4))
            ln = C * 0.4 * env * rng.uniform(0.92, 1.06)
            if ln < 10:
                continue
            ang = math.radians(rng.uniform(62, 74))
            ux, uy = math.cos(ang), side * math.sin(ang)
            vx, vy = -uy, ux
            base_w = C * 0.024 * (0.6 + 0.4 * env)
            col = mix(dark, lite, min(1, 0.2 + 0.55 * t + rng.uniform(-0.08, 0.08)))
            col = tuple(int(c * shade * (0.65 + 0.35 * min(1, t * 2))) for c in col)
            edge_a, edge_b = [], []
            steps = 16
            for k in range(steps + 1):
                s_ = k / steps
                bend = 0.06 * ln * s_ * s_  # pinna tips curve toward the frond tip
                cx, cy = x + ux * ln * s_ + bend, y + uy * ln * s_
                w = base_w * (1 - s_) ** 0.8 * (1 + 0.28 * abs(math.sin(s_ * math.pi * max(3, ln / 28))))  # scallops
                edge_a.append((cx + vx * w, cy + vy * w))
                edge_b.append((cx - vx * w, cy - vy * w))
            d.polygon(edge_a + edge_b[::-1], fill=col + (255,))
            d.line([(x, y), (x + ux * ln * 0.85, y + uy * ln * 0.85)], fill=mix(col, (190, 210, 120), 0.18) + (255,), width=2)
    for a_, b_ in zip(rach, rach[1:]):
        d.line([a_, b_], fill=(64, 62, 30, 255), width=8)


def leaf(d, rng, x, y, ang, ln, col):
    """Ovate pointed leaf from its stalk at (x, y) along angle ang."""
    ux, uy = math.cos(ang), math.sin(ang)
    vx, vy = -uy, ux
    pts = []
    for k in range(13):
        s = k / 12
        w = ln * 0.32 * math.sin(math.pi * s) ** 0.8 * (1.1 - 0.4 * s)
        pts.append((x + ux * ln * s + vx * w, y + uy * ln * s + vy * w))
    for k in range(12, -1, -1):
        s = k / 12
        w = ln * 0.32 * math.sin(math.pi * s) ** 0.8 * (1.1 - 0.4 * s)
        pts.append((x + ux * ln * s - vx * w, y + uy * ln * s - vy * w))
    d.polygon(pts, fill=col + (255,))
    d.polygon([(x, y)] + pts[13:] + [(x + ux * ln, y + uy * ln)], fill=tuple(int(c * 0.78) for c in col) + (255,))  # shaded half
    d.line([(x, y), (x + ux * ln * 0.9, y + uy * ln * 0.9)], fill=mix(col, (200, 210, 150), 0.25) + (255,), width=3)


def twig(d, rng, ox, oy, shade):
    pts = [(ox + C * (0.03 + 0.92 * i / 10), oy + C * (0.52 + rng.uniform(-0.02, 0.02))) for i in range(11)]
    for a, b in zip(pts, pts[1:]):
        d.line([a, b], fill=(70, 52, 36, 255), width=8)
    greens = [(38, 70, 26), (56, 92, 34), (74, 112, 42), (90, 124, 48)]
    # side twigs carry leaves too
    for i in range(1, 9):
        x, y = pts[i]
        t = i / 10
        for side in (-1, 1):
            if rng.random() < 0.45:
                ex, ey = x + C * 0.16, y + side * C * 0.22 * (1 - t * 0.5)
                d.line([(x, y), (ex, ey)], fill=(70, 52, 36, 255), width=5)
                for k in range(3):
                    s = (k + 1) / 3
                    px, py = x + (ex - x) * s, y + (ey - y) * s
                    a = math.atan2(ey - y, ex - x) + side * rng.uniform(0.3, 0.9) * (-1) ** k
                    col = tuple(int(c * shade * rng.uniform(0.85, 1.1)) for c in rng.choice(greens))
                    leaf(d, rng, px, py, a, C * rng.uniform(0.1, 0.15), col)
    for i in range(1, 10):
        x, y = pts[i]
        for side in (-1, 1):
            a = side * rng.uniform(0.6, 1.2) + rng.uniform(-0.15, 0.15)
            col = rng.choice(greens)
            if rng.random() < 0.06:
                col = (122, 110, 52)  # an old yellowing leaf
            col = tuple(int(c * shade * rng.uniform(0.85, 1.1)) for c in col)
            leaf(d, rng, x, y, a, C * rng.uniform(0.12, 0.18), col)
    tip = pts[-1]
    leaf(d, rng, tip[0] - C * 0.04, tip[1], 0, C * 0.14, tuple(int(c * shade) for c in greens[2]))


def atlas():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    rng = random.Random(4)
    frond(d, rng, 0, 0, 1.0)
    frond(d, rng, C, 0, 0.86)
    twig(d, rng, 0, C, 1.0)
    twig(d, rng, C, C, 0.85)
    img = img.resize((1024, 1024), Image.LANCZOS)
    px = img.load()
    # transparent pixels take the average leaf colour so mips don't halo
    acc, cnt = [0, 0, 0], 0
    for y in range(0, 1024, 4):
        for x in range(0, 1024, 4):
            r, g, b, a = px[x, y]
            if a > 200:
                acc = [acc[0] + r, acc[1] + g, acc[2] + b]
                cnt += 1
    avg = tuple(int(v / cnt) for v in acc)
    bg = Image.new("RGBA", img.size, avg + (0,))
    bg.paste(img, (0, 0), img)
    alpha = img.getchannel("A")
    bg.putalpha(alpha)
    bg.save(os.path.join(HERE, "textures", "understory.png"))


class Mesh:
    def __init__(self):
        self.pos, self.nrm, self.uv, self.idx = [], [], [], []

    def strip(self, pts, side_dirs, width, fold, cell, normal_fn):
        """Card along centre points pts (3D); side_dirs[i] is the unit sideways vector at each point.
        Sides hang `fold` below the centre line; u runs base -> tip inside atlas cell `cell`."""
        cu, cv = (cell % 2) * 0.5, (cell // 2) * 0.5
        base = len(self.pos)
        segs = len(pts) - 1
        cf, sf = math.cos(fold), math.sin(fold)
        for i, (p, sd) in enumerate(zip(pts, side_dirs)):
            t = i / segs
            for s in (-1, 0, 1):
                h = width * 0.5 * s
                q = [p[0] + sd[0] * h * cf, p[1] + sd[1] * h * cf - abs(h) * sf, p[2] + sd[2] * h * cf]
                self.pos.append(q)
                self.nrm.append(normal_fn(q))
                self.uv.append([cu + 0.5 * (0.01 + 0.98 * t), cv + 0.5 * (0.5 - 0.47 * s)])
        for i in range(segs):
            for j in range(2):
                a = base + i * 3 + j
                self.idx.extend([a, a + 3, a + 1, a + 1, a + 3, a + 4])


def fern():
    rng = random.Random(7)
    m = Mesh()
    count = 22
    for k in range(count):
        yaw = k * 2 * math.pi / count + rng.uniform(-0.14, 0.14)
        inner = k % 3 == 0  # a third of the fronds: young, shorter, more upright
        ln = (2.5 if inner else 3.5) * rng.uniform(0.82, 1.15)
        e0 = math.radians(rng.uniform(70, 80) if inner else rng.uniform(60, 70))  # fountain: out, then over
        e1 = math.radians(rng.uniform(0, 15) if inner else rng.uniform(-32, -18))
        ax, az = math.sin(yaw), -math.cos(yaw)
        sd = (math.cos(yaw), 0, math.sin(yaw))
        pts, x, y = [], 0.12, 0.05
        segs = 6
        for i in range(segs + 1):
            pts.append((ax * x, y, az * x))
            e = e0 + (e1 - e0) * (i / segs) ** 1.1
            x += ln / segs * math.cos(e)
            y += ln / segs * math.sin(e)
        cell = rng.randrange(2)
        m.strip(pts, [sd] * len(pts), ln * 0.5, math.radians(24), cell,
                lambda q: norm([q[0] * 0.25, 1.0, q[2] * 0.25]))
    return m


def bush():
    """Leafy twig cards lying on two shells of an ellipsoid (outer + a filler shell), each card running
    along the surface with a slight outward lift, so the shrub reads as one rounded leafy mass; none
    underneath. Normals point out from the centre."""
    rng = random.Random(9)
    m = Mesh()
    R = (2.6, 1.5, 1.8)
    cy = 1.35
    golden = math.pi * (3 - math.sqrt(5))
    for shell, n, depth in ((0, 95, 0.92), (1, 45, 0.6)):
        for k in range(n):
            z = 1 - (k + 0.5) / n * 1.45  # down to ~25 deg below the equator
            r = math.sqrt(max(0.0, 1 - z * z))
            phi = k * golden + shell * 1.3 + rng.uniform(-0.25, 0.25)
            dx, dy, dz = r * math.cos(phi), z, r * math.sin(phi)
            d = depth * rng.uniform(0.9, 1.08)
            base = [dx * R[0] * d, cy + dy * R[1] * d, dz * R[2] * d]
            out = norm([dx / R[0], dy / R[1], dz / R[2]])
            rnd = norm([rng.uniform(-1, 1), rng.uniform(-0.3, 0.3), rng.uniform(-1, 1)])
            tan = norm([out[1] * rnd[2] - out[2] * rnd[1], out[2] * rnd[0] - out[0] * rnd[2], out[0] * rnd[1] - out[1] * rnd[0]])
            dirv = norm([tan[i] * 0.85 + out[i] * 0.35 + (0.15 if i == 1 else 0) for i in range(3)])
            side = norm([dirv[1] * out[2] - dirv[2] * out[1], dirv[2] * out[0] - dirv[0] * out[2], dirv[0] * out[1] - dirv[1] * out[0]])
            ln = rng.uniform(1.2, 1.6)
            pts = [(base[0] + dirv[0] * ln * t, base[1] + dirv[1] * ln * t - 0.15 * ln * t * t, base[2] + dirv[2] * ln * t)
                   for t in (0, 0.5, 1)]
            cell = 2 + rng.randrange(2)
            m.strip(pts, [side] * 3, ln * 0.9, math.radians(20), cell,
                    lambda q: norm([q[0] / R[0], (q[1] - cy) / R[1] + 0.3, q[2] / R[2]]))
    return m


if __name__ == "__main__":
    atlas()
    for name, mesh in (("fern", fern()), ("bush", bush())):
        mins, maxs = write_glb(os.path.join(HERE, name + ".glb"), mesh.pos, mesh.nrm, mesh.uv, mesh.idx)
        print(name, "tris", len(mesh.idx) // 3, "bounds", [round(maxs[i] - mins[i], 2) for i in range(3)],
              "min", [round(v, 2) for v in mins])
