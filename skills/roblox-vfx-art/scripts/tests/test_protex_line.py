"""Tests for protex/line.py, the line family: needle twinkle, candy star, sugar streak, ribbon swoosh, sugar
crackle, stripe rays, swirl, wisp and strand strips. Every default output (and the key variants) must pass
protex.measure - with PX.rimPx at the Size the texture declares - keep the PLAYBOOK numbers it claims (2.2 needle
thinning, 2.7 swoosh timeline, 2.8 crackle layers, 2.9 ray spreads and steps, 2.14 seamless soft strips, T3 stroke
taper), follow the Candy rules (no #000000; twins in ink at peak opacity 0.5-0.8, L3 / U7.3), READ ON THE SKY AT
THE SIZE IT IS DRAWN FOR (R1 at the drawn size, PLAYBOOK 0.6) and stay deterministic by seed.

Round-3 fixes pinned here (judgement family2-line-2): a baked dark body (ink, grey 0.05 on a tint sheet) with a
lit band beside it instead of outline files, the read at the drawn Size, needle arms that thin frame by frame, the
star's centred poses and 1.35x twin at opacity 0.8, wedge rays in flat alpha steps with a dark side band, the
crackle's tapered ends / tapered core / spread variants, the wisp's varied hooks with no hold, and soft-sided strips
with irregular dashes.

Run: python scripts/tests/test_protex_line.py   (or scripts/tests/run_all.py)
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
from scipy import ndimage

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
import protex  # noqa: E402
from protex import core as px  # noqa: E402
from protex import line  # noqa: E402
from protex import measure  # noqa: E402

CLI = SCRIPTS / "protex" / "cli.py"
ENV = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
KEYS = {"needle_twinkle", "candy_star", "sugar_streak", "ribbon_swoosh", "sugar_crackle", "stripe_rays", "swirl",
        "wisp", "strand_strip"}
_CACHE = {}

# the textures that must read on the sky at their drawn Size by themselves (support layers - swirls, rays - report
# only): the sticker star and the ink crackle
READ = [("candy_star", dict(tier="legendary", size_studs=1.6)), ("candy_star", dict(tier="mythic", size_studs=0.8)),
        ("candy_star", dict(layout="2x2", tier="epic")), ("candy_star", dict(tier=None, size_studs=1.5)),
        ("sugar_crackle", {}), ("sugar_crackle", dict(shape="loop", seed=2))]
# g2r2: the lit-first shapes. Their body is the colour (PX.ink); their dark read on the sky is the twin or the
# under-copy the sidecar declares (twinkles under Size 0.7 only blink: R1 n/a), and sky_read is reported
LIT = [("needle_twinkle", {}), ("needle_twinkle", dict(layout="None", style="fat", tier="epic")),
       ("needle_twinkle", dict(layout="None", style="needle")),
       ("sugar_streak", {}), ("sugar_streak", dict(style="comet", tier="legendary")),
       ("sugar_streak", dict(style="dashes", aspect=14)), ("sugar_streak", dict(style="lens", size=512, aspect=100)),
       ("ribbon_swoosh", {}), ("ribbon_swoosh", dict(style="chrome", tier="legendary")), ("wisp", {})]


def _tmp():
    return Path(tempfile.mkdtemp(prefix="protex_line_test_"))


def _build(key, **kw):
    """Built once per test run (the ray sheet is 1024 px): tests must not modify the result."""
    k = (key, tuple(sorted(kw.items())))
    if k not in _CACHE:
        _CACHE[k] = protex.build("line." + key, **kw)
    return _CACHE[k]


def _fails(tex):
    """Failures of the measure call the generator recorded (with PX.rimPx at the declared Size), run on the saved
    PNG. A decay sheet's T5.frame0 is a CHECK (the recipe's Size curve pins it), never a failure."""
    d = _tmp()
    try:
        path = d / "t.png"
        px.save(tex, path)
        return measure.failures(line.measure_tex(tex, path))
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _areas(tex, grid):
    return [float((c.alpha >= 0.1).mean()) for c in px.cells(tex, grid)]


def _mirror_iou(m, axis):
    ys, xs = np.nonzero(m)
    cy, cx = ys.mean(), xs.mean()
    if axis == "lr":
        xs2, ys2 = np.round(2 * cx - xs).astype(int), ys
    else:
        xs2, ys2 = xs, np.round(2 * cy - ys).astype(int)
    ok = (xs2 >= 0) & (xs2 < m.shape[1]) & (ys2 >= 0) & (ys2 < m.shape[0])
    mm = np.zeros_like(m)
    mm[ys2[ok], xs2[ok]] = True
    return float((m & mm).sum() / max((m | mm).sum(), 1))


def _share_near(tex, rgb, tol=0.035):
    """Share of the core pixels (alpha >= 0.5) whose colour is within tol of rgb (a flat band)."""
    v = tex.value if tex.value.ndim == 3 else np.repeat(tex.value[..., None], 3, axis=2)
    core = tex.alpha >= 0.5
    return float((np.abs(v[core] - np.asarray(rgb, np.float32)).max(axis=1) <= tol).mean())


def _iou(a, b):
    return float((a & b).sum() / max((a | b).sum(), 1))


def _fat(m):
    """The judge's glintframes 'fat': the vertical arm's width a quarter of the way out, over its reach."""
    ys, xs = np.nonzero(m)
    cy, cx = ys.mean(), xs.mean()
    top = cy - ys.min()
    lab, _ = ndimage.label(m[int(round(cy - top / 4))])
    k = lab[int(round(cx))]
    return float((lab == k).sum() / top) if k else 0.0


# ------------------------------------------------------------------------------------------ registry, measure
def test_registry_lists_every_line_generator():
    protex.load_families()
    got = {g.name for g in px.generators("line")}
    assert got == KEYS, got
    roles = {r for g in px.generators("line") for r in g.roles}
    for r in ("kit.needle_twinkle", "kit.candy_star", "kit.sugar_streak", "kit.ribbon_swoosh", "kit.stripe_rays",
              "kit.strand_strip", "kit.sugar_crackle"):
        assert r in roles, r


def test_defaults_pass_measure():
    for key in sorted(KEYS):
        tex = _build(key)
        assert tex.meta.get("measure"), key                       # the call the recipe must repeat
        f = _fails(tex)
        assert not f, (key, f)


def test_key_variants_pass_measure():
    cases = [("needle_twinkle", dict(layout="None", style="needle")),
             ("needle_twinkle", dict(layout="None", style="fat", tier="epic")),
             ("candy_star", dict(tier="legendary", size_studs=1.6)),
             ("candy_star", dict(tier="mythic", size_studs=0.8)),
             ("candy_star", dict(tier=None, size_studs=1.5)),
             ("candy_star", dict(tier=None, size_studs=1.5, part="rim")),
             ("candy_star", dict(layout="2x2", tier="epic")),
             ("sugar_streak", dict(style="comet", tier="legendary")),
             ("sugar_streak", dict(style="lens", size=512, aspect=100)),
             ("sugar_streak", dict(style="dashes", aspect=14)),
             ("ribbon_swoosh", dict(style="chrome", tier="legendary")),
             ("sugar_crackle", dict(shape="loop", seed=2)),
             ("sugar_crackle", dict(shape="loop", style="bright", seed=2)),
             ("stripe_rays", dict(size=512)),
             ("stripe_rays", dict(tier="mythic", style="swirl", seed=3)),
             ("stripe_rays", dict(style="soft", seed=5)),
             ("swirl", dict(style="wind", tier="clover", seed=4)),
             ("strand_strip", dict(style="slash", tier="epic")),
             ("strand_strip", dict(style="ribbon", tier="legendary"))]
    for key, kw in cases:
        f = _fails(_build(key, **kw))
        assert not f, (key, kw, f)


def test_deterministic_by_seed():
    for key, kw in (("sugar_streak", dict(style="dashes", size=128)), ("sugar_crackle", dict(size=256)),
                    ("swirl", dict(size=128)), ("strand_strip", dict(size=128)), ("wisp", dict(size=64)),
                    ("candy_star", dict(size=128))):
        a = protex.build("line." + key, seed=7, **kw)
        b = protex.build("line." + key, seed=7, **kw)
        c = protex.build("line." + key, seed=8, **kw)
        assert np.array_equal(a.alpha, b.alpha) and np.array_equal(a.value, b.value), key
        assert not np.array_equal(a.alpha, c.alpha), key


# ------------------------------------------------------------------------------------------ the drawn size
def test_every_texture_reads_at_its_drawn_size():
    """R1 at the drawn size (PLAYBOOK 0.6): the whole layer stack (with the twin it declares) drawn 2 x Size x 22.4
    px on the sky keeps >= 60 % of its outer 1-px ring at >= 3:1, on the peak and every body frame."""
    for key, kw in READ:
        tex = _build(key, **kw)
        m = tex.meta
        S = m["drawnFor"]["Size"]
        assert S > 0 and m["drawnFor"]["px"]["gameplay"] == round(2 * S * px.GAMEPLAY_PPS, 1), (key, kw)
        sr = m["sky_read"]
        assert sr["pass"] and sr["gameplay"]["ring1"] >= line.DRAWN_RING_MIN, (key, kw, sr)
        if sr.get("frames"):
            assert min(sr["frames"][i] for i in sr["bodyFrames"]) >= line.DRAWN_RING_MIN, (key, kw, sr["frames"])
        assert m["min_size_studs"]["read"] is not None and m["min_size_studs"]["read"] <= S, (key, kw)


def test_rim_px_passes_at_the_declared_size():
    """PX.rimPx: the dark edge at the declared Size is >= 1 px at gameplay, or a 1.2-1.35x twin carries it; the gate
    fails the same texture at a Size it was not drawn for."""
    for key, kw in READ + LIT + [("stripe_rays", {}), ("stripe_rays", dict(size=512))]:
        tex = _build(key, **kw)
        if tex.meta.get("rim_layer"):                  # the grey star: its rim file ships beside it (X_rim.png)
            d = _tmp()
            try:
                px.save(tex, d / "s.png", sidecar=True)
                px.save(_build(key, part="rim", **kw), d / "s_rim.png", sidecar=True)
                row = measure.lint_file(d / "s.png")["gates"]["rimPx"]
            finally:
                shutil.rmtree(d, ignore_errors=True)
        else:
            row = line.measure_tex(tex)["gates"]["rimPx"]
        assert row["status"] == "PASS", (key, kw, row)
        de = tex.meta.get("dark_edge")
        if de and not tex.meta.get("twin"):
            assert de["px"]["gameplay"] >= 1.0 and de["outlineShare"] >= 0.5, (key, kw, de)
    needle = _build("needle_twinkle")
    low = measure.lint(px.to_rgba8(needle), 4, kind="crisp", size=(0.2, "test"))
    assert low["gates"]["rimPx"]["status"] == "FAIL"               # under 1 px at Size 0.2, no twin declared


def test_lit_first_shapes_keep_their_colour_and_declare_the_dark_read():
    """g2r2 (PX.ink): glints, streaks, swooshes and wisps are their colour inside a thin ink line - never an ink body
    with a lit sliver (four look judgements: 0.65-0.81 ink read as ink, not candy). Every used frame passes PX.ink,
    the lit colour is the modal band, and the dark read on the sky is a declared twin (the swoosh: its under-copy)."""
    for key, kw in LIT:
        tex = _build(key, **kw)
        res = line.measure_tex(tex)
        assert res["gates"]["ink"]["status"] == "PASS", (key, kw, res["gates"]["ink"])
        assert res["ink"]["worst"] <= px.INK_SHARE_MAX, (key, kw, res["ink"])
        cell = line._peak_cell(tex)
        core = cell.alpha >= 0.5
        lit = float((cell.value[core] >= 0.9).mean()) if cell.value.ndim == 2 else 1.0 - px.ink_share(cell)
        assert lit >= 0.55, (key, kw, lit)                          # the colour is the body
        tw = tex.meta.get("twin")                                   # the dark read: a twin, or a line >= 1 px
        assert tw or tex.meta["dark_edge"]["px"]["gameplay"] >= 1.0, (key, kw)
        assert not tw or (tw["Color"].upper() != "#000000" and "file" not in tw["kind"]), (key, kw)
        assert tex.meta["sky_read"]["gameplay"]["ring1"] >= 0.0 and "outline" not in tex.meta, (key, kw)
    uc = _build("ribbon_swoosh").meta["twin"]                       # the swoosh pair: a tight under-copy, not 1.2x
    assert uc["role"] == "under-copy" and uc["kind"] == "motion" and 1.03 <= uc["SizeScale"] <= 1.1
    assert uc["ZOffsetDelta"] == -0.2 and uc["viewOpacity"] == line.SWOOSH_UC_VIEW
    for kw in (dict(aspect=10), dict(aspect=13.9)):                 # g2r2 b4: a 10:1 streak read as a slab
        try:
            protex.build("line.sugar_streak", **kw)
        except ValueError as e:
            assert "14" in str(e)
        else:
            raise AssertionError("a streak under 14:1 must be refused")


def test_twins_are_ink_at_opacity_0_5_to_0_8():
    """PLAYBOOK L3 / U7.3: a twin is the same file at 1.2-1.35x in ink, peak opacity 0.5-0.8 (Transparency 0.2-0.5);
    the streaks carry a 1.2x motion twin at their Size (a dark body under 1 px), the star under Size 1.5 a 1.35x
    outline twin at 0.8 (at 0.65 its anti-aliased ring stays under 3:1)."""
    for key, kw, kind in (("sugar_streak", {}, "motion"), ("sugar_streak", dict(style="comet", tier="legendary"), "motion"),
                          ("candy_star", dict(tier="mythic", size_studs=0.8), "outline"),
                          ("candy_star", dict(layout="2x2", tier="epic"), "outline")):
        tw = _build(key, **kw).meta["twin"]
        assert tw["kind"] == kind and "file" not in tw["kind"], (key, kw)
        assert tw["peakOpacity"] == [0.5, 0.8] and tw["peakTransparency"] == [0.2, 0.5], (key, kw)
        assert 0.5 <= tw["viewOpacity"] <= 0.8 and 1.2 <= tw["SizeScale"] <= 1.35, (key, kw)
        assert tw["Color"].upper() == px.INK.upper() != "#000000"
    assert _build("candy_star", tier="mythic", size_studs=0.8).meta["twin"]["viewOpacity"] == 0.8
    for tier in ("epic", "legendary", "mythic"):
        assert line.twin_colour(tier)[0] == px.INK, tier            # no tier token holds 3.5:1 at 0.65


def test_the_dark_edge_is_baked_as_a_line_not_an_outline_file():
    """Round 3 + g2r2: a stroke shape carries its dark edge in its own pixels - ink when colour-baked, grey 0.05 on a
    tint sheet (any tint keeps it near-black, 6.2) - as a LINE joined to the outline round a lit body; only the
    crackle's 'ink' style is a dark body, by design (black lightning; lint kind ink). No outline file anywhere."""
    ink = px.hex_rgb(px.INK)
    for key, kw, body in (("needle_twinkle", {}, "lit"), ("sugar_streak", {}, "lit"), ("ribbon_swoosh", {}, "lit"),
                          ("needle_twinkle", dict(layout="None", style="fat", tier="epic"), "lit"),
                          ("sugar_crackle", {}, "ink")):
        tex = _build(key, **kw)
        de = tex.meta.get("dark_edge")                              # the line where it covers >= half the outline
        assert (de and de["outlineShare"] >= 0.5) or tex.meta.get("twin"), (key, kw, de)
        cell = line._peak_cell(tex)
        core = cell.alpha >= 0.5
        if cell.value.ndim == 2:
            dark = float((cell.value[core] <= 0.06).mean())
            lit = float((cell.value[core] >= 0.9).mean())
        else:
            dark = _share_near(cell, ink, 0.04)
            lit = 1.0 - dark
        if body == "lit":
            assert 0.08 <= dark <= px.INK_SHARE_MAX and lit >= 0.55, (key, kw, dark, lit)   # an edge, never the body
        else:
            assert dark >= 0.5 and lit >= 0.05 and "ink" in tex.meta["lint"].split(","), (key, kw, dark, lit)
        tw = tex.meta.get("twin") or {}
        assert "file" not in str(tw.get("kind", "")) and "core_layer" not in tex.meta, (key, kw)


