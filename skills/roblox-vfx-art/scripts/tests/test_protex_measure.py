"""Tests for protex/measure.py (texture gates T1, T2, T5, T6, T7 proxy, margin) and protex/fxmeasure.py (capture gates
TM1, CO3, K4, L4/X4, R1, R2, TM5, TM6). Every input is synthesized here: no library pixels, no booth paths.

Run: python scripts/tests/test_protex_measure.py   (or: python scripts/tests/run_all.py)
The modules are imported by path, so the tests do not depend on protex/__init__.py.
"""
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
PROTEX = Path(__file__).resolve().parents[1] / "protex"


def _load(mod):
    name = "protex_%s_under_test" % mod
    spec = importlib.util.spec_from_file_location(name, PROTEX / ("%s.py" % mod))
    m = importlib.util.module_from_spec(spec)
    sys.modules[name] = m
    spec.loader.exec_module(m)
    return m


measure = _load("measure")
fxm = _load("fxmeasure")

PINK = (255, 122, 182)      # a Candy pink (#FF7AB6), saturation 0.52
INK = (11, 8, 32)           # ink #0B0820
GRAPE = (61, 50, 144)       # #3D3290
SKY = (219, 157, 244)       # the sky plate's centre median #DB9DF4
DIM = (81, 60, 114)         # CandyDim over the sky, computed #513C72


def _tmp():
    return Path(tempfile.mkdtemp(prefix="protex_measure_test_"))


def _disc_alpha(n, r, cx=None, cy=None):
    """Anti-aliased hard disc (1 px edge) of radius r px in an n x n cell."""
    y, x = np.mgrid[0:n, 0:n]
    cx = (n - 1) / 2 if cx is None else cx
    cy = (n - 1) / 2 if cy is None else cy
    return np.clip(r - np.hypot(x - cx, y - cy) + 0.5, 0, 1)


def _sheet(cell, grid, frames, rgb=PINK):
    """frames: per cell, (radius, alpha scale); returns an RGBA uint8 sheet."""
    s = np.zeros((cell * grid, cell * grid, 4), np.float64)
    s[..., :3] = rgb
    for i, (r, k) in enumerate(frames):
        rr, cc = divmod(i, grid)
        s[rr * cell:(rr + 1) * cell, cc * cell:(cc + 1) * cell, 3] = _disc_alpha(cell, r) * k * 255 if r > 0 else 0
    return np.round(s).astype(np.uint8)


def _single(n=256, r=90, rgb=PINK):
    return _sheet(n, 1, [(r, 1.0)], rgb)


POP = [8, 32, 48, 52, 48, 44, 40, 36, 30, 24, 18, 12, 6, 0, 0, 0]          # 4x4 at 128 px: a pop that erodes


# ---- measure.py ---------------------------------------------------------------------------------------------------

def test_flat_disc_passes_T1_T2_T7():
    res = measure.lint(_single(), 1)
    g = res["gates"]
    for k in ("T1.edgeRise", "T1.solidCore", "T2.bandTop", "T2.band3", "T2.nearWhite", "T7.proxy", "margin"):
        assert g[k]["status"] == "PASS", (k, g[k])
    assert g["T5"]["status"] == "N/A" and g["T6.fps"]["status"] == "N/A"
    assert measure.passed(res)


def test_airbrushed_disc_fails_T1_and_T2():
    n = 256
    y, x = np.mgrid[0:n, 0:n]
    d = np.hypot(x - 127.5, y - 127.5) / 110
    rgba = np.zeros((n, n, 4))
    rgba[..., :3] = np.clip(1.0 - 0.5 * d, 0, 1)[..., None] * 255     # value gradient (airbrush)
    rgba[..., 3] = np.clip(1 - d, 0, 1) * 255                          # soft edge
    res = measure.lint(np.round(rgba).astype(np.uint8), 1)
    fails = measure.failures(res)
    for k in ("T1.edgeRise", "T1.solidCore", "T2.bandTop", "T7.proxy"):
        assert k in fails, (k, fails)


def test_cream_body_fails_near_white():
    res = measure.lint(_single(rgb=(255, 246, 251)), 1)                 # cream #FFF6FB is near-white (PLAYBOOK 0.5)
    assert res["gates"]["T2.nearWhite"]["status"] == "FAIL", res["gates"]["T2.nearWhite"]
    assert res["nearWhite"] > 0.9


def test_grey_sheet_near_white_needs_tint():
    grey = _single(rgb=(255, 255, 255))
    assert measure.lint(grey, 1)["gates"]["T2.nearWhite"]["status"] == "N/A"
    assert measure.lint(grey, 1, tint="#FF7AB6")["gates"]["T2.nearWhite"]["status"] == "PASS"
    assert measure.lint(grey, 1, tint="#FFFFFF")["gates"]["T2.nearWhite"]["status"] == "FAIL"


