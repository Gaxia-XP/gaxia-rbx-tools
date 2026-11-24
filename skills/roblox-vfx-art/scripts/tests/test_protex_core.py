"""Tests for protex.core and protex/cli.py: SDF drawing, noise, toon shading, rims and twins,
erosion operators, timelines, sheet assembly, save(), the registry and the CLI.

Run: python scripts/tests/test_protex_core.py   (or scripts/tests/run_all.py)
"""
import json
import math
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
import protex  # noqa: E402
from protex import core as px  # noqa: E402

CLI = SCRIPTS / "protex" / "cli.py"
ENV = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")


def _tmp():
    return Path(tempfile.mkdtemp(prefix="protex_test_"))


def _bands(vals):
    """texlint's greedy flat-band shares (modal value +-0.06, three times)."""
    v = vals.copy()
    n0 = max(len(v), 1)
    out = []
    for _ in range(3):
        if len(v) == 0:
            out.append(0.0)
            continue
        hist, edges = np.histogram(v, bins=50, range=(0, 1))
        i = int(np.argmax(hist))
        sel = np.abs(v - (edges[i] + edges[i + 1]) / 2) <= 0.06
        out.append(float(sel.sum() / n0))
        v = v[~sel]
    return out


def _lum(tex):
    v = tex.value
    return v if v.ndim == 2 else 0.299 * v[..., 0] + 0.587 * v[..., 1] + 0.114 * v[..., 2]


def _puff(c, scale=1.0):
    X, Y = c.X / scale, c.Y / scale
    sd = px.circle(X, Y, 0.45)
    for k in range(6):
        a = 2 * math.pi * k / 6 + 0.3
        sd = px.smooth_union(sd, px.circle(X, Y, 0.3, 0.5 * math.cos(a), 0.5 * math.sin(a)), 0.08)
    return sd * scale


# ------------------------------------------------------------------------------------------ canvas, SDF
def test_canvas_supersamples_at_least_4x():
    c = px.Canvas(64, ss=2)
    assert c.ss == 4 and c.X.shape == (256, 256)
    assert abs(c.X.max() - (1 - 0.5 / 128)) < 1e-6 and abs(c.Y.max() - c.X.max()) < 1e-6   # y up, +-1 units
    assert abs(c.px(32) - 1.0) < 1e-9
    for bad in (4, 2048):
        try:
            px.Canvas(bad)
        except ValueError:
            pass
        else:
            raise AssertionError(f"Canvas({bad}) must be refused")


def test_sdf_primitives_are_exact_where_it_matters():
    X = np.array([0.0, 0.5, 1.0, 0.0], np.float32)
    Y = np.array([0.0, 0.0, 0.0, 0.8], np.float32)
    assert np.allclose(px.circle(X, Y, 0.5), [-0.5, 0.0, 0.5, math.hypot(0, 0.8) - 0.5], atol=1e-6)
    assert np.allclose(px.box(X, Y, 0.5, 0.25), [-0.25, 0.0, 0.5, 0.55], atol=1e-6)
    sq = [(-0.5, -0.25), (0.5, -0.25), (0.5, 0.25), (-0.5, 0.25)]
    assert np.allclose(px.polygon(X, Y, sq), px.box(X, Y, 0.5, 0.25), atol=1e-5)
    assert np.allclose(px.polygon(X, Y, sq[::-1]), px.box(X, Y, 0.5, 0.25), atol=1e-5)    # any winding
    t = px.tapered(np.array([0.0, 1.0, 0.5]), np.array([0.0, 0.0, 0.0]), (0, 0), (1, 0), 0.3, 0.1)
    assert np.allclose(t, [-0.3, -0.1, -0.2], atol=1e-3)
    assert px.heart(np.array([0.0]), np.array([0.0]), 1.6)[0] < -0.3
    assert px.star(np.array([0.0]), np.array([0.85 - 1e-3]), 5, 0.85, 0.4)[0] <= 1e-3        # tip at r_out, up
    assert abs(px.ring(np.array([0.8]), np.array([0.0]), 0.8, 0.2)[0] + 0.1) < 1e-6
    x2, y2 = px.rot(np.array([1.0]), np.array([0.0]), 90)
    assert abs(x2[0]) < 1e-6 and abs(y2[0] + 1) < 1e-6             # coordinates turn -90: shapes turn +90
    fx, fy = px.polar(np.array([0.0]), np.array([1.0]), 4)
    assert abs(fx[0] - 1) < 1e-6 and abs(fy[0]) < 1e-6             # 90 deg folds onto +X with n = 4


def test_shape_operators():
    a, b = np.array([-0.2, 0.3, 0.5]), np.array([0.4, -0.1, 0.6])
    assert np.allclose(px.union(a, b), np.minimum(a, b)) and np.allclose(px.intersect(a, b), np.maximum(a, b))
    assert np.allclose(px.subtract(a, b), np.maximum(a, -b))
    assert np.allclose(px.offset(a, 0.1), a - 0.1)
    su = px.smooth_union(a, b, 0.2)
    assert np.all(su <= np.minimum(a, b) + 1e-9)                   # smooth union only adds material
    assert abs(px.smooth_union(np.array([-1.0]), np.array([1.0]), 0.2)[0] + 1) < 1e-9   # exact far from the join
    assert np.all(px.smooth_subtract(a, b, 0.2) >= px.subtract(a, b) - 1e-9)
    s = np.array([-0.5, -0.05, 0.1])
    assert np.allclose(px.band(s, 0.2), [0.3, -0.05, 0.1])          # keeps the outer 0.2 only
    assert np.allclose(px.onion(s, 0.2), np.abs(s) - 0.1)


