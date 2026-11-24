"""Tests for protex/sticker.py, the sticker family: hearts, candy stars, wrapped candy, coins, sprinkles,
confetti, candy bits, shards, frosting and pop rings, dissolve masks. Every default output must pass
protex.measure (variant sheets cell by cell), keep the PLAYBOOK numbers it claims, and stay deterministic.

Run: python scripts/tests/test_protex_sticker.py   (or scripts/tests/run_all.py)
"""
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
import protex  # noqa: E402
from protex import core as px  # noqa: E402
from protex import measure  # noqa: E402
from protex import sticker as st  # noqa: E402

CLI = SCRIPTS / "protex" / "cli.py"
ENV = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
KEYS = {"heart", "candy_star", "wrapped_candy", "coin", "sprinkles", "confetti", "candy_bits", "shard",
        "frosting_ring", "pop_ring", "dissolve"}
INK = np.array([0x0B, 0x08, 0x20]) / 255.0


def _tmp():
    return Path(tempfile.mkdtemp(prefix="protex_sticker_test_"))


def _lint(tex, grid, *, kind="crisp", life=None, tint=None, cells=False):
    """measure.lint on the saved bytes; cells=True also lints every cell of a variant sheet as a sprite
    (measure itself lints the peak cell only). Returns {name: failures}."""
    d = _tmp()
    try:
        path = d / "t.png"
        px.save(tex, path)
        out = {"sheet": measure.failures(measure.lint(str(path), grid, life=life, kind=kind, tint=tint))}
        if cells:
            rgba = np.asarray(Image.open(path).convert("RGBA"))
            h = rgba.shape[0] // grid
            for i in range(grid * grid):
                r, q = divmod(i, grid)
                cell = rgba[r * h:(r + 1) * h, q * h:(q + 1) * h]
                out[f"cell{i}"] = measure.failures(measure.lint(cell, 1, kind="crisp", tint=tint, name=f"cell{i}"))
        return {k: v for k, v in out.items() if v}
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _areas(tex, grid=4):
    return [float(c.alpha.sum()) for c in px.cells(tex, grid)]


# ------------------------------------------------------------------------------------------ registry
def test_registry_holds_every_sticker_generator_with_roles_and_docs():
    gens = {g.name: g for g in px.generators("sticker")}
    assert set(gens) == KEYS, sorted(gens)
    for g in gens.values():
        assert g.roles and g.doc, g.key
        ps = g.params
        for p in ("seed", "size", "layout", "style", "tier"):
            assert p in ps, (g.key, p)


def test_same_seed_same_pixels_other_seed_other_pixels():
    a = protex.build("sticker.sprinkles", seed=3, res=64)
    b = protex.build("sticker.sprinkles", seed=3, res=64)
    c = protex.build("sticker.sprinkles", seed=4, res=64)
    assert np.array_equal(a.value, b.value) and np.array_equal(a.alpha, b.alpha)
    assert not np.array_equal(a.alpha, c.alpha)
    r1 = protex.build("sticker.frosting_ring", seed=1, res=64)
    r2 = protex.build("sticker.frosting_ring", seed=1, res=64)
    assert np.array_equal(r1.alpha, r2.alpha)
    assert r1.meta["gen"] == {"gen": "protex:sticker.frosting_ring", "args": {"seed": 1, "res": 64}}


# ------------------------------------------------------------------------------------------ stickers
def test_single_stickers_and_bits_pass_measure():
    cases = [("sticker.heart", dict(tier="mythic")), ("sticker.heart", dict(style="nested", tier="legendary")),
             ("sticker.heart", dict(style="bitten", tier="epic")),
             ("sticker.candy_star", dict(tier="gold")), ("sticker.candy_star", dict(style="pillow", size=1.5, tier="epic")),
             ("sticker.wrapped_candy", dict(tier="mythic")), ("sticker.wrapped_candy", dict(size=1.0, tier="epic")),
             ("sticker.coin", dict())]
    for key, kw in cases:
        tex = protex.build(key, **kw)
        assert tex.meta["family"] == "sticker" and "warning" not in tex.meta, (key, kw, tex.meta.get("warning"))
        fails = _lint(tex, 1)
        assert not fails, (key, kw, fails)


