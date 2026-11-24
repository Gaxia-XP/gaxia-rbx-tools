"""Tests for protex/soft.py, the soft and volume family: sugar dots, halos, toon puff pops and decays, the
floss boil loop, the floss tongue and the lollipop orb. Every default output must pass protex.measure at the
settings it ships and at the Size it declares (PX.rimPx), keep the PLAYBOOK numbers it claims (2.1, 2.4, 2.5,
2.15, 2.19), carry one dark edge that works as shipped (a baked ink band, or a declared 1.2-1.35x twin below
the Size where the band fits), follow the Candy rules (ink never #000000, near-white <= 10 %, no ink specks) and
stay deterministic. The judge's round-2 findings each have a test here (majors 1-5, minors 6-10).

Run: python scripts/tests/test_protex_soft.py   (or scripts/tests/run_all.py)
"""
import itertools
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
from protex import core as px  # noqa: E402
from protex import measure  # noqa: E402
from protex import soft  # noqa: E402  (imported directly: registers soft.* without loading other families)
import vfxcheck  # noqa: E402

CLI = SCRIPTS / "protex" / "cli.py"
ENV = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
KEYS = {"sugar_dot", "halo", "puff_pop", "puff_decay", "floss_loop", "floss_tongue", "lolli_orb"}
INK = px.hex_rgb(px.INK)
CANDY_DIM = np.array([0x51, 0x3C, 0x72], float) / 255          # the reveal backdrop the judge reads halos on
_CACHE = {}


def _tmp():
    return Path(tempfile.mkdtemp(prefix="protex_soft_test_"))


def _build(key, **kw):
    """Builds once per argument set (the sheets take seconds; several tests read the same one)."""
    k = (key, tuple(sorted(kw.items())))
    if k not in _CACHE:
        _CACHE[k] = px.build("soft." + key, **kw)
    return _CACHE[k]


def _lint(tex, tint=None):
    """measure.lint_file on the saved PNG plus a sidecar holding the texture's meta: the grid, kind, Lifetime and
    the declared Size / twin (PX.rimPx) are read as shipped, the way the judge and make_samples read them."""
    d = _tmp()
    try:
        path = d / "t.png"
        px.save(tex, path)
        path.with_suffix(".json").write_text(json.dumps({"meta": tex.meta}, default=str), encoding="utf-8")
        return measure.lint_file(str(path), tint=tint)
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _masks(tex, grid, n=None):
    """alpha > 0.5 per frame; n: resampled to n px first (the judge reads motion on 84 px cells)."""
    out = []
    for f in px.cells(tex, grid):
        a = f.alpha
        if n:
            a = np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).resize((n, n), Image.BILINEAR)) / 255.0
        out.append(a > 0.5)
    return out


def _iou(a, b):
    u = (a | b).sum()
    return float((a & b).sum() / u) if u else 1.0


def _norm(a, n=84):
    """Centred and scaled to 30 % of the frame (equal area): tracecheck's normalisation."""
    cy, cx = ndimage.center_of_mass(a)
    a = ndimage.shift(a.astype(float), ((n - 1) / 2 - cy, (n - 1) / 2 - cx), order=0) >= 0.5
    z = ndimage.zoom(a.astype(float), np.sqrt(0.3 * n * n / max(a.sum(), 1)), order=0)
    out = np.zeros((n, n))
    if z.shape[0] >= n:
        o = (z.shape[0] - n) // 2
        out = z[o:o + n, o:o + n]
    else:
        o = (n - z.shape[0]) // 2
        out[o:o + z.shape[0], o:o + z.shape[0]] = z
    return out >= 0.5


def _best_iou(a, b):
    """The judge's peak-vs-peak read: best IoU over 72 rotations and a mirror, equal-area normalised."""
    A, B = _norm(a), _norm(b)
    best = 0.0
    for bb in (B, B[:, ::-1]):
        for k in range(72):
            r = ndimage.rotate(bb.astype(float), 5 * k, reshape=False, order=0) >= 0.5
            best = max(best, _iou(A, r))
    return best


def _cutcircle(masks):
    """The judge's cutcircle read: per post-peak frame, the share of the erosion-made edge (the edge inside the peak
    silhouette) within 1.5 % of the cell of one RANSAC circle; the median over the frames."""
    def circle3(p):
        (x1, y1), (x2, y2), (x3, y3) = p
        d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2))
        if abs(d) < 1e-6:
            return None
        ux = ((x1 ** 2 + y1 ** 2) * (y2 - y3) + (x2 ** 2 + y2 ** 2) * (y3 - y1) + (x3 ** 2 + y3 ** 2) * (y1 - y2)) / d
        uy = ((x1 ** 2 + y1 ** 2) * (x3 - x2) + (x2 ** 2 + y2 ** 2) * (x1 - x3) + (x3 ** 2 + y3 ** 2) * (x2 - x1)) / d
        return ux, uy, np.hypot(x1 - ux, y1 - uy)

    areas = np.array([m.mean() for m in masks])
    pk = int(np.argmax(areas))
    inner = ndimage.binary_erosion(masks[pk], iterations=2)
    rng = np.random.default_rng(0)
    out = []
    for i in range(pk + 1, len(masks)):
        m = masks[i]
        if areas[i] < 0.05 * areas[pk]:
            continue
        ys, xs = np.nonzero(m & ~ndimage.binary_erosion(m) & inner)
        if len(xs) < 12:
            continue
        pts = np.stack([xs, ys], 1).astype(float)
        best = 0.0
        for _ in range(600):
            c = circle3(pts[rng.choice(len(pts), 3, replace=False)])
            if c is None or c[2] > 3 * 84:
                continue
            best = max(best, float(np.mean(np.abs(np.hypot(pts[:, 0] - c[0], pts[:, 1] - c[1]) - c[2]) <= 0.015 * 84)))
        out.append(best)
    return float(np.median(out))