def test_edges_are_crisp_after_supersampling():
    c = px.Canvas(128)
    tex = c.finish(1.0, c.cov(px.circle(c.X, c.Y, 0.8)))
    a = tex.alpha
    core = a >= 0.5
    assert (a >= 0.8).sum() / core.sum() >= 0.75                    # T1 solid core
    gy, gx = np.gradient(a)
    g = np.hypot(gx, gy)
    edge = (a >= 0.3) & (a <= 0.7) & ndimage.binary_dilation(a >= 0.7, iterations=2) & (g > 1e-3)
    rise = np.median(np.clip(0.8 / g[edge], 0, 128))
    assert rise <= 0.02 * 128, rise                                # T1 edge rise <= 2 % of the span
    assert a[0].max() == 0 and a[64, 64] == 1.0                    # alpha exactly 0 outside, 1 inside


# ------------------------------------------------------------------------------------------ noise
def test_noise_is_seeded_bounded_and_periodic():
    c = px.Canvas(32)
    n1, n2, n3 = px.perlin(c.X, c.Y, 3, seed=1), px.perlin(c.X, c.Y, 3, seed=1), px.perlin(c.X, c.Y, 3, seed=2)
    assert np.array_equal(n1, n2) and not np.allclose(n1, n3)
    assert n1.min() >= -1 and n1.max() <= 1 and n1.std() > 0.1
    f = px.fbm(c.X, c.Y, 2, 4, seed=3)
    assert f.min() >= -1.0001 and f.max() <= 1.0001
    per = px.perlin(c.X, c.Y, 2.0, seed=5, period=4)
    per2 = px.perlin(c.X + 2.0, c.Y, 2.0, seed=5, period=4)       # + 4 lattice cells = one period
    assert np.allclose(per, per2, atol=1e-5)
    assert np.allclose(px.loop_noise(c.X, c.Y, 0.0, seed=4), px.loop_noise(c.X, c.Y, 1.0, seed=4), atol=1e-5)
    assert not np.allclose(px.loop_noise(c.X, c.Y, 0.0, seed=4), px.loop_noise(c.X, c.Y, 0.5, seed=4))
    wx, wy = px.warp(c.X, c.Y, 0.1, seed=1)
    assert 0 < np.abs(wx - c.X).max() <= 0.1 + 1e-6 and 0 < np.abs(wy - c.Y).max() <= 0.1 + 1e-6


def test_field_sd_turns_a_field_into_a_distance():
    c = px.Canvas(64)
    true = px.circle(c.X, c.Y, 0.6)
    est = c.field_sd(3.0 * true * (1 + 0.5 * c.X ** 2))           # any field with the same zero set
    near = np.abs(true) < 0.05
    assert np.abs(est[near] - true[near]).max() < 0.01
    ms = c.mask_sd(true <= 0)
    assert np.abs(ms[near] - true[near]).max() < 2.0 / c.hunit


# ------------------------------------------------------------------------------------------ toon, rim, twin
def test_toon_gives_flat_bands_that_pass_t2():
    c = px.Canvas(128)
    tn = px.toon(c, _puff(c), rim=0.03)
    for tex in (tn.grey(), tn.color("legendary"), tn.color("epic")):
        core = tex.alpha >= 0.5
        top, b2, b3 = _bands(_lum(tex)[core])
        assert top >= 0.60 and top + b2 + b3 >= 0.88, (top, b2, b3)          # T2 bandTop, band3
    sh = tn.shares()
    assert sh["body"] >= 0.6 and 0.02 < sh["highlight"] <= 0.10 and 0.1 < sh["shade"] < 0.3, sh
    assert abs(sum(sh.values()) - 1) < 1e-3
    assert tn.meta["shade_k"] > 0 and tn.meta["hl_k"] > 0
    g = tn.grey()
    ring = (g.alpha > 0.9) & ~ndimage.binary_erosion(g.alpha > 0.9, iterations=2)
    assert np.median(g.value[ring]) < 0.2                          # the outer edge is the ink rim
    try:
        px.toon(c, _puff(c), highlight=0.2)
    except ValueError:
        pass
    else:
        raise AssertionError("highlight > 0.10 must be refused (T2 near-white)")


def test_toon_outputs_grey_for_tint_and_baked_colour():
    c = px.Canvas(128)
    tn = px.toon(c, _puff(c), rim=0.03)
    g, col = tn.grey(), tn.color("legendary")
    assert g.value.ndim == 2 and g.meta["tint"] is True
    assert col.value.ndim == 3 and col.meta["tint"] is False
    rgb8 = np.round(col.value * 255)
    vis = col.alpha >= 0.5
    nearwhite = (rgb8 > 235).all(axis=-1) & vis
    assert nearwhite.sum() / vis.sum() <= 0.10                     # T2 / 2.0: cream only as the highlight
    body = np.abs(col.value - px.hex_rgb("#FF9F1C")).max(axis=-1) < 2 / 255
    assert body[vis].mean() >= 0.5                                 # the body is the tier token itself
    rim = np.abs(col.value - px.hex_rgb("#5A3300")).max(axis=-1) < 2 / 255
    assert rim[vis].mean() > 0.05                                  # the rim is the tier's darkest shade
    assert px.palette("mythic")["proposed"] == ("rim",)            # needs the user's OK (PLAYBOOK 7 item 21)
    assert px.palette("legendary", shade="token")["shade"] == "#C77700"


def test_toon_keeps_the_body_dominant_and_thins_rims_on_slivers():
    c = px.Canvas(128)
    tn = px.toon(c, px.circle(c.X, c.Y, 0.85), rim=0.06, shade=0.3, highlight=0.1)
    assert "reduced" in tn.meta and tn.shares()["body"] >= 0.60, (tn.meta, tn.shares())
    small = px.toon(c, px.circle(c.X, c.Y, 0.45), rim=0.06)       # the rim takes half of a small shape
    assert "warning" in small.meta and "T2" in small.meta["warning"]
    sliver = px.band(px.circle(c.X, c.Y, 0.8), 0.12)              # a thin band: half-thickness 0.06 units
    thin = px.toon(c, sliver, rim=0.04, shade=0, highlight=0).shares()
    fixed = px.toon(c, sliver, rim=0.04, shade=0, highlight=0, rim_thin=0).shares()
    assert fixed["body"] < 0.1 and thin["body"] > 0.4, (fixed, thin)   # no ink-only scratches


