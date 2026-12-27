"""Step 1 (system Python): one watertight body from smooth-blended limbs -> build/body.npz"""
import numpy as np
from skimage.measure import marching_cubes
from shape import *
h = .11; lo = np.array((-3.4, -13.2, -.3)); hi = np.array((3.4, 7.4, 10.6))
ax = [np.arange(a, b, h) for a, b in zip(lo, hi)]; X, F, Z = np.meshgrid(*ax, indexing="ij")
def smin(a, b, k): q = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * q - k * q * (1 - q)
def cone(a, b, sx=(1, 1)):
    a, b = np.array(a, float), np.array(b, float); d = b[:3] - a[:3]
    t = np.clip(((X - a[0]) * d[0] + (F - a[1]) * d[1] + (Z - a[2]) * d[2]) / (d @ d), 0, 1); k = sx[0] + (sx[1] - sx[0]) * t
    return np.sqrt(((X - a[0] - d[0] * t) * k) ** 2 + (F - a[1] - d[1] * t) ** 2 + (Z - a[2] - d[2] * t) ** 2) - (a[3] + (b[3] - a[3]) * t)
D = None
for (f0, z0, w0, h0), (f1, z1, w1, h1) in zip(SPINE, SPINE[1:]):
    c = cone((0, f0, z0, h0), (0, f1, z1, h1), (h0 / w0, h1 / w1)); D = c if D is None else smin(D, c, .12)
D = smin(D, cone((0, 2.35, 3.60, 1.25), (0, 1.0, 3.22, 1.28)), .5)                         # breast keel
for s in (1, -1):
    for L, k in ((FRONT, .45), (HIND, .45)):
        c = None
        for a, b in zip(L, L[1:]):
            q = cone((a[0] * s, *a[1:]), (b[0] * s, *b[1:])); c = q if c is None else smin(c, q, .16)
        D = smin(D, c, k)
    D = smin(D, cone((.75 * s, 1.35, 5.55, .8), (1.45 * s, .95, 5.85, .55)), .45)        # wing shoulder
    D = smin(D, cone((.55 * s, 3.0, 4.9, 1.0), (.9 * s, 1.6, 4.4, 1.2)), .3)             # chest muscle
v, t, _, _ = marching_cubes(D, 0, spacing=(h,) * 3); v += lo
np.savez("build/body.npz", v=v, t=t[:, ::-1]); print("body", len(v), len(t))
