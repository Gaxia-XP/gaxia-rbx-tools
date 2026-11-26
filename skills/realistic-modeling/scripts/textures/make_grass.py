"""Paints the grass-card textures (512x512 RGBA, transparent background) used by the decal grass.

Original procedural art: tapered, curved blades with a dark-root to light-tip gradient, painted at 2x
and downsampled for soft edges. Run: python -I make_grass.py  -> grass_a.png .. grass_d.png here.
"""
import math
import os
import random

from PIL import Image, ImageDraw

S = 1024  # paint size; saved at 512
OUT = os.path.dirname(os.path.abspath(__file__))


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def blade(draw, rng, x0, height, width, lean, root, tip):
    """One blade from (x0, bottom) up `height`, bending sideways by `lean`, drawn in 12 slices."""
    bottom = S * 0.97
    steps = 12
    pts_l, pts_r = [], []
    for i in range(steps + 1):
        t = i / steps
        x = x0 + lean * t * t * S
        y = bottom - height * t
        w = width * (1 - t) ** 0.8
        pts_l.append((x - w / 2, y))
        pts_r.append((x + w / 2, y))
    for i in range(steps):
        t = (i + 0.5) / steps
        col = mix(root, tip, t ** 0.7)
        poly = [pts_l[i], pts_l[i + 1], pts_r[i + 1], pts_r[i]]
        draw.polygon(poly, fill=col + (255,))


def paint(name, seed, count, hmin, hmax, wmin, wmax, flowers=0, seeds=0):
    rng = random.Random(seed)
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    roots = [(38, 58, 24), (44, 66, 28), (34, 52, 22)]
    tips = [(124, 164, 72), (140, 176, 84), (110, 150, 64), (156, 170, 92)]
    # back blades first (darker), front ones last
    for i in range(count):
        depth = i / count
        x0 = S * rng.uniform(0.12, 0.88)
        h = S * rng.uniform(hmin, hmax) * (0.8 + 0.2 * depth)
        w = rng.uniform(wmin, wmax)
        lean = rng.uniform(-0.18, 0.18)
        shade = 0.7 + 0.3 * depth
        root = tuple(int(c * shade) for c in rng.choice(roots))
        tip = tuple(int(c * shade) for c in rng.choice(tips))
        blade(draw, rng, x0, h, w, lean, root, tip)
    for _ in range(seeds):  # seed-head stems
        x0 = S * rng.uniform(0.2, 0.8)
        h = S * rng.uniform(0.7, 0.9)
        lean = rng.uniform(-0.1, 0.1)
        blade(draw, rng, x0, h, 7, lean, (70, 80, 40), (150, 150, 90))
        tx, ty = x0 + lean * S, S * 0.97 - h
        for k in range(9):
            draw.ellipse([tx - 9, ty + k * 10 - 4, tx + 9, ty + k * 10 + 14], fill=(176, 168, 112, 255))
    for _ in range(flowers):
        x0 = S * rng.uniform(0.2, 0.8)
        h = S * rng.uniform(0.55, 0.8)
        lean = rng.uniform(-0.08, 0.08)
        blade(draw, rng, x0, h, 6, lean, (50, 80, 30), (80, 120, 50))
        cx, cy = x0 + lean * S, S * 0.97 - h
        petal = rng.choice([(240, 236, 220), (236, 206, 70), (214, 130, 170)])
        for a in range(6):
            ang = a * math.pi / 3
            px, py = cx + math.cos(ang) * 16, cy + math.sin(ang) * 16
            draw.ellipse([px - 13, py - 13, px + 13, py + 13], fill=petal + (255,))
        draw.ellipse([cx - 9, cy - 9, cx + 9, cy + 9], fill=(230, 180, 40, 255))
    img = img.resize((512, 512), Image.LANCZOS)
    img.save(os.path.join(OUT, name))


paint("grass_a.png", 11, 70, 0.55, 0.92, 14, 26)              # tall meadow grass
paint("grass_b.png", 23, 90, 0.30, 0.60, 12, 22)              # short dense tuft
paint("grass_c.png", 37, 55, 0.45, 0.85, 12, 22, seeds=5)     # grass with seed heads
paint("grass_d.png", 41, 50, 0.35, 0.70, 12, 22, flowers=6)   # grass with small flowers
print("ok")