def test_min_size_is_stated():
    lens = _build("sugar_streak", style="lens", size=512, aspect=100).meta["min_size_studs"]
    assert lens["phone_small"] >= 3.0 and lens["gameplay"] < lens["phone_small"]
    for key in ("needle_twinkle", "ribbon_swoosh", "wisp", "sugar_crackle"):
        ms = _build(key).meta["min_size_studs"]
        assert ms["phone_small"] > 0 and ms["gameplay"] > 0, key
        assert key == "wisp" or ms["dark_body"] > 0, key           # the wisp's hairline is under 1 px: its twin reads
        assert _build(key).meta["drawnFor"]["Size"] >= ms["gameplay"], key
    assert _build("needle_twinkle").meta["drawnFor"]["Size"] == line.NEEDLE_SIZE     # kit #3: twinkles are 0.5-0.8


# ------------------------------------------------------------------------------------------ glints
def test_needle_arms_thin_frame_by_frame():
    """PLAYBOOK 2.2 / 26#4 (glintframes): the arm width a quarter out falls from a fat star (>= 0.6 of the reach)
    to needles (<= 0.2 by frame 5) frame by frame, and the late frames stay one or two pieces (no snap into beads)."""
    tex = _build("needle_twinkle")
    ar = _areas(tex, 4)
    used = tex.meta["used"]
    assert used == 10 and tex.meta["sheet_type"] == "decay" and tex.meta["needle_fat"][0] >= 0.8
    assert ar[0] == max(ar) and all(a == 0 for a in ar[used:])
    cells = [c.alpha >= 0.5 for c in px.cells(tex, 4)]
    fat = [_fat(cells[i]) for i in range(7)]
    assert fat[0] >= 0.6 and fat[1] <= 0.4 and fat[5] <= 0.2, fat
    assert all(fat[i + 1] <= fat[i] * 1.15 for i in range(5)), fat
    for i in range(used):
        assert 1 <= ndimage.label(cells[i])[1] <= 2, i             # 26#4 keeps 1-2 parts
    mir = sorted(min(_mirror_iou(cells[i], "lr"), _mirror_iou(cells[i], "ud")) for i in range(used))
    assert mir[-2] < 0.97 and np.median(mir) < 0.95, mir          # jittered (+-5 % per arm), not a stamp
    assert tex.meta["edgeFrames"]["first"] == 1.0 and tex.meta["edgeFrames"]["last"] <= 0.3