def test_rim_formula_and_plan_follow_playbook_0_6():
    assert abs(px.rim_fraction(1.0) - 2 / 44.8) < 1e-9
    assert abs(px.rim_fraction(0.5) - 2 / 22.4) < 1e-9            # 9 %
    assert px.rim_fraction(2.4) == px.RIM_FLOOR                    # 1.9 % < the 2 % floor
    p = px.rim_plan(0.8)
    assert p["mode"] == "twin" and abs(p["rim_px"]["gameplay"] - 2.0) < 0.01
    assert abs(p["twin_edge_px"]["gameplay"] - 0.15 * 2 * 0.8 * 22.4) < 0.01
    assert px.rim_plan(1.5)["mode"] == "baked"


def test_twin_spec_and_silhouette():
    t = px.twin_spec("outline", size=0.8)
    assert t["SizeScale"] == 1.3 and t["Color"] == px.INK and t["LightEmission"] == 0
    # PLAYBOOK L3: peak TRANSPARENCY 0.2-0.5 = opacity 0.5-0.8 (the soft, line and sticker families' core request)
    assert t["peakOpacity"] == [0.5, 0.8] and t["peakTransparency"] == [0.2, 0.5] and abs(t["Size"] - 1.04) < 1e-9
    assert t["viewOpacity"] == px.TWIN_VIEW
    assert px.twin_spec("core")["SizeScale"] == 0.75
    assert px.twin_spec("outline", tint="legendary")["Color"] == "#5A3300"      # a grey sheet tinted Legendary
    assert px.twin_spec("outline", tint="#FF9F1C")["Color"] == "#5A3300"        # the tier body hex resolves too
    assert px.twin_spec("outline", tint="#FF7AB6", color=px.INK)["Color"] == px.INK
    odd = px.twin_spec("outline", tint="#6699CC")["Color"]
    assert odd != px.INK and max(px.hex_rgb(odd)) < 0.35                       # body x 0.33: a dark shade of the tint
    for bad in (dict(ratio=1.5), dict(color="#000000")):
        try:
            px.twin_spec("outline", **bad)
        except ValueError:
            pass
        else:
            raise AssertionError(f"twin_spec {bad} must be refused (L3, U7)")
    c = px.Canvas(64)
    tex = px.toon(c, px.circle(c.X, c.Y, 0.7), rim=0.04).color("rare")
    s = px.silhouette(tex)
    assert s.value.ndim == 2 and np.all(s.value == 1.0) and np.array_equal(s.alpha, tex.alpha)
    s2 = px.silhouette(tex, color=px.GRAPE, grow_px=2)
    assert s2.value.ndim == 3 and (s2.alpha > 0).sum() > (tex.alpha > 0).sum()


# ------------------------------------------------------------------------------------------ erosion
def _area(c, sd):
    return float((c.lo(sd) <= 0).mean())


def test_inside_out_opens_the_centre_first_and_only_shrinks():
    c = px.Canvas(64)
    sd0 = _puff(c)
    areas = [_area(c, px.erode_inside_out(c, sd0, e, seed=1)) for e in (0.0, 0.3, 0.6, 0.9)]
    assert areas[0] == _area(c, sd0) and all(x > y for x, y in zip(areas, areas[1:])), areas
    lo = c.lo(px.erode_inside_out(c, sd0, 0.35, seed=1))
    assert lo[32, 32] > 0 and lo[32, 13] <= 0                      # a hole at the centre, the outside (x -0.6) kept
    assert _area(c, px.erode_inside_out(c, sd0, 1.0, seed=1)) == 0.0


def test_bite_eats_from_its_side():
    c = px.Canvas(64)
    sd = px.erode_bite(c, px.circle(c.X, c.Y, 0.8), 0.45, side=(1, 0), wobble=0.1, seed=1)
    lo = c.lo(sd)
    assert lo[32, 55] > 0 and lo[32, 10] <= 0                     # +X side gone, -X side kept


def test_noise_dissolve_erodes_without_fading():
    c = px.Canvas(64)
    sd0 = _puff(c)
    areas = [_area(c, px.erode_noise(c, sd0, e, seed=2)) for e in (0.0, 0.3, 0.5, 0.7, 0.95)]
    assert all(x >= y for x, y in zip(areas, areas[1:])) and areas[-1] < 0.25 * areas[0], areas
    tex = px.toon(c, px.erode_noise(c, sd0, 0.6, seed=2), rim=0.03).grey()
    vis = tex.alpha >= 0.1
    assert np.percentile(tex.alpha[vis], 90) >= 0.99              # T5 keep: the mask shrinks, alpha holds


def test_soften_rounds_and_keeps_empty_frames_empty():
    c = px.Canvas(64)
    empty = np.full(c.X.shape, 5.0, np.float32)
    assert (px.soften(c, empty, 0.05) > 0).all()
    spiky = px.union(px.circle(c.X, c.Y, 0.5), px.box(c.X, c.Y, 0.9, 0.012))   # a hairline spike
    soft = px.soften(c, spiky, 0.05)
    assert (c.lo(soft) <= 0).sum() < (c.lo(spiky) <= 0).sum() and c.lo(soft)[32, 60] > 0


def test_break_arcs_makes_n_round_ended_arcs():
    c = px.Canvas(128)
    band = px.band(px.circle(c.X, c.Y, 0.8), 0.1)
    assert px.break_arcs(c, band, 0.05, 1.0) is band
    arcs = px.break_arcs(c, band, 0.05, 0.5, n=6, jitter=0.0)
    lab, n = ndimage.label(c.lo(arcs) <= 0)
    assert n == 6, n
    assert (c.lo(arcs) <= 0).sum() < 0.65 * (c.lo(band) <= 0).sum()