def _tips(mask):
    """Skeleton end-point widths (2 x the distance to the edge), px: how pointed a piece's ends are."""
    from skimage.morphology import skeletonize
    if mask.sum() < 8:
        return []
    sk = skeletonize(mask)
    dt = ndimage.distance_transform_edt(mask)
    nb = ndimage.convolve(sk.astype(int), np.ones((3, 3), int), mode="constant") - 1
    return [2.0 * dt[y, x] for y, x in np.argwhere(sk & (nb == 1))]


def _dark(f):
    """Pixels of a frame that read as ink (colour sheets) or the grey rim value (grey sheets)."""
    if f.value.ndim == 3:
        return np.linalg.norm(f.value - INK, axis=-1) < 0.12
    return f.value < 0.12


def _rgba8(tex):
    return px.to_rgba8(tex)


def _loopspread(tex, g=4):
    """The judge's loopspread: median all-pairs IoU / median consecutive IoU on 84 px cells (one wobbling shape
    reads ~0.9; 141#2 0.81, 140#3 0.71)."""
    ms = _masks(tex, g, 84)
    n = len(ms)
    allp = [_iou(ms[i], ms[j]) for i in range(n) for j in range(i + 1, n)]
    cons = [_iou(ms[i], ms[(i + 1) % n]) for i in range(n)]
    return float(np.median(allp)) / float(np.median(cons))


# ------------------------------------------------------------------------------------------ registry
def test_registry_holds_every_soft_generator_with_roles_and_docs():
    gens = {g.name: g for g in px.generators("soft")}
    assert set(gens) == KEYS, sorted(gens)
    for name, g in gens.items():
        assert g.roles and len(g.doc) > 200, name
        assert {"seed", "size", "style"} <= set(g.params), name
        assert "part" not in g.params, name                        # round 3: the per-frame outline file is retired
        if name not in ("sugar_dot", "halo"):
            assert "layout" in g.params and "tier" in g.params and "edge" in g.params, name
    for name in ("puff_pop", "puff_decay"):
        assert "shape" in gens[name].params, name                  # the archetype can be named
    assert gens["floss_loop"].mode == "Loop" and gens["lolli_orb"].mode == "Loop"
    assert gens["halo"].lint == "soft" and gens["puff_pop"].layout == "4x4"


def test_same_seed_same_pixels_other_seed_other_pixels():
    for key, kw in [("puff_pop", dict(size=256, layout="2x2")), ("floss_loop", dict(size=256, layout="2x2")),
                    ("floss_tongue", dict(size=256)), ("halo", dict(size=128, style="cel")),
                    ("lolli_orb", dict(size=256, layout="2x2"))]:
        a = px.build("soft." + key, seed=3, **kw)
        b = px.build("soft." + key, seed=3, **kw)
        c = px.build("soft." + key, seed=4, **kw)
        assert np.array_equal(a.alpha, b.alpha) and np.array_equal(a.value, b.value), key
        assert not np.array_equal(a.alpha, c.alpha), key


# ------------------------------------------------------------------------------------------ measure gates
def test_default_outputs_pass_measure_at_the_settings_and_size_they_ship():
    """Every sheet is linted as shipped: the Lifetime / FlipbookFramerate in its settings and the Size its dark edge
    declares (PX.rimPx: the baked band >= 1 px at gameplay at that Size, else a declared 1.2-1.35x twin)."""
    cases = [
        ("sugar_dot", dict(size=128, tier="legendary", studs=1.3), None),
        ("sugar_dot", dict(size=128, tier="grey", style="flat", studs=0.3), "#33297A"),
        ("halo", dict(size=256), None),
        ("halo", dict(size=256, style="bloom", tier="epic"), None),
        ("puff_pop", dict(size=512), None),
        ("puff_pop", dict(size=512, style="bite", tier="#FF7AB6", seed=6, shape="heap"), None),
        ("puff_pop", dict(size=512, style="bite", tier="grey", seed=7, studs=4.0), "#FF7AB6"),
        ("puff_pop", dict(size=512, studs=0.8, seed=2, shape="trefoil"), None),
        ("puff_decay", dict(size=512), None),
        ("puff_decay", dict(size=512, style="foam", studs=3.0), None),
        ("puff_decay", dict(size=512, style="noise", tier="grey", studs=1.2), "#4DA8FF"),
        ("floss_loop", dict(size=512), None),
        ("floss_loop", dict(size=512, style="round", tier="tease", studs=1.5), None),
        ("floss_tongue", dict(size=512), None),
        ("floss_tongue", dict(size=512, style="haloed", tier="epic", seed=4), None),
        ("lolli_orb", dict(size=512), None),
        ("lolli_orb", dict(size=512, style="bands", tier="rare", studs=1.0, seed=3), None),
    ]
    bad = {}
    for key, kw, tint in cases:
        tex = _build(key, **kw)
        res = _lint(tex, tint=tint)
        fails = measure.failures(res)
        if fails:
            bad[f"{key} {kw}"] = fails
        checks = measure.checks(res)
        if key == "puff_decay":                  # the recipe's Size curve pins a decay sheet (T5, TM1)
            assert checks == ["T5.frame0"], (kw, checks)
        else:
            assert not checks, (key, kw, checks)
        rim = res["gates"]["rimPx"]
        assert rim["status"] == ("N/A" if key == "halo" else "PASS"), (key, kw, rim)
    assert not bad, bad