def test_grey_sticker_is_a_tint_texture_and_passes_with_its_tint():
    tex = protex.build("sticker.heart", tier="grey", res=256)
    assert tex.value.ndim == 2 and tex.meta.get("tint") is True
    assert not _lint(tex, 1, tint="#FF7AB6")


def test_variant_sheets_pass_measure_cell_by_cell():
    cases = [("sticker.sprinkles", dict(tier="rainbow")), ("sticker.confetti", dict(tier="legendary")),
             ("sticker.candy_bits", dict(tier="rainbow")),
             ("sticker.candy_bits", dict(tier="epic", size=0.8, pieces=("gumdrop", "star", "heart", "sprinkle"))),
             ("sticker.heart", dict(layout="2x2", size=0.5, res=256, tier="mythic")),
             ("sticker.coin", dict(layout="2x2")), ("sticker.wrapped_candy", dict(layout="2x2", tier="rainbow")),
             ("sticker.shard", dict(tier="epic"))]
    for key, kw in cases:
        tex = protex.build(key, **kw)
        assert tex.meta["layout"] == "2x2" and tex.meta["lint"] == "variant", key
        assert tex.meta["fps"] == 0 and tex.meta["startRandom"] is True, key          # T6 variant technique
        fails = _lint(tex, 2, kind="variant", cells=True)
        assert not fails, (key, kw, fails)


def test_bits_are_colour_inside_a_thin_ink_line():
    """g2r2 (PX.ink): four look judges read the dark-bodied bits as ink crumbs. A bit is its colour inside an ink
    line of INK_LINE_PX drawn px, never deeper than LINE_CAP x its local half-thickness; a piece the line would eat
    at the Size is refused with the Size that works."""
    for key in ("sprinkles", "confetti", "candy_bits"):
        tex = protex.build(f"sticker.{key}", tier="rainbow", res=128)
        assert tex.meta["edge"]["mode"] == "bit_line" and "twin" not in tex.meta["edge"], key
        for cell in px.cells(tex, 2):
            assert 0.15 <= px.ink_share(cell) <= px.INK_SHARE_MAX, (key, px.ink_share(cell))
        for sh in tex.meta["cell_shares"]:
            assert sh["rim"] <= st.BIT_INK_MAX + 0.01, (key, sh)        # the line, never the body
    for tier in ("legendary", "mythic"):                   # the line is ink in every tier; the body is the tier's
        tex = protex.build("sticker.sprinkles", tier=tier, res=64)
        seen = tex.value[tex.alpha > 0.9]
        near_ink = np.all(np.abs(seen - INK) < 0.02, axis=1).mean()
        assert 0.1 <= near_ink <= px.INK_SHARE_MAX, (tier, near_ink)
    c = px.Canvas(64)
    e = st.edge_for(c, px.circle(c.X, c.Y, 0.8), 0.6)
    assert e["mode"] == "bit_line" and e["share"] <= st.BIT_INK_MAX and "warning" not in e
    for key, kw in (("sticker.sprinkles", dict(size=0.3)), ("sticker.candy_bits", dict(size=0.35)),
                    ("sticker.heart", dict(layout="2x2", size=0.3))):
        try:
            protex.build(key, res=64, **kw)
        except ValueError as err:
            assert "size >=" in str(err) and "ink line" in str(err), err      # names the Size that works
        else:
            raise AssertionError(f"{key} {kw}: a bit too small for its line must be refused")


def test_edge_modes_follow_the_size():
    assert protex.build("sticker.heart", size=1.5, res=256).meta["edge"]["mode"] == "baked"       # 0.6 / 2.12
    star = protex.build("sticker.candy_star", size=0.8, res=128).meta["edge"]
    assert star["mode"] == "twin" and star["rim_baked"] > star["rim"]                           # 2.2: twin at 0.7-1.0
    tw = star["twin"]
    assert 1.2 <= tw["SizeScale"] <= 1.35                                       # L3 / PX.rimPx twinScale
    assert 0.5 <= tw["peakOpacity"][0] <= tw["peakOpacity"][1] <= 0.8           # U7.3: twins ship at 0.5-0.8
    assert star["phoneRole"].startswith("twinkle")                              # Size 0.8: a glint on phone_small
    assert protex.build("sticker.coin", res=128).meta["edge"]["mode"] == "bit_line"              # a bit