def test_needle_sprite_is_thin_at_a_quarter():
    """PLAYBOOK 2.2: needle arms <= 4 % of the span wide a quarter of the way out."""
    tex = _build("needle_twinkle", layout="None", style="needle")
    m = tex.alpha >= 0.5
    ys, xs = np.nonzero(m)
    cy = (ys.min() + ys.max()) / 2
    span = ys.max() - ys.min() + 1
    row = int(round(cy - span / 4))                                # a quarter of the way up the vertical arm
    w = int(m[row].sum())
    assert w / span <= 0.04 + 1.0 / span, (w, span)


def test_candy_star_has_its_own_silhouette():
    """Not the rejected v1 sparkle: asymmetric (a long bent top arm, uneven sides, a tilt), axis ratio 1.2-1.5
    (T3), a shade band, a cream sugar glint and a baked ink rim; the 2x2 poses all different, one blob each, every
    pose with its area centroid on the frame centre (an even twin ring)."""
    for tier in ("legendary", "mythic", "epic"):
        tex = protex.build("line.candy_star", size=256, tier=tier, size_studs=1.6)
        m = tex.alpha >= 0.5
        assert _mirror_iou(m, "lr") < 0.85 and _mirror_iou(m, "ud") < 0.8, tier
        ys, xs = np.nonzero(m)
        ratio = (ys.max() - ys.min() + 1) / (xs.max() - xs.min() + 1)
        assert 1.15 <= ratio <= 1.55, (tier, ratio)
        pal = px.palette(tier)
        assert _share_near(tex, px.hex_rgb(pal["shade"])) >= 0.06, tier      # one shade band (2.2)
        assert 0.005 <= _share_near(tex, px.hex_rgb(px.CREAM), 0.05) <= 0.1, tier   # the glint, <= 10 % (T2)
        assert _share_near(tex, px.hex_rgb(px.INK), 0.04) >= 0.15, tier      # 2.2: a baked INK stroke
    sheet = _build("candy_star", layout="2x2", tier="epic")
    cells = px.cells(sheet, 2)
    masks = [c.alpha >= 0.5 for c in cells]
    for i in range(4):
        assert ndimage.label(masks[i])[1] == 1, i
        a = cells[i].alpha
        yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
        cx, cy = (a * xx).sum() / a.sum() + 0.5, (a * yy).sum() / a.sum() + 0.5
        assert abs(cx / a.shape[1] - 0.5) <= 0.02 and abs(cy / a.shape[0] - 0.5) <= 0.02, (i, cx, cy)
        for j in range(i + 1, 4):
            assert _iou(masks[i], masks[j]) < 0.75, (i, j)
    ys, xs = np.nonzero(masks[1])
    assert (xs.max() - xs.min()) >= 1.8 * (ys.max() - ys.min()), "the wide pose is anamorphic (16#11)"


