"""Effect textures in the dragon's own faceted ice look -> tex/*.png (white to pale blue; tinted in Studio by Color).
Drawn at 4x and scaled down. Particles: shard, chip, puff, flake, ring, streak. Ground: frost."""
import math, os, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import uniform_filter
os.makedirs("tex", exist_ok=True); rng = np.random.default_rng(7)
def canvas(n): return Image.new("RGBA", (n * 4, n * 4), (225, 242, 250, 0))
def save(im, name, n):
    """Straight alpha: the colour runs on under the clear pixels, so the edge gets no dark fringe."""
    a = np.asarray(im).astype(float); al = a[..., 3:] / 255; w = al.copy(); c = a[..., :3] * al
    for r in (4, 12, 40):
        cb = uniform_filter(c, (2 * r + 1, 2 * r + 1, 1)); wb = uniform_filter(w, (2 * r + 1, 2 * r + 1, 1))
        m = w < .02; c = np.where(m, cb, c); w = np.where(m, wb, w)
    rgb = np.where(w > 1e-4, c / np.maximum(w, 1e-4), (225, 242, 250)); out = np.concatenate([rgb, a[..., 3:]], -1).clip(0, 255).astype(np.uint8)
    Image.fromarray(out).resize((n, n), Image.LANCZOS).save(f"tex/{name}.png")
PAL = [(255, 255, 255), (226, 246, 252), (196, 230, 244), (164, 208, 234), (190, 200, 236), (212, 238, 236), (140, 188, 222)]
def facet(d, pts, c, line=0):
    d.polygon(pts, fill=c + (255,))
    if line: d.line(pts + [pts[0]], fill=(255, 255, 255, 255), width=line, joint="curve")
def crystal(d, cx, cy, L, w, a, line=5):
    """Long double-pointed crystal; three facets lengthwise."""
    ca, sa = math.cos(a), math.sin(a); q = lambda x, y: (cx + x * ca - y * sa, cy + x * sa + y * ca)
    tip, tail = q(L * .58, 0), q(-L * .42, 0); ul, ur, lo, lr = q(-L * .16, -w), q(L * .2, -w * .8), q(-L * .16, w), q(L * .2, w * .8); m0, m1 = q(-L * .12, w * .12), q(L * .24, w * .1)
    for p, c in (([tail, ul, m0], 3), ([ul, ur, m1, m0], 0), ([ur, tip, m1], 1), ([tail, lo, m0], 6), ([lo, lr, m1, m0], 4), ([lr, tip, m1], 3)): facet(d, p, PAL[c], line)
i = canvas(128); crystal(ImageDraw.Draw(i), 256, 256, 440, 74, -math.pi / 2); save(i, "Shard", 128)                      # points up: use VelocityParallel
i = canvas(128); d = ImageDraw.Draw(i); P = [(256 + r * math.cos(t), 256 + r * math.sin(t)) for r, t in ((205, -1.75), (180, -.5), (215, .55), (170, 1.75), (200, 2.9))]; c0 = (236, 226)
for k in range(5): facet(d, [P[k], P[(k + 1) % 5], c0], PAL[(1, 0, 3, 6, 4)[k]], 6)
save(i, "Chip", 128)
# Puff: a cloud of low-poly balls, soft at the rim
def ball(d, x, y, r, k, base):
    n = 5; o = [(x + r * math.cos(2 * math.pi * (j + .5 * (k % 2)) / n), y + r * math.sin(2 * math.pi * (j + .5 * (k % 2)) / n)) for j in range(n)]; q = [(x + r * .5 * math.cos(2 * math.pi * (j + .5) / n) - r * .08, y + r * .5 * math.sin(2 * math.pi * (j + .5) / n) - r * .12) for j in range(n)]; f = []
    for j in range(n): f += [[o[j], o[(j + 1) % n], q[j]], [q[j], q[(j + 1) % n], o[(j + 1) % n]]]
    for t in f + [q]:
        m = np.mean(t, 0); s = ((x - m[0]) + (y - m[1]) * 1.6) / r; v = np.clip(.72 + .30 * s + rng.uniform(-.07, .07), 0, 1); cc = tuple(int(a + (b - a) * v) for a, b in zip((150, 192, 224), (255, 255, 255))); d.polygon(t, fill=cc + (255,))
for v in range(4):
    i = canvas(128); d = ImageDraw.Draw(i); B = [(256 + 95 * math.cos(t + v), 262 + 80 * math.sin(t + v), rng.uniform(88, 120)) for t in np.arange(5) * 1.257] + [(250, 250, 135)]
    for k, (x, y, r) in enumerate(B): ball(d, x, y, r, k, 0)
    a = np.asarray(i.getchannel("A")).astype(float); hard = a > 0; yy, xx = np.mgrid[:512, :512]; rr = np.hypot(xx - 256, yy - 256) / 256; al = np.asarray(Image.fromarray((hard * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))).astype(float)
    i.putalpha(Image.fromarray(al.astype(np.uint8))); save(i, f"_p{v}", 128)