def test_the_line_is_heavier_on_the_shadow_side():
    c = px.Canvas(128)
    sd = px.circle(c.X, c.Y, 0.8)
    tn = st.hero_toon(c, sd, rim=0.02, weight=st.RIM_WEIGHT)
    rim = tn.weights["rim"] > 0.5
    L = st._light()
    n = rim.shape[0]
    X, Y = c.lo(c.X), c.lo(c.Y)

    def run(sign):                                      # rim px along the ray from the centre toward +-LIGHT
        hits = set()
        for rr in np.linspace(0.0, 0.99, 4 * n):
            x, y = sign * rr * L[0], sign * rr * L[1]
            i, j = int(np.argmin(np.abs(Y[:, 0] - y))), int(np.argmin(np.abs(X[0] - x)))
            if rim[i, j]:
                hits.add((i, j))
        return len(hits)

    lit, shade = run(1.0), run(-1.0)
    assert lit >= 1 and shade >= 1.8 * lit, (lit, shade)       # T3: a hand-drawn weight change (x 1 + RIM_WEIGHT)


def test_heart_variants_differ_in_shape():
    tex = protex.build("sticker.heart", layout="2x2", size=0.5, res=128, tier="mythic")
    ms = [c.alpha > 0.5 for c in px.cells(tex, 2)]
    for i in range(4):
        for j in range(i + 1, 4):
            iou = float((ms[i] & ms[j]).sum()) / float((ms[i] | ms[j]).sum())
            assert iou <= 0.9, (i, j, iou)                      # the cells are different poses, not one stamp


def test_coin_bits_keep_an_edge_band_and_ui_coins_are_refused():
    e = protex.build("sticker.coin", layout="2x2", res=128).meta["edge"]
    assert e["edge_band_share_of_width"] >= 0.15                # a turned coin shows its rim band
    try:
        protex.build("sticker.coin", size=1.0, res=64)
    except ValueError as err:
        assert "icon" in str(err)
    else:
        raise AssertionError("a Size 1.0 coin must go to the icon pipeline")


def test_no_pure_black_and_the_mythic_rim_is_flagged_proposed():
    for key, kw in [("sticker.heart", dict(tier="rare", res=256)), ("sticker.sprinkles", dict(tier="rainbow", res=128)),
                    ("sticker.frosting_ring", dict(tier="rare", res=64))]:
        tex = protex.build(key, **kw)
        v, a = tex.value, tex.alpha
        seen = v[a > 0.5]
        assert seen.size and float(seen.max(axis=1).min()) > 0.02, key                    # ink is #0B0820, never #000000
        if tex.meta["tier"] == "rare":
            assert np.any(np.all(np.abs(seen - INK) < 0.02, axis=1)), key
    m = protex.build("sticker.frosting_ring", tier="mythic", res=64).meta     # its inner edge is the mythic rim
    assert "proposed" in m and "PLAYBOOK 7" in m["proposed"]
    assert "proposed" not in protex.build("sticker.heart", tier="mythic", res=128).meta   # a heart's line is ink


def test_shard_is_marked_not_for_candy():
    m = protex.build("sticker.shard", res=64).meta
    assert m["candy"] is False and "6.3" in m["warning"]


# ------------------------------------------------------------------------------------------ rings
def test_scallops_reach_the_radius_and_notch_by_the_depth():
    c = px.Canvas(256)
    R, n, d = 0.8, 7, 0.07
    sd = st._scallop_sd(c, R, n, d, deg=0.0)
    lo = c.lo(sd)
    X, Y = c.lo(c.X), c.lo(c.Y)

    def reach(deg):                                     # the outermost covered radius along one direction
        t = math.radians(deg)
        r = np.linspace(0.3, 0.95, 400)
        idx = [(int(np.argmin(np.abs(Y[:, 0] - rr * math.sin(t)))), int(np.argmin(np.abs(X[0] - rr * math.cos(t))))) for rr in r]
        inside = [lo[i, j] <= 0 for i, j in idx]
        return float(r[max(k for k, v in enumerate(inside) if v)])

    assert abs(reach(0.0) - R) < 0.02                                   # a bump
    assert abs(reach(180.0 / n) - (R - d)) < 0.025                      # a notch
    assert reach(0.0) - reach(180.0 / n) > 0.8 * d