def test_fat_needle_dots_thins_then_breaks_into_dots():
    c = px.Canvas(128)
    arms = px.star_arms(4, 0.85, 1.3)
    assert abs(math.hypot(*arms[0][1]) - 0.85) < 1e-9 and abs(math.hypot(*arms[1][1]) - 0.85 / 1.3) < 1e-9
    areas = [_area(c, px.fat_needle_dots(c, arms, t)) for t in (0.0, 0.3, 0.6)]
    assert areas[0] > areas[1] > areas[2]
    lab, n = ndimage.label(c.lo(px.fat_needle_dots(c, arms, 0.85)) <= 0)
    assert n >= 5, n                                                # the arms are dots now


# ------------------------------------------------------------------------------------------ timelines, sheets
def test_plan_is_front_loaded():
    keys = px.plan(16, "pop")
    assert len(keys) == 16 and keys[0].grow ** 2 <= 0.2            # frame 0 area <= 0.2 of the peak (T5 pop)
    pk = next(k.i for k in keys if k.phase == "peak")
    assert pk / 15 <= 0.35 and keys[-1].empty and not keys[-2].empty
    er = [k.erode for k in keys if k.phase == "erode"]
    assert all(x < y for x, y in zip(er, er[1:])) and len(er) / 16 >= 0.45
    d = px.plan(16, "decay", used=10)
    assert d[0].phase == "peak" and d[0].grow == 1 and sum(k.empty for k in d) == 6
    assert all(k.phase == "loop" for k in px.plan(8, "loop"))
    r = px.resample(px.TABLES["ring_thin_band"], 12, log=True)
    assert abs(r[0] - 0.77) < 1e-9 and abs(r[-1] - 0.01) < 1e-9 and np.all(np.diff(r) < 0)


def test_sheet_pads_orders_and_guards_the_margin():
    c = px.Canvas(64)
    frames = [c.finish(1.0, c.cov(px.circle(c.X, c.Y, 0.2 + 0.05 * i))) for i in range(10)]
    sh = px.sheet(frames)
    assert sh.meta["layout"] == "4x4" and sh.meta["frames"] == 16 and sh.meta["used"] == 10
    assert sh.alpha.shape == (256, 256)
    cells = px.cells(sh)
    assert np.array_equal(cells[5].alpha, frames[5].alpha) and cells[12].alpha.max() == 0   # row-major, padded
    big = c.finish(1.0, c.cov(px.circle(c.X, c.Y, 0.99)))
    try:
        px.sheet([big] + frames[:3])
    except px.MarginError as e:
        assert "frame 0" in str(e)
    else:
        raise AssertionError("a frame past the cell margin must be refused")
    assert px.sheet([big] + frames[:3], strict=False).meta["layout"] == "2x2"
    assert px.sheet([px.Tex.empty(512)] * 4).alpha.shape == (1024, 1024)      # 2x2 of 512 is the 1024 cap
    for bad in ([px.Tex.empty(1024)] * 4, frames[:2] + [px.Tex.empty(64, colour=True)]):
        try:
            px.sheet(bad)
        except ValueError:
            pass
        else:
            raise AssertionError("an over-1024 sheet or a grey/colour mix must be refused")


def test_layout_for_follows_t6():
    assert px.layout_for(0.5, 0.8)["layout"] == "4x4"
    assert px.layout_for(0.1, 0.2)["layout"] == "2x2"
    assert px.layout_for(1.5, 3.0)["layout"] == "8x8"
    assert px.layout_for(0.5, 0.8)["fps"] == [32.0, 20.0]
    try:
        px.layout_for(0.05, 2.0)
    except ValueError as e:
        assert "16-60" in str(e)
    else:
        raise AssertionError("a Lifetime spread no grid can hold must be refused")


# ------------------------------------------------------------------------------------------ save, preview
def test_baked_hues_name_the_colours_a_texture_bakes():
    v = np.zeros((64, 64, 3), np.float32)
    v[:, :40] = px.hex_rgb("#FF9F1C")
    v[:, 40:] = px.hex_rgb("#7A1F4E")
    v[:, 39] = px.hex_rgb("#FFA326")              # a 1-px gradient step: too rare, and too close to the body
    a = np.ones((64, 64), np.float32)
    assert px.baked_hues(px.Tex(v, a, {})) == ["#FF9F1C", "#7A1F4E"]
    assert px.baked_hues(px.Tex(v, a, {"palette": {"body": "#FF9F1C", "rim": "#0B0820"}})) == ["#0B0820", "#FF9F1C"]
    assert px.baked_hues(px.Tex(v[..., 0], a, {})) == []                 # a tint texture has no baked hues


def test_placement_facts_measure_reach_hole_and_direction():
    """The sidecar's placement block (the compose recipe's texture.visibleFrac / ink / hole / directional)."""
    yy, xx = np.mgrid[0:64, 0:64]
    r = np.hypot(xx - 31.5, yy - 31.5) / 32.0
    v = np.ones((64, 64), np.float32)
    ring = ((r >= 0.5) & (r <= 0.75)).astype(np.float32)
    f = px.placement_facts(px.Tex(v, ring, {"kind": "sprite", "settings": {"Rotation": [-15, 15]}}))
    assert abs(f["visibleFrac"] - 0.75) <= 0.03 and abs(f["hole"] - 0.5) <= 0.03 and f["directional"] is True
    assert all(abs(s - 1.0) <= 0.03 for s in f["ink"].values())
    arch = ring * (yy < 32)                                        # the upper half only: no ink under the centre
    g = px.placement_facts(px.Tex(v, arch, {"kind": "sprite", "settings": {"Rotation": [-180, 180]}}))
    assert g["ink"]["down"] <= 0.03 and g["ink"]["up"] >= 0.97 and g["directional"] is False
    dot = (r <= 0.3).astype(np.float32)
    h = px.placement_facts(px.Tex(v, dot, {"kind": "sprite"}))
    assert h["hole"] <= 0.03 and h["directional"] is None
    sheet = px.Tex(np.ones((128, 128), np.float32), np.zeros((128, 128), np.float32), {"kind": "flipbook", "layout": "2x2"})
    sheet.alpha[:64, :64] = dot
    sheet.alpha[:64, 64:] = ring
    k = px.placement_facts(sheet)
    assert len(k["hole"]) == 4 and k["hole"][0] <= 0.03 and abs(k["hole"][1] - 0.5) <= 0.03 and k["hole"][2] == 1.0