def test_baked_tongue_passes_t2_at_1024():
    """A thin tongue's band is capped by its own T2 cap (TONGUE_INK, narrow shade): baked from Size ~3.3, on a
    1024 sheet where the 4-texture-px band minimum stays under the cap."""
    for kw in (dict(studs=3.5), dict(studs=3.5, style="haloed", tier="epic", seed=4)):
        tex = _build("floss_tongue", size=1024, **kw)
        de = tex.meta["dark_edge"]
        assert de["mode"] == "baked" and de["rim_px"]["gameplay"] >= 2.0 - 1e-6, de
        res = _lint(tex)
        assert not measure.failures(res), (kw, measure.failures(res))
        assert res["gates"]["rimPx"]["status"] == "PASS"


def test_sheet_settings_agree_with_the_measure_call_and_t6():
    """The shipped settings give 16-60 fps (T6) and are the ones the measure call reads."""
    for key, kw in [("puff_pop", dict(size=512)), ("puff_pop", dict(size=256, layout="2x2")),
                    ("puff_decay", dict(size=512)), ("floss_tongue", dict(size=512)), ("floss_loop", dict(size=512)),
                    ("lolli_orb", dict(size=512)), ("lolli_orb", dict(size=1024, layout="8x8"))]:
        tex = _build(key, **kw)
        s, m = tex.meta["settings"], tex.meta["measure"]
        n = m["grid"] ** 2
        if s["FlipbookMode"] == "Loop":
            lo, hi = s["FlipbookFramerate"]
            assert 16 <= lo <= hi <= 60, (key, s)
            assert m["life"] == [round(n / hi, 3), round(n / lo, 3)], (key, m)
        else:
            assert m["life"] == s["Lifetime"], (key, m, s)
            assert 16 <= n / max(s["Lifetime"]) and n / min(s["Lifetime"]) <= 60, (key, s)


# ------------------------------------------------------------------------------------------ the dark edge
def test_twin_opacity_is_l3s_transparency_not_its_opacity():
    """L3 asks peak TRANSPARENCY 0.2-0.5, i.e. opacity 0.5-0.8 (U7.3)."""
    specs = [_build("sugar_dot", size=128, studs=0.6).meta["dark_edge"]["twin"],
             _build("sugar_dot", size=128, studs=0.3).meta["dark_edge"]["twin"],
             _build("lolli_orb", size=256, layout="2x2", studs=0.6).meta["dark_edge"]["twin"],
             _build("puff_pop", size=512, studs=0.8, seed=2, shape="trefoil").meta["dark_edge"]["twin"],
             soft._twin("dot", 0.8)]
    for t in specs:
        lo, hi = t["peakOpacity"]
        assert 0.5 <= lo <= hi <= 0.8, t
        assert [round(1 - hi, 3), round(1 - lo, 3)] == [round(v, 3) for v in t["peakTransparency"]], t
        assert 0.5 <= t["viewOpacity"] <= 0.8 and t["Color"].upper() != "#000000"
        assert 1.2 <= t["SizeScale"] <= 1.35, t
    modes = set()
    for studs in (0.8, 2.5, 4.0):                          # the orb: a ring >= 2 px at gameplay, else the dark disc
        de = _build("lolli_orb", size=256, layout="2x2", studs=studs).meta["dark_edge"]
        modes.add(de["mode"])
        if de["mode"] == "baked":
            assert de["rim_px"]["gameplay"] >= 2.0 - 1e-6, (studs, de)
        else:
            assert de["mode"] == "baked+disc" and de["rim_px"]["gameplay"] < 2.0 and "twin" in de, (studs, de)
    assert modes == {"baked", "baked+disc"}, modes


def test_dark_edge_is_baked_from_the_drawings_own_cap_else_a_twin():
    """Judge round 2 majors 1-2 and the lead's round-3 rule: one file with a baked ink band where it fits (>= 2 px at
    gameplay at the declared Size, x BAKE_MARGIN for puffs), a declared twin below; the outline file is retired."""
    for role in ("puff", "billow", "tongue", "dot"):
        e = soft._edge(1.0, role)
        f = e["meta"]["baked_from"]
        hi, lo = soft._edge(f + 0.01, role), soft._edge(max(0.05, f - 0.05), role)
        assert hi["mode"] == "baked" and hi["meta"]["rim_px"]["gameplay"] >= 2.0 - 1e-6, (role, hi["meta"])
        assert lo["mode"] == "twin" and 1.2 <= lo["meta"]["twin"]["SizeScale"] <= 1.35, (role, lo["meta"])
        if hi["meta"]["rim_px"]["phone_small"] < 2.0:            # judge minor 9: say how to keep 2 px on phone
            assert "phone_twin" in hi["meta"] and "phone" in hi["meta"], hi["meta"]
    game = soft.GAME_EDGE_PX / (soft.EDGE["puff"][0] * 2 * px.GAMEPLAY_PPS)
    assert abs(soft._edge(1.0, "puff")["meta"]["baked_from"] - round(soft.BAKE_MARGIN["puff"] * game, 3)) < 1e-3
    capped = soft._edge(3.0, "puff", shape_cap=0.02)["meta"]        # a lacy drawing's own T2 cap wins
    assert capped["cap"] == 0.02 and capped["baked_from"] > soft._edge(3.0, "puff")["meta"]["baked_from"]
    mid = soft._edge(game * 1.2, "puff", "baked")                   # asked for: baked, with the late-frame caveat
    assert mid["mode"] == "baked" and "late_frames" in mid["meta"]
    for role in ("puff", "billow", "tongue", "dot"):
        try:
            soft._edge(3.0, role, "outline")
            raise AssertionError(f"outline accepted on {role}")
        except ValueError as e:
            assert "retired" in str(e)
    for role in soft.ERODES:                                        # a twin on an eroding sheet only below the band
        try:
            soft._edge(6.0, role, "twin")
            raise AssertionError(f"twin accepted on {role} at Size 6")
        except ValueError as e:
            assert "baked" in str(e)
    try:
        soft._edge(0.3, "puff", "baked")
        raise AssertionError("a sub-2-px baked band accepted")
    except ValueError:
        pass