def test_frosting_ring_is_a_fixed_radius_decay_that_breaks_and_passes():
    tex = protex.build("sticker.frosting_ring", tier="rare", res=128, pin="curve", curve=((0.0, 0.3), (1.0, 1.0)))
    m = tex.meta
    assert m["sheetType"] == "decay" and m["used"] == st._used_frames(tex) >= 13 and m["layout"] == "4x4"
    areas = _areas(tex)
    assert areas[0] == max(areas) and areas[15] == 0.0                  # frame 0 is the peak; 1 empty frame
    assert all(b <= a * 1.02 for a, b in zip(areas[:15], areas[1:15]))  # the band only thins
    cells = px.cells(tex, 4)
    ext = []
    for c in cells[:12]:
        ys, xs = np.nonzero(c.alpha > 0.5)
        ext.append((xs.max() - xs.min()) / c.alpha.shape[1])
    assert max(ext) - min(ext) < 0.06                                   # fixed outer radius (2.6)
    assert st.RING_CONT_15[-1] < 1.0 and all(x == 1.0 for x in st.RING_CONT_15[:12])
    fails = _lint(tex, 4, life=(0.3, 0.5))
    assert not fails, fails


def test_frosting_ring_pins_itself_and_both_plans_pass():
    tex = protex.build("sticker.frosting_ring", tier="epic", res=128)
    m = tex.meta
    assert m["sheetType"] == "pop" and m["used"] == st._used_frames(tex) >= 13 and m["body"] == "hue"   # measured
    areas = _areas(tex)
    assert areas[0] <= 0.2 * max(areas) and areas[15] == 0.0            # frame 0 is a small seed (C1, TM1)
    assert not _lint(tex, 4, life=(0.3, 0.5))
    short = protex.build("sticker.frosting_ring", tier="legendary", style="round", used=7, res=128)
    a7 = _areas(short)
    assert short.meta["used"] == st._used_frames(short) in (6, 7) and all(x == 0.0 for x in a7[7:])   # 116#3: 7
    fails = _lint(short, 4, life=(0.3, 0.5))
    assert not fails, fails


def test_frosting_ring_static_band_is_one_clear_centred_image_or_is_refused():
    """layout 'None': the loop / held ring band (compose kit.x.ring_band). The centre stays clear, the colour
    stays the largest value (T2), the settings keep its up; a band too thin for its ink edges is refused."""
    tex = protex.build("sticker.frosting_ring", layout="None", tier="epic", size=2.4)
    m = tex.meta
    assert m["kind"] == "sprite" and m["layout"] == "None" and m["mode"] == "None" and m["role"] == "ring band (static)"
    assert tex.alpha.shape == (256, 256) and m["settings"]["Rotation"] == [-15, 15]
    f = px.placement_facts(tex)
    assert f["hole"] >= 0.45 and f["directional"] is True and f["visibleFrac"] <= 0.96
    assert not _lint(tex, 1, life=(1.0, 2.2))
    try:
        protex.build("sticker.frosting_ring", layout="None", tier="epic", size=2.0, band=0.2)
    except ValueError as e:
        assert "Pass band >=" in str(e)
    else:
        raise AssertionError("a 7 px band is an ink line: it must be refused")
    assert protex.build("sticker.frosting_ring", tier="epic", res=64).meta["settings"]["Rotation"] == [-15, 15]


def test_frosting_ring_sprinkles_are_counted():
    m = protex.build("sticker.frosting_ring", tier="mythic", sprinkles=9, res=64).meta
    sp = m["sprinkles"]
    assert sp["asked"] == 9 and sp["kept_per_frame"] and all(0 <= k <= 9 for k in sp["kept_per_frame"])


def test_pop_ring_grows_from_a_small_seed_and_passes():
    tex = protex.build("sticker.pop_ring", tier="mythic", style="heart")    # res 256: at 128 the edge AA takes
    areas = _areas(tex)                                                       # T2.band3 just under 0.88
    pk = int(np.argmax(areas))
    assert areas[0] <= 0.2 * areas[pk] and 1 <= pk <= 3                 # T5 f0AreaPop, the ease-out peak
    assert all(x == 0.0 for x in areas[len(st.POP_OUTER):])
    fails = _lint(tex, 4, life=(0.3, 0.5))
    assert not fails, fails