def test_save_writes_straight_alpha_with_bleed_and_metadata():
    d = _tmp()
    try:
        v = np.full((64, 64, 3), 0.2, np.float32)
        v[..., 0] = 1.0
        a = np.zeros((64, 64), np.float32)
        a[20:44, 20:44] = 0.5
        meta = px.save(px.Tex(v, a, {"kind": "sprite", "lint": "soft"}), d / "t.png", gen={"gen": "protex:x.y"}, sidecar=True)
        im = Image.open(d / "t.png")
        arr = np.asarray(im.convert("RGBA"))
        assert tuple(arr[30, 30]) == (255, 51, 51, 128)            # straight alpha: colour not premultiplied
        assert tuple(arr[0, 0, :3]) == (255, 51, 51)               # colour bled under alpha 0 (no dark fringe)
        assert im.text["vfx:kind"] == "sprite" and im.text["vfx:tint"] == "false" and im.text["vfx:lint"] == "soft"
        assert json.loads(im.text["vfx:gen"])["gen"] == "protex:x.y"
        import hashlib
        assert meta["sha1"] == hashlib.sha1((d / "t.png").read_bytes()).hexdigest() and meta["border_ok"]
        side = json.loads((d / "t.json").read_text(encoding="utf-8"))
        assert side["sha1"] == meta["sha1"]
        assert set(side["placement"]) == {"visibleFrac", "ink", "hole", "directional", "tint", "erodes"}
        assert side["placement"]["tint"] is False and side["placement"]["erodes"] is False   # colour-baked sprite
        a2 = a.copy()
        a2[0, 30] = 1.0
        assert px.save(px.Tex(v, a2, {}), d / "ring.png")["border_ok"] is False
        try:
            px.save(px.Tex(v[:60, :60], a[:60, :60], {}), d / "bad.png")
        except ValueError:
            pass
        else:
            raise AssertionError("a side that is not a power of two must be refused")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_saved_toon_textures_pass_vfxcheck():
    import vfxcheck
    d = _tmp()
    try:
        c = px.Canvas(128)
        tn = px.toon(c, px.star(c.X, c.Y, 4, px.SPAN, 0.34, round=0.09), rim=px.rim_fraction(1.5))
        for name, tex in (("grey.png", tn.grey()), ("col.png", tn.color("gold"))):
            px.save(tex, d / name)
            res = vfxcheck.check_file(d / name)
            assert not res["fail"], (name, res["fail"])
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_preview_and_strip_render_on_a_plate():
    c = px.Canvas(64)
    tex = px.toon(c, px.circle(c.X, c.Y, 0.7), rim=0.04).color("epic")
    img = px.preview(tex, sizes=(64, 24), twin=px.twin_spec("outline"), pad=4)
    assert img.dtype == np.uint8 and img.shape[0] == int(round(64 * 1.3)) + 8
    base = np.ones((20, 20, 3), np.float32)
    px.composite(base, tex, 20, (10, 10), color=px.INK)
    assert np.allclose(base[10, 10], px.hex_rgb("#B07CFF") * px.hex_rgb(px.INK), atol=0.02)   # Color multiplies
    assert base[0, 0].min() == 1.0 and base.max() <= 1.0
    sh = px.sheet([tex] * 4, mode="Loop")
    assert px.strip(sh, px=32).shape[1] == 4 * (32 + 4)
    assert px.load_plate("sky").shape[2] == 3


# ------------------------------------------------------------------------------------------ the families' core requests
def test_convex_polygon_matches_the_exact_polygon():
    c = px.Canvas(64)
    pts = [(0.8, 0.0), (0.3, 0.7), (-0.6, 0.5), (-0.7, -0.4), (0.2, -0.8)]
    ref = px.polygon(c.X, c.Y, pts)
    for p in (pts, pts[::-1]):
        fast = px.polygon(c.X, c.Y, p, convex=True)
        assert np.abs(fast - ref).max() < 1e-4, np.abs(fast - ref).max()
    try:
        px.convex_polygon(c.X, c.Y, [(0, 0), (1, 0), (0.2, 0.2), (0, 1)])
    except ValueError:
        pass
    else:
        raise AssertionError("a concave polygon must be refused on the fast path")


def test_rim_k_follows_the_local_width():
    c = px.Canvas(128)
    sliver = px.band(px.circle(c.X, c.Y, 0.8), 0.12)
    th = px.thickness(c, sliver, 0.2)
    m = c.lo(sliver) <= 0
    assert 0.03 < float(np.median(th[m])) < 0.08                  # half of the 0.12 band
    k = px.toon(c, sliver, rim=0.04, shade=0, highlight=0, rim_k=0.28)
    assert k.meta["rim_k"] == 0.28 and k.shares()["rim"] < 0.4, k.shares()   # the rim keeps off the thin band
    thick = px.toon(c, px.circle(c.X, c.Y, 0.85), rim=0.03, shade=0, highlight=0, rim_k=0.28).shares()
    plain = px.toon(c, px.circle(c.X, c.Y, 0.85), rim=0.03, shade=0, highlight=0).shares()
    assert abs(thick["rim"] - plain["rim"]) < 0.02                # a thick disc keeps the full rim


