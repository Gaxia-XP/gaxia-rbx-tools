# hairlib: pure-numpy hair geometry + texture painting shared by every technique (no bpy here).
# Frame = HairAttachment (head top centre) in Blender axes, studs: +X = character's LEFT, -Y = FRONT (face), +Z = up.
# Head stand-in = head.py (rounded cylinder r 0.6, 1.2 tall, top z 0).
#
# Pipeline: style JSON -> guides (one per lock: root, tip, offsets, width) -> centre-lines -> technique sweep
# (clump / strand / card) -> parts {verts, faces, uvs(per face), rect} -> atlas packing -> painted texture.
import numpy as np
import head as H

UP = np.array([0.0, 0.0, 1.0])


def nrm(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def ss(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def wrap_deg(a):
    return (np.asarray(a, float) + 180.0) % 360.0 - 180.0


def interp_az(table, az_deg, mirror=True):
    """table = {"az": [0..180], "v": [...]}; symmetric in |az| unless mirror False (then az in -180..180)."""
    a = wrap_deg(az_deg)
    if mirror:
        a = np.abs(a)
    return np.interp(a, table["az"], table["v"])


# ------------------------------------------------------------------ guides (the haircut)
FLOW_RR = 0.36   # hair flows over a rounder version of the head (no boxy corners), set from style['flow_round']


BODY = None     # neck + upper-back proxy (round 3), set from style['body_proxy']; None = head column only


def _sdf_round_box(p, c, half, r):
    q = np.abs(np.asarray(p, float) - np.asarray(c, float)) - (np.asarray(half, float) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r


def sdf_flow(p):
    """surface the locks flow over / collide with: a rounded column around the head (R 0.6, edge round FLOW_RR,
    top z 0). Without BODY it runs down to z -3; with BODY it stops just under the head and is unioned with a
    neck capsule and the upper-torso box, so long back locks rest on the nape and upper back."""
    p = np.asarray(p, float)
    if BODY is None:
        bot = -3.0
    else:
        bot = BODY.get("col_bottom", -1.3)
    cz, hh = bot / 2, -bot / 2
    q0 = np.hypot(p[..., 0], p[..., 1]) - (H.R - FLOW_RR)
    q1 = np.abs(p[..., 2] - cz) - (hh - FLOW_RR)
    d = np.hypot(np.maximum(q0, 0), np.maximum(q1, 0)) + np.minimum(np.maximum(q0, q1), 0) - FLOW_RR
    if BODY is not None:
        B_ = BODY
        top = B_["torso_top"]; hx, hy, hz = B_["torso_half"]
        body = _sdf_round_box(p, (0, B_.get("torso_y", 0.0), top - hz), (hx, hy, hz), B_.get("torso_round", 0.15))
        # neck capsule (vertical, between head bottom and torso top)
        nz0, nz1 = B_["neck_z"]
        zc = np.clip(p[..., 2], nz0, nz1)
        body = np.minimum(body, np.sqrt(p[..., 0] ** 2 + (p[..., 1] - B_.get("neck_y", 0.0)) ** 2 + (p[..., 2] - zc) ** 2) - B_["neck_r"])
        # smooth union: fills the nape notch under the skull so back locks drape from the occiput onto the upper back
        k = B_.get("blend", 0.3)
        h = np.clip(0.5 + 0.5 * (body - d) / k, 0, 1)
        d = body * (1 - h) + d * h - k * h * (1 - h)
    return d


def sdf_body(p):
    """plain R15 neck + upper torso (no smooth fill) = the real avatar the hair must not poke into."""
    p = np.asarray(p, float); B_ = BODY
    hx, hy, hz = B_["torso_half"]
    d = _sdf_round_box(p, (0, B_.get("torso_y", 0.0), B_["torso_top"] - hz), (hx, hy, hz), B_.get("torso_round", 0.15))
    zc = np.clip(p[..., 2], *B_["neck_z"])
    return np.minimum(d, np.sqrt(p[..., 0] ** 2 + (p[..., 1] - B_.get("neck_y", 0.0)) ** 2 + (p[..., 2] - zc) ** 2) - B_["neck_r"])


def push_out_body(C, gap):
    """centre-line points closer than gap to the neck/torso are pushed straight out (gradient) to gap."""
    if BODY is None or gap <= 0: return C
    C = C.copy()
    for _ in range(3):
        d = sdf_body(C); bad = d < gap
        if not bad.any(): break
        e = 1e-4
        g = np.stack([sdf_body(C[bad] + np.array(v) * e) - sdf_body(C[bad] - np.array(v) * e) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1))], -1)
        C[bad] = C[bad] + nrm(g) * (gap - d[bad])[:, None]
    return C


def flow_normal(p):
    e = 1e-4
    g = np.stack([sdf_flow(p + np.array(d) * e) - sdf_flow(p - np.array(d) * e) for d in ((1, 0, 0), (0, 1, 0), (0, 0, 1))], -1)
    return nrm(g)


def surf_project(p, off):
    """put p at distance `off` outside the flow surface (along its normal), never closer than 0.02 to the head."""
    for _ in range(2):
        n = flow_normal(p)
        p = p - n * (sdf_flow(p) - off)
    return H.push_out(p, 0.02, it=2)


def whorl_frame(st):
    W = H.shell(np.radians(st["whorl"]["az"]), st["whorl"]["s"], 0.0)
    n = H.head_normal(W)
    f = np.array([0, -1.0, 0]); f = nrm(f - n * np.dot(f, n))
    l = nrm(np.cross(n, f)) * -1          # +X side (character's left)
    if np.dot(l, [1, 0, 0]) < 0: l = -l
    return W, f, l


def march(p, d, length, off, grav=0.0, side=0.0, ds=0.02, stop_z=None, max_len=3.0):
    """walk over the head surface at offset `off` (float or fn(arclen)), bending with tangential gravity."""
    pts = [p.copy()]; acc = 0.0
    while acc < (length if length else max_len):
        n = flow_normal(p)
        g = -UP - n * np.dot(-UP, n)
        sd = nrm(np.cross(n, d))
        d = nrm(d + g * grav * ds + sd * side * ds)
        d = nrm(d - n * np.dot(d, n))
        o = off(acc) if callable(off) else off
        if BODY is not None and "rest_off" in BODY:   # below the skull the lock lies down on the nape / upper back
            w = float(ss(-BODY["rest_z"][0], -BODY["rest_z"][1], -p[2]))
            o = o + (BODY["rest_off"] + (o - BODY["rest_off"]) * BODY.get("rest_keep", 0.4) - o) * w
        p = surf_project(p + d * ds, o)
        pts.append(p.copy()); acc += ds
        if stop_z is not None and p[2] <= stop_z: break
    return np.array(pts), d


def cut_height(st, az, rng=None):
    """cut line z at azimuth az. Round 3 'mullet': the back grows long. mullet = {outer_z, start_az, full_az}:
    from |az| = start_az to full_az the cut of the outer (crown-ring) locks blends down to outer_z (smoothstep).
    The longer under-layers come from mullet_layer_groups()."""
    z = float(interp_az(st["cut_z"], az))
    m = st.get("mullet")
    if m and m.get("enabled", True):
        a = abs(float(wrap_deg(az)))
        z = z + (m["outer_z"] - z) * float(ss(m["start_az"], m["full_az"], a))
    return z


def mullet_layer_groups(st):
    """the long mullet back as stacked root rows on the occiput/nape. Layer 0 = top row (outermost, shortest),
    last layer = lowest row (innermost, longest, reaches back_z) -> the shorter outer layers shingle over it."""
    m = st.get("mullet")
    if not m or not m.get("enabled", True): return []
    n = int(m["layers"]); out = []
    for i in range(n):
        f = i / max(n - 1, 1)
        s = m["layer_s"][0] + (m["layer_s"][1] - m["layer_s"][0]) * f
        tz = m["outer_z"] + (m["back_z"] - m["outer_z"]) * (i + 1) / n
        span = m["layer_az"][1] - m["layer_az"][0]; shrink = span * m.get("layer_narrow", 0.0) * f / 2
        out.append({"name": f"mullet_{i}", "az": [m["layer_az"][0] + shrink, m["layer_az"][1] - shrink], "s": [s - 0.03, s + 0.03],
                    "count": m["layer_count"], "tz": [tz - m.get("layer_jitter", 0.06), tz + m.get("layer_jitter", 0.06)],
                    "w": m["layer_w"][0] + (m["layer_w"][1] - m["layer_w"][0]) * f,  # x tech 'mullet_w' (see make_group_guides)
                    "off": m["layer_off"][0] + (m["layer_off"][1] - m["layer_off"][0]) * f,
                    "len": [1, 1], "flare": (m.get("layer_flare", 0.6) if not isinstance(m.get("layer_flare"), list) else m["layer_flare"][0] + (m["layer_flare"][1] - m["layer_flare"][0]) * f), "depth": 0.5 - 0.3 * f, "fan_deg": m.get("fan_deg", 0.0)})
    return out


def make_guides(style, tp, rng):
    """Rings of lock roots around the crown whorl (like a real cut: crown rows on top, lower rows under).
    tp['rings'] = [[dist_from_whorl, count, width_scale, layer_offset], ...]"""
    st = style
    W, f, l = whorl_frame(st)
    guides = []
    for ri, ring in enumerate(tp["rings"]):
        dist, cnt, wsc, loff = ring[:4]
        fmin, fmax = (ring[4], ring[5]) if len(ring) > 5 else (1.0, 1.0)
        ph0 = rng.uniform(0, 360)
        for k in range(int(cnt)):
            phi = ph0 + 360.0 * k / cnt + rng.normal(0, 360.0 / cnt * 0.18)
            pr = np.radians(phi)
            d0 = nrm(np.cos(pr) * f + np.sin(pr) * l)
            if dist > 0.005:
                path, d = march(W, d0, dist * rng.uniform(0.9, 1.1), st["off_root"])
                root = path[-1]
            else:
                root, d = W.copy(), d0
            taz = float(np.degrees(np.arctan2(root[0] + d[0] * 2, -(root[1] + d[1] * 2))))
            sweep = float(interp_az(st["sweep_deg"], taz, mirror=False))
            tz = cut_height(st, taz) + rng.normal(0, st.get("cut_jitter", 0.06))
            guides.append({"root": root, "dir": d, "ring": ri, "taz": taz, "tz": tz, "sweep": sweep,
                           "off_root": st["off_root"], "off_body": st["off_min"] + loff + rng.uniform(0, st.get("off_jitter", 0.02)),
                           "flare": st["flare"] * rng.uniform(0.4, 1.3), "flick": rng.normal(0, st.get("flick_side", 0.05)), "depth": 1.0 - ri / max(len(tp["rings"]) - 1, 1),
                           "width": rng.uniform(*tp["width"]) * wsc, "len_frac": rng.uniform(fmin, fmax), "seed": int(rng.integers(1 << 30))})
    return guides


def make_group_guides(style, tp, rng):
    """extra hand-placed lock groups (fringe, sides, nape): roots at (az, s), flowing down the meridian.
    style['groups'] = [{"az": [a0, a1], "s": [s0, s1], "count": n, "tz": [z0, z1], "w": scale, "off": layer, "len": [f0, f1]}]"""
    st = style; out = []
    mult = tp.get("group_mult", 1.0)
    for gi, gr in enumerate(st.get("groups", []) + mullet_layer_groups(st)):
        if "groups_only" in tp and not any(gr["name"].startswith(x) for x in tp["groups_only"]):
            continue
        n = max(1, int(round(gr["count"] * (tp.get("mullet_mult", mult) if gr["name"].startswith("mullet") else mult))))
        for k in range(n):
            az = gr["az"][0] + (gr["az"][1] - gr["az"][0]) * (k + rng.uniform(0.2, 0.8)) / n
            s = rng.uniform(*gr["s"])
            root = H.shell(np.radians(az), s, st["off_root"])
            down = H.shell(np.radians(az), s + 0.05, st["off_root"]) - root
            sweep = float(interp_az(st["sweep_deg"], az, mirror=False)) + gr.get("sweep_add", 0.0)
            if gr.get("fan_deg"):     # mullet rows fan out sideways away from the back centre
                a360 = az % 360.0; half = max((gr["az"][1] - gr["az"][0]) / 2, 1e-6)
                sweep += -gr["fan_deg"] * (180.0 - a360) / half
            if "tz_az" in gr:         # asymmetric cut across the group (side-swept fringe: long on the swept-to side)
                f_ = (az - gr["az"][0]) / max(gr["az"][1] - gr["az"][0], 1e-6)
                tz = gr["tz_az"][0] + (gr["tz_az"][1] - gr["tz_az"][0]) * f_ + rng.normal(0, gr.get("tz_jitter", 0.04))
            else:
                tz = rng.uniform(min(gr["tz"]), max(gr["tz"]))
            out.append({"root": root, "dir": nrm(down), "ring": -1, "taz": az, "tz": tz, "sweep": sweep, "grp": gr["name"],
                        "off_root": st["off_root"], "off_body": st["off_min"] + gr["off"] + rng.uniform(0, st.get("off_jitter", 0.02)),
                        "flare": st["flare"] * rng.uniform(0.4, 1.2) * gr.get("flare", 1.0), "flick": rng.normal(0, st.get("flick_side", 0.05)),
                        "depth": gr.get("depth", 0.6), "width": rng.uniform(*tp["width"]) * gr["w"] * (float(np.interp(gr["depth"], [0.2, 0.5], tp["mullet_w"][::-1])) if gr["name"].startswith("mullet") and "mullet_w" in tp else 1.0), "len_frac": rng.uniform(*gr.get("len", [1, 1])),
                        "seed": int(rng.integers(1 << 30))})
    return out


def centerline(g, st, n=None, post=True):
    """flow from the root over the head (tangential gravity + side sweep) down to the cut height, then flick out."""
    ob, orr = g["off_body"], g["off_root"]
    offf = lambda a: orr + (ob - orr) * ss(0.0, 0.22, a)
    side = np.radians(g["sweep"]) * 1.6
    path, d = march(g["root"], g["dir"], None, offf, grav=st.get("gravity", 3.5), side=side, stop_z=g["tz"], max_len=st.get("max_len", 1.8))
    # layered cut: upper rows stop part-way so their tips show as shingles over the lower rows
    keep = max(int(round(len(path) * g.get("len_frac", 1.0))), 6)
    path = path[:keep]
    if not post:          # physics round: the simulation makes the drape; no hand-tuned flare / flick
        return path
    # flare: lift the lower part away from the head and flick the tip outward
    acc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]); t = acc / max(acc[-1], 1e-6)
    nn = np.array([flow_normal(p) for p in path])
    T = np.gradient(path, axis=0); T = nrm(T)
    sd = nrm(np.cross(nn, T))
    path = path + nn * (g["flare"] * ss(0.45, 1.0, t) ** 1.6)[:, None] + sd * (g.get("flick", 0.0) * ss(st.get("flick_start", 0.55), 1.0, t) ** 1.6)[:, None]
    for _ in range(3):
        path[1:-1] = path[1:-1] * 0.5 + (path[:-2] + path[2:]) * 0.25
    return path