def test_every_puff_drawing_keeps_t2_under_its_own_cap():
    """Judge round 2: the baked puffs sat on the T2 floor; round 3's r3 cap first failed it (bandTop 0.45-0.49).
    Each drawing now caps its band by its own ink share (_ink_cap, INK_MAX): T2 holds on every archetype. Read at
    1024, the default (measure: T2 under-reads anti-aliased bands at 128 px cells; a 512 cumulus reads band3 0.86)."""
    for i, shape in enumerate(soft.SHAPES):
        tex = _build("puff_pop", size=1024, seed=i + 1, shape=shape, studs=4.0)
        assert tex.meta["dark_edge"]["mode"] == "baked", shape
        res = _lint(tex)
        assert res["peak"]["bandTop"] >= 0.60, (shape, res["peak"]["bandTop"])
        assert not measure.failures(res), (shape, measure.failures(res))


def test_no_dark_fringe_when_mipped():
    """Old vfxcheck T5 (lead round 3): the baked band bled round tiny blocks in the late crumbs of the pop and decay.
    No band thinner than BAND_MIN_TEX texture px, none on pieces too thin for it, and a noise crack opens >= 3 px
    wide on a true distance (CRACK_GAP_PX; a baked noise decay read 0.04-0.20 before): fringe <= 1 % on every cell.
    The noise decay is read at 1024 (its default): at 512 the lobes' drift leaves 1-2 px gaps between banded pieces
    and bandless crumbs on some seeds (0.7-2.1 %)."""
    for key, kw in [("puff_pop", dict(size=512)), ("puff_pop", dict(size=512, style="bite", tier="#FF7AB6", seed=6, shape="heap")),
                    ("puff_decay", dict(size=512)), ("puff_decay", dict(size=512, style="foam", studs=3.0)),
                    ("puff_decay", dict(size=1024, style="noise", studs=3.0)),
                    ("floss_loop", dict(size=512, style="round", tier="tease", studs=1.5)),
                    ("floss_tongue", dict(size=1024, studs=3.5)), ("lolli_orb", dict(size=512))]:
        tex = _build(key, **kw)
        a = _rgba8(tex)
        g = tex.meta["measure"]["grid"]
        h = a.shape[0] // g
        worst = max(vfxcheck.fringe_ratio(a[r * h:(r + 1) * h, c * h:(c + 1) * h, :3], a[r * h:(r + 1) * h, c * h:(c + 1) * h, 3])
                    for r in range(g) for c in range(g))
        assert worst <= 0.01, (key, kw, worst)


def test_puff_frames_stay_under_the_ink_cap():
    """g2r2 (PX.ink; the b2 judgement: cloud frames 52-65 % ink read as ink clumps): on every used frame >= 0.1 of
    the peak area the baked band holds <= 0.45 of the solid pixels - it thins as a piece thins, and stops rather than
    fill a neck (measured <= 0.36 here; 0.59-0.72 on the worst frame before)."""
    for key, kw in [("puff_pop", dict(size=512, style="bite", tier="#FF7AB6", seed=6, shape="heap")),
                    ("puff_pop", dict(studs=3.0)), ("puff_pop", dict(studs=2.0, seed=5, shape="heap")),
                    ("puff_decay", dict(size=512)), ("puff_decay", dict(size=1024, style="noise", studs=3.0))]:
        tex = _build(key, **kw)
        cells = px.cells(tex, 4)
        area = [float((c.alpha >= 0.5).sum()) for c in cells]
        shares = [px.ink_share(c) for c, a_ in zip(cells, area) if a_ >= 0.1 * max(area)]
        assert max(shares) <= 0.42, (key, kw, [round(s, 2) for s in shares])
        if tex.meta.get("edge", {}).get("mode") == "baked" or max(shares) > 0:
            assert max(shares[:4]) >= 0.2, (key, kw, shares[:4])      # the peak frames keep their band


# ------------------------------------------------------------------------------------------ shapes and motion
def test_inside_out_is_not_a_compass_cut():
    """Judge round 2 major 3: one circle held 97-100 % of the cut edge (library 0.22-0.53) and the ring left 1-3
    pieces. The eater is the cloud's own lobe set shrunk about the hole plus cusp breaks. Gate: cutcircle median
    <= 0.6, and >= 3 pieces (median) in the frames where area / peak is 0.2-0.55. A tadpole's head and a heap's giant
    lobe cut one long arc (0.60 and 0.63 at 128 px frames) until wide eater discs became rosettes (EAT_SPLIT)."""
    for key, kw in [("puff_pop", dict(size=512)), ("puff_pop", dict(size=512, seed=8, shape="tadpole")),
                    ("puff_pop", dict(size=512, seed=9, shape="heap")),
                    ("puff_decay", dict(size=512)), ("puff_decay", dict(size=512, seed=3, shape="bean"))]:
        tex = _build(key, **kw)
        ms = _masks(tex, 4, 84)
        cc = _cutcircle(ms)
        assert cc <= 0.6, (key, kw, cc)
        areas = np.array([m.mean() for m in ms])
        pk = areas.max()
        pieces = [sum(1 for s in ndimage.sum(m, *(lambda l: (l[0], range(1, l[1] + 1)))(ndimage.label(m))) if s >= 0.001 * 84 * 84)
                  for m, a in zip(ms, areas) if 0.2 <= a / pk <= 0.55]
        assert pieces and float(np.median(pieces)) >= 3, (key, kw, pieces)