def test_soft_kind_gives_na_rows():
    n = 256
    y, x = np.mgrid[0:n, 0:n]
    rgba = np.zeros((n, n, 4))
    rgba[..., :3] = PINK
    rgba[..., 3] = np.clip(1 - np.hypot(x - 127.5, y - 127.5) / 110, 0, 1) * 255
    res = measure.lint(np.round(rgba).astype(np.uint8), 1, kind="soft")
    for k in ("T1.edgeRise", "T1.solidCore", "T2.bandTop", "T2.band3", "T2.nearWhite"):
        assert res["gates"][k]["status"] == "N/A" and "soft" in res["gates"][k]["limit"]
    assert measure.passed(res)


def test_pop_sheet_passes_T5_and_T6():
    res = measure.lint(_sheet(128, 4, [(r, 1.0) for r in POP]), 4, life=(0.5, 0.8))
    assert res["sheetType"] == "pop", res["sheetType"]
    g = res["gates"]
    for k in ("T5.peakEarly", "T5.frame0", "T5.erodeNotFade", "T5.decaySpan", "T5.iou", "T5.lastSmall", "T6.fps", "T1.edgeRise"):
        assert g[k]["status"] == "PASS", (k, g[k])
    assert res["fps"] == [32.0, 20.0]
    assert res["edgeFrames"]["emptyLast"] and not res["edgeFrames"]["emptyFirst"]


def test_fading_sheet_fails_erode_not_fade():
    peak = max(POP)
    frames = [(r, 1.0 if i <= 3 else (r / peak) ** 2) for i, r in enumerate(POP)]   # dims as it shrinks
    res = measure.lint(_sheet(128, 4, frames), 4)
    assert res["gates"]["T5.erodeNotFade"]["status"] == "FAIL", res["gates"]["T5.erodeNotFade"]


def test_sheet_that_is_neither_pop_nor_decay_fails_frame0():
    radii = [37, 40, 44, 48, 50, 52, 48, 40, 30, 20, 10, 0, 0, 0, 0, 0]          # frame 0 at 0.5 of a frame-5 peak
    res = measure.lint(_sheet(128, 4, [(r, 1.0) for r in radii]), 4)
    assert res["sheetType"] == "other"
    assert res["gates"]["T5.frame0"]["status"] == "FAIL"


def test_decay_sheet_frame0_is_a_recipe_check():
    radii = [52, 48, 44, 40, 34, 28, 22, 16, 10, 5, 0, 0, 0, 0, 0, 0]
    res = measure.lint(_sheet(128, 4, [(r, 1.0) for r in radii]), 4, life=(0.3, 0.5))
    assert res["sheetType"] == "decay"
    assert res["gates"]["T5.frame0"]["status"] == "CHECK"
    assert "T5.frame0" in measure.checks(res) and "T5.frame0" not in measure.failures(res)


def test_T6_fps_at_both_lifetime_ends():
    sheet = _sheet(128, 4, [(r, 1.0) for r in POP])
    assert measure.lint(sheet, 4, life=(0.2, 1.0))["gates"]["T6.fps"]["status"] == "FAIL"        # 80 fps at Lifetime.Min
    assert measure.lint(sheet, 4, life=(0.27, 1.0))["gates"]["T6.fps"]["status"] == "PASS"       # 59.3-16
    assert measure.lint(sheet, 4, life=(0.27, 1.0), ts=0.5)["gates"]["T6.fps"]["status"] == "FAIL"  # TimeScale 0.5: 29.6-8
    assert measure.lint(sheet, 4)["gates"]["T6.fps"]["status"] == "CHECK"                          # no Lifetime given


def test_variant_set_skips_T5_and_T6():
    res = measure.lint(_sheet(128, 2, [(40, 1), (50, 1), (30, 1), (45, 1)]), 2, kind="variant")
    assert res["gates"]["T5"]["status"] == "N/A" and res["gates"]["T6.fps"]["status"] == "N/A"


def _png(path, rgba, **text):
    from PIL.PngImagePlugin import PngInfo
    info = PngInfo()
    for k, v in text.items():
        info.add_text("vfx:" + k, v if isinstance(v, str) else json.dumps(v))
    Image.fromarray(rgba, "RGBA").save(path, pnginfo=info)