def spike_centerline(root_az, root_s, dir_vec, length, n=24, off=0.04):
    P0 = H.shell(np.radians(root_az), root_s, off)
    n0 = H.head_normal(P0)
    d = nrm(dir_vec)
    P1 = P0 + n0 * length * 0.25 + d * length * 0.2
    P3 = P0 + d * length
    P2 = P3 - nrm(d + UP * 0.2) * length * 0.3
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 3 * P0 + 3 * (1 - t) ** 2 * t * P1 + 3 * (1 - t) * t ** 2 * P2 + t ** 3 * P3


def resample(C, m, tip_bias=1.0):
    seg = np.linalg.norm(np.diff(C, axis=0), axis=1)
    acc = np.concatenate([[0], np.cumsum(seg)])
    u = np.linspace(0, 1, m) ** tip_bias * acc[-1]
    return np.stack([np.interp(u, acc, C[:, k]) for k in range(3)], 1), acc[-1]


def frames(C):
    """rotation-minimising frames (double reflection), starting from the head normal at the root."""
    T = np.gradient(C, axis=0); T = nrm(T)
    N0 = H.head_normal(C[0]); N0 = nrm(N0 - T[0] * np.dot(N0, T[0]))
    Ns = [N0]
    for i in range(len(C) - 1):
        v1 = C[i + 1] - C[i]; c1 = np.dot(v1, v1)
        if c1 < 1e-12:
            Ns.append(Ns[-1]); continue
        rL = Ns[-1] - (2 / c1) * np.dot(v1, Ns[-1]) * v1
        tL = T[i] - (2 / c1) * np.dot(v1, T[i]) * v1
        v2 = T[i + 1] - tL; c2 = np.dot(v2, v2)
        rn = rL - (2 / c2) * np.dot(v2, rL) * v2 if c2 > 1e-12 else rL
        Ns.append(nrm(rn))
    N = np.array(Ns)
    B = nrm(np.cross(T, N))
    return T, N, B


