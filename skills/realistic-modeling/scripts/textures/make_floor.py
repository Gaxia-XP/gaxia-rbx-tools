"""Paints the spruce forest floor textures (original procedural art).

- litter_color.png / litter_normal.png: 1024 tileable needle litter (dead spruce needles over dark soil, moss
  showing through). Every stroke is drawn again shifted by the tile size near an edge, so the tile wraps.
  Used as the MaterialVariant over terrain Ground.
- litter_cards.png: 1024 RGBA atlas, 2x2 cells of 512 lying flat on the ground: 0 fallen twig, 1 spruce cones,
  2 patch of reddish fresh needles, 3 moss clump. Cut out with alpha.
- contact_shadow.png: 256 soft dark blob for under rocks, logs and trunk bases.
- floor_preview.png: the litter tiled with the cards on top at game scale (not uploaded).
Run: py -I make_floor.py
"""
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.dirname(os.path.abspath(__file__))
S = 2048  # paint size, saved at 1024
NEEDLES = [(100, 64, 36), (122, 82, 48), (88, 72, 56), (64, 46, 30), (136, 96, 58), (78, 58, 42)]


def periodic_noise(n, rng, scale, power):
    f = np.sqrt(np.fft.fftfreq(n)[None, :] ** 2 + np.fft.fftfreq(n)[:, None] ** 2) * scale
    f[0, 0] = 1
    amp = 1 / f ** power
    amp[f < 0.01 * scale] = 0
    field = np.real(np.fft.ifft2(amp * np.exp(1j * rng.uniform(0, 2 * np.pi, (n, n)))))
    return (field - field.min()) / (field.max() - field.min())


def litter():
    rng = random.Random(5)
    nrng = np.random.default_rng(5)
    small = 512
    moss = np.array(Image.fromarray((periodic_noise(small, nrng, 3.0, 1.4) * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC)) / 255.0
    soil = np.array(Image.fromarray((periodic_noise(small, nrng, 6.0, 1.0) * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC)) / 255.0
    base = np.array([36, 27, 19], np.float32) * (0.8 + 0.4 * soil[..., None])
    m = np.clip((moss - 0.62) * 5, 0, 1)[..., None]
    base = base * (1 - m) + np.array([58, 70, 34], np.float32) * m
    col = Image.fromarray(base.astype(np.uint8)).convert("RGB")
    hgt = Image.fromarray((soil * 40).astype(np.uint8))
    dc, dh = ImageDraw.Draw(col), ImageDraw.Draw(hgt)
    # needles are thinner on moss: skip most strokes where moss shows
    count = 52000
    for k in range(count):
        x, y = rng.uniform(0, S), rng.uniform(0, S)
        if moss[int(y) % S, int(x) % S] > 0.7 and rng.random() < 0.8:
            continue
        a = rng.uniform(0, math.pi)
        ln = rng.uniform(18, 40)
        dx, dy = math.cos(a) * ln / 2, math.sin(a) * ln / 2
        layer = k / count  # later strokes sit on top: higher and lighter
        c = rng.choice(NEEDLES)
        shade = 0.6 + 0.5 * layer
        c = tuple(min(255, int(v * shade)) for v in c)
        h = int(60 + 190 * layer)
        w = rng.choice((3, 4, 4, 5))
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                px, py = x + ox, y + oy
                if -ln < px < S + ln and -ln < py < S + ln:
                    dc.line([(px - dx, py - dy), (px + dx, py + dy)], fill=c, width=w)
                    dh.line([(px - dx, py - dy), (px + dx, py + dy)], fill=h, width=w)
    # a few small twigs
    for k in range(70):
        x, y, a = rng.uniform(0, S), rng.uniform(0, S), rng.uniform(0, math.pi)
        ln = rng.uniform(60, 160)
        dx, dy = math.cos(a) * ln / 2, math.sin(a) * ln / 2
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                px, py = x + ox, y + oy
                dc.line([(px - dx, py - dy), (px + dx, py + dy)], fill=(62, 52, 44), width=7)
                dh.line([(px - dx, py - dy), (px + dx, py + dy)], fill=255, width=7)
    col = col.resize((1024, 1024), Image.LANCZOS)
    col.save(os.path.join(OUT, "litter_color.png"))
    h = np.array(hgt.resize((1024, 1024), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.8))).astype(np.float32) / 255
    strength = 4.0
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nrm = np.dstack([-gx, gy, np.ones_like(h)])
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUT, "litter_normal.png"))
    return col