def test_candy_star_rim_follows_playbook_2_2():
    big = _build("candy_star", tier="legendary", size_studs=1.6)
    small = _build("candy_star", tier="mythic", size_studs=0.8)
    assert big.meta["rim_mode"] == "baked" and "twin" not in big.meta and big.meta["part"] == "all"
    assert small.meta["rim_mode"] == "twin" and small.meta["twin"]["SizeScale"] == line.STAR_TWIN[0]
    at_one = protex.build("line.candy_star", size=128, size_studs=1.0)
    assert at_one.meta["rim_mode"] == "twin"                       # the star bakes from Size 1.5, not 1.0


def test_grey_candy_star_ships_its_rim_as_an_ink_layer():
    """A grey rim tints to near-black under Color (13 x #FF9F1C = #0D0801), so the grey star's baked rim is a
    separate silhouette layer tinted ink #0B0820, same Size, just behind the body - and the read draws it."""
    body = _build("candy_star", tier=None, size_studs=1.5)
    rim = _build("candy_star", tier=None, size_studs=1.5, part="rim")
    assert body.meta["part"] == "body" and body.meta["rim_layer"]["Color"] == px.INK
    assert body.meta["rim_layer"]["SizeScale"] == 1.0 and body.meta["rim_layer"]["ZOffsetDelta"] < 0
    assert rim.meta["measure"]["tint"] == px.INK and float(rim.value.min()) == 1.0
    assert (rim.alpha >= body.alpha - 1e-3).all()                  # the rim layer holds the whole silhouette
    ring = (rim.alpha >= 0.5) & (body.alpha < 0.5)
    assert ring.sum() >= 0.1 * (rim.alpha >= 0.5).sum()            # and the body leaves the rim ring to it
    assert float(body.value[body.alpha >= 0.5].min()) >= 0.5       # no near-black grey left in the body
    assert body.meta["sky_read"]["pass"]                           # with the rim layer under it