# ------------------------------------------------------------------ sweeps -> parts
def width_profile(t, kind):
    if kind == "clump":      # anime clump: full body near the root, straight taper to a sharp point
        return (0.6 + 0.4 * ss(0.0, 0.2, t)) * (1 - t) * (1 + 0.7 * t)
    if kind == "strand":
        return (0.65 + 0.35 * ss(0.0, 0.15, t)) * (1 - t) ** 1.1 * (1 + 0.5 * t)
    return (0.7 + 0.3 * ss(0.0, 0.15, t)) * (1 - 0.35 * t)   # card: tips live in the alpha texture


def sweep_closed(C, width, thick, sides, kind, inner=0.45, twist=0.0, tip_point=True):
    """closed tube with a lens/triangle profile, root fan cap + tip point.  Returns part dict."""
    m = len(C)
    T, N, B = frames(C)
    t = np.linspace(0, 1, m)
    w = width * width_profile(t, kind)
    th = thick * width_profile(t, kind) ** 0.6
    ang = np.linspace(0, 2 * np.pi, sides, endpoint=False) + (np.pi / 2 if sides % 2 else 0)
    verts = []
    rings = m - 1 if tip_point else m
    for i in range(rings):
        ca, sa = np.cos(ang + twist * t[i]), np.sin(ang + twist * t[i])
        y = np.where(sa > 0, sa * th[i], sa * th[i] * inner)
        for j in range(sides):
            verts.append(C[i] + B[i] * ca[j] * w[i] + N[i] * y[j])
    root_c = len(verts); verts.append(C[0] - T[0] * 0.01)
    if tip_point:
        tip = len(verts); verts.append(C[-1])
    faces, uvs = [], []
    U = lambda j: j / sides
    for i in range(rings - 1):
        for j in range(sides):
            j2 = (j + 1) % sides
            a, b, c, d = i * sides + j, i * sides + j2, (i + 1) * sides + j2, (i + 1) * sides + j
            faces.append((a, b, c, d)); uvs.append(((U(j), t[i]), (U(j + 1), t[i]), (U(j + 1), t[i + 1]), (U(j), t[i + 1])))
    last = rings - 1
    for j in range(sides):
        j2 = (j + 1) % sides
        if tip_point:
            faces.append((last * sides + j, last * sides + j2, tip)); uvs.append(((U(j), t[last]), (U(j + 1), t[last]), ((U(j) + U(j + 1)) / 2, 1.0)))
        faces.append((j2, j, root_c)); uvs.append(((U(j + 1), 0.0), (U(j), 0.0), ((U(j) + U(j + 1)) / 2, 0.0)))
    per = float(2 * width * 1.6 + 2 * thick)
    return {"verts": np.array(verts), "faces": faces, "uv": uvs, "rect_wh": (per, float(np.linalg.norm(np.diff(C, axis=0), axis=1).sum())),
            "kind": kind, "C": C}