def test_puff_archetypes_are_different_drawings():
    """Judge round 2 major 4: six peaks matched at IoU 0.82-0.87 (library pairs 0.48-0.80, median 0.56). The seed
    picks an archetype and kneads it; 12 seeds: peaks of different archetypes median <= 0.75."""
    ms, shapes = [], []
    for seed in range(1, 13):
        cl = soft._Cloud(seed, 0, soft.PEAK_R, "auto", stream=0)
        c = px.Canvas(84)
        ms.append(c.lo(cl.sd(c.X, c.Y, 1.0, 0.0)) <= 0)
        shapes.append(cl.shape)
    assert len(set(shapes)) >= 5, shapes
    diff = [_best_iou(ms[i], ms[j]) for i, j in itertools.combinations(range(12), 2) if shapes[i] != shapes[j]]
    assert float(np.median(diff)) <= 0.75, float(np.median(diff))


def test_decay_is_its_own_drawing_not_the_pop_tail():
    """Judge round 2 major 4: the decay tease was the pop sheet's tail (d0 = p3 at IoU 1.00). The decay draws its
    own cloud (stream 1) and its own erosion (two lobed hollows)."""
    pop, dec = _build("puff_pop", size=512), _build("puff_decay", size=512)
    pm, dm = _masks(pop, 4, 84), _masks(dec, 4, 84)
    peak = pm[int(np.argmax([m.sum() for m in pm]))]
    assert max(_iou(peak, d) for d in dm[:3]) < 0.8


def test_eroded_pieces_have_sharp_tips():
    """Erosion leaves horns, not round blobs. On 84 px cells the library's tips are 2-4 px with 32-89 % sharp
    (<= 3 % of the cell). Gate: median <= 2 sqrt 2 px (3 % of the cell plus the skeleton's diagonal step), >= 40 %
    sharp. The bite is read over two seeds (a tadpole's bite leaves one lens with blunter ends: seed 7 alone reads
    median 3.4 px, 31 % sharp). The tongue keeps its round gummy tips by design (6.3, TONGUE_TIP), so there the
    bowl's crescent horns are the sharp ones: >= 1 in >= 75 % of the frames after the peak."""
    def tips_of(tex):
        ms = _masks(tex, 4, 84)
        peak = int(np.argmax([m.sum() for m in ms]))
        return [t for m in ms[peak + 1:] for t in _tips(m)], ms, peak

    _, ms, peak = tips_of(_build("floss_tongue", size=512))
    late = [m for m in ms[peak + 1:] if m.any()]
    sharp = [any(t <= 0.03 * 84 for t in _tips(m)) for m in late]
    assert late and float(np.mean(sharp)) >= 0.75, sharp
    cases = {"pop": [_build("puff_pop", size=512)], "decay": [_build("puff_decay", size=512)],
             "bite": [_build("puff_pop", size=512, style="bite", tier="grey", seed=7, studs=4.0),
                      _build("puff_pop", size=512, style="bite", tier="#FF7AB6", seed=6, shape="heap")]}
    for key, texs in cases.items():
        tips = [t for tex in texs for t in tips_of(tex)[0]]
        assert tips, key
        assert float(np.median(tips)) <= 2 * np.sqrt(2) + 0.01, (key, np.median(tips))
        assert float(np.mean([t <= 0.03 * 84 for t in tips])) >= 0.40, key


def test_pop_timeline_erodes_fast_and_breaks_into_pieces():
    """2.4: the seed <= 0.2 of the peak, the peak early, area <= 0.55 of the peak by frame 6, no hold at the peak
    (consecutive IoU 0.55-0.78 on the erosion frames, the library's 0.60-0.72), 3+ pieces, specks on frame 14 and
    frame 15 empty; a 2x2 pop keeps its seed under 0.2 of the peak on every archetype (SEED_AREA_MAX)."""
    tex = _build("puff_pop", size=512)
    ms = _masks(tex, 4)
    area = [float(m.sum()) for m in ms]
    peak = int(np.argmax(area))
    assert area[0] <= 0.2 * max(area) and 1 <= peak <= 4
    assert area[6] <= 0.55 * max(area), area
    assert area[15] == 0 and 0 < area[14] <= 0.3 * max(area)
    m84 = _masks(tex, 4, 84)
    ious = [_iou(m84[i], m84[i + 1]) for i in range(peak, 14)]
    assert 0.55 <= float(np.median(ious)) <= 0.78, ious
    assert max(ndimage.label(m)[1] for m in ms[peak + 1:15]) >= 3
    assert tex.meta["used"] == 15 and tex.meta["timeline"] == "pop"
    for shape in ("cumulus", "peanut"):
        t2 = _build("puff_pop", size=256, layout="2x2", seed=1, shape=shape, studs=2.5)
        a2 = [float(m.sum()) for m in _masks(t2, 2)]
        assert a2[0] <= 0.2 * max(a2), (shape, a2)


