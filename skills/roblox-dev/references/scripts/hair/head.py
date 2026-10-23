# Head stand-in geometry (copied from hair-snow-buns/scripts/design.py, read-only source).
# Frame = HairAttachment (head top centre), Blender axes, studs: X = character's LEFT, -Y = FRONT (face), Z = up.
# The head stand-in is a "classic" rounded cylinder: radius 0.6, height 1.2 (top z=0, bottom z=-1.2), edge round 0.2.
# Every part is returned as a dict: verts (n,3), faces [tuple], uv [per-face tuple of (u,v)] or None, attr per vertex
# hp=(along 0 root..1 tip, across 0..1, part code) and hq=(random 0..1, local a, local b), smooth flag.
import numpy as np

R, RR, HB = 0.6, 0.2, -1.2            # head radius, edge rounding, bottom z
CODE = {"cap": 0.1, "lock": 0.3, "bang": 0.4, "bun": 0.5, "clip": 0.7, "ice": 0.9, "lid": 0.05}


def ss(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def nrm(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# ---------------- head ----------------
def sdf_head(p, bottom=HB):
    p = np.asarray(p, float)
    hh = -bottom / 2
    cz = bottom / 2
    q0 = np.hypot(p[..., 0], p[..., 1]) - (R - RR)
    q1 = np.abs(p[..., 2] - cz) - (hh - RR)
    return np.hypot(np.maximum(q0, 0), np.maximum(q1, 0)) + np.minimum(np.maximum(q0, q1), 0) - RR


def head_normal(p):
    """outward normal of the head, extended downward as a column (below the head the normal is horizontal)."""
    e = 1e-4
    f = lambda x: sdf_head(x, bottom=-3.0)
    g = np.stack([f(p + np.array(d) * e) - f(p - np.array(d) * e) for d in ((1, 0, 0), (0, 1, 0), (0, 0, 1))], -1)
    return nrm(g)


def push_out(p, off, it=4):
    """move p outward until it is at least `off` from the head surface."""
    p = np.array(p, float)
    for _ in range(it):
        d = sdf_head(p)
        k = np.maximum(off - d, 0)[..., None]
        p = p + head_normal(p) * k
    return p


# head profile (r, z) by arclength s from the top centre
_S1 = R - RR; _S2 = _S1 + np.pi / 2 * RR; _S3 = _S2 + (-HB - 2 * RR); _S4 = _S3 + np.pi / 2 * RR


def prof(s):
    s = np.asarray(s, float)
    r = np.zeros_like(s); z = np.zeros_like(s); nr = np.zeros_like(s); nz = np.ones_like(s)
    a = s <= _S1
    r[a] = s[a]
    b = (s > _S1) & (s <= _S2)
    th = (s[b] - _S1) / RR
    r[b] = _S1 + RR * np.sin(th); z[b] = -RR + RR * np.cos(th); nr[b] = np.sin(th); nz[b] = np.cos(th)
    c = (s > _S2) & (s <= _S3)
    r[c] = R; z[c] = -RR - (s[c] - _S2); nr[c] = 1; nz[c] = 0
    d = s > _S3
    th = np.minimum((s[d] - _S3) / RR, np.pi / 2)
    r[d] = _S1 + RR * np.cos(th); z[d] = HB + RR - RR * np.sin(th); nr[d] = np.cos(th); nz[d] = -np.sin(th)
    return r, z, nr, nz


_ST = np.linspace(0, _S4, 4000)
_ZT = prof(_ST)[1]


def s_at_z(z):
    """arclength where the profile reaches height z (on the way down)."""
    return np.interp(-np.asarray(z, float), -_ZT, _ST)


def shell(alpha, s, off):
    """point on the head offset surface; alpha 0 = front (-Y), + toward the character's left (+X)."""
    r, z, nr, nz = prof(s)
    rr = r + off * nr; zz = z + off * nz
    return np.stack([rr * np.sin(alpha), -rr * np.cos(alpha), zz], -1)


def hairline_z(alpha):
    a = np.degrees(np.abs((np.asarray(alpha, float) + np.pi) % (2 * np.pi) - np.pi))
    return np.interp(a, [0, 25, 50, 80, 115, 150, 180], [-0.15, -0.19, -0.30, -0.48, -0.86, -1.10, -1.12])