# ------------------------------------------------------------------------------------------ strokes (T3)
def test_stroke_shapes_taper():
    """T3: stroke shapes taper, P90 width >= 2 x the median (a constant-width tube reads as default)."""
    wisp = _build("wisp")
    for i, c in enumerate(px.cells(wisp, 4)[1:8], 1):
        st = line.stroke_stats(c.alpha)
        assert st["ratio"] >= 2.0, ("wisp", i, st)
    for kw in ({}, dict(style="wind", tier="clover", seed=4)):
        st = _build("swirl", **kw).meta["strokes"]
        assert st["ratio"] >= 2.0, (kw, st)
    sw = _build("ribbon_swoosh")
    tips = []
    for i in (2, 3, 4, 5):
        st = line.stroke_stats(px.cells(sw, 4)[i].alpha)
        assert st["ratio"] >= 2.0 and st["tipThin"] >= 0.5, ("swoosh", i, st)   # tail and head end in points
        tips.append(st["tipThin"])
    assert sum(tips) / 4 >= 0.6, tips                # (8-10 tips a frame: one fat fleck end is 0.1 of a frame)


def test_stroke_stats_reads_a_tube_as_constant():
    c = px.Canvas(256)
    tube = line._paint(c, [(px.ring(c.X, c.Y, 0.6, 0.05), 1.0)], False)
    st = line.stroke_stats(tube.alpha)
    assert st["ratio"] < 1.3 and st["constShare"] > 0.7, st


def test_crackle_is_ink_bolts_with_a_hot_channel_and_halo():
    """2.8 Candy: an ink stroke (Black Flash) that tapers to points at every free end (P90/median >= 2, >= 80 % of
    the tips <= 3 px: no knob ends), a tier-body lit band and a cream core that swell and taper with the channel
    (cream <= 10 %), a soft halo under alpha 0.5 (kind haloed; R1 read on the stroke), and lines covering about
    20-25 % of their box."""
    tex = _build("sugar_crackle")
    assert tex.meta["measure"]["kind"] == "haloed,variant,ink" and tex.meta["sky_read"]["u_min"] == 0.5
    assert line.measure_tex(tex)["gates"]["ink"]["status"] == "N/A"       # black lightning by design (PX.ink)
    assert _build("sugar_crackle", shape="loop", style="bright", seed=2).meta["measure"]["kind"] == "haloed,variant"
    cream, body = px.hex_rgb(px.CREAM), px.hex_rgb(px.palette("mythic")["body"])
    for i, cell in enumerate(px.cells(tex, 2)):
        st = line.stroke_stats(cell.alpha)
        assert st["ratio"] >= 2.0 and st["tipThin"] >= 0.8, (i, st)
        assert 0.15 <= st["boxCov"] <= 0.3, (i, st)
        halo = (cell.alpha > 0.05) & (cell.alpha < 0.5)
        assert halo.sum() > 0.5 * (cell.alpha >= 0.5).sum(), i       # the halo is really there
        assert 0.005 <= _share_near(cell, cream, 0.05) <= 0.1, i
        assert _share_near(cell, px.hex_rgb(px.INK), 0.04) >= 0.6, i   # the ink stroke carries the sky read
        assert _share_near(cell, body, 0.04) >= 0.05, i               # the hot channel
    bright = _build("sugar_crackle", shape="loop", style="bright", seed=2)
    assert bright.meta["dim_read"]["bodyCR"] >= 3.0 and "dim" in bright.meta["plate_note"]   # made for CandyDim
    for i, cell in enumerate(px.cells(bright, 2)):
        st = line.stroke_stats(cell.alpha)
        assert st["ratio"] >= 2.0 and st["boxCov"] >= 0.13, (i, st)


def test_crackle_is_a_variant_set_of_different_bolts():
    """Every cell a new tangle on its own radius band and start (round 2: variant IoU 0.17-0.30; 124#1: 0.03)."""
    for kw in ({}, dict(shape="loop", seed=2)):
        tex = _build("sugar_crackle", **kw)
        assert tex.meta["layout"] == "2x2" and tex.meta["mode"] == "Random" and len(tex.meta["variants"]) == 4
        m3 = [c.alpha >= 0.3 for c in px.cells(tex, 2)]
        for i in range(4):
            for j in range(i + 1, 4):                            # FlipbookMode Random: any two cells meet
                lim = 0.2 if j == i + 1 else 0.25                  # (a loop's closed rings overlap a little more)
                assert _iou(m3[i], m3[j]) < lim, (kw, i, j, _iou(m3[i], m3[j]))
        assert all(0.02 <= (c.alpha >= 0.5).mean() <= 0.3 for c in px.cells(tex, 2))
    blank = protex.build("line.sugar_crackle", size=128, blank=1)
    assert _areas(blank, 2)[3] == 0