def test_pop_styles_break_up_differently():
    ms = {s: [c.alpha > 0.5 for c in px.cells(protex.build("sticker.pop_ring", style=s, tier="rare", res=64), 4)]
          for s in ("flower", "heart", "round")}
    for a, b in (("flower", "heart"), ("flower", "round"), ("heart", "round")):
        for k in range(4, 9):
            u = float((ms[a][k] | ms[b][k]).sum())
            iou = float((ms[a][k] & ms[b][k]).sum()) / u if u else 0.0
            assert iou <= 0.8, (a, b, k, iou)


def test_ring_body_option_swaps_pale_for_hue():
    pale = protex.build("sticker.frosting_ring", tier="epic", body="pale", res=64)
    hue = protex.build("sticker.frosting_ring", tier="epic", res=64)
    assert pale.meta["body"] == "pale" and hue.meta["body"] == "hue"
    c0p, c0h = px.cells(pale, 4)[2], px.cells(hue, 4)[2]
    assert c0h.value[c0h.alpha > 0.9].mean() < c0p.value[c0p.alpha > 0.9].mean()


# ------------------------------------------------------------------------------------------ dissolve
def test_dissolve_erodes_without_fading_and_passes():
    for kw in (dict(tier="mythic"), dict(tier="gold", shape="star", mode="bite"),
               dict(style="mask", shape="disc", mode="inside_out")):
        tex = protex.build("sticker.dissolve", res=128, **kw)
        areas = _areas(tex)
        assert areas[0] == max(areas) and all(x == 0.0 for x in areas[13:]), kw
        m = tex.meta
        assert m["planned"] == 13 and m["used"] == 1 + max(i for i, a in enumerate(areas) if a > 0), kw   # measured
        if kw.get("mode", "crumble") == "crumble":
            assert areas[1] <= 0.9 * areas[0], kw               # front-loaded: no hold at the peak
        assert all(b <= a * 1.02 for a, b in zip(areas[:12], areas[1:13])), kw   # holes only grow
        fails = _lint(tex, 4, life=(0.5, 0.9))
        assert not fails, (kw, fails)
    mask = protex.build("sticker.dissolve", res=64, style="mask", shape="disc")
    for c in px.cells(mask, 4)[:13]:
        v = c.value if c.value.ndim == 2 else c.value.mean(axis=2)
        assert np.all(v[c.alpha > 0.5] > 0.99)                          # a mask never fades its value


def _cell_shares(cell, body_hex):
    vis = cell.alpha >= 0.5
    v = cell.value
    luma = v[..., 0] * 0.299 + v[..., 1] * 0.587 + v[..., 2] * 0.114
    body = np.array([int(body_hex[i:i + 2], 16) for i in (1, 3, 5)]) / 255.0
    n = max(int(vis.sum()), 1)
    return float(((luma <= 0.35) & vis).sum()) / n, float(((np.abs(v - body).max(-1) <= 40 / 255) & vis).sum()) / n


def test_dissolve_crumbs_keep_the_candy_colour():
    tex = protex.build("sticker.dissolve", tier="mythic", res=128)
    cells = px.cells(tex, 4)
    areas = [float(c.alpha.sum()) for c in cells]
    for k, c in enumerate(cells[:13]):
        if k == 0 or areas[k] < 0.1 * areas[0]:
            continue
        dark, body = _cell_shares(c, tex.meta["palette"]["body"])
        if k <= 9:
            assert dark <= st.CRUMB_DARK_MAX + 0.01, (k, dark)       # judge 2026-09-29: the ink never takes over
        assert body >= st.CRUMB_BODY_MIN, (k, body)                   # the body colour stays to the last pieces
    crumbs = tex.meta["edge"]["crumbs"]
    assert crumbs["chunks"] == st.CRUMB_CHUNKS and crumbs["loose"]["count"] == list(st.CRUMB_LOOSE)