def test_hero_toon_weights_the_shadow_side_and_t2_fit_keeps_the_body():
    c = px.Canvas(128)
    sd = px.circle(c.X, c.Y, 0.8)
    tn = px.hero_toon(c, sd, rim=0.03, weight=1.25)
    w = tn.weights["rim"]
    lit, shadow = w[20:44, 20:44].sum(), w[84:108, 84:108].sum()   # the light comes from the upper left
    assert shadow > 1.5 * lit, (lit, shadow)
    assert abs(px.weighted_share(c, sd, 0.03, 1.25) - tn.shares()["rim"]) < 0.05
    big = lambda s: [(px.circle(c.X, c.Y, 0.6 * s + 1e-3, 0.1, -0.1), "glass")] if s > 0 else []   # noqa: E731
    fit, s = px.t2_fit(c, sd, 0.03, big, weight=1.25)
    assert fit.shares()["body"] >= px.BODY_MIN_T2 and s < 1.0 and fit.meta["t2_scale"] == s
    tex = fit.color("epic", extra={"glass": "#CCAAFF"})
    assert tex.meta["palette"]["glass"] == "#CCAAFF" and px.t2_estimate(tex)["bandTop"] >= 0.60
    try:
        fit.color("epic")
    except ValueError as e:
        assert "glass" in str(e)
    else:
        raise AssertionError("an extra role without a colour must be refused")
    assert fit.grey({"glass": 0.97}).value.ndim == 2
    myth = px.toon(c, sd, rim=0.03).color("mythic")
    assert "PLAYBOOK 7" in myth.meta["proposed"]                   # the proposed Mythic rim is flagged automatically
    assert "proposed" not in px.toon(c, sd, rim=0.0).color("mythic").meta


def test_outline_files_hug_every_frame():
    c = px.Canvas(128)
    sd = px.segment(c.X, c.Y, (-0.6, 0.0), (0.6, 0.0), 0.08)
    even = px.outline_frame(c, sd, c.px(4))
    follow = px.outline_frame(c, px.circle(c.X, c.Y, 0.6), c.px(4), follow=1.0)
    lit = c.finish(1.0, c.cov(sd))
    assert even.meta["part"] == "outline" and even.value.ndim == 2
    assert (even.alpha >= 0.5).sum() > (lit.alpha >= 0.5).sum() and np.all(even.alpha >= lit.alpha - 1e-6)
    assert (follow.alpha >= 0.5).sum() > 0
    sh = px.sheet([lit, px.Tex.empty(128), lit, lit], mode="OneShot")
    of = px.outline_file(sh, 3)
    assert of.meta["layout"] == "2x2" and of.meta["part"] == "outline" and of.meta["outline"]["Color"] == px.INK
    cs, ls = px.cells(of), px.cells(sh)
    assert cs[1].alpha.max() == 0                                  # an empty frame stays empty
    grown = (cs[0].alpha >= 0.5) & ~(ls[0].alpha >= 0.5)
    assert grown.sum() > 0 and np.all(cs[0].alpha[ls[0].alpha >= 0.5] == 1.0)


def test_clean_drop_moons_union_and_windowed_strokes():
    c = px.Canvas(128)
    big = px.circle(c.X, c.Y, 0.5)
    speck = px.circle(c.X, c.Y, 0.02, 0.8, 0.8)
    sd = np.minimum(big, speck)
    cl = px.clean(c, sd, min_depth=c.px(2), min_area=(c.px(3)) ** 2)
    assert (c.lo(cl) <= 0)[5:20, 110:125].sum() == 0 and (c.lo(cl) <= 0).sum() > 0.9 * (c.lo(big) <= 0).sum()
    moon = px.subtract(px.circle(c.X, c.Y, 0.12, -0.75, 0.7), px.circle(c.X, c.Y, 0.11, -0.70, 0.7))
    dm = px.drop_moons(c, np.minimum(big, moon))
    assert (c.lo(dm) <= 0)[:30, :30].sum() == 0 and (c.lo(dm) <= 0).sum() > 0
    u = px.union_exact(c, big, px.circle(c.X, c.Y, 0.5, 0.6, 0.0))
    assert ((u <= 0) == (np.minimum(big, px.circle(c.X, c.Y, 0.5, 0.6, 0.0)) <= 0)).mean() > 0.999
    pts, radii = [(-0.7, -0.2), (0.0, 0.3), (0.7, -0.1)], [0.02, 0.1, 0.02]
    w = px.stroke(c, pts, radii)
    full = px.polyline(c.X, c.Y, pts, radii)
    near = full < 0.15
    assert np.abs(w[near] - full[near]).max() < 1e-5 and np.array_equal(w <= 0, full <= 0)


def test_area_solver_crack_erosion_and_drawn_px():
    c = px.Canvas(128)
    sd = px.circle(c.X, c.Y, 0.8)
    area = lambda e: float((c.lo(px.erode_noise(c, sd, e, mode="crack", seed=3)) <= 0).mean()) / 0.5   # noqa: E731
    es = px.solve_area(area, [0.8, 0.5, 0.2], lo=0.0, hi=1.2)
    assert es == sorted(es) and all(abs(area(e) - t) < 0.08 for e, t in zip(es, [0.8, 0.5, 0.2])), es
    smooth = px.erode_noise(c, sd, 0.3, seed=3)
    assert np.array_equal(smooth, px.erode_noise(c, sd, 0.3, seed=3, mode="smooth", drift=0.0))
    try:
        px.erode_noise(c, sd, 0.3, mode="melt")
    except ValueError:
        pass
    else:
        raise AssertionError("an unknown erosion mode must be refused")
    assert abs(px.drawn_px(1.0) - 44.8) < 1e-9 and abs(px.drawn_px(1.0, pps=px.PHONE_PPS) - 22.8) < 1e-9
    assert abs(px.drawn_px(2.0, [(0, 0.5), (1, 1.0)], k=15, frames=16) - 2 * 2 * 22.4 * (0.5 + 0.5 * 15.5 / 16)) < 1e-6
    assert abs(px.rim_px(0.03, 2.0) - 0.03 * 89.6) < 1e-9
    assert px.share_solver is px._share_solver and px.lo_shift is px._lo_shift