s = Image.new("RGBA", (256, 256));
for v in range(4): s.paste(Image.open(f"tex/_p{v}.png"), (v % 2 * 128, v // 2 * 128)); os.remove(f"tex/_p{v}.png")
s.save("tex/Puff.png")                                                                                                  # 2x2 flipbook: four different clouds
i = canvas(128); d = ImageDraw.Draw(i)
for k in range(6):
    t = math.pi / 3 * k - math.pi / 2; e = lambda r, a: (256 + r * math.cos(t + a), 256 + r * math.sin(t + a))
    facet(d, [(256, 256), e(120, .13), e(228, 0)], PAL[0]); facet(d, [(256, 256), e(228, 0), e(120, -.13)], PAL[3])
    for r, L in ((112, 62), (165, 42)):
        for sg in (1, -1): b = e(r, 0); f = (b[0] + L * math.cos(t + sg * .95), b[1] + L * math.sin(t + sg * .95)); g = e(r + 24, 0); facet(d, [b, f, g], PAL[1 if sg > 0 else 4])
facet(d, [(256 + 52 * math.cos(math.pi / 3 * k), 256 + 52 * math.sin(math.pi / 3 * k)) for k in range(6)], PAL[0]); save(i, "Flake", 128)
# Ring: slivers of ice thrown outwards, uneven and with gaps, so it never reads as a gear
i = canvas(256); d = ImageDraw.Draw(i); a = 0.
while a < 2 * math.pi - .1:
    w = rng.uniform(.05, .11); L = rng.uniform(70, 215); r0 = 285 + rng.uniform(-25, 25); q = lambda r, t: (512 + r * math.cos(t), 512 + r * math.sin(t)); m = r0 + L * .32
    facet(d, [q(r0, a), q(m, a - w), q(r0 + L, a)], PAL[rng.integers(0, 3)]); facet(d, [q(r0, a), q(m, a + w), q(r0 + L, a)], PAL[rng.integers(3, 6)]); a += w * 2 + rng.uniform(.02, .16)
save(i, "Ring", 256)
# Wave: a cut-glass pressure ring for the roar: facets bright at the rim, fading inwards
i = canvas(256); im = np.zeros((1024, 1024, 4)); n = 18; q = lambda r, t: (512 + r * math.cos(t), 512 + r * math.sin(t))
for k in range(n):
    t0, t1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n; tm = (t0 + t1) / 2; d = ImageDraw.Draw(i)
    for pts, c, al in (([q(462, t0), q(462, t1), q(400, tm)], PAL[(0, 1, 0)[k % 3]], 235), ([q(462, t0), q(400, tm), q(372, t0)], PAL[2], 120), ([q(462, t1), q(400, tm), q(372, t1)], PAL[5], 90)): d.polygon(pts, fill=c + (al,))
    d.line([q(462, t0), q(462, t1)], fill=(255, 255, 255, 255), width=9)
save(i, "Wave", 256)
# Streak: tapered light line, along +Y
yy, xx = np.mgrid[:512, :512] / 511. * 2 - 1; w = .10 * np.clip(1 - np.abs(yy) ** 1.6, 0, 1) + 1e-4; al = np.clip(1.25 - np.abs(xx) / w, 0, 1) * np.clip((1 - np.abs(yy)) * 6, 0, 1); im = np.zeros((512, 512, 4), np.uint8); im[..., :3] = (240, 250, 255); im[..., 3] = al * 255; save(Image.fromarray(im), "Streak", 128)
# Sweep: trail/beam strip, u along the length (full at the left, breaks into slivers to the right), hard top edge
H, W = 256, 1024; im = np.zeros((H, W, 4)); u = np.linspace(0, 1, W)[None, :]; v = np.linspace(0, 1, H)[:, None]; al = np.zeros((H, W)); im[..., :3] = (214, 238, 250)
for k in range(15): y0 = (k + rng.uniform(.2, .8)) / 15; e = rng.uniform(.35, 1.) * (1 - .45 * y0); th = rng.uniform(.022, .05) * (1.3 - .7 * y0); m = np.clip((th * np.clip(1 - u / e, 0, 1) ** .6 - np.abs(v - y0)) / .006, 0, 1); al = np.maximum(al, m)
edge = np.clip((.06 - np.abs(v - .07)) / .01, 0, 1) * np.clip((1 - u) * 4, 0, 1); al = np.maximum(al, edge); body = .5 * np.clip(1 - v * 1.1, 0, 1) * np.clip(1 - u * 1.25, 0, 1); a2 = np.maximum(al, body); im[..., :3] = im[..., :3] + (255 - im[..., :3]) * al[..., None]; im[..., 3] = a2 * 255
Image.fromarray(im.clip(0, 255).astype(np.uint8)).resize((256, 64), Image.LANCZOS).save("tex/Sweep.png")
# Frost: jagged low-poly sheet of ice for the ground
i = canvas(256); d = ImageDraw.Draw(i); n = 15; O = []; M = []
for k in range(n): a = 2 * math.pi * k / n; r = 470 * (1 if k % 2 else .66) * rng.uniform(.86, 1.02); O.append((512 + r * math.cos(a), 512 + r * math.sin(a))); r *= rng.uniform(.42, .56); M.append((512 + r * math.cos(a + .2), 512 + r * math.sin(a + .2)))
for k in range(n):
    j = (k + 1) % n
    for t, al in (([O[k], O[j], M[k]], 120), ([M[k], M[j], O[j]], 175), ([M[k], M[j], (512, 512)], 215)): c = PAL[rng.integers(0, 6)]; d.polygon(t, fill=c + (al,)); d.line(t + [t[0]], fill=(255, 255, 255, 235), width=5)
save(i, "Frost", 256)
N = ["Shard", "Chip", "Puff", "Flake", "Ring", "Streak", "Sweep", "Frost", "Wave"]; s = Image.new("RGB", (4 * 270, 3 * 270), (120, 165, 120))
for k, n in enumerate(N): q = Image.open(f"tex/{n}.png"); s.paste((70, 90, 140), (k % 4 * 270, k // 4 * 270, k % 4 * 270 + 135, k // 4 * 270 + 270)); s.paste(q, (k % 4 * 270 + 7, k // 4 * 270 + 7), q)
s.save("renders/tex.jpg", quality=92)