def test_dissolve_modes_follow_the_planned_share():
    for kw in (dict(tier="gold", shape="star", mode="bite"), dict(style="mask", shape="disc", mode="inside_out")):
        tex = protex.build("sticker.dissolve", res=128, **kw)
        a = _areas(tex)
        assert a[1] <= 0.92 * a[0], kw                                # frame 1 already erodes (no held frame)
        assert all(a[k] > 0 for k in range(12)), kw                   # the plan's frames are all drawn
        steps = [a[k] - a[k + 1] for k in range(1, 11)]
        assert max(steps) <= 0.2 * a[0], (kw, steps)                  # no jump (round 2: 0.37 -> 0.06)


def test_pop_rings_are_clean_in_the_middle():
    from scipy import ndimage
    for style in ("flower", "round", "heart"):
        tex = protex.build("sticker.pop_ring", style=style, tier="legendary", res=128)
        for k, c in enumerate(px.cells(tex, 4)[2:9], 2):
            m = c.alpha >= 0.5
            lab, n = ndimage.label(m)
            h = m.shape[0]
            for i, sl in enumerate(ndimage.find_objects(lab), 1):
                piece = lab[sl] == i
                if piece.sum() >= 0.05 * h * h:          # the ring itself (its centroid is the centre)
                    continue
                yy, xx = np.nonzero(piece)
                cy, cx = yy.mean() + sl[0].start, xx.mean() + sl[1].start
                assert math.hypot(cy - h / 2, cx - h / 2) >= 0.12 * h, (style, k)   # no mark over the pet
        for r in tex.meta["drawnFor"]["frames"]:
            if r.get("band_px") is not None and r["band_px"] >= 2 * st.MID_EDGE_PX + st.MID_CORE_PX:
                assert r["kind"] in ("thick", "mid"), r                      # a hue core while the band is >= 6 px


def test_ring_mid_bands_keep_a_hue_core():
    rows = protex.build("sticker.frosting_ring", tier="epic", res=64).meta["drawnFor"]["frames"]
    kinds = {r["kind"] for r in rows}
    assert "mid" in kinds, kinds
    for r in rows:
        if r.get("band_px") is not None:
            assert (r["kind"] == "line") == (r["band_px"] < 2 * st.MID_EDGE_PX + st.MID_CORE_PX), r
    wo, wi, kind = st._edges_for(6.0, ink="both")                # g2r2: every ring edge <= RING_LINE_K x the band
    assert kind == "mid" and math.isclose(wo, st.RING_LINE_K * 6.0) and math.isclose(wi, st.RING_LINE_K * 6.0)
    for band in (3.0, 6.0, 12.0, 30.0):
        for ink in ("both", "inner", "outer"):
            wo, wi, _ = st._edges_for(band, ink=ink)
            assert wo + wi <= 2 * st.RING_LINE_K * band + 1e-9, (band, ink, wo, wi)


def _best_iou(a, b):
    """Silhouette IoU with rotation (15-degree steps) and mirror undone, both masks centred on their centroid."""
    from scipy import ndimage

    def centred(m):
        cy, cx = ndimage.center_of_mass(m)
        return ndimage.shift(m.astype(float), (m.shape[0] / 2 - cy, m.shape[1] / 2 - cx), order=1) > 0.5
    a, b = centred(a), centred(b)
    best = 0.0
    for flip in (False, True):
        bb = b[:, ::-1] if flip else b
        for deg in range(0, 360, 15):
            r = ndimage.rotate(bb.astype(float), deg, reshape=False, order=1) > 0.5
            u = float((a | r).sum())
            best = max(best, float((a & r).sum()) / u if u else 0.0)
    return best


def test_variant_sheets_hold_three_silhouettes():
    import itertools
    cases = [("sticker.wrapped_candy", dict(layout="2x2", tier="rainbow")), ("sticker.sprinkles", dict(tier="rainbow")),
             ("sticker.heart", dict(layout="2x2", size=0.5, tier="mythic")), ("sticker.confetti", dict(tier="rainbow")),
             ("sticker.candy_star", dict(layout="2x2", size=1.2, tier="legendary"))]   # thin arms: >= 1.0-1.05
    for key, kw in cases:
        ms = [c.alpha > 0.5 for c in px.cells(protex.build(key, res=64, **kw), 2)]
        iou = {(i, j): _best_iou(ms[i], ms[j]) for i, j in itertools.combinations(range(4), 2)}
        ok = [t for t in itertools.combinations(range(4), 3)
              if all(iou[q] <= 0.85 for q in itertools.combinations(t, 2))]
        assert ok, (key, {k: round(v, 2) for k, v in iou.items()})    # judge 2026-09-29: >= 3 silhouettes a sheet