def test_sheet_keeps_per_frame_notes_per_frame():
    c = px.Canvas(64)
    ok = px.toon(c, px.circle(c.X, c.Y, 0.8), rim=0.03).grey()
    small = px.toon(c, px.circle(c.X, c.Y, 0.45), rim=0.06).grey()
    assert "warning" in small.meta
    sh = px.sheet([small, ok, ok, ok], mode="OneShot")
    assert "warning" not in sh.meta and "reduced" not in sh.meta and "warning" in sh.meta["frame_notes"][0]


def test_previews_use_the_hud_free_sky_and_draw_companions():
    assert (px.PLATES_DIR / "plate_sky.png").is_file() and (px.PLATES_DIR / "plate_dim.png").is_file()
    sky = px.load_plate("sky")
    assert sky.shape == (706, 1280, 3)
    crop = px.plate_crop("sky", 256)
    x0, y0, x1, y1 = px.PLATE_CLEAN_BOX
    cx, cy = px.PLATE_FOCUS
    assert np.array_equal(crop, sky[cy - 128:cy + 128, cx - 128:cx + 128])
    assert px.plate_crop("sky", 600).shape == (600, 600, 3)       # bigger than the box: scaled up, still HUD-free
    dim = px.plate_crop("dim", 64)
    assert dim.mean() < crop.mean()
    c = px.Canvas(64)
    sd = px.segment(c.X, c.Y, (-0.6, 0.0), (0.6, 0.0), 0.08)
    lit = c.finish(1.0, c.cov(sd))
    of = px.outline_frame(c, sd, c.px(6))
    plain = px.preview(lit, sizes=(64,), pad=4, color="#FF9F1C")
    withol = px.preview(lit, sizes=(64,), pad=4, color="#FF9F1C", under=[{"tex": of, "color": px.INK, "opacity": 0.65}])
    assert withol.shape == plain.shape and withol.mean() < plain.mean()      # the ink band draws under the stroke
    sh = px.sheet([lit] * 4, mode="Loop")
    osh = px.sheet([of] * 4, mode="Loop")
    st = px.strip(sh, px=32, under=[{"tex": osh, "color": px.INK, "opacity": 0.65}], over=[{"scale": 0.4, "color": px.CREAM}])
    assert st.shape == (32, 4 * 36, 3)


# ------------------------------------------------------------------------------------------ registry, CLI
GEN_SRC = '''import sys
sys.dont_write_bytecode = True
from protex import core as px

@px.generator(roles=("#1 sugar dot",))
def dot(size: int = 128, radius: float = 0.7, tier: str = "rare", grey: bool = False):   # 128: PX T1 at 2 % of the span
    """A sugar dot (test generator)."""
    c = px.Canvas(size)
    t = px.toon(c, px.circle(c.X, c.Y, radius), rim=0.04)
    return t.grey() if grey else t.color(tier)
'''


def test_registry_registers_builds_and_checks_args():
    @px.generator("dot", family="testfam", lint="crisp", roles=("#1",))
    def _dot(size: int = 64, radius: float = 0.6):
        """Test dot."""
        c = px.Canvas(size)
        return px.toon(c, px.circle(c.X, c.Y, radius), rim=0.04).grey()

    g = px.get("protex:testfam.dot")
    assert g.family == "testfam" and g.roles == ("#1",) and "Test dot" in g.doc
    tex = protex.build("testfam.dot", radius=0.5)
    assert tex.meta["gen"] == {"gen": "protex:testfam.dot", "args": {"radius": 0.5}} and tex.meta["lint"] == "crisp"
    assert any(x.key == "testfam.dot" for x in px.generators("testfam"))
    try:
        px.build("testfam.dot", colour="red")
    except ValueError as e:
        assert "colour" in str(e)
    else:
        raise AssertionError("an unknown parameter must be refused")
    try:
        px.generator("dot", family="testfam")(lambda size=64: None)
    except ValueError:
        pass
    else:
        raise AssertionError("a second function under the same key must be refused")
    try:
        px.get("testfam.nothing")
    except KeyError:
        pass
    else:
        raise AssertionError("an unknown generator must raise KeyError")
    names = px.load_families()
    assert not set(names) & px.INFRA


def _cli(*args):
    return subprocess.run([sys.executable, str(CLI), *args], env=ENV, capture_output=True, text=True, timeout=300)