def test_crackle_smooths_and_thins_thick_stretches():
    """The helpers behind the tapered ends: _smooth_thick keeps a thin path's jag and the ends of an open path, and
    _turn_thin dips at a sharp turn (1 on a straight, <= 0.7 at a right angle)."""
    q = np.stack([np.linspace(0, 1, 101), 0.01 * (np.arange(101) % 2)], -1)
    assert np.allclose(line._smooth_thick(q, np.full(101, 0.001), 0.01), q)           # thin: untouched
    s = line._smooth_thick(q, np.full(101, 0.05), 0.01)
    assert np.allclose(s[[0, -1]], q[[0, -1]]) and s[40:60, 1].std() < 0.2 * q[40:60, 1].std()
    corner = np.concatenate([np.stack([np.linspace(0, 1, 101), np.zeros(101)], -1),       # a right angle
                             np.stack([np.ones(100), np.linspace(0.01, 1, 100)], -1)])
    f = line._turn_thin(corner, 0.01)
    assert f[:40].min() >= 0.999 and f[95:106].min() <= 0.7, (f[:40].min(), f[95:106])


# ------------------------------------------------------------------------------------------ sheets
def test_swoosh_and_wisp_pop_timeline():
    for key in ("ribbon_swoosh", "wisp"):
        tex = _build(key)
        ar = _areas(tex, 4)
        assert tex.meta["used"] == 12 and all(a == 0 for a in ar[12:]), key          # 12 used + 4 empty (2.7)
        pk = max(ar)
        assert ar[0] <= 0.2 * pk and tex.meta["edgeFrames"]["first"] <= 0.2, key     # pop: frame 0 small
        assert ar.index(pk) <= 5, key                                                # front-loaded
        assert ar[11] <= 0.3 * pk, key
    life = _build("ribbon_swoosh").meta["measure"]["life"]
    assert 0.27 <= life[0] <= life[1] <= 0.35                                        # 2.7 Lifetime


def test_wisp_hooks_vary_and_keep_moving():
    """Round 2: five near-identical spiral hooks and a hold over frames 3-6. Now every strand draws its own hook
    (50-80 % along, both hands, one only flicking) and the tuft keeps moving through the middle frames."""
    for seed in range(4):
        P = line._wisp_params(np.random.default_rng(seed))
        curls = [p["curl"] for p in P]
        assert 4 <= len(P) <= 5 and max(curls) - min(curls) >= 60, curls
        assert {p["turn"] for p in P} == {-1.0, 1.0} and min(curls) <= 60
        assert all(0.5 <= p["hook0"] <= 0.8 for p in P)
    m3 = [c.alpha >= 0.3 for c in px.cells(_build("wisp"), 4)]
    assert all(_iou(m3[i], m3[i + 1]) < 0.8 for i in range(2, 7)), [_iou(m3[i], m3[i + 1]) for i in range(2, 7)]


def test_sheets_fray_from_the_ends():
    """129#2: the strands fray from both ends over ~4 frames into pieces of varied size, not a one-frame switch
    to evenly spaced dashes."""
    for key in ("ribbon_swoosh", "wisp"):
        tex = _build(key)
        ar = _areas(tex, 4)
        for i in range(6, 10):
            assert ar[i + 1] >= 0.4 * ar[i], (key, i, ar[i], ar[i + 1])              # no wholesale drop
        lab, n = ndimage.label(px.cells(tex, 4)[9].alpha >= 0.5)
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        sizes = sizes[sizes >= 4]
        assert len(sizes) >= 3 and sizes.std() / sizes.mean() >= 0.4, (key, sizes)    # pieces of varied size


def test_ray_sheet_spreads_and_coverage():
    for kw in ({}, dict(tier="mythic", style="swirl", seed=3)):
        tex = _build("stripe_rays", **kw)
        m = tex.meta
        assert 17 <= m["rays"] <= 30 and m["width_spread"] >= 2.5 and m["length_spread"] >= 1.5
        a = tex.alpha
        n = a.shape[0]
        yy, xx = np.mgrid[0:n, 0:n]
        r = np.hypot(xx + 0.5 - n / 2, yy + 0.5 - n / 2) / (n / 2)
        assert a[r < 0.25].max() < 0.05                            # the roots sit at 25-35 % (under the icon)
        r_mid = m["mid_radius"]                                    # the rays' median mid-radius (judge's raysheet)
        th = np.linspace(0, 2 * math.pi, 4000, endpoint=False)
        px_ = (n / 2 + r_mid * n / 2 * np.cos(th)).astype(int)
        py_ = (n / 2 - r_mid * n / 2 * np.sin(th)).astype(int)
        cov = float((a[py_, px_] >= 0.4).mean())                   # any of the three alpha steps (the outer 0.46)
        assert 0.15 <= cov <= 0.25, cov                            # <= 20-25 % of the circumference (2.9)