def test_gumdrop_star_is_not_a_regular_star():
    from scipy import ndimage
    c = px.Canvas(96)
    m = c.lo(st.pillow_star_sd(c)[0]) <= 0
    r = ndimage.rotate(m.astype(float), 72, reshape=False, order=1) > 0.5
    iou = float((m & r).sum()) / float((m | r).sum())
    assert iou <= 0.85, iou                          # unequal arms, one bent: not the stock five-point star


def test_rim_gate_passes_at_the_declared_size():
    d = _tmp()
    try:
        for key, kw, grid, life in [("sticker.heart", dict(tier="mythic", res=256), 1, None),
                                    ("sticker.candy_star", dict(tier="gold", size=1.0, res=128), 1, None),
                                    ("sticker.sprinkles", dict(tier="rainbow", res=128), 2, None),
                                    ("sticker.pop_ring", dict(tier="rare", res=128), 4, (0.3, 0.5)),
                                    ("sticker.dissolve", dict(style="mask", shape="disc", res=64), 4, (0.5, 0.9))]:
            tex = protex.build(key, **kw)
            path = d / "t.png"
            px.save(tex, path, sidecar=True, extra={"measure": {"grid": grid, "life": list(life) if life else None,
                                                                 "kind": "variant" if grid == 2 else "crisp"}})
            g = measure.lint_file(str(path))["gates"]
            row = g.get("PX.rimPx") or g.get("rimPx")
            assert row and row["status"] == "PASS", (key, row)
            if kw.get("style") == "mask":                                   # a flat mask: its own 1.2x twin
                assert tex.meta["edge"]["twin"]["SizeScale"] == st.MASK_TWIN_RATIO
    finally:
        shutil.rmtree(d, ignore_errors=True)


# ------------------------------------------------------------------------------------------ arguments, CLI
def test_bad_arguments_are_refused():
    bad = [("sticker.heart", dict(layout="4x4")), ("sticker.heart", dict(style="plain")),
           ("sticker.candy_star", dict(style="spiky")), ("sticker.candy_star", dict(style="puffy")),
           ("sticker.coin", dict(style="gem")), ("sticker.coin", dict(size=1.0, res=64)),
           ("sticker.sprinkles", dict(layout="None")), ("sticker.confetti", dict(style="shards")),
           ("sticker.candy_bits", dict(pieces=("dot", "dot", "dot"))), ("sticker.candy_bits", dict(pieces=("rock",) * 4)),
           ("sticker.shard", dict(style="cube")), ("sticker.frosting_ring", dict(used=9, res=64)),
           ("sticker.frosting_ring", dict(ink="outer", res=64)), ("sticker.frosting_ring", dict(body="dark", res=64)),
           ("sticker.frosting_ring", dict(pin="grow", res=64)), ("sticker.frosting_ring", dict(pin="curve", res=64)),
           ("sticker.pop_ring", dict(style="square", res=64)), ("sticker.dissolve", dict(mode="melt", res=64)),
           ("sticker.dissolve", dict(used=3, res=64)), ("sticker.dissolve", dict(shape="skull", res=64))]
    for key, kw in bad:
        try:
            protex.build(key, **kw)
        except ValueError:
            continue
        raise AssertionError(f"{key} {kw} must be refused")


def _cli(*args):
    return subprocess.run([sys.executable, str(CLI), *args], env=ENV, capture_output=True, text=True, timeout=300)


def test_cli_lists_and_builds_sticker_generators():
    r = _cli("list", "--family", "sticker")
    assert r.returncode == 0, r.stderr
    for k in KEYS:
        assert f"sticker.{k}(" in r.stdout, k
    d = _tmp()
    try:
        r = _cli("build", "sticker.coin", "--out", str(d / "coin.png"), "--res", "64", "--sidecar")
        assert r.returncode == 0, r.stderr
        im = Image.open(d / "coin.png")
        assert im.size == (64, 64) and im.text.get("vfx:tint") == "false" and (d / "coin.json").is_file()
    finally:
        shutil.rmtree(d, ignore_errors=True)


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