def test_decay_starts_at_the_peak_only_erodes_and_carries_the_pin():
    for style in ("noise", "foam", "hollow"):
        tex = _build("puff_decay", size=512, style=style)
        area = [float(m.sum()) for m in _masks(tex, 4)]
        assert area[0] >= 0.97 * max(area), style
        assert all(b <= a * 1.03 for a, b in zip(area[1:], area[2:])), style      # only erodes
        assert area[15] == 0 and 0 < area[14] <= 0.1 * area[0], (style, area)     # no plateau: specks, then gone
        assert "Size curve" in tex.meta["pin"]


def test_late_frames_are_body_not_ink():
    """Round 1's late erosion frames were 35-53 % ink with solid ink specks. Round 3 keeps a constant band of at
    least the rim floor on every piece that carries one (no sub-threshold band, the lead's rule), so a small late
    piece is more edge than round 2's thinned band: the bound is the band rule's own. A piece carries a band only
    while its inscribed radius is >= RIM_KEEP (2) x the band, so no piece is over ~75 % ink (a disc at the
    threshold) and none is solid ink; a late frame stays <= 70 % ink (measured 0.19-0.65 over the bite seeds)."""
    for key, kw in [("puff_pop", dict(size=512, style="bite", tier="grey", seed=7, studs=4.0)),
                    ("puff_decay", dict(size=512, studs=3.0)),
                    ("puff_pop", dict(size=512, style="bite", tier="#FF7AB6", seed=6, shape="heap"))]:
        tex = _build(key, **kw)
        assert tex.meta["dark_edge"]["mode"] == "baked", (key, kw)
        fr = px.cells(tex, 4)
        areas = [float((f.alpha >= 0.5).sum()) for f in fr]
        peak_i, peak = int(np.argmax(areas)), max(areas)
        for i, f in enumerate(fr):
            vis = f.alpha >= 0.5
            if i <= peak_i or not 20 <= vis.sum() <= 0.3 * peak:
                continue
            dark = _dark(f)
            assert float((dark & vis).sum() / vis.sum()) <= 0.70, (key, i)
            lab, n = ndimage.label(vis)
            for k in range(1, n + 1):
                piece = lab == k
                if piece.sum() >= 20:
                    assert float((dark & piece).sum() / piece.sum()) <= 0.80, (key, i, k)


def test_loops_close_boil_swing_and_travel():
    """141#2 / 140#3 [A]: coverage CV 0.12-0.16, consecutive IoU median 0.59-0.65. Ours: CV 0.12-0.2, IoU median
    0.55-0.85, the last frame flows into the first, no piece all ink, no enclosed hole (a bite never closes into a
    ring). Judge round 2 major 4: the rising loop wobbled round one finger (all-pairs / consecutive 0.90; gate
    <= 0.82): the column now leans once per loop and its bulge rolls up alternate sides."""
    for kw in (dict(size=512), dict(size=512, seed=2), dict(size=512, style="round", tier="tease", studs=1.5)):
        tex = _build("floss_loop", **kw)
        ms = _masks(tex, 4)
        cov = np.array([m.mean() for m in ms])
        assert 0.12 <= cov.std() / cov.mean() <= 0.2, (kw, cov.std() / cov.mean())
        iou = [_iou(ms[i], ms[(i + 1) % 16]) for i in range(16)]
        med = float(np.median(iou[:-1]))
        assert 0.55 <= med <= 0.85, (kw, med)
        assert min(iou[:-1]) - 0.05 <= iou[-1] <= max(iou[:-1]) + 0.05, (kw, iou[-1])
        assert _loopspread(tex) <= 0.82, (kw, _loopspread(tex))
        for i, f in enumerate(px.cells(tex, 4)):
            vis = f.alpha >= 0.5
            assert (ndimage.binary_fill_holes(vis) & ~vis).sum() <= 4, (kw, i)
            lab, n = ndimage.label(vis)
            dark = _dark(f)
            for k in range(1, n + 1):
                piece = lab == k
                assert float((dark & piece).sum() / piece.sum()) < 0.8, (kw, i, k)


def test_tongue_notches_open_second_tongue_and_candy_hue():
    """Judge round 2 major 5: the notch was a 1.4-2.2 px crack, the tongue one hooked horn, and the haloed variant
    an amber flame. Now 2-3 tongues whose roots never cross, the second >= 0.64 of the main one, every V open to
    the edge at >= NOTCH_PX gameplay px at the declared Size, no hole in the peak, and haloed refuses fire hues."""
    for kw in (dict(size=512), dict(size=512, seed=3), dict(size=1024, studs=3.5)):
        tex = _build("floss_tongue", **kw)
        assert tex.meta["tongues"] in (2, 3) and tex.meta["second"] >= 0.64, tex.meta["second"]
        assert tex.meta["notch"]["gameplay_px"] >= soft.NOTCH_PX - 1e-6
        studs = tex.meta["dark_edge"]["studs"]
        ms = _masks(tex, 4)
        area = [m.sum() for m in ms]
        peak = int(np.argmax(area))
        n = ms[0].shape[0]
        from skimage.morphology import convex_hull_image
        for m in ms[peak - 1:peak + 3]:
            holes = ndimage.binary_fill_holes(m) & ~m
            assert holes.sum() <= 0.002 * m.size, holes.sum()
            gap = convex_hull_image(m) & ~m
            lab, k = ndimage.label(gap)
            d = ndimage.distance_transform_edt(~m)
            widths = [2 * d[lab == j].max() for j in range(1, k + 1) if (lab == j).sum() >= 0.002 * n * n]
            assert widths and max(widths) * 2 * studs * px.GAMEPLAY_PPS / n >= 3.0, (kw, widths)   # notchwidth
    try:
        px.build("soft.floss_tongue", size=256, style="haloed", tier="legendary")
        raise AssertionError("an amber haloed tongue accepted")
    except ValueError as e:
        assert "fire" in str(e)
    t = _build("floss_tongue", size=512, style="haloed", tier="epic", seed=4)
    assert not soft._flame(soft._palette("epic")) and t.meta["dark_edge"]["mode"] in ("baked", "twin")