def test_rays_are_stepped_pointed_rays_with_a_dark_side():
    """Round 2: spikes or leaves with a uniform 5 px brown outline. Now rays that widen from a narrow root to a belly
    at RAY_BELLY of their length and close to a POINT (g2r1 / g2r2: wedges widest at the tip, 'blunt ends 1.00'),
    value and alpha stepping down outward in flat bands (1.0 -> 0.82 -> 0.46: erosion, not an airbrushed fade), a
    cream stripe near the root and a darkest-shade side band per ray (the chrome approach), T2 with margin."""
    assert line._ray_prof(0.05) < line._ray_prof(0.4) < line._ray_prof(line.RAY_BELLY)   # it widens to the belly
    assert line._ray_prof(0.9) < line._ray_prof(line.RAY_BELLY) and line._ray_prof(1.0) <= 0.01   # a pointed tip
    assert 0.5 <= line.RAY_BELLY <= 0.75                                                # never widest at the tip
    for kw in ({}, dict(size=512)):
        tex = _build("stripe_rays", **kw)
        m = tex.meta
        assert "pointed tip" in m["shape"] and [s[1] for s in m["steps"]["alpha"]] == [1.0, 0.82, 0.46]
        a = tex.alpha
        vis = a >= 0.05
        for lo, hi, share in ((0.78, 0.86, 0.1), (0.42, 0.5, 0.05)):                 # the flat alpha steps (the
            assert ((a > lo) & (a < hi)).sum() >= share * vis.sum(), (kw, lo)        # last one is the pointed tip)
        rim = _share_near(tex, px.hex_rgb(px.palette("legendary")["rim"]), 0.05)
        assert 0.1 <= rim <= 0.45, (kw, rim)                       # a side band, not a full outline
        assert _share_near(tex, px.hex_rgb(px.CREAM), 0.05) > 0.01
        assert line.measure_tex(tex)["peak"]["bandTop"] >= 0.62, kw
        assert "twin" not in m and m["ui_read"]["px"] == line.RAY_UI_PX
    assert _build("stripe_rays").meta["drawnFor"]["Size"] == line.RAY_SIZE


def test_rays_come_in_random_length_classes():
    tex = _build("stripe_rays")
    m = tex.meta
    assert m["length_classes"] >= 3
    assert 0.25 <= m["roots"][0] and m["roots"][1] <= 0.35 and m["roots"][1] - m["roots"][0] >= 0.04
    for seed in range(6):
        R = line._ray_plan(np.random.default_rng(seed), 17, 0.3)
        order = np.argsort(np.mod(R["cen"], 2 * math.pi))
        lens = R["end"][order]
        d = np.sign(np.diff(np.concatenate([lens, lens[:1]])))
        alt = float(np.mean(d * np.roll(d, -1) < 0))
        assert alt <= 0.6, (seed, alt)                             # v3 alternated in 16 of 17 pairs


def test_streaks_run_along_x():
    for kw, lo in ((dict(), 15), (dict(style="lens", size=512, aspect=100), 90)):
        tex = _build("sugar_streak", **kw)
        ys, xs = np.nonzero(tex.alpha >= 0.5)
        ratio = (xs.max() - xs.min() + 1) / (ys.max() - ys.min() + 1)
        assert ratio >= lo * 0.8, (kw, ratio)                      # long along +X (E2); AA rounds the ends
        assert tex.meta["twin"]["kind"] == "motion" and tex.meta["twin"]["SizeScale"] == 1.2


def test_candy_rules_no_pure_black():
    for key, kw in (("candy_star", dict(tier="legendary", size_studs=1.6)), ("stripe_rays", {}),
                    ("sugar_crackle", {}), ("strand_strip", dict(style="ribbon", tier="legendary")),
                    ("ribbon_swoosh", dict(style="chrome", tier="legendary"))):
        tex = _build(key, **kw)
        v = tex.value
        vis = tex.alpha > 0.5
        assert v.ndim == 3 and v[vis].max(axis=1).min() > 0.02, key   # nothing drawn in #000000 (ink is #0B0820)
    for key, kw in (("sugar_streak", {}), ("candy_star", dict(tier="mythic", size_studs=0.8))):
        tw = _build(key, **kw).meta["twin"]
        assert tw["Color"].upper() == px.INK.upper() and tw["Color"].upper() != "#000000", key


def test_chrome_swoosh_is_the_default_drawing_with_an_under_copy():
    """'chrome' is the default drawing (Slashes-01): a light band beside a dark under-band. g2r2: the tier colour is
    the body, with a pale highlight strand when colour-baked; the read on the sky is the declared under-copy."""
    tex = _build("ribbon_swoosh", style="chrome", tier="legendary")
    assert tex.meta["twin"]["role"] == "under-copy" and "highlight" in tex.meta["ink_line"]
    body = px.hex_rgb(px.palette("legendary")["body"])
    cell = line._peak_cell(tex)
    assert _share_near(cell, body, 0.04) >= 0.45 and px.ink_share(cell) <= px.INK_SHARE_MAX
    hl = (cell.alpha >= 0.5) & (cell.value.mean(axis=2) > float(np.mean(body)) + 0.05)
    assert 0.03 <= hl.sum() / (cell.alpha >= 0.5).sum() <= 0.25                  # the highlight strand
    a, b = _build("ribbon_swoosh"), protex.build("line.ribbon_swoosh", style="chrome")
    assert np.array_equal(a.alpha, b.alpha)