def blob_mask(rng, cx, cy, r, lobes=7):
    """Irregular round outline: radius wobbles with a few sine lobes."""
    ph = [rng.uniform(0, 6.28) for _ in range(3)]
    pts = []
    for i in range(64):
        t = i / 64 * 2 * math.pi
        rr = r * (1 + 0.18 * math.sin(lobes * t + ph[0]) + 0.1 * math.sin(3 * t + ph[1]) + 0.06 * math.sin(11 * t + ph[2]))
        pts.append((cx + math.cos(t) * rr, cy + math.sin(t) * rr))
    return pts


def needle(d, rng, x, y, ln, cols, w=4, ang=None):
    a = rng.uniform(0, math.pi) if ang is None else ang
    dx, dy = math.cos(a) * ln / 2, math.sin(a) * ln / 2
    d.line([(x - dx, y - dy), (x + dx, y + dy)], fill=rng.choice(cols) + (255,), width=w)


def cards():
    C = S // 2
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    rng = random.Random(9)
    # 0: fallen twig, grey dead wood with side twigs and a few clinging needles
    ox, oy = 0, 0
    pts = [(ox + C * 0.06, oy + C * 0.62)]
    for i in range(1, 9):
        t = i / 8
        pts.append((ox + C * (0.06 + 0.88 * t), oy + C * (0.62 - 0.3 * t + rng.uniform(-0.03, 0.03))))
    for (a, b) in zip(pts, pts[1:]):
        d.line([a, b], fill=(78, 66, 56, 255), width=16)
        d.line([a, b], fill=(104, 90, 76, 255), width=6)
    for i in range(1, 8):
        x, y = pts[i]
        for side in (-1, 1):
            if rng.random() < 0.35:
                continue
            a = -0.33 + side * rng.uniform(0.6, 1.0)
            ln = C * rng.uniform(0.12, 0.25) * (1 - i / 10)
            ex, ey = x + math.cos(a) * ln, y + math.sin(a) * ln
            d.line([(x, y), (ex, ey)], fill=(84, 70, 58, 255), width=7)
            for k in range(int(ln / 14)):
                t = k / max(1, int(ln / 14))
                if rng.random() < 0.6:
                    needle(d, rng, x + (ex - x) * t, y + (ey - y) * t, rng.uniform(18, 30), NEEDLES, 4,
                           a + side * rng.uniform(0.5, 1.0))
    for k in range(160):
        needle(d, rng, ox + C * rng.uniform(0.1, 0.9), oy + C * rng.uniform(0.25, 0.75), rng.uniform(18, 34), NEEDLES)
    # 1: spruce cones (long, scaled) among needles
    ox, oy = C, 0
    for k in range(220):
        r = rng.uniform(0, C * 0.42)
        a = rng.uniform(0, 6.28)
        needle(d, rng, ox + C / 2 + math.cos(a) * r, oy + C / 2 + math.sin(a) * r, rng.uniform(18, 34), NEEDLES)
    for (cx, cy, ang, ln) in ((0.38, 0.4, 0.4, 0.42), (0.62, 0.62, -0.7, 0.36), (0.42, 0.72, 1.9, 0.28)):
        cx, cy, ln = ox + C * cx, oy + C * cy, C * ln
        ux, uy = math.cos(ang), math.sin(ang)
        vx, vy = -uy, ux
        wid = ln * 0.34

        def half(t):  # cigar outline: blunt base (t=0), rounded tip (t=1)
            return wid * 0.5 * max(0.0, math.sin(math.pi * (0.08 + 0.86 * t))) ** 0.6

        outline = [(cx + ux * ln * (t - 0.5) + vx * half(t) * sd, cy + uy * ln * (t - 0.5) + vy * half(t) * sd)
                   for sd, ts in ((1, [i / 20 for i in range(21)]), (-1, [1 - i / 20 for i in range(21)])) for t in ts]
        d.polygon(outline, fill=(64, 40, 24, 255))
        rows = 16
        for i in range(rows, 0, -1):  # tip first, so scales nearer the base overlap them
            t = (i - 0.5) / rows
            px, py = cx + ux * ln * (t - 0.5), cy + uy * ln * (t - 0.5)
            hw = half(t)
            cols_ = 4
            for j in range(cols_):
                s_ = (j + 0.5 * (i % 2)) / cols_ * 2 - 1 + 0.5 / cols_
                if abs(s_) > 0.85:
                    continue
                sx, sy = px + vx * hw * s_, py + vy * hw * s_
                a_, b_ = ln / rows * 0.95, hw / cols_ * 1.25  # along, across
                shade = 0.8 + 0.3 * (1 - abs(s_)) + rng.uniform(-0.06, 0.06)
                fill = tuple(int(v * shade) for v in (128, 84, 48)) + (255,)
                pts = []
                for k in range(12):  # half-ellipse: the free edge points toward the base
                    q = math.pi * k / 11
                    al, ac = -math.sin(q) * a_, math.cos(q) * b_
                    pts.append((sx + ux * al + vx * ac, sy + uy * al + vy * ac))
                pts.append((sx + ux * a_ * 0.4, sy + uy * a_ * 0.4))
                d.polygon(pts, fill=fill, outline=(52, 32, 18, 255))
        d.line([(cx - ux * ln * 0.5, cy - uy * ln * 0.5), (cx - ux * ln * 0.6, cy - uy * ln * 0.6)], fill=(70, 50, 34, 255), width=8)
    # 2: patch of fresh reddish needles (variation on the plain litter)
    ox, oy = 0, C
    mask = Image.new("L", (C, C), 0)
    ImageDraw.Draw(mask).polygon(blob_mask(rng, C / 2, C / 2, C * 0.38), fill=255)
    mask = np.array(mask.filter(ImageFilter.GaussianBlur(30))) / 255.0
    red = [(128, 74, 42), (142, 86, 50), (108, 64, 38), (96, 60, 38)]
    for k in range(5200):
        x, y = rng.uniform(0, C), rng.uniform(0, C)
        if rng.random() > mask[int(y) % C, int(x) % C] * 1.4:
            continue
        needle(d, rng, ox + x, oy + y, rng.uniform(18, 36), red, rng.choice((3, 4, 5)))
    # 3: moss clump, soft-edged green cushion with speckles
    ox, oy = C, C
    nrng = np.random.default_rng(3)
    tex = periodic_noise(C, nrng, 40.0, 0.6)
    big = periodic_noise(C, nrng, 4.0, 1.2)
    dark, lite = np.array([30, 40, 18], np.float32), np.array([78, 92, 40], np.float32)
    t = np.clip(tex * 0.6 + big * 0.6 - 0.1, 0, 1)[..., None]
    rgb = dark + (lite - dark) * t
    yy, xx = np.mgrid[0:C, 0:C] / C - 0.5
    r = np.sqrt(xx * xx + yy * yy) / 0.42  # 1 at the edge of the cushion
    alpha = np.clip((1 - r) * 3 + (big - 0.5) * 2.4 + (tex - 0.5) * 1.2, 0, 1)
    moss = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    img.alpha_composite(Image.fromarray(moss, "RGBA"), (ox, oy))
    for k in range(60):  # a few needles fallen on the moss
        needle(d, rng, ox + C * rng.uniform(0.25, 0.75), oy + C * rng.uniform(0.25, 0.75), rng.uniform(18, 30), NEEDLES)
    out = img.resize((1024, 1024), Image.LANCZOS)
    a = np.array(out).astype(np.float32)
    m = a[..., 3] > 8
    a[~m, :3] = a[m][:, :3].mean(axis=0)
    out = Image.fromarray(a.astype(np.uint8))
    out.save(os.path.join(OUT, "litter_cards.png"))
    return out