def test_shipped_settings_come_from_the_png_or_the_sidecar():
    """Soft core request 7: T6 is judged at the Lifetime / FlipbookFramerate the texture ships at."""
    d = _tmp()
    try:
        sheet = _sheet(128, 4, [(r, 1.0) for r in POP])
        _png(d / "chunk.png", sheet, layout="4x4", lint="crisp", measure={"kind": "crisp", "grid": 4, "life": [0.2, 1.0]})
        r = measure.lint_file(d / "chunk.png")
        assert r["grid"] == 4 and r["gates"]["T6.fps"]["status"] == "FAIL" and r["shipped"]["life"] == [0.2, 1.0]
        assert measure.lint_file(d / "chunk.png", life=(0.27, 1.0))["gates"]["T6.fps"]["status"] == "PASS"   # an override wins
        _png(d / "side.png", sheet)
        (d / "side.json").write_text(json.dumps({"meta": {"layout": "4x4", "lint": "crisp",
                                                          "settings": {"FlipbookMode": "Loop", "FlipbookFramerate": [16, 20]}}}),
                                     encoding="utf-8")
        s = measure.shipped(d / "side.png")
        assert s["grid"] == 4 and s["life"] == [0.8, 1.0] and "sidecar" in s["source"]
        assert measure.lint_file(d / "side.png")["gates"]["T6.fps"]["status"] == "PASS"
        _png(d / "bare.png", _single())
        assert measure.lint_file(d / "bare.png")["grid"] == 1                     # nothing shipped: the old defaults
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
        cli = subprocess.run([sys.executable, str(PROTEX / "measure.py"), "png", str(d / "chunk.png")], capture_output=True, text=True, env=env)
        assert cli.returncode == 1 and "GRID 4x4" in cli.stdout and "T6.fps" in cli.stdout, cli.stdout + cli.stderr
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_frozen_loop_fails_loop_motion():
    """Soft core request 7: T5.loopCV only caps the swing; a loop that barely changes fails T5.loopMotion."""
    frozen = measure.lint(_sheet(128, 4, [(48, 1.0)] * 16), 4, kind="loop")
    assert frozen["gates"]["T5.loopMotion"]["status"] == "FAIL" and frozen["loopIou"] > 0.9
    moving = [(0.5 * np.cos(2 * np.pi * i / 16), 0.5 * np.sin(2 * np.pi * i / 16)) for i in range(16)]
    s = np.zeros((512, 512, 4), np.uint8)
    s[..., :3] = PINK
    for i, (dx, dy) in enumerate(moving):
        r, c = divmod(i, 4)
        s[r * 128:(r + 1) * 128, c * 128:(c + 1) * 128, 3] = np.round(_disc_alpha(128, 30, 63.5 + 30 * dx, 63.5 + 30 * dy) * 255)
    g = measure.lint(s, 4, kind="loop")["gates"]
    assert g["T5.loopMotion"]["status"] == "PASS" and g["T5.loopCV"]["status"] == "PASS", g


def test_variant_cells_are_each_judged():
    """Sticker core request 1: every pose of a variant set is shown, so every cell must pass T1/T2."""
    good = _sheet(128, 2, [(40, 1), (50, 1), (30, 1), (45, 1)])
    n = 128
    y, x = np.mgrid[0:n, 0:n]
    dd = np.hypot(x - 63.5, y - 63.5) / 50
    bad = good.copy()
    bad[n:, n:, 3] = np.round(np.clip(1 - dd, 0, 1) * 255)                         # cell 3: an airbrushed blob
    assert measure.passed(measure.lint(bad, 2, kind="variant"))                    # the peak cell alone hides it
    res = measure.lint(bad, 2, kind="variant", cells_mode="all")
    assert "T1.solidCore" in measure.failures(res) and res["gates"]["T1.solidCore"]["cells"] == [3]
    assert measure.passed(measure.lint(good, 2, kind="variant", cells_mode="all"))


def test_strip_kind_and_stroke_taper():
    """Line core request 4: a strip kind (margin across the strip, T8 seam) and the T3 taper metric."""
    h, w = 128, 256
    s = np.zeros((h, w, 4), np.uint8)
    s[..., :3] = PINK
    yy = np.arange(h)[:, None]
    s[..., 3] = np.round(np.clip(32.0 - np.abs(yy - 63.5), 0, 1) * 255).repeat(w, 1)   # a flat band, full length
    plain = measure.lint(s, 1)
    assert "margin" in measure.failures(plain)                                     # the square rules clip the length
    st = measure.lint(s, 1, kind="strip")
    assert measure.passed(st) and st["gates"]["T8.seam"]["status"] == "PASS" and "strip" in st["gates"]["margin"]["limit"]
    v = measure.lint(np.ascontiguousarray(np.swapaxes(s, 0, 1)), 1, kind="strip", axis="v")
    assert measure.passed(v)
    s2 = s.copy()
    s2[:, :8, 3] = 0                                                               # a gap at the wrap: a seam
    assert measure.lint(s2, 1, kind="strip")["gates"]["T8.seam"]["status"] == "FAIL"
    n = 256
    y, x = np.mgrid[0:n, 0:n]
    t = np.clip((x - 28) / 200, 0, 1)
    tube = (np.abs(y - 127.5) <= 6) & (x >= 28) & (x <= 228)
    taper = (np.abs(y - 127.5) <= 1 + 14 * np.sin(np.pi * t) ** 3) & (x >= 28) & (x <= 228)
    for m_, want in ((tube, "FAIL"), (taper, "PASS")):
        rgba = np.zeros((n, n, 4), np.uint8)
        rgba[..., :3] = PINK
        rgba[..., 3] = m_ * 255
        r = measure.lint(rgba, 1, kind="stroke")
        assert r["gates"]["T3.taper"]["status"] == want, (want, r.get("strokes"))