# ------------------------------------------------------------------------------------------ strips
def test_strips_tile_seamlessly_along_v():
    for style in ("strands", "slash", "ribbon"):
        tex = _build("strand_strip", style=style)              # default axis v: image Y along the length (Q2)
        assert tex.meta["kind"] == "strip" and tex.meta["axis"] == "v" and tex.meta["stroke_axis"] == "V"
        assert tex.alpha.shape == (256, 128) and tex.meta["measure"]["kind"] == "haloed,strip"
        wrap, step = line.seam(tex)
        assert wrap <= 2 * step + 1 / 255, (style, wrap, step)
        a = tex.alpha
        assert a[:, 0].max() < 0.05 and a[:, -1].max() < 0.05     # the across-axis edges stay clear
    u = protex.build("line.strand_strip", axis="u")
    assert u.meta["axis"] == "h" and u.meta["stroke_axis"] == "U" and u.alpha.shape == (128, 256)
    assert u.meta["measure"]["axis"] == "h"
    assert np.array_equal(u.alpha, _build("strand_strip").alpha.T)
    assert not _fails(u)


def test_strips_are_uneven_soft_sided_with_open_gaps():
    """PLAYBOOK 2.14: 3-6 strands of unequal width with gaps, SOFT SIDES (a crisp core fading out under 0.5), no
    mirror-perfect wave, no symmetric stack, and a dash row of 5+ dashes of random length (round 2: one motif per
    tile, flat hard stripes). Read on the axis u layout; the default axis v is its transpose."""
    tex = _build("strand_strip", axis="u")
    m = tex.alpha >= 0.5
    runs = []
    for x in range(0, m.shape[1], 8):
        col = m[:, x]
        d = np.diff(np.concatenate([[0], col.astype(np.int8), [0]]))
        st, en = np.flatnonzero(d == 1), np.flatnonzero(d == -1)
        runs.append(en - st)
    counts = [len(r) for r in runs]
    assert np.median(counts) >= 4, counts                          # separate strands, gaps between them
    widths = np.concatenate(runs)
    assert np.percentile(widths, 90) >= 3 * np.percentile(widths, 10), widths
    dashes = max(ndimage.label(m[row])[1] for row in range(12, 19))
    assert dashes >= 5, dashes
    for style in ("strands", "slash", "ribbon"):
        t = _build("strand_strip", style=style, axis="u")
        a = t.alpha
        assert ((a > 0.05) & (a < 0.5)).sum() >= 0.25 * (a >= 0.5).sum(), style   # the soft sides
        mm = a >= 0.5
        assert _mirror_iou(mm, "ud") < 0.9, style                  # off-centre, not a mirrored stack
        assert _mirror_iou(mm, "lr") < 0.9, style                  # not a mirror-perfect sine
    assert _mirror_iou(_build("strand_strip", style="ribbon", axis="u").alpha >= 0.5, "ud") < 0.7   # round 2: 0.81


def test_measure_strip_catches_a_seam():
    tex = _build("strand_strip")
    res = line.measure_tex(tex)
    assert res["gates"]["T8.seam"]["status"] == "PASS" and res["gates"]["rimPx"]["status"] == "N/A"
    bad = px.Tex(tex.value.copy(), tex.alpha * np.linspace(1.0, 0.2, tex.alpha.shape[0])[:, None], dict(tex.meta))
    assert line.measure_tex(bad)["gates"]["T8.seam"]["status"] == "FAIL"


# ------------------------------------------------------------------------------------------ arguments, CLI
def test_bad_arguments_are_refused():
    bad = [("needle_twinkle", dict(layout="2x2")), ("needle_twinkle", dict(used=14)),
           ("needle_twinkle", dict(layout="None", style="sheet2")), ("candy_star", dict(style="spiky")),
           ("candy_star", dict(rim="thick")), ("candy_star", dict(part="glow")),
           ("candy_star", dict(part="rim", size_studs=1.0)), ("sugar_streak", dict(style="lens", aspect=40)),
           ("sugar_streak", dict(style="zigzag")), ("ribbon_swoosh", dict(style="flat")),
           ("ribbon_swoosh", dict(span_deg=300)), ("sugar_crackle", dict(style="neon")),
           ("sugar_crackle", dict(layout="4x4")), ("sugar_crackle", dict(halo=0.6)), ("stripe_rays", dict(rays=12)),
           ("stripe_rays", dict(coverage=0.4)), ("stripe_rays", dict(root=0.1)), ("swirl", dict(arms=6)),
           ("wisp", dict(style="smoke")), ("strand_strip", dict(aspect=3)), ("strand_strip", dict(axis="w")),
           ("strand_strip", dict(size=64, aspect=4)), ("sugar_streak", dict(size=100)),
           # round 3: no outline files - the part argument is gone from every stroke generator
           ("needle_twinkle", dict(part="outline")), ("sugar_streak", dict(part="outline")),
           ("wisp", dict(part="outline")), ("ribbon_swoosh", dict(part="outline")),
           ("stripe_rays", dict(part="outline", size=256))]
    for key, kw in bad:
        try:
            protex.build("line." + key, **kw)
        except ValueError:
            continue
        raise AssertionError(f"line.{key} {kw} must be refused")


def _cli(*args):
    return subprocess.run([sys.executable, str(CLI), *args], env=ENV, capture_output=True, text=True, timeout=300)


def test_cli_lists_and_builds_line_generators():
    r = _cli("list", "--family", "line")
    assert r.returncode == 0, r.stderr
    for k in KEYS:
        assert f"line.{k}(" in r.stdout, k
    d = _tmp()
    try:
        r = _cli("build", "line.strand_strip", "--out", str(d / "strip.png"), "--size", "128", "--sidecar")
        assert r.returncode == 0, r.stderr
        im = Image.open(d / "strip.png")
        assert im.size == (64, 128) and (d / "strip.json").is_file()          # axis v: the length runs down
        r = _cli("build", "line.sugar_streak", "--out", str(d / "streak.png"), "--size", "64", "--tier", "epic")
        assert r.returncode == 0, r.stderr
        assert Image.open(d / "streak.png").text.get("vfx:tint") == "false"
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