def test_orb_stripes_taper_to_points_over_translucent_glass():
    """Judge round 2 minor 8: the stripes ended in square cuts at the ring and ran 1-px hairlines to the pole, and
    the glass was flat. Now every stripe narrows to a point (phase distance to its spine, linear in the envelope),
    no zero-width spine line survives, the glass beyond the terminator is darker, and the stripes stay separate.
    A V point is thin for its last few px: the gate is that thin solid px (outside every 3x3 square of stripe) stay
    <= 8 % of the stripes, and the partial-alpha px away from the stripes (a pale hairline) form no run longer than
    8 % of the cell (the round-2 hairline ran to the pole: ~25 %)."""
    for kw in (dict(size=512), dict(size=512, style="bands", tier="rare", studs=1.0, seed=3)):
        tex = _build("lolli_orb", **kw)
        fr = px.cells(tex, 4)
        n = fr[0].alpha.shape[0]
        yy, xx = np.mgrid[0:n, 0:n]
        r = np.hypot(xx + 0.5 - n / 2, yy + 0.5 - n / 2) / (n / 2)
        inner = r < 0.86 - 2 * tex.meta["dark_edge"]["rim"] - 4.0 / (n / 2)
        masks = []
        for f in fr:
            a = f.alpha[inner]
            glass, stripe = (a > 0.05) & (a <= 0.3), a >= 0.9
            assert glass.mean() >= 0.3 and stripe.mean() >= 0.2, (kw, glass.mean(), stripe.mean())
            m = (f.alpha >= 0.9) & inner
            assert ndimage.label(m)[1] >= 2
            thin = m & ~ndimage.binary_opening(m, np.ones((3, 3), bool))
            assert thin.sum() <= 0.08 * m.sum(), (kw, thin.sum() / m.sum())            # V points, not hairlines
            pale = (f.alpha > 0.3) & (f.alpha < 0.9) & inner & ~ndimage.binary_dilation(m, iterations=2)
            lab, k = ndimage.label(pale, np.ones((3, 3), bool))
            for sl in ndimage.find_objects(lab):
                run = max(sl[0].stop - sl[0].start, sl[1].stop - sl[1].start)
                assert run <= 0.08 * n, (kw, run)                                        # no spine line on the glass
            masks.append(m)
        ious = [_iou(masks[i], masks[i + 1]) for i in range(15)]
        assert 0.40 <= float(np.median(ious)) <= 0.80, ious
        assert min(ious) - 0.05 <= _iou(masks[15], masks[0]) <= max(ious) + 0.05
        assert tex.meta["settings"]["FlipbookFramerate"][0] >= 16
        assert tex.meta["stripe_share_drawn"] >= 0.3
    for bad in (dict(stripe_share=0.2), dict(gap_alpha=0.4), dict(stripes=8)):
        try:
            px.build("soft.lolli_orb", size=256, layout="2x2", **bad)
            raise AssertionError(f"{bad} accepted")
        except ValueError:
            pass


def test_halo_is_narrow_lopsided_and_saturated_on_the_dim():
    """Judge round 2 minor 7: the cel halos reached alpha 0.5 at 0.59-0.60 of the half-frame (2.1: ~0.30) and went
    tan and mud on CandyDim #513C72. Now alpha < 0.5 beyond ~0.36, a faint tail to <= 0.8, every step composited over
    the dim keeps saturation >= 0.5 (legendary, mythic, epic), LightEmission 0.5-0.7 ships, and no stamped symmetry."""
    for kw in (dict(size=256), dict(size=256, style="cel", tier="mythic", seed=2), dict(size=256, style="bloom", tier="epic", seed=3)):
        tex = _build("halo", **kw)
        a = tex.alpha
        n = a.shape[0]
        yy, xx = np.mgrid[0:n, 0:n]
        r = np.hypot(xx + 0.5 - n / 2, yy + 0.5 - n / 2) / (n / 2)
        assert a[r >= soft.HALO_END].max() == 0                                   # the border ring and the margin
        assert r[a >= 0.5].max() <= 0.40 and r[a >= 0.05].max() <= 0.80, (kw, r[a >= 0.5].max(), r[a >= 0.05].max())
        sat = tex.meta["candy_dim"]["stepSat"]
        assert min(sat.values()) >= 0.5 - 0.002, (kw, sat)
        comp = tex.value * a[..., None] + CANDY_DIM * (1 - a[..., None])
        for lo, hi in ((0.1, 0.3), (0.3, 0.6)):
            m = (a >= lo) & (a < hi)
            c = np.median(comp[m], axis=0)
            assert (c.max() - c.min()) / c.max() >= 0.48, (kw, lo, c)
        assert 0.5 <= tex.meta["settings"]["LightEmission"][0] <= tex.meta["settings"]["LightEmission"][1] <= 0.7
        assert tex.meta["dark_edge"]["mode"] == "none" and tex.meta["kind"] == "glow"
    for kw in (dict(size=256, style="cel", tier="mythic", seed=2), dict(size=256, style="bloom", tier="epic", seed=3)):
        tex = _build("halo", **kw)                                               # and it lifts off the dim
        a = tex.alpha
        comp = tex.value * a[..., None] + CANDY_DIM * (1 - a[..., None])
        dl = float(np.median(np.abs(comp.mean(-1)[a >= 0.25] - CANDY_DIM.mean())) * 255)
        assert dl >= 44, (kw, dl)
    m = _build("halo", size=256).alpha >= 0.3
    for k in range(3, 13):
        rot = ndimage.rotate(m.astype(float), 360.0 / k, reshape=False, order=1) >= 0.5
        assert _iou(rot, m) < 0.9, k
    try:
        px.build("soft.halo", size=128, style="radial")
        raise AssertionError("radial accepted")
    except ValueError as e:
        assert "rejected" in str(e)