def sweep_card(C, width, across=3, bulge=0.25, gap=0.004):
    """double-sided curved ribbon (front + back skins `gap` apart, never coplanar)."""
    m = len(C)
    T, N, B = frames(C)
    t = np.linspace(0, 1, m)
    w = width * width_profile(t, "card")
    xs = np.linspace(-1, 1, across)
    verts, faces, uvs = [], [], []
    for side in (0, 1):
        base = len(verts)
        for i in range(m):
            for x in xs:
                y = bulge * w[i] * (1 - x * x) * 0.5 + (0 if side == 0 else -gap)
                verts.append(C[i] + B[i] * x * w[i] + N[i] * y)
        for i in range(m - 1):
            for k in range(across - 1):
                a = base + i * across + k; b = a + 1; c = b + across; d = a + across
                u0, u1 = k / (across - 1), (k + 1) / (across - 1)
                if side == 0:
                    faces.append((a, b, c, d)); uvs.append(((u0, t[i]), (u1, t[i]), (u1, t[i + 1]), (u0, t[i + 1])))
                else:
                    faces.append((a, d, c, b)); uvs.append(((u0, t[i]), (u0, t[i + 1]), (u1, t[i + 1]), (u1, t[i])))
    return {"verts": np.array(verts), "faces": faces, "uv": uvs,
            "rect_wh": (float(2 * width), float(np.linalg.norm(np.diff(C, axis=0), axis=1).sum())), "kind": "card", "C": C,
            "shared_uv": True}


def sweep_fingers(C, width, fp, rng):
    """opaque 'card': the card's strip cut into n closed flat strand fingers (no alpha needed, watertight).
    fp = {n, thick, sides, spread, len_min, width_scale}: fingers sit side by side across the card width, fan out
    by `spread` x width toward the tips, and get random lengths len_min..1 so the tips stagger."""
    T, N, B = frames(C)
    t = np.linspace(0, 1, len(C))
    n = int(fp["n"]); out = []
    for k in range(n):
        x = (k + 0.5) / n * 2 - 1                                   # -1..1 across the card
        fan = 1 + fp.get("spread", 0.5) * t ** 1.5
        Ck = C + B * (x * width * 0.5 * fan)[:, None] + N * (0.006 * (k % 2))   # alternate fingers 0.006 apart (never coplanar)
        keep = max(int(round(len(C) * rng.uniform(fp.get("len_min", 0.7), 1.0))), 4)
        Ck = Ck[:keep]
        out.append(sweep_closed(Ck, width / n * fp.get("width_scale", 1.3), fp.get("thick", 0.014), fp.get("sides", 4), "strand", inner=1.0))
    return out