def test_clipped_edge_fails_margin_and_T7():
    res = measure.lint(_single(r=128), 1)
    assert res["gates"]["margin"]["status"] == "FAIL"
    assert res["gates"]["T7.proxy"]["status"] == "FAIL"


def test_array_and_file_give_the_same_result():
    d = _tmp()
    try:
        sheet = _sheet(128, 4, [(r, 1.0) for r in POP])
        p = d / "pop.png"
        Image.fromarray(sheet, "RGBA").save(p)
        a, b = measure.lint(sheet, 4, life=(0.5, 0.8)), measure.lint(str(p), 4, life=(0.5, 0.8))
        assert a["gates"] == b["gates"] and a["timeline"] == b["timeline"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_additive_sheet_without_alpha_reads_luminance():
    rgb = np.zeros((256, 256, 3), np.uint8)
    rgb[_disc_alpha(256, 90) > 0.5] = (200, 200, 200)
    res = measure.lint(rgb, 1)                     # HxWx3: alpha 255 everywhere -> additive on black
    assert res["peak"]["solidCore"] > 0.9 and res["gates"]["T2.nearWhite"]["status"] == "N/A"   # grey: Color decides


def _atlas(frames):
    """A booth-style atlas: backdrop, dark card (blue < 34), 2x2 white discs inside the card's inset."""
    im = np.zeros((600, 600, 3), np.float64)
    im[:] = (90, 90, 120)
    im[100:500, 100:500] = (12, 10, 24)
    ins = int(round(400 * measure.ATLAS_INSET))
    x0 = 100 + ins
    cell = (400 - 2 * ins) // 2
    for i, r in enumerate(frames):
        rr, cc = divmod(i, 2)
        a = _disc_alpha(cell, r)
        sl = im[x0 + rr * cell:x0 + (rr + 1) * cell, x0 + cc * cell:x0 + (cc + 1) * cell]
        sl[:] = sl * (1 - a[..., None]) + 250 * a[..., None]
    return np.round(im).astype(np.uint8)


def test_atlas_mode_finds_the_card_and_cells():
    d = _tmp()
    try:
        p = d / "unit_close_atlas.png"
        Image.fromarray(_atlas([30, 80, 60, 20]), "RGB").save(p)
        res = measure.lint(str(p), 2, mode="atlas")
        assert res["peakFrame"] == 1 and res["usedFrames"] == 4, res
        g = res["gates"]
        assert g["T1.edgeRise"]["status"] == "PASS" and g["T1.solidCore"]["status"] == "PASS"
        assert g["T7.proxy"]["status"] == "N/A" and g["T2.nearWhite"]["status"] == "N/A"
        ink = measure.lint(str(p), 2, mode="atlas", kind="ink")["gates"]
        assert ink["T1.solidCore"]["status"] == "N/A"
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_calibrate_plumbing_on_a_synthetic_unit():
    d = _tmp()
    try:
        Image.fromarray(_atlas([30, 80, 60, 20]), "RGB").save(d / "u1_close_atlas.png")
        units = [{"id": "t0001", "path": "Test/176#3", "layout": "Grid2x2", "atlas": "u1_close_atlas.png"},
                 {"id": "t0002", "path": "Test/none", "layout": "Grid2x2"}]
        (d / "units.json").write_text(json.dumps(units), encoding="utf-8")
        rows = measure.calibrate(str(d / "units.json"), str(d), str(d / "out"))
        assert len(rows) == 1 and rows[0]["set"] == "PRO"
        txt = (d / "out" / "measure_calib.txt").read_text(encoding="utf-8")
        assert "PRO crisp n=1" in txt and "t0001" in txt
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_require_pass_blocks_a_failing_texture():
    good = _single()
    assert measure.require_pass(good, 1)["gates"]["T2.bandTop"]["status"] == "PASS"
    try:
        measure.require_pass(_single(r=128), 1)
    except measure.TextureGateError as e:
        assert "margin" in str(e) and "RESULT: FAIL" in str(e)
    else:
        raise AssertionError("require_pass did not raise")


def _rimmed(n=256, r=90, rim=4):
    """A pink disc with an ink band `rim` px wide inside its edge (a baked rim)."""
    s = _single(n, r)
    y, x = np.mgrid[0:n, 0:n]
    ring = np.hypot(x - (n - 1) / 2, y - (n - 1) / 2) >= r - rim
    s[ring, :3] = INK
    return s


def test_rim_px_at_the_declared_size():
    """Lead decision 2026-09-29 (PX.rimPx): the dark edge at the Size the texture declares, 2 x Size x 22.4 px per
    stud; FAIL under 1 px at gameplay unless a 1.2-1.35x outline twin is declared; N/A without a Size."""
    d = _tmp()
    try:
        _png(d / "rim.png", _rimmed(), layout="None", lint="crisp")
        assert measure.lint_file(d / "rim.png")["gates"]["rimPx"]["status"] == "N/A"       # no declared Size
        assert measure.lint(str(d / "rim.png"), 1)["gates"]["rimPx"]["status"] == "N/A"    # lint() alone: N/A too
        side = d / "rim.json"
        side.write_text(json.dumps({"meta": {"size": 0.5}}), encoding="utf-8")
        g = measure.lint_file(d / "rim.png")["gates"]["rimPx"]
        assert g["status"] == "FAIL" and abs(g["value"][0] - 0.35) <= 0.05, g         # 4 px x 22.4 / 256 = 0.35 px
        assert "no outline twin" in g["limit"] and "meta.size" in g["limit"]
        assert measure.lint_file(d / "rim.png", size=3.0)["gates"]["rimPx"]["status"] == "PASS"  # 2.1 px at Size 3
        side.write_text(json.dumps({"meta": {"size": 0.5, "twin": {"kind": "outline", "SizeScale": 1.3}}}), encoding="utf-8")
        g = measure.lint_file(d / "rim.png")["gates"]["rimPx"]
        assert g["status"] == "PASS" and g["value"][0] == 3.36, g                     # (1.3 - 1) / 2 x 1 stud x 22.4
        side.write_text(json.dumps({"meta": {"size": 0.5, "twin": {"kind": "outline file", "SizeScale": 1.0}}}),
                        encoding="utf-8")
        assert measure.lint_file(d / "rim.png")["gates"]["rimPx"]["status"] == "FAIL"  # an outline FILE is not a twin
        assert measure.lint_file(d / "rim.png", twin=1.25)["gates"]["rimPx"]["status"] == "PASS"
        try:
            measure.lint_file(d / "rim.png", twin=1.6)
        except ValueError as e:
            assert "1.2-1.35" in str(e)
        else:
            raise AssertionError("a twin outside 1.2-1.35x must be refused")
        # an outline file beside the lit one: its band outside the lit shape is the edge
        lit, grown = _single(256, 90, rgb=PINK), _single(256, 94, rgb=INK)
        _png(d / "star.png", lit, layout="None", lint="crisp")
        _png(d / "star_outline.png", grown, layout="None", lint="crisp")
        (d / "star.json").write_text(json.dumps({"meta": {"size": 0.5}}), encoding="utf-8")
        g = measure.lint_file(d / "star.png")["gates"]["rimPx"]
        assert g["status"] == "FAIL" and "star_outline.png beside star.png" in g["limit"], g
        assert measure.lint_file(d / "star.png", size=2.0)["gates"]["rimPx"]["status"] == "PASS"   # 4 px -> 1.4 px
        # a declared outline (grow_px) counts when no edge file is there; nothing at all is a CHECK, never a pass
        _png(d / "plain.png", lit, layout="None", lint="crisp")
        (d / "plain.json").write_text(json.dumps({"meta": {"size": 0.5}}), encoding="utf-8")
        assert measure.lint_file(d / "plain.png")["gates"]["rimPx"]["status"] == "CHECK"
        (d / "plain.json").write_text(json.dumps({"meta": {"size": 3.0, "twin": {"kind": "outline file", "grow_px": 4}}}),
                                      encoding="utf-8")
        g = measure.lint_file(d / "plain.png")["gates"]["rimPx"]
        assert g["status"] == "PASS" and "declared outline 4 px" in g["limit"], g
        assert measure.lint(_rimmed(), 1, kind="soft")["gates"]["rimPx"]["status"] == "N/A"
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_ink_share_is_an_edge_never_a_body():
    """g2r2 (PX.ink, [Choice] from four look judgements): the dark part of a crisp shape is an edge. Over 0.45 of the
    solid pixels at luma <= 0.35 on any used frame >= 0.1 of the peak fails; soft, ink and strip kinds and an edge
    file are N/A."""
    d = _tmp()
    try:
        _png(d / "edge.png", _rimmed(256, 90, 8), layout="None", lint="crisp")      # 1 - (82/90)^2 = 0.17
        g = measure.lint_file(d / "edge.png")["gates"]["ink"]
        assert g["status"] == "PASS" and 0.12 <= g["value"] <= 0.22, g
        _png(d / "body.png", _rimmed(256, 90, 40), layout="None", lint="crisp")     # 1 - (50/90)^2 = 0.69
        res = measure.lint_file(d / "body.png")
        g = res["gates"]["ink"]
        assert g["status"] == "FAIL" and 0.64 <= g["value"] <= 0.74 and "ink" in measure.failures(res), g
        assert "twin" in g["limit"] and "Size" in g["limit"]                        # the row names the fixes
        assert measure.lint(str(d / "body.png"), 1, kind="crisp,ink")["gates"]["ink"]["status"] == "N/A"
        assert measure.lint(str(d / "body.png"), 1, kind="soft")["gates"]["ink"]["status"] == "N/A"
        # a sheet: the peak frame is a thin edge, a later frame (0.25 of the peak area) is mostly ink -> the worst counts
        cell = 128
        sheet = np.zeros((2 * cell, 2 * cell, 4), np.uint8)
        for k, (r, rim) in enumerate(((56, 5), (28, 14))):
            f = _rimmed(cell, r, rim)
            sheet[:cell, k * cell:(k + 1) * cell] = f
        _png(d / "sheet.png", sheet, layout="2x2", lint="crisp", mode="OneShot")
        r_ = measure.lint_file(d / "sheet.png")
        assert r_["ink"]["cell"] == 1 and r_["ink"]["worst"] > 0.6 > r_["ink"]["peak"], r_["ink"]
        assert r_["gates"]["ink"]["status"] == "FAIL"
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_unknown_kind_is_rejected():
    try:
        measure.lint(_single(), 1, kind="crisp,shiny")
    except ValueError as e:
        assert "shiny" in str(e)
    else:
        raise AssertionError("unknown kind accepted")


def test_cli_rows_and_exit_code():
    d = _tmp()
    try:
        Image.fromarray(_single(), "RGBA").save(d / "good.png")
        Image.fromarray(_single(r=128), "RGBA").save(d / "clipped.png")
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
        ok = subprocess.run([sys.executable, str(PROTEX / "measure.py"), "png", str(d / "good.png")], capture_output=True, text=True, env=env)
        assert ok.returncode == 0, ok.stdout + ok.stderr
        assert "GATE | VALUE MEASURED | LIMIT | PASS/FAIL" in ok.stdout and "T1.solidCore | " in ok.stdout
        assert "RESULT: PASS" in ok.stdout
        bad = subprocess.run([sys.executable, str(PROTEX / "measure.py"), "png", str(d / "clipped.png"), "--json"], capture_output=True, text=True, env=env)
        assert bad.returncode == 1
        assert json.loads(bad.stdout)["gates"]["margin"]["status"] == "FAIL"
    finally:
        shutil.rmtree(d, ignore_errors=True)


# ---- fxmeasure.py -------------------------------------------------------------------------------------------------

W, H = 400, 300


def _plate(rgb=SKY):
    p = np.zeros((H, W, 3), np.uint8)
    p[:] = rgb
    return p


def _frame(plate, r, rgb=PINK, rim=0, rim_rgb=INK, cx=200, cy=150, core_r=0, core_rgb=(255, 255, 255)):
    f = plate.astype(np.float64).copy()
    if r > 0:
        a = _disc_alpha(W, r, cx, cy)[:H]
        body = np.zeros_like(f)
        body[:] = rgb
        if rim:
            inner = _disc_alpha(W, r - rim, cx, cy)[:H]
            body = body * inner[..., None] + np.array(rim_rgb, float) * (1 - inner[..., None])
        if core_r:
            c = _disc_alpha(W, core_r, cx, cy)[:H]
            body = body * (1 - c[..., None]) + np.array(core_rgb, float) * c[..., None]
        f = f * (1 - a[..., None]) + body * a[..., None]
    return np.round(f).astype(np.uint8)


def _gates(G):
    return {g["gate"]: g for g in G}


def _run(frames, plate, times=None, **kw):
    opts = {k: kw.pop(k) for k in ("keep", "px_per_stud", "prize", "focal", "loop") if k in kw}
    rows, S = fxm.measure(frames, plate, times=times, **opts)
    G = fxm.gate_rows(rows, S, px_per_stud=opts.get("px_per_stud"), has_prize=opts.get("prize") is not None,
                      loop=opts.get("loop", False), **kw)
    return rows, S, _gates(G)


def test_R1_outline_on_rimmed_discs():
    """PLAYBOOK 8.2 calibration: a 3 px ink or grape rim scores 1.00, a 1 px rim 0.00, no rim 0.00."""
    plate = _plate()
    for rim, rim_rgb, want in ((3, INK, "PASS"), (3, GRAPE, "PASS"), (1, INK, "FAIL"), (0, INK, "FAIL")):
        rows, S, g = _run([_frame(plate, 45, rim=rim, rim_rgb=rim_rgb)], plate, plate_kind="sky", r1_mode="B")
        out = S["peak"]["outline"]
        assert (out >= 0.95) if rim == 3 else (out <= 0.05), (rim, out)
        assert g["R1"]["status"] == want, (rim, g["R1"])
        assert g["TM1"]["status"] == "N/A"                   # one frame: no timeline


def test_TM1_bands_from_the_energy_curve():
    plate = _plate()
    fast = [5, 20, 35, 40, 36, 32, 28, 24, 18, 12, 6, 0, 0, 0, 0, 0, 0]
    rows, S, g = _run([_frame(plate, r) for r in fast], plate)
    got = tuple(round(x, 1) for x in (S["peakMs"], S["t50Ms"], S["t10Ms"]))
    assert got == (99.9, 199.8, 299.7), got               # frames 3, 6 and 9 at 33.3 ms
    assert g["TM1"]["status"] == "PASS"
    slow = [2 * i for i in range(19)] + [30, 20, 10, 0]      # peaks at 600 ms
    rows, S, g = _run([_frame(plate, r) for r in slow], plate)
    assert g["TM1"]["status"] == "FAIL"
    rows, S, g = _run([_frame(plate, r) for r in fast[:5]], plate)   # capture ends before the decay: t50 None
    assert g["TM1"]["status"] == "FAIL"


def test_CO3_white_budget_and_capture_scaling():
    plate = _plate()
    ts = [i * 33.3 for i in range(16)]
    brief = [_frame(plate, 60, rgb=(255, 255, 255)) if i < 3 else _frame(plate, 40) for i in range(16)]
    assert _run(brief, plate, ts)[2]["CO3"]["status"] == "PASS"
    held = [_frame(plate, 60, rgb=(255, 255, 255)) for _ in range(16)]
    assert _run(held, plate, ts)[2]["CO3"]["status"] == "FAIL"
    small = [_frame(plate, 12, rgb=(255, 255, 255)) for _ in range(16)]      # ~0.4 % of the frame, held
    assert _run(small, plate, ts, capture="close")[2]["CO3"]["status"] == "PASS"
    assert _run(small, plate, ts, capture="gameplay")[2]["CO3"]["status"] == "FAIL"


def test_K4_coverage_and_extent_by_tier():
    plate = _plate()
    ts = [0, 100, 200, 600]
    small = [_frame(plate, r) for r in (20, 40, 30, 0)]      # 80 px across at 10 px/stud = 8 studs = 1.6 x char
    g = _run(small, plate, ts, px_per_stud=10.0, tier="Epic")[2]
    assert g["K4.coverage"]["status"] == "PASS" and g["K4.extent"]["status"] == "PASS"
    big = [_frame(plate, r) for r in (40, 75, 60, 0)]        # 150 px = 15 studs = 3 x char > Epic's 2
    g = _run(big, plate, ts, px_per_stud=10.0, tier="Epic")[2]
    assert g["K4.extent"]["status"] == "FAIL"
    assert g["K4.coverage"]["status"] == "FAIL"               # 14.7 % > 8 %
    assert _run(big, plate, ts, px_per_stud=10.0, tier="Legendary")[2]["K4.extent"]["status"] == "PASS"
    assert _run(big, plate, ts)[2]["K4.coverage"]["status"] == "N/A"


def test_prize_mask_L4_X4():
    plate = _plate()
    prize = np.zeros((H, W), bool)
    prize[130:170, 180:220] = True
    ts = [0, 100, 300, 400]
    covers = [_frame(plate, r) for r in (20, 40, 40, 40)]
    assert _run(covers, plate, ts, prize=prize)[2]["L4/X4"]["status"] == "FAIL"
    beside = [_frame(plate, 30, cx=80) for _ in ts]
    assert _run(beside, plate, ts, prize=prize)[2]["L4/X4"]["status"] == "PASS"
    assert _run(beside, plate, ts)[2]["L4/X4"]["status"] == "N/A"


def test_R2_on_the_dim_plate():
    plate = _plate(DIM)
    assert _run([_frame(plate, 40)], plate, plate_kind="dim")[2]["R2"]["status"] == "PASS"
    assert _run([_frame(plate, 40, rgb=(95, 70, 130))], plate, plate_kind="dim")[2]["R2"]["status"] == "FAIL"


def test_loop_TM5_and_loop_CO3():
    plate = _plate()
    ts = [i * 100 for i in range(20)]
    steady = [_frame(plate, 40) for _ in ts]
    g = _run(steady, plate, ts, loop=True)[2]
    assert g["TM5"]["status"] == "PASS" and g["TM1"]["status"] == "N/A" and g["CO3"]["status"] == "PASS"
    surging = [_frame(plate, 40 if i % 4 else 70) for i in range(20)]
    assert _run(surging, plate, ts, loop=True)[2]["TM5"]["status"] == "FAIL"
    assert _run(steady, plate, ts)[2]["TM5"]["status"] == "N/A"


def test_TM6_hold_swells():
    plate = _plate()
    ts = list(range(0, 4001, 100))

    def core(t, t1, t2):
        return int(max(0, 25 - abs(t - t1) / 12, 16 - abs(t - t2) / 12))

    good = [_frame(plate, 60, core_r=core(t, 700, 1700)) for t in ts]
    rows, S = fxm.measure(good, plate, times=ts, loop=True)
    g = _gates(fxm.gate_rows(rows, S, hold=True))
    assert g["TM6"]["status"] == "PASS", g["TM6"]
    late = [_frame(plate, 60, core_r=core(t, 1200, 2200)) for t in ts]
    rows, S = fxm.measure(late, plate, times=ts, loop=True)
    assert _gates(fxm.gate_rows(rows, S, hold=True))["TM6"]["status"] == "FAIL"


def test_masks_remove_the_hud():
    plate = _plate()
    f = _frame(plate, 30, cx=60, cy=60)                        # "HUD" top-left
    keep = fxm.keep_mask((H, W), ["0:100,0:120"])
    rows, S = fxm.measure([f], plate, keep=keep)
    assert rows[0]["coverage"] == 0.0
    d = _tmp()
    try:
        m = np.zeros((H, W), np.uint8)
        m[:100, :120] = 255
        Image.fromarray(m).save(d / "hud.png")
        keep2 = fxm.keep_mask((H, W), [], [str(d / "hud.png")])
        assert (keep2 == keep).all()
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_plate_names_resolve_in_the_plates_folder():
    d = _tmp()
    try:
        Image.fromarray(_plate()).save(d / "plate_sky.png")
        p = fxm.resolve_plate("sky", d)
        assert Path(p).name == "plate_sky.png" and fxm.infer_plate_kind(p) == "sky"
        assert fxm.infer_plate_kind(d / "plate_dim.png") == "dim"
        Image.fromarray(_plate((228, 219, 255))).save(d / "plate_tease.png")     # the altar's light tease stage
        Image.fromarray(_plate(DIM)).save(d / "plate_panel.png")
        assert fxm.infer_plate_kind(d / "plate_tease.png") == "sky" and fxm.infer_plate_kind(d / "plate_panel.png") == "dim"
        try:
            fxm.resolve_plate("shop", d)
        except FileNotFoundError as e:
            assert "plate_shop.png" in str(e)
        else:
            raise AssertionError("a missing plate name resolved")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_fxmeasure_cli_report():
    d = _tmp()
    try:
        plate = _plate()
        Image.fromarray(plate).save(d / "plate_sky.png")
        fr = d / "frames"
        fr.mkdir()
        for i, r in enumerate([5, 20, 35, 40, 36, 32, 28, 24, 18, 12, 6, 0]):
            Image.fromarray(_frame(plate, r, rim=3)).save(fr / ("fx_sky_t%d.png" % round(i * 33.3)))
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
        cmd = [sys.executable, str(PROTEX / "fxmeasure.py"), "--plate", "sky", "--plates-dir", str(d), "--frames", str(fr),
               "--ms-from-name", "--r1-mode", "B", "--tier", "Rare", "--px-per-stud", "22.4", "--json", str(d / "out.json")]
        r = subprocess.run(cmd, capture_output=True, text=True, env=env)
        assert "GATE | VALUE MEASURED | LIMIT | PASS/FAIL" in r.stdout, r.stdout + r.stderr
        assert "PLATE plate_sky.png (kind sky)" in r.stdout and "MASKS none" in r.stdout
        out = json.loads((d / "out.json").read_text(encoding="utf-8"))
        g = {x["gate"]: x for x in out["summary"]["gates"]}
        assert [x["gate"] for x in out["summary"]["gates"]] == ["TM1", "CO3", "K4.coverage", "K4.extent", "L4/X4", "R1", "TM5", "TM6"]
        assert g["TM1"]["status"] == "PASS" and g["R1"]["status"] == "PASS", g
        assert r.returncode == (1 if any(x["status"] == "FAIL" for x in g.values()) else 0)
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _run_all():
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
    sys.exit(1 if _run_all() else 0)