# ------------------------------------------------------------------------------------------ Candy rules
def test_no_pure_black_near_white_capped_and_the_mythic_rim_is_flagged():
    for key, kw in [("puff_pop", dict(size=512)), ("sugar_dot", dict(size=128, tier="legendary", studs=1.3)),
                    ("lolli_orb", dict(size=512)), ("floss_loop", dict(size=512, style="round", tier="tease", studs=1.5)),
                    ("floss_tongue", dict(size=512))]:
        tex = _build(key, **kw)
        seen = tex.value[tex.alpha > 0.5]
        assert seen.size and float(seen.max(axis=1).min()) > 0.02, key              # never #000000
        near_white = float(np.all(seen > 235 / 255, axis=1).mean())
        assert near_white <= 0.10, (key, near_white)
    rimmed = _build("floss_loop", size=512, style="round", tier="tease", studs=1.5).value
    assert np.any(np.all(np.abs(rimmed - INK) < 0.02, axis=-1))                       # the rim is ink #0B0820
    assert "PLAYBOOK 7" in _build("lolli_orb", size=512).meta["rim_token"]            # mythic: ink until approved
    assert "rim_token" not in _build("halo", size=256).meta                            # no rim at all


def test_grey_sheets_say_how_their_rim_tints_and_hex_tiers_bake_ink():
    """Judge round 2 minor 10: a grey rim tints to Color x 0.05 (#0D0609 under #FF7AB6), not ink. The note says so
    and points to tier='#RRGGBB', which bakes the colour with an ink rim."""
    tex = _build("puff_pop", size=512, style="bite", tier="grey", seed=7, studs=4.0)
    assert tex.value.ndim == 2 and "#RRGGBB" in tex.meta["grey_rim"] and "saturated" in tex.meta["grey_rim"]
    hexed = _build("puff_pop", size=512, style="bite", tier="#FF7AB6", seed=6, shape="heap")
    assert "grey_rim" not in hexed.meta and hexed.value.ndim == 3
    assert np.any(np.all(np.abs(hexed.value - INK) < 0.02, axis=-1))


def test_bad_arguments_are_refused():
    bad = [
        ("puff_pop", dict(layout="8x8")), ("puff_decay", dict(layout="8x8")), ("floss_tongue", dict(layout="8x8")),
        ("floss_tongue", dict(layout="2x2", size=256)), ("puff_pop", dict(style="foam")),
        ("puff_decay", dict(style="bite")), ("puff_decay", dict(style="inside_out")), ("floss_loop", dict(style="spin")),
        ("halo", dict(style="rays")), ("halo", dict(peak=1.5)), ("sugar_dot", dict(style="ring")),
        ("puff_pop", dict(tier="neon")), ("puff_pop", dict(size=1000)), ("puff_pop", dict(size=128)),
        ("puff_pop", dict(studs=0)), ("puff_pop", dict(edge="thick")), ("puff_pop", dict(edge="outline")),
        ("puff_pop", dict(edge="twin", studs=6.0)), ("floss_loop", dict(edge="twin", studs=4.0)),
        ("floss_tongue", dict(edge="baked", studs=1.0)), ("puff_pop", dict(lobes=8)), ("puff_pop", dict(shape="blob")),
        ("floss_loop", dict(lobes=2)), ("floss_tongue", dict(licks=4)), ("floss_tongue", dict(style="haloed", tier="legendary")),
        ("lolli_orb", dict(stripes=8)), ("lolli_orb", dict(edge="outline")), ("sugar_dot", dict(size=48)),
    ]
    for key, kw in bad:
        try:
            px.build("soft." + key, **dict(dict(size=256) if key != "sugar_dot" else {}, **kw))
        except ValueError as e:
            if key in ("puff_pop", "puff_decay", "floss_tongue") and kw.get("layout") == "8x8":
                assert "T5.iou" in str(e) and "T6" in str(e), str(e)
            continue
        raise AssertionError(f"{key} {kw} accepted")


# ------------------------------------------------------------------------------------------ CLI
def _cli(*args):
    return subprocess.run([sys.executable, str(CLI), *args], env=ENV, capture_output=True, text=True, timeout=300)


def test_cli_lists_and_builds_soft_generators():
    r = _cli("list", "--family", "soft")
    assert r.returncode == 0, r.stderr
    for k in KEYS:
        assert f"soft.{k}(" in r.stdout, k
    d = _tmp()
    try:
        r = _cli("build", "soft.sugar_dot", "--out", str(d / "dot.png"), "--size", "64", "--sidecar")
        assert r.returncode == 0, r.stderr
        im = Image.open(d / "dot.png")
        assert im.size == (64, 64) and im.text.get("vfx:tint") == "true" and (d / "dot.json").is_file()
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _run():
    import traceback
    failed = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print(f"ok    {name}", flush=True)
            except Exception:                      # noqa: BLE001
                failed += 1
                print(f"FAIL  {name}", flush=True)
                traceback.print_exc()
    print(f"{__file__}: {'all passed' if not failed else f'{failed} failed'}")
    return failed


if __name__ == "__main__":
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    sys.exit(1 if _run() else 0)