def cap_part(style, n_az=20, n_s=4, off_out=0.035, off_in=0.012):
    """closed thin slab over the scalp (dark under-colour): hides the head between locks and fills the
    hair-alone thumbnail's inside, like the refs.  Watertight: outer skin + inner skin + rim."""
    az = np.linspace(-180, 180, n_az, endpoint=False)
    rows = []
    for off in (off_out, off_in):
        P = [np.array([0, 0, off])]
        for a in az:
            smax = H.s_at_z(interp_az(style["hairline_z"], a))
            for k in range(1, n_s + 1):
                s = smax * (k / n_s) ** 0.85
                P.append(H.shell(np.radians(a), s, off))
        rows.append(np.array(P))
    verts = np.concatenate(rows)
    no = len(rows[0])
    idx = lambda skin, a, k: skin * no + (0 if k == 0 else 1 + (a % n_az) * n_s + (k - 1))
    faces, uvs = [], []
    for skin in (0, 1):
        for a in range(n_az):
            for k in range(n_s):
                u0, u1 = a / n_az, (a + 1) / n_az
                v0, v1 = k / n_s, (k + 1) / n_s
                if k == 0:
                    f = (idx(skin, a, 0), idx(skin, a, 1), idx(skin, a + 1, 1)); uv = ((u0, 0), (u0, v1), (u1, v1))
                else:
                    f = (idx(skin, a, k), idx(skin, a, k + 1), idx(skin, a + 1, k + 1), idx(skin, a + 1, k))
                    uv = ((u0, v0), (u0, v1), (u1, v1), (u1, v0))
                if skin == 0:
                    f = f[::-1]; uv = uv[::-1]
                faces.append(f); uvs.append(uv)
    for a in range(n_az):   # rim
        o0, o1 = idx(0, a, n_s), idx(0, a + 1, n_s); i0, i1 = idx(1, a, n_s), idx(1, a + 1, n_s)
        faces.append((o0, i0, i1, o1)); uvs.append(((a / n_az, 1), (a / n_az, 1), ((a + 1) / n_az, 1), ((a + 1) / n_az, 1)))
    return {"verts": verts, "faces": faces, "uv": uvs, "rect_wh": (2.4, 1.2), "kind": "cap", "C": None}


def tri_count(parts):
    return sum(sum(len(f) - 2 for f in p["faces"]) for p in parts)


# ------------------------------------------------------------------ atlas
def pack(parts, pad_px=6, res=1024):
    """shelf-pack one rect per part (texel density uniform).  Writes p['rect']=(u0,v0,du,dv) and remaps uvs."""
    wh = np.array([p["rect_wh"] for p in parts], float)
    order = np.argsort(-wh[:, 1])
    lo, hi = 0.01, 5.0
    best = None
    for _ in range(40):
        sc = (lo + hi) / 2
        pos = _shelf(wh, order, sc, pad_px / res)
        if pos is None: hi = sc
        else: lo = sc; best = (sc, pos)
    sc, pos = best
    for i, p in enumerate(parts):
        x, y = pos[i]; w, h = wh[i] * sc
        p["rect"] = (x, y, w, h)
        p["uv_atlas"] = [tuple((x + u * w, y + v * h) for (u, v) in f) for f in p["uv"]]
    return sc


def _shelf(wh, order, sc, pad):
    x = y = pad; shelf_h = 0; pos = {}
    for i in order:
        w, h = wh[i] * sc
        if w + 2 * pad > 1 or h + 2 * pad > 1: return None
        if x + w + pad > 1:
            x = pad; y += shelf_h + pad; shelf_h = 0
        if y + h + pad > 1: return None
        pos[i] = (x, y); x += w + pad; shelf_h = max(shelf_h, h)
    return pos


# ------------------------------------------------------------------ texture painting
def _blur1d(a, r, axis):
    if r < 1: return a
    k = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2); k /= k.sum()
    return np.apply_along_axis(lambda x: np.convolve(np.pad(x, 3 * r, mode="wrap"), k, mode="same")[3 * r:-3 * r], axis, a)


def strand_field(h, w, rng, density, contrast=1.0):
    """motion-blurred noise across u (strand streaks), varying slowly along v.  Values ~0..1."""
    cols = max(int(w), 4)
    a = rng.uniform(0, 1, (8, cols))
    a = _blur1d(a, max(1, int(cols / (density * 2.5))), 1) * 0.6 + _blur1d(a, 1, 1) * 0.4
    a = (a - a.mean()) / (a.std() + 1e-6) * 0.5 * contrast + 0.5
    # upsample along v (smooth drift)
    vv = np.linspace(0, 7, h)
    i0 = np.floor(vv).astype(int); f = (vv - i0)[:, None]; i1 = np.minimum(i0 + 1, 7)
    return np.clip(a[i0] * (1 - f) + a[i1] * f, 0, 1)