def test_cli_lists_builds_and_packs_with_ids_kept():
    d = _tmp()
    try:
        mod = d / "clifam.py"
        mod.write_text(GEN_SRC, encoding="utf-8")
        r = _cli("list", "--load", str(mod), "--family", "clifam")
        assert r.returncode == 0 and "clifam.dot(" in r.stdout and "#1 sugar dot" in r.stdout, r.stdout + r.stderr
        r = _cli("build", "clifam.dot", "--load", str(mod), "--out", str(d / "a.png"), "--radius", "0.6", "--grey", "--sidecar")
        assert r.returncode == 0, r.stderr
        im = Image.open(d / "a.png")
        assert im.size == (128, 128) and im.text["vfx:tint"] == "true" and (d / "a.json").is_file()
        r = _cli("build", "clifam.dot", "--load", str(mod), "--out", str(d / "b.png"), "--nope", "1")
        assert r.returncode == 2 and "--nope" in r.stderr
        spec = {"name": "t", "textures": [{"file": "dot.png", "gen": "protex:clifam.dot", "args": {"tier": "epic"}}]}
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        r = _cli("pack", str(d / "pack.json"), "--load", str(mod))
        assert r.returncode == 0, r.stdout + r.stderr
        m = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
        t = m["textures"][0]
        assert t["gen"] == "protex:clifam.dot" and t["check"].startswith("pass") and t["imageId"] is None
        assert t["kind"] == "sprite" and t["tint"] is False and "#33297A" in t["hues"]
        t["imageId"] = "rbxassetid://1"                               # pretend it was uploaded
        (d / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
        assert _cli("pack", str(d / "pack.json"), "--load", str(mod)).returncode == 0
        assert json.loads((d / "manifest.json").read_text(encoding="utf-8"))["textures"][0]["imageId"] == "rbxassetid://1"
        spec["textures"][0]["args"]["radius"] = 0.5                   # the bytes change: the id goes stale
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        r = _cli("pack", str(d / "pack.json"), "--load", str(mod))
        t = json.loads((d / "manifest.json").read_text(encoding="utf-8"))["textures"][0]
        assert t["imageId"] is None and t["stale_ids"] == {"imageId": "rbxassetid://1"} and "stale_ids" in r.stderr
        # one pack command (lead decision 2026-09-29): cli.py pack runs vfxtex.py pack, so both write one manifest
        (d / "bare.json").write_text(json.dumps({"name": "t", "textures": [dict(spec["textures"][0], gen="clifam.dot")]}),
                                     encoding="utf-8")
        r = _cli("pack", str(d / "bare.json"), "--load", str(mod))
        assert r.returncode == 2 and "protex:" in r.stderr, r.stderr
        same = {"name": "t", "textures": [{"file": "dot.png", "gen": "protex:soft.sugar_dot", "args": {"size": 128}}]}
        for sub in ("a", "b"):
            (d / sub).mkdir()
            (d / sub / "pack.json").write_text(json.dumps(same), encoding="utf-8")
        r = _cli("pack", str(d / "a" / "pack.json"))
        assert r.returncode == 0, r.stdout + r.stderr
        r = subprocess.run([sys.executable, str(SCRIPTS / "vfxtex.py"), "pack", str(d / "b" / "pack.json")], env=ENV,
                           capture_output=True, text=True, timeout=300)
        assert r.returncode == 0, r.stdout + r.stderr
        ma, mb = ((d / s / "manifest.json").read_text(encoding="utf-8") for s in ("a", "b"))
        assert ma == mb and json.loads(ma)["textures"][0]["gen"] == "protex:soft.sugar_dot", (ma, mb)
        r = _cli("rim", "0.5")
        assert r.returncode == 0 and json.loads(r.stdout)["mode"] == "twin"
        r = _cli("layout", "0.1", "0.2")
        assert r.returncode == 0 and json.loads(r.stdout)["layout"] == "2x2"
        assert _cli("build", "nofam.nothing", "--out", str(d / "c.png")).returncode == 2
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_cap_line_holds_the_ink_line_to_the_local_thickness():
    """g2r2 (PX.ink): the dark part is an edge. cap_line keeps a line at <= LINE_CAP x the local half-thickness, so a
    thin shape keeps its colour, and leaves a fat shape's line alone; ink_share reads what PX.ink reads."""
    c = px.Canvas(128)
    line = c.px(6.0)                                         # a 6 px line
    fat = np.hypot(c.X, c.Y) - 0.8                           # a disc 51 px in radius: 0.3 x 51 > 6, the line stays
    thin = np.maximum(np.abs(c.Y) - c.px(6.0), np.abs(c.X) - 0.8)     # a bar 12 px thick: the same line would fill it
    for sd, lo, hi in ((fat, 0.18, 0.26), (thin, 0.24, 0.36)):
        inner = px.cap_line(c, sd, sd + line)
        cov, lit = c.down(c.cov(sd)), c.down(c.cov(inner))
        share = 1.0 - float(lit.sum()) / float(cov.sum())
        assert lo <= share <= hi, share
    full = 1.0 - float(c.down(c.cov(thin + line)).sum()) / float(c.down(c.cov(thin)).sum())
    assert full > 0.9                                        # uncapped, the bar is an ink bar
    tex = px.Tex(np.where(c.down(c.cov(px.cap_line(c, thin, thin + line))) > 0.5, 1.0, 0.05).astype(np.float32),
                 c.down(c.cov(thin)).astype(np.float32), {})
    assert 0.2 <= px.ink_share(tex) <= px.INK_SHARE_MAX
    assert math.isclose(px.ink_line_px(1.0, 256), px.INK_LINE_PX * 256 / 44.8)      # texture px of a 1.12 px line


def test_placement_facts_carry_tint_and_erodes():
    """g2r2 compose C5: the card must know whether the file may be tinted (a grey sheet) and whether it erodes (a
    OneShot flipbook), so H8 copies them from the sidecar."""
    grey = px.Tex(np.ones((32, 32), np.float32), np.ones((32, 32), np.float32), {"kind": "flipbook", "mode": "OneShot"})
    baked = px.Tex(np.ones((32, 32, 3), np.float32), np.ones((32, 32), np.float32), {"kind": "sprite"})
    assert px.placement_facts(grey)["tint"] is True and px.placement_facts(grey)["erodes"] is True
    assert px.placement_facts(baked)["tint"] is False and px.placement_facts(baked)["erodes"] is False


def _run():
    import traceback
    failed = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print(f"ok    {name}")
            except Exception:                      # noqa: BLE001
                failed += 1
                print(f"FAIL  {name}")
                traceback.print_exc()
    print(f"{__file__}: {'all passed' if not failed else f'{failed} failed'}")
    return failed


if __name__ == "__main__":
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    sys.exit(1 if _run() else 0)