def shadow():
    n = 256
    y, x = np.mgrid[0:n, 0:n] / (n - 1) * 2 - 1
    r = np.sqrt(x * x + y * y)
    a = np.clip(1 - r, 0, 1) ** 1.6 * 0.75
    img = np.dstack([np.full((n, n, 3), 8, np.float32), a[..., None] * 255]).astype(np.uint8)
    Image.fromarray(img, "RGBA").save(os.path.join(OUT, "contact_shadow.png"))


def preview(col, atlas):
    """Two litter tiles each way (12 studs at 6 studs per tile) with cards at their game sizes."""
    px = 1024 / 6  # pixels per stud in the preview
    tile = col.resize((1024, 1024))
    pv = Image.new("RGBA", (2048, 2048))
    for i in range(2):
        for j in range(2):
            pv.paste(tile, (i * 1024, j * 1024))
    cells = [atlas.crop(((k % 2) * 512, (k // 2) * 512, (k % 2) * 512 + 512, (k // 2) * 512 + 512)) for k in range(4)]
    sizes = [4.0, 1.6, 6.0, 5.0]
    rng = random.Random(1)
    for k, (x, y) in [(2, (400, 500)), (3, (1500, 400)), (0, (900, 1300)), (1, (1600, 1500)), (3, (300, 1600)), (1, (700, 900)), (0, (1500, 900))]:
        s = int(sizes[k] * px)
        c = cells[k].resize((s, s)).rotate(rng.uniform(0, 360), expand=True)
        pv.alpha_composite(c, (int(x - c.width / 2), int(y - c.height / 2)))
    pv.convert("RGB").resize((1024, 1024)).save(os.path.join(os.path.dirname(OUT), "floor_preview.png"))


col = litter()
atlas = cards()
shadow()
preview(col, atlas)
print("ok")