def paint_atlas(parts, style, tech, res, rng):
    """returns float RGBA (res,res,4) in linear 0..1 sRGB-ish values (saved as sRGB PNG)."""
    col = {k: np.array(v, float) for k, v in style["colors"].items()}
    img = np.zeros((res, res, 4)); img[..., :3] = col["under"]; img[..., 3] = 1.0 if tech != "card" else 0.0
    for p in parts:
        x, y, w, h = p["rect"]
        px0, py0 = int(np.floor(x * res)) - 2, int(np.floor(y * res)) - 2
        pw, ph = int(np.ceil(w * res)) + 4, int(np.ceil(h * res)) + 4
        px0, py0 = max(px0, 0), max(py0, 0); pw = min(pw, res - px0); ph = min(ph, res - py0)
        u = np.clip((np.arange(pw) + px0 + 0.5 - x * res) / max(w * res, 1e-6), 0, 1)
        v = np.clip((np.arange(ph) + py0 + 0.5 - y * res) / max(h * res, 1e-6), 0, 1)
        U, V = np.meshgrid(u, v)
        prng = np.random.default_rng(p.get("seed", 0))
        if p["kind"] == "cap":
            f = strand_field(ph, pw, prng, 40, 0.8)
            rgb = col["under"][None, None] * (0.75 + 0.5 * f[..., None])
            a = np.ones_like(U)
        elif p["kind"] == "card":
            rgb, a = _paint_card(U, V, p, col, prng, style)
        else:
            rgb = _paint_lock(U, V, p, col, prng, style, p.get("tex", tech))
            a = np.ones_like(U)
        img[py0:py0 + ph, px0:px0 + pw, :3] = rgb
        img[py0:py0 + ph, px0:px0 + pw, 3] = a
    return img


def _sheen_v(p, z_band):
    C = p["C"]
    if C is None: return 0.3
    z = C[:, 2]; acc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]); acc /= acc[-1]
    k = np.argmin(np.abs(z - z_band))
    return float(acc[k]) if abs(z[k] - z_band) < 0.12 else -1.0


def _paint_lock(U, V, p, col, prng, style, tech):
    ph, pw = U.shape
    tx = style["texture"][tech]
    f = strand_field(ph, pw, prng, tx["streak_density"], tx["streak_contrast"])
    base = col["base"][None, None] * (1 - tx["streak_amt"] + 2 * tx["streak_amt"] * f[..., None])
    # root -> tip gradient
    root = ss(0.0, tx["root_len"], V)[..., None]
    rgb = col["root"][None, None] * (1 - root) + base * root
    tip = ss(1 - tx["tip_len"], 1.0, V)[..., None]
    rgb = rgb * (1 - tip) + col["tip"][None, None] * tip * (0.85 + 0.3 * f[..., None])
    dye = style.get("dye")
    if dye and dye.get("enabled", True):
        # round 6 reverse ombre ("dye"): light at the ROOT fading to dark at the TIP along the lock (V = root 0 -> tip 1).
        # Replaces the black root->tip gradient above; strand streaks kept; a thin root_shadow keeps the parting readable.
        fade = ss(dye["fade_start"], dye["fade_end"], V)[..., None]
        dc = np.array(dye["root"])[None, None] * (1 - fade) + np.array(dye["tip"])[None, None] * fade
        sh = 1 - dye.get("streak_amt", tx["streak_amt"]) + 2 * dye.get("streak_amt", tx["streak_amt"]) * f[..., None]
        rgb = dc * sh * (1 - dye.get("root_shadow_amt", 0.4) * (1 - ss(0.0, dye.get("root_shadow", 0.06), V)))[..., None]
    # underside (inner half of the closed profile) darker
    under = 0.5 + 0.5 * np.cos((U - 0.25) * 2 * np.pi)            # 1 at the top ridge (u .25), 0 at the bottom
    rgb = rgb * (tx["underside"] + (1 - tx["underside"]) * under[..., None])
    # thin light rim along the top ridge of the lock (reads as the lock edge catching light)
    ridge = np.exp(-((((U - 0.25 + 0.5) % 1.0) - 0.5) / tx.get("ridge_w", 0.06)) ** 2) * ss(0.15, 0.4, V) * (1 - ss(0.85, 1.0, V))
    rgb = rgb + (col["sheen"][None, None] - rgb) * (ridge[..., None] * tx.get("ridge_amt", 0.0) * (0.6 + 0.4 * f[..., None]))
    # grey / silver highlight strands along the lock (round 5): the brightest streaks of a second strand field,
    # mid-length to tip, on the lit (top) side, stronger on upper layers
    if tx.get("hi_amt", 0) > 0:
        gf = strand_field(ph, pw, prng, tx.get("hi_density", 6), 1.4)
        m_ = ss(tx["hi_thresh"], tx["hi_thresh"] + tx.get("hi_soft", 0.15), gf) * ss(0.08, 0.35, V) * under ** 0.5
        m_ *= tx.get("hi_floor", 0.35) + (1 - tx.get("hi_floor", 0.35)) * p.get("depth", 1.0)
        rgb = rgb + (col.get("hi", col["sheen"])[None, None] - rgb) * (m_[..., None] * tx["hi_amt"])
    # sheen band(s) (angel ring) where the lock crosses each z band, jagged per strand
    for zb in (style["sheen_z"] if isinstance(style["sheen_z"], list) else [style["sheen_z"]]):
      vb = _sheen_v(p, zb)
      if vb >= 0:
          jag = (strand_field(ph, pw, prng, tx["streak_density"] * 0.6, 1.0) - 0.5) * tx["sheen_jag"]
          d = (V - vb - jag) / tx["sheen_w"]
          band = np.exp(-d * d * (2.5 if tx.get("sheen_hard") else 1.0))
          if tx.get("sheen_hard"):
              band = ss(0.35, 0.6, band)
          band *= (0.55 + 0.45 * f) * under ** 0.7 * (0.25 + 0.75 * p.get("depth", 1.0))
          rgb = rgb + (col["sheen"][None, None] - rgb) * (band[..., None] * tx["sheen_amt"])
    return np.clip(rgb, 0, 1)


def _paint_card(U, V, p, col, prng, style):
    """alpha strands: many tapered strands per card at varying lengths (tips live in alpha)."""
    ph, pw = U.shape
    tx = style["texture"]["card"]
    n = tx["strands_per_card"]
    a = np.zeros_like(U); rgb = np.zeros(U.shape + (3,))
    shade = np.zeros_like(U)
    centers = np.sort(prng.uniform(0.04, 0.96, n))
    for c in centers:
        L = prng.uniform(tx["len_min"], 1.0)
        hw = prng.uniform(0.6, 1.2) * tx["strand_hw"]
        bend = prng.normal(0, 0.03)
        cu = c + bend * V ** 2
        prof = hw * (1 - ss(0.25 * L, L, V)) ** 0.8 * (V < L)
        d = np.abs(U - cu) / np.maximum(prof, 1e-5)
        cov = np.clip(1.5 - d * 1.5, 0, 1) * (prof > 1e-4)
        lum = prng.uniform(0.7, 1.15) * (1 - 0.6 * np.clip(d, 0, 1) ** 2)
        upd = cov > a
        a = np.maximum(a, cov); shade = np.where(upd, lum, shade)
    root = ss(0.0, tx["root_len"], V)[..., None]
    base = col["base"][None, None] * shade[..., None]
    rgb = col["root"][None, None] * (1 - root) + base * root
    vb = _sheen_v(p, style["sheen_z"][0] if isinstance(style["sheen_z"], list) else style["sheen_z"])
    if vb >= 0:
        d = (V - vb) / tx["sheen_w"]
        band = np.exp(-d * d) * shade
        rgb = rgb + (col["sheen"][None, None] - rgb) * (band[..., None] * tx["sheen_amt"])
    return np.clip(rgb, 0, 1), a


# ------------------------------------------------------------------ physics (round 2): guide simulation
def _resample_n(C, n):
    seg = np.linalg.norm(np.diff(C, axis=0), axis=1)
    acc = np.concatenate([[0], np.cumsum(seg)]); u = np.linspace(0, acc[-1], n)
    return np.stack([np.interp(u, acc, C[:, k]) for k in range(3)], 1)


def flow_normal_rows(P):
    return _flow_normal_batch(P)


def _flow_normal_batch(P):
    e = 1e-4
    g = np.stack([sdf_flow(P + np.array(d) * e) - sdf_flow(P - np.array(d) * e) for d in ((1, 0, 0), (0, 1, 0), (0, 0, 1))], -1)
    return nrm(g)


def simulate(items, ph, rng):
    """Batched gravity + collision relaxation on lock guides (follow-the-leader solver).
    items: list of dicts {"C": (n,3) initial guide, "off": collision offset above the flow surface,
                          "stiff": stiffness scale, "grav": gravity scale, "lift": root lift (0..1)}
    ph (style['physics']): n, steps, gravity, stiff_root, stiff_tip, stiff_falloff, collision_r, wave_amp,
                           wave_cycles, guard_rise
    Root pinned; 2nd point pinned along the lifted root direction (lock stands off the scalp, then falls).
    Segments are inextensible; each joint is pulled back toward its start-pose bend with a stiffness that
    falls from root to tip; collision against the rounded head proxy at each lock's layer (minus collision_r)."""
    global FLOW_RR
    keep_rr = FLOW_RR
    FLOW_RR = ph.get("collision_round", FLOW_RR)     # rounder proxy for the drape: no sharp "knee" at the head-top edge
    N = int(ph.get("n", 16)); L = len(items)
    P = np.stack([_resample_n(it["C"], N) for it in items])                      # (L,N,3)
    seg = np.linalg.norm(np.diff(P, axis=1), axis=2)                               # (L,N-1)
    # gentle S-curve: lateral sine wave across the lock (in the plane tangent to the head)
    t = np.linspace(0, 1, N)
    T = nrm(np.gradient(P, axis=1)); Nn = _flow_normal_batch(P.reshape(-1, 3)).reshape(L, N, 3)
    B = nrm(np.cross(T, Nn))
    amp = np.array([it.get("wave", 0.0) for it in items])[:, None]
    cyc = np.array([it.get("cycles", 1.0) for it in items])[:, None]; phs = rng.uniform(0, 2 * np.pi, (L, 1))
    P = P + B * (amp * np.sin(np.pi * cyc * t[None] * 2 + phs) * ss(0.0, 0.3, t)[None])[..., None]
    # root lift: 2nd point along a direction tilted off the scalp
    n0 = _flow_normal_batch(P[:, 0]); d0 = nrm(P[:, 1] - P[:, 0])
    lift = np.array([it.get("lift", 0.3) for it in items])[:, None]
    d0 = nrm(d0 * (1 - lift) + n0 * lift)
    P[:, 1] = P[:, 0] + d0 * seg[:, :1]
    ks = np.array([it.get("stiff", 1.0) for it in items])[:, None]
    # collision floor per point: the lock's layer above the head proxy (its shingle row), but never above
    # where the start pose already is near the root (so the solver never has to "climb")
    sd0 = sdf_flow(P.reshape(-1, 3)).reshape(L, N)
    layer = np.array([it["off"] for it in items])[:, None]
    off = (np.minimum(sd0, layer) - ph.get("collision_r", 0.03)).clip(0.02)[:, 2:]
    # Solver: "follow the leader" position-based relaxation, root -> tip in one ordered pass per step.
    # Each step every free point is pulled by gravity; then for i = 2..N-1 the segment direction is blended
    # (stiffness k_i, stiff at the root -> soft at the tip) toward its rest bend relative to the parent segment,
    # its length restored from the parent, and it is pushed out of the head/layer proxy. Points are never
    # corrected toward the root, so the chain cannot creep or climb (a plain verlet/PBD loop did, see README).
    seg0 = seg
    rest = nrm(np.diff(P, axis=1))                                                 # rest segment dirs (L,N-1,3)
    ax = np.cross(rest[:, :-1], rest[:, 1:]); sn = np.linalg.norm(ax, axis=2); cs = np.sum(rest[:, :-1] * rest[:, 1:], axis=2)
    ax = ax / np.maximum(sn, 1e-9)[..., None]; th = np.arctan2(sn, cs)                # rest bend parent -> child
    kseg = np.clip(ks * (ph["stiff_root"] * (1 - np.linspace(0, 1, N - 1)) ** ph.get("stiff_falloff", 1.5) + ph["stiff_tip"]), 0, 1)
    gstep = np.array([it.get("grav", 1.0) for it in items])[:, None] * ph["gravity"]
    for step in range(int(ph.get("steps", 120))):
        for i in range(2, N):
            parent = nrm(P[:, i - 1] - P[:, i - 2])
            k_ = ax[:, i - 2]; t_ = th[:, i - 2][:, None]
            rd = parent * np.cos(t_) + np.cross(k_, parent) * np.sin(t_) + k_ * np.sum(k_ * parent, axis=1, keepdims=True) * (1 - np.cos(t_))
            q = P[:, i] + np.array([0, 0, -1.0]) * gstep
            cur = nrm(q - P[:, i - 1])
            kk = kseg[:, i - 1][:, None]
            d = nrm(cur * (1 - kk) + rd * kk)
            q = P[:, i - 1] + d * seg0[:, i - 1][:, None]
            dist = sdf_flow(q); pen = np.minimum(dist - off[:, i - 2], 0)
            if (pen < 0).any():
                q = q - flow_normal_rows(q) * pen[:, None]
                q = P[:, i - 1] + nrm(q - P[:, i - 1]) * seg0[:, i - 1][:, None]
            P[:, i] = q
    # guard: a lock whose tip ended clearly higher than it started is a solver artefact -> keep its start pose
    start = np.stack([_resample_n(it["C"], N) for it in items])
    bad = P[:, -1, 2] > start[:, -1, 2] + ph.get("guard_rise", 0.12)
    simulate.debug = [(int(k), float(P[k, -1, 2] - start[k, -1, 2]), {kk: round(float(v), 2) for kk, v in items[k].items() if kk != "C"}) for k in np.where(bad)[0]]
    P[bad] = start[bad]
    # final hard guarantee: nothing inside the real head
    out = []
    for k in range(L):
        Ck = np.array([H.push_out(p, 0.02, it=2) for p in P[k]])
        out.append(push_out_body(Ck, BODY.get("min_gap", 0.05) if BODY is not None else 0.0))
    simulate.last_rejected = int(bad.sum())
    FLOW_RR = keep_rr
    return out


def converge_tips(paths, groups, amount, max_tip_dist=0.18):
    """pull the tips of locks in the same group toward their shared mean tip (clumping). Only locks whose tips
    are already close join (crown locks fanning out in different directions must not be tied together)."""
    if amount <= 0: return paths
    out = list(paths)
    for g in groups:
        tips = np.array([paths[i][-1] for i in g]); m = tips.mean(0)
        g = [i for i, tp_ in zip(g, tips) if np.linalg.norm(tp_ - m) < max_tip_dist]
        if len(g) < 2: continue
        m = np.mean([paths[i][-1] for i in g], axis=0)
        for i in g:
            N = len(paths[i]); t = np.linspace(0, 1, N)
            out[i] = paths[i] + (m - paths[i][-1])[None] * (ss(0.45, 1.0, t) * amount)[:, None]
    return out


def root_groups(roots, size, rng):
    """greedy neighbour groups of ~size locks by distance (pass tip positions for tip clumping)."""
    roots = np.asarray(roots); left = list(range(len(roots))); groups = []
    rng.shuffle(left)
    while left:
        i = left.pop(0)
        if not left: groups.append([i]); break
        d = np.linalg.norm(roots[left] - roots[i], axis=1)
        take = [left[j] for j in np.argsort(d)[:size - 1]]
        for j in take: left.remove(j)
        groups.append([i] + take)
    return groups


def tip_curl(C, out, up):
    """mullet tips flick outward (away from the neck/back, flow normal) and a little up."""
    if out <= 0 and up <= 0: return C
    t = np.linspace(0, 1, len(C)); n = _flow_normal_batch(C)
    w = ss(0.55, 1.0, t) ** 2
    return C + n * (out * w)[:, None] + UP[None] * (up * w)[:, None]


def tip_flick(C, amount, rng):
    """small sideways + outward tip flick after the sim (random direction per lock)."""
    if amount <= 0: return C
    t = np.linspace(0, 1, len(C))
    T = nrm(np.gradient(C, axis=0)); n = _flow_normal_batch(C); sd = nrm(np.cross(n, T))
    a = rng.normal(0, amount); o = abs(rng.normal(0, amount * 0.6))
    return C + (sd * a + n * o) * (ss(0.6, 1.0, t) ** 2)[:, None]
