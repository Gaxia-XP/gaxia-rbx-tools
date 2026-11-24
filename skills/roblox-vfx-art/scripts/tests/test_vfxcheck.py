"""Tests for vfxcheck.py: each synthesized bad texture fails the gate it breaks (and a good one
passes), and the recipe lint catches cluttered or unsafe recipes.

Run: python scripts/tests/test_vfxcheck.py   (or: python -m pytest scripts/tests)
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from PIL.PngImagePlugin import PngInfo

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import vfxcheck  # noqa: E402
import vfxtex  # noqa: E402


def _tmp():
    return Path(tempfile.mkdtemp(prefix="vfxcheck_test_"))


def _png(path, rgba, **meta):
    info = PngInfo()
    for k, v in meta.items():
        info.add_text(f"vfx:{k}", str(v))
    Image.fromarray(rgba.astype(np.uint8), "RGBA").save(path, pnginfo=info)
    return path


def _soft_disc(n, radius=0.7, soft=0.5, value=255):
    y, x = np.mgrid[0:n, 0:n]
    r = np.hypot(x - (n - 1) / 2, y - (n - 1) / 2) / (n / 2)
    a = np.clip((radius - r) / (radius * soft), 0, 1)
    rgba = np.zeros((n, n, 4), np.float64)
    rgba[..., :3] = value
    rgba[..., 3] = a * 255
    return np.round(rgba)


def _fails(path, gate, **ov):
    res = vfxcheck.check_file(path, ov or None)
    return gate in res["fail"], res["fail"]


def test_good_texture_passes():
    d = _tmp()
    try:
        p = d / "good.png"
        vfxtex.save(vfxtex.glow(size=64), p)
        res = vfxcheck.check_file(p)
        assert not res["fail"], res["fail"]
        p2 = _png(d / "disc.png", _soft_disc(64))
        assert not vfxcheck.check_file(p2)["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T1_non_power_of_two():
    d = _tmp()
    try:
        ok, f = _fails(_png(d / "np2.png", _soft_disc(100)), "T1")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T2_alpha_in_border_ring():
    d = _tmp()
    try:
        ok, f = _fails(_png(d / "edge.png", _soft_disc(64, radius=1.05, soft=0.3)), "T2")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T3_too_small_on_canvas():
    d = _tmp()
    try:
        ok, f = _fails(_png(d / "tiny.png", _soft_disc(64, radius=0.25)), "T3")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T4_hard_aliased_edge():
    d = _tmp()
    try:
        rgba = _soft_disc(64)
        rgba[..., 3] = np.where(rgba[..., 3] > 0, 255, 0)
        ok, f = _fails(_png(d / "hard.png", rgba), "T4")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T5_black_under_transparent_pixels():
    d = _tmp()
    try:
        rgba = _soft_disc(64)
        rgba[..., :3] = np.where(rgba[..., 3:4] == 0, 0, 255)   # an unbled export: black under alpha 0
        ok, f = _fails(_png(d / "black.png", rgba), "T5")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T5_premultiplied_export():
    d = _tmp()
    try:
        rgba = _soft_disc(64)
        rgba[..., :3] = np.round(rgba[..., :3] * rgba[..., 3:4] / 255.0)
        ok, f = _fails(_png(d / "pre.png", rgba), "T5")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T6_coloured_tint_texture():
    d = _tmp()
    try:
        rgba = _soft_disc(64)
        rgba[..., 1:3] = 40                                      # red, but declared a tint texture
        ok, f = _fails(_png(d / "red.png", rgba, tint="true"), "T6")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _sheet(cells):
    g = int(round(len(cells) ** 0.5))
    n = cells[0].shape[0]
    out = np.zeros((n * g, n * g, 4))
    for i, c in enumerate(cells):
        r, q = divmod(i, g)
        out[r * n:(r + 1) * n, q * n:(q + 1) * n] = c
    return out


def test_T7_off_centre_frame():
    d = _tmp()
    try:
        cells = [_soft_disc(64) for _ in range(4)]
        cells[2] = np.roll(_soft_disc(64, radius=0.45), 14, axis=1)
        p = _png(d / "off.png", _sheet(cells), kind="flipbook", layout="2x2", mode="Loop")
        ok, f = _fails(p, "T7")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T7_empty_frame():
    d = _tmp()
    try:
        cells = [_soft_disc(64) for _ in range(4)]
        cells[3] = np.zeros_like(cells[3])
        p = _png(d / "empty.png", _sheet(cells), kind="flipbook", layout="2x2", mode="Loop")
        ok, f = _fails(p, "T7")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T7_oneshot_that_ends_by_fading_not_by_shape():
    d = _tmp()
    try:
        cells = [_soft_disc(64, radius=0.5 + 0.1 * i) for i in range(4)]   # grows and never breaks up
        p = _png(d / "noend.png", _sheet(cells), kind="flipbook", layout="2x2", mode="OneShot")
        ok, f = _fails(p, "T7")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T8_strip_that_does_not_wrap():
    d = _tmp()
    try:
        n, w = 128, 32
        rgba = np.zeros((n, w, 4))
        rgba[..., :3] = 255
        ramp = np.linspace(40, 255, n)[:, None]                  # bright at one end, dim at the other
        x = np.abs(np.arange(w) - (w - 1) / 2) / (w / 2)
        rgba[..., 3] = np.round(ramp * np.clip((0.8 - x) / 0.4, 0, 1)[None, :])
        p = _png(d / "strip.png", rgba, kind="strip", axis="v")
        ok, f = _fails(p, "T8")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T9_file_too_big():
    d = _tmp()
    try:
        rng = np.random.default_rng(1)
        rgba = _soft_disc(1024, radius=0.85, soft=0.2)
        rgba[..., :3] = rng.integers(0, 256, (1024, 1024, 3))     # incompressible noise
        ok, f = _fails(_png(d / "big.png", rgba, tint="false"), "T9")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T12_glow_with_a_flat_core():
    d = _tmp()
    try:
        p = _png(d / "flat.png", _soft_disc(64, radius=0.8, soft=0.2), kind="glow")
        ok, f = _fails(p, "T12")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_numpy_bool_failures_are_counted():
    import gates as G
    res = [G.result("T3 span", np.float64(0.2) >= 0.45), G.result("T1 size", np.True_), G.result("T7", None)]
    assert G.failed(res) == ["T3"]


# ---- recipe lint ---------------------------------------------------------------------------
def _frames(d):
    """frames.json with one 1280x720 bright frame at 40 px/stud (phone_small = half size)."""
    Image.fromarray(np.full((720, 1280, 3), 200, np.uint8)).save(d / "f.png")
    frames = {"t": {"image": "f.png", "anchor": [640, 360], "units": "studs", "px_per_stud": 40,
                    "scene": "bright", "on_screen": [], "keepout": {"label": [0, 0, 100, 40]}}}
    (d / "frames.json").write_text(json.dumps(frames), encoding="utf-8")


def _write(d, layers, name="r", **top):
    rc = {"name": name, "class": "feedback", "job": "feedback", "scene": "bright", "units": "studs",
          "frame": "t", "duration": 0.5, "reduced_motion": "off", "layers": layers}
    rc.update(top)
    p = d / f"{name}.json"
    p.write_text(json.dumps(rc), encoding="utf-8")
    if not (d / "frames.json").exists():
        _frames(d)
    return p


def _recipe(d, layers, **top):
    return vfxcheck.check_recipe(_write(d, layers, **top), d)


def _manifest(d, files, **top):
    man = dict(top, textures=[f if isinstance(f, dict) else {"file": f} for f in files])
    (d / "manifest.json").write_text(json.dumps(man), encoding="utf-8")


def _tex(d, palette=None):
    """star.png (ink outline) and glow.png at 128 px (T13: <= 2x at the test sizes), both
    entries of the folder's manifest (R0: the pack is the style)."""
    vfxtex.save(vfxtex.star(size=128), d / "star.png")
    vfxtex.save(vfxtex.glow(size=128), d / "glow.png")
    _manifest(d, ["star.png", "glow.png"], **({"palette": palette} if palette else {}))


def _burst(name, rank, size=1.0, **kw):
    L = {"name": name, "rank": rank, "texture": "star.png", "EmitCount": 5, "Lifetime": [0.3, 0.4],
         "Size": [[0, size], [1, 0]], "Transparency": [[0, 0], [0.8, 0], [1, 1]], "Color": "#FFC93C",
         "LightEmission": 0, "LightInfluence": 0}
    L.update(kw)
    return L


def test_good_recipe_passes():
    d = _tmp()
    try:
        _tex(d)
        out = _recipe(d, [_burst("Stars", "hero", 3.0), _burst("Bits", "accent", 0.7, texture="glow.png")])
        assert not out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_two_heroes_and_too_many_layers():
    d = _tmp()
    try:
        _tex(d)
        out = _recipe(d, [_burst("A", "hero"), _burst("B", "hero"), _burst("C", "support", 0.5)])
        assert "R2" in out["fail"] and "R5" in out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_support_heavier_than_half_the_hero():
    d = _tmp()
    try:
        _tex(d)
        out = _recipe(d, [_burst("A", "hero", 1.0), _burst("B", "support", 0.9)])
        assert "R3" in out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_additive_in_bright_scene_and_dark_ink():
    d = _tmp()
    try:
        _tex(d)
        out = _recipe(d, [_burst("A", "hero", LightEmission=1)])
        assert "R15" in out["fail"] and "R0" in out["fail"], out["fail"]   # R0: dark outline + additive
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_late_peak_and_too_long():
    d = _tmp()
    try:
        _tex(d)
        out = _recipe(d, [_burst("A", "hero", Transparency=[[0, 1], [0.6, 0], [1, 1]], Lifetime=[0.9, 1.0])])
        assert "R8" in out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_hold_cannot_hide_a_burst():
    d = _tmp()
    try:
        _tex(d)
        out = _recipe(d, [_burst("A", "hero", hold=True, Lifetime=[2, 2])])
        assert "R8" in out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_photosafety():
    d = _tmp()
    try:
        _tex(d)
        layers = [
            _burst("A", "hero"),
            {"name": "Flash", "rank": "stage", "type": "flash", "Start": 0, "Lifetime": 0.8,
             "Transparency": [[0, 0.1], [1, 1]], "Color": "#FF0000"},
            {"name": "Rays", "rank": "backdrop", "role": "rays", "bars": 12, "type": "image",
             "texture": "glow.png", "behind_hero": True, "Start": 0, "Lifetime": 1.0, "Size": 2,
             "Transparency": 0.6, "Color": "#FFFFFF", "RotSpeed": 120},
        ]
        out = _recipe(d, layers, **{"class": "cinematic", "job": "reward", "scene": "ui", "units": "H",
                                    "duration": 1.0})
        r13 = [r for r in out["results"] if r["gate"].startswith("R13")][0]
        assert r13["ok"] is False
        for word in ("peak opacity", "lasts", "red flash", "ray flicker"):
            assert word in r13["note"], (word, r13["note"])
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_colour_budget_and_confetti_cap():
    d = _tmp()
    try:
        _tex(d)
        layers = [_burst("A", "hero", Color="#FF0000"), _burst("B", "accent", 0.2, Color="#00FF00",
                                                             role="confetti", EmitCount=40),
                  _burst("C", "accent", 0.2, Color="#0000FF")]
        out = _recipe(d, layers, **{"class": "reward", "job": "reward", "duration": 1.0})
        assert "R6" in out["fail"] and "R12" in out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_T10_detail_too_small_on_phone():
    d = _tmp()
    try:
        _tex(d)                                    # the star has an ink outline
        big = _recipe(d, [_burst("Stars", "hero", 3.0)])
        tiny = _recipe(d, [_burst("Stars", "hero", 1.0)])
        assert "T10" not in big["fail"], big["fail"]
        assert "T10" in tiny["fail"], tiny["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_T10_needs_the_frame():
    d = _tmp()
    try:
        _tex(d)
        p = _write(d, [_burst("Stars", "hero", 3.0)], frame="missing")
        out = vfxcheck.check_recipe(p, d)
        assert "T10" in out["not_run"] and "T10" not in out["fail"], out   # not run: never a pass
        t10 = _gate(out, "T10 detail")
        assert t10["value"] == "not run: no frame" and "never borrow another frame" in t10["note"], t10
        assert vfxcheck.main(["recipe", str(p)]) == 3                     # exit 3, not 0
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_group_members_differ_only_in_colour_count_rate_angles():
    d = _tmp()
    try:
        _tex(d)
        same = [_burst("GoldBits", "hero", 1.0, group="Bits"), _burst("BlueBits", "hero", 1.0, group="Bits",
                                                                       Color="#4DA8FF", EmitCount=3)]
        assert "R5" not in _recipe(d, same)["fail"]
        ring = [_burst("GoldBits", "hero", 1.0, group="Bits", SpawnAngles=[0, 120]),
                _burst("BlueBits", "hero", 1.0, group="Bits", Color="#4DA8FF", SpawnAngles=[60, 180])]
        assert "R5" not in _recipe(d, ring)["fail"]          # each colour on its own attachments
        other = [_burst("GoldBits", "hero", 1.0, group="Bits"), _burst("BigBits", "hero", 2.0, group="Bits")]
        out = _recipe(d, other)
        assert "R5" in out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_fast_dim_counts_as_a_flash():
    d = _tmp()
    try:
        _tex(d)
        dim = {"name": "Dim", "rank": "stage", "type": "dim", "behind_hero": True, "hold": True, "Start": 0,
               "Lifetime": 0.5, "Transparency": [[0, 1], [0.1, 0.4], [1, 0.4]], "Color": "#16123A"}
        out = _recipe(d, [_burst("Stars", "hero", 3.0), dim])       # feedback: 0 flashes allowed
        r13 = [r for r in out["results"] if r["gate"].startswith("R13")][0]
        assert r13["ok"] is False, r13
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _moment(d, parts, name="m", **top):
    m = {"name": name, "class": "reward", "frame": "t", "parts": parts}
    m.update(top)
    p = d / f"{name}.json"
    p.write_text(json.dumps(m), encoding="utf-8")
    return vfxcheck.check_moment(p)


def test_moment_one_hero_after_demotion():
    d = _tmp()
    try:
        _tex(d)
        _write(d, [_burst("Stars", "hero", 4.2)], name="a", **{"class": "reward", "job": "reward"})
        _write(d, [_burst("Pop", "hero", 2.8)], name="b", **{"class": "reward", "job": "reward"})
        two = _moment(d, [{"recipe": "a.json"}, {"recipe": "b.json", "at": 0.1}])
        assert "R2" in two["fail"], two["fail"]
        one = _moment(d, [{"recipe": "a.json"}, {"recipe": "b.json", "at": 0.1, "demote": {"Pop": "support"}}])
        assert not one["fail"], one["fail"]
        up = _moment(d, [{"recipe": "a.json", "demote": {"Stars": "hero"}}, {"recipe": "b.json"}])
        assert "R0" in up["fail"], up["fail"]                # hero -> hero is not a demotion
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_moment_counts_effects_already_on_screen():
    d = _tmp()
    try:
        _tex(d)
        _write(d, [_burst("Stars", "hero", 3.0)], name="a", **{"class": "reward", "job": "reward"})
        kept = [{"name": n, "status": "kept", "rank": "ambient"} for n in ("Shell", "Dust", "Aura")]
        out = _moment(d, [{"recipe": "a.json"}], existing=kept)
        assert "R5" in out["fail"], out["fail"]              # 1 new + 3 kept > the reward cap of 3
        assert "R24" in out["fail"], out["fail"]             # 3 ambient loops on one screen > 2
        gone = [dict(e, status="removed") for e in kept]
        out = _moment(d, [{"recipe": "a.json"}], existing=gone)
        assert "R5" not in out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_moment_class_is_the_highest_part_class():
    d = _tmp()
    try:
        _tex(d)
        _write(d, [_burst("Stars", "hero", 3.0)], name="a", **{"class": "reward", "job": "reward"})
        out = _moment(d, [{"recipe": "a.json"}], **{"class": "cinematic"})
        assert "R0" in out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_ladder_elements_and_radius():
    d = _tmp()
    try:
        _tex(d)
        cls = {"class": "reward", "job": "reward"}
        still = {"Speed": [0, 0]}                            # reach = half the size: the ratio is the size ratio
        t1 = _write(d, [_burst("Stars", "hero", 2.0, **still)], name="t1", **cls)
        t2 = _write(d, [_burst("Stars", "hero", 3.0, **still)], name="t2", **cls)
        t3 = _write(d, [_burst("Stars", "hero", 4.0, **still),
                        _burst("Ring", "support", 2.0, role="ring", texture="glow.png", **still),
                        _burst("Dust", "accent", 0.9, role="glint", **still)], name="t3", **cls)
        t3a = _write(d, [_burst("Stars", "hero", 4.0, **still),
                         _burst("Ring", "support", 2.0, role="ring", texture="glow.png", **still)], name="t3a", **cls)
        ok = vfxcheck.check_ladder([t1, t2, t3a], common="none")
        assert not ok["fail"], ok["results"]
        short = vfxcheck.check_ladder([t1, t2], common="none")
        assert "R4" in short["fail"] and any(">= 3" in r["note"] for r in short["results"]), short["results"]
        no_common = vfxcheck.check_ladder([t1, t2, t3a])
        assert any("is not Common" in r["note"] for r in no_common["results"]), no_common["results"]
        flat = vfxcheck.check_ladder([t1, t1], common="none")
        assert "R4" in flat["fail"]                          # tier 2 must reach 1.5x
        jump = vfxcheck.check_ladder([t2, t3], common="none")
        assert any("adds 2 elements" in r["note"] for r in jump["results"]), jump["results"]
        renamed = _write(d, [_burst("Sparkles", "hero", 3.0, **still)], name="t2b", **cls)
        same = vfxcheck.check_ladder([t1, renamed], common="none")
        assert "{star} -> {star}" in same["results"][0]["value"]   # identity is the texture, not the name
        first = vfxcheck.check_ladder([t3], common="none")
        assert any("adds 3 elements" in r["note"] for r in first["results"])   # the first tier counts too
        ui = _write(d, [_burst("Bits", "hero", 2.0, **still)], name="ui", scene="ui", **cls)
        m = d / "both.json"                                   # a world tier and a UI tier summed in one moment
        m.write_text(json.dumps({"name": "both", "class": "reward", "frame": "t",
                                 "parts": [{"recipe": "t2.json"}, {"recipe": "ui.json"}]}), encoding="utf-8")
        mixed = vfxcheck.check_ladder([t1, m], common="none")
        assert any("mix world and UI" in r["note"] for r in mixed["results"]), mixed["results"]
        assert "R4" in mixed["fail"]
        assert ui.exists()
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _gate(out, name):
    return [r for r in out["results"] if r["gate"] == name][0]


def test_recipe_texture_must_be_a_manifest_entry():
    d = _tmp()
    try:
        _tex(d)
        _manifest(d, ["glow.png"])                       # star.png is not part of the pack
        r0 = _gate(_recipe(d, [_burst("Stars", "hero", 3.0)]), "R0 textures")
        assert r0["ok"] is False and "not an entry" in r0["note"], r0
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_ink_must_peak_fully_opaque():
    d = _tmp()
    try:
        _tex(d)
        faded = _recipe(d, [_burst("Stars", "hero", 3.0, Transparency=[[0, 0.3], [1, 1]])])
        assert "must stay fully opaque until 80%" in _gate(faded, "R0 textures")["note"]
        early = _recipe(d, [_burst("Stars", "hero", 3.0, Transparency=[[0, 0], [0.5, 0], [1, 1]])])
        assert _gate(early, "R0 textures")["ok"] is False    # peaks opaque but fades from half its life
        late = _recipe(d, [_burst("Stars", "hero", 3.0, Transparency=[[0, 0], [0.8, 0], [1, 1]])])
        assert _gate(late, "R0 textures")["ok"] is True
        glow = _recipe(d, [_burst("Glow", "hero", 3.0, texture="glow.png", Transparency=[[0, 0.3], [1, 1]])])
        assert _gate(glow, "R0 textures")["ok"] is True       # no ink: partial opacity is fine
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_dark_hue_shade_is_not_ink():
    a = np.full((8, 8), 255, np.uint8)
    for hexcol, ink in (("#0B0820", True), ("#404040", True), ("#A81E5A", False), ("#3D3290", False)):
        rgb = np.zeros((8, 8, 3), np.uint8)
        rgb[...] = [int(hexcol[i:i + 2], 16) for i in (1, 3, 5)]
        assert vfxcheck.has_dark_ink(rgb, a) is ink, hexcol


def test_recipe_status_not_reviewed_is_blocked():
    d = _tmp()
    try:
        _tex(d)
        p = _write(d, [_burst("Stars", "hero", 3.0)], status="not reviewed", status_note="waits for Studio")
        out = vfxcheck.check_recipe(p, d)
        assert out["blocked"] is True and not out["fail"], out["fail"]
        assert vfxcheck.main(["recipe", str(p)]) == 3          # blocked is not a pass
        bad = _write(d, [_burst("Stars", "hero", 3.0)], name="b", status="draft")
        assert "R0" in vfxcheck.check_recipe(bad, d)["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_palette_R6():
    d = _tmp()
    try:
        _tex(d, palette=["#FFC93C", "#FFFFFF"])
        near = _recipe(d, [_burst("Stars", "hero", 3.0, Color="#FFC940")])
        assert _gate(near, "R6 palette")["ok"] is True
        off = _recipe(d, [_burst("Stars", "hero", 3.0, Color="#00FF00")])
        assert _gate(off, "R6 palette")["ok"] is False
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_spectator_hero_is_dimmer_R22():
    d = _tmp()
    try:
        _tex(d)
        top = {"class": "reward", "job": "reward", "audience": "spectator", "duration": 1.0}
        full = _recipe(d, [_burst("Glow", "hero", 3.0, texture="glow.png")], **top)
        assert _gate(full, "R22 spectator")["ok"] is False
        dim = _recipe(d, [_burst("Glow", "hero", 3.0, texture="glow.png", Transparency=[[0, 0.2], [1, 1]])],
                      **top)
        assert _gate(dim, "R22 spectator")["ok"] is True
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_T13_magnification():
    d = _tmp()
    try:
        _tex(d)
        vfxtex.save(vfxtex.star(size=64), d / "small.png")
        _manifest(d, ["star.png", "glow.png", "small.png"])
        out = _recipe(d, [_burst("Stars", "hero", 3.0, texture="small.png")])   # 120 px of a 1280 frame
        assert "T13" in out["fail"], out["fail"]
        assert "T13" not in _recipe(d, [_burst("Stars", "hero", 3.0)])["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _ellipse(n, rx, ry):
    y, x = np.mgrid[0:n, 0:n]
    r = np.hypot((x - (n - 1) / 2) / (rx * n / 2), (y - (n - 1) / 2) / (ry * n / 2))
    rgba = np.zeros((n, n, 4))
    rgba[..., :3] = 255
    rgba[..., 3] = np.clip((1 - r) / 0.15, 0, 1) * 255
    return np.round(rgba)


def test_recipe_T7_nesting_for_blended_flipbooks():
    d = _tmp()
    try:
        _tex(d)
        cells = [_ellipse(64, 0.8, 0.8), _ellipse(64, 0.8, 0.3), _ellipse(64, 0.3, 0.8), _ellipse(64, 0.2, 0.2)]
        _png(d / "cross.png", _sheet(cells), kind="flipbook", layout="2x2", mode="OneShot")
        _manifest(d, ["star.png", "glow.png", "cross.png"])
        fb = {"texture": "cross.png", "FlipbookLayout": "Grid2x2", "FlipbookMode": "OneShot", "EmitCount": 1,
              "Transparency": [[0, 0], [1, 0]], "Color": "#FFFFFF"}
        blended = _recipe(d, [_burst("Pop", "hero", 3.0, FlipbookBlendFrames=True, **fb)])
        assert _gate(blended, "T7 nesting")["ok"] is False    # a horizontal and a vertical bar crossfade
        stepped = _recipe(d, [_burst("Pop", "hero", 3.0, FlipbookBlendFrames=False, **fb)])
        assert _gate(stepped, "T7 nesting")["ok"] is not False
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T14_frame_0_must_read_alone():
    d = _tmp()
    try:
        cells = [_soft_disc(64, radius=0.12), _soft_disc(64, radius=0.7), _soft_disc(64, radius=0.5),
                 _soft_disc(64, radius=0.2)]
        p = _png(d / "late.png", _sheet(cells), kind="flipbook", layout="2x2", mode="OneShot")
        ok, f = _fails(p, "T14")
        assert ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_PX_group_runs_on_protex_textures_and_replaces_the_timeline_checks():
    d = _tmp()
    try:
        cells = [_soft_disc(64, radius=0.12), _soft_disc(64, radius=0.7), _soft_disc(64, radius=0.5),
                 _soft_disc(64, radius=0.2)]
        plain = _png(d / "plain.png", _sheet(cells), kind="flipbook", layout="2x2", mode="OneShot")
        res = vfxcheck.check_file(plain)
        assert res["fail"] == ["T14"] and not any(r["gate"].startswith("PX.") for r in res["results"])
        px = _png(d / "px.png", _sheet(cells), kind="flipbook", layout="2x2", mode="OneShot", tool="protex",
                  lint="crisp", measure=json.dumps({"grid": 2, "life": [0.08, 0.12]}))
        res = vfxcheck.check_file(px)
        rows = {r["gate"].split()[0]: r for r in res["results"]}
        assert rows["T14"]["ok"] is None and "PX.T5.frame0" in rows["T14"]["note"]      # retired for protex
        assert rows["T7"]["ok"] is True and "replaced by PX.T5" in rows["T7"]["note"]
        assert rows["PX.T5.frame0"]["ok"] is True and rows["PX.T6.fps"]["ok"] is True   # life from vfx:measure
        assert res["info"]["px"]["life"] == [0.08, 0.12]
        # soft discs are not crisp: PLAYBOOK T1 fails them ...
        assert {"PX.T1.edgeRise", "PX.T1.solidCore"} <= set(res["fail"]) and "T14" not in res["fail"]
        # ... unless the manifest says what they are (a `measure` object overrides the PNG's settings)
        man = {"px.png": {"file": "px.png", "measure": {"kind": "soft"}}}
        res = vfxcheck.check_file(px, manifest=man)
        assert not res["fail"] and res["info"]["px"]["kind"] == "soft", res["fail"]
        assert vfxcheck.check_file(plain, manifest={"plain.png": {"file": "plain.png", "gen": "protex:soft.x"}})["info"]["px"]
        try:
            vfxcheck.check_file(px, manifest={"px.png": {"file": "px.png", "measure": {"knd": "soft"}}})
        except ValueError as e:
            assert "knd" in str(e)
        else:
            raise AssertionError("an unknown measure key must be refused")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_PX_rim_px_reads_the_manifest_size_and_twin():
    """Lead decision 2026-09-29: PX.rimPx judges the dark edge at the declared Size (a manifest measure `size` here):
    a 4 px ink rim on a 256 px sprite is 0.35 px at Size 0.5 (FAIL), passes with a 1.3x twin, and is n/a with no Size."""
    d = _tmp()
    try:
        n, r = 256, 90
        y, x = np.mgrid[0:n, 0:n]
        dist = np.hypot(x - (n - 1) / 2, y - (n - 1) / 2)
        rgba = np.zeros((n, n, 4))
        rgba[..., :3] = (255, 122, 182)
        rgba[dist >= r - 4, :3] = (11, 8, 32)
        rgba[..., 3] = np.clip(r - dist + 0.5, 0, 1) * 255
        p = _png(d / "rim.png", np.round(rgba), kind="sprite", layout="None", tool="protex", lint="crisp", tint="false")

        def row(measure):
            man = {"rim.png": {"file": "rim.png", "measure": measure}} if measure is not None else None
            res = vfxcheck.check_file(p, manifest=man)
            return next(x for x in res["results"] if x["gate"].startswith("PX.rimPx")), res["fail"]

        rim, fail = row({"size": 0.5})
        assert rim["ok"] is False and "PX.rimPx" in fail and rim["value"].startswith("0.3"), rim
        rim, fail = row({"size": 0.5, "twin": 1.3})
        assert rim["ok"] is True and "PX.rimPx" not in fail, rim
        rim, _ = row(None)
        assert rim["ok"] is None and "no declared Size" in rim["note"], rim
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_PX_keeps_the_T3_floor_and_the_T7_layout_checks():
    d = _tmp()
    try:
        cells = [_soft_disc(64, radius=0.2) for _ in range(4)]              # span 0.2: too small on the canvas
        p = _png(d / "tiny.png", _sheet(cells), kind="flipbook", layout="2x2", mode="Loop", tool="protex", lint="soft")
        assert "T3" in vfxcheck.check_file(p)["fail"]
        wide = np.zeros((64, 128, 4))
        wide[..., :3] = 255
        wide[16:48, 40:88, 3] = 255
        p = _png(d / "wide.png", wide, kind="flipbook", layout="2x2", mode="Loop", tool="protex", lint="soft")
        res = vfxcheck.check_file(p)
        assert "T7" in res["fail"] and "square" in [r for r in res["results"] if r["gate"].startswith("T7")][0]["note"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T15_rays_keep_an_empty_centre():
    d = _tmp()
    try:
        p = d / "rays.png"
        vfxtex.save(vfxtex.rays(size=128), p)
        man = {"rays.png": {"file": "rays.png", "family": "rays"}}
        assert "T15" not in vfxcheck.check_file(p, manifest=man)["fail"]
        rgba = np.asarray(Image.open(p)).astype(np.float64)
        rgba[60:68, 60:68, 3] = 255                      # paint over the hero's spot
        _png(p, rgba)
        assert "T15" in vfxcheck.check_file(p, manifest=man)["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_moment_lists_every_effect_on_screen():
    d = _tmp()
    try:
        _tex(d)
        _write(d, [_burst("Stars", "hero", 3.0)], name="a", **{"class": "reward", "job": "reward"})
        fr = json.loads((d / "frames.json").read_text(encoding="utf-8"))
        fr["t"]["on_screen"] = ["Shell"]
        (d / "frames.json").write_text(json.dumps(fr), encoding="utf-8")
        silent = _moment(d, [{"recipe": "a.json"}])
        assert "R0" in silent["fail"], silent["fail"]     # Shell runs there but is not accounted for
        listed = _moment(d, [{"recipe": "a.json"}], existing=[{"name": "Shell", "status": "removed"}])
        assert "R0" not in listed["fail"], listed["fail"]
        typo = _moment(d, [{"recipe": "a.json"}], existing=[{"name": "Shell", "status": "gone"}])
        assert "R0" in typo["fail"]                       # statuses: kept, removed, replaced
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_dim_opacity_over_the_hud_R10():
    d = _tmp()
    try:
        _tex(d)
        dim = {"name": "Dim", "rank": "stage", "type": "dim", "hold": True, "Lifetime": 2.0,
               "Transparency": [[0, 1], [0.3, 0.5], [1, 0.5]], "Color": "#16123A"}
        ok = _recipe(d, [_burst("Stars", "hero", 3.0), dim])
        assert _gate(ok, "R10 dim")["ok"] is True
        dark = _recipe(d, [_burst("Stars", "hero", 3.0), dict(dim, Transparency=[[0, 1], [0.3, 0.3], [1, 0.3]])])
        assert _gate(dark, "R10 dim")["ok"] is False           # 0.7 opacity: HUD text < 4.5:1 in sRGB blending
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_near_tags():
    import gates as G
    assert G.near("x", 0.95, 1.0)                           # within 10 % of the limit
    assert not G.near("x", 0.5, 1.0)
    assert G.near("x", 3.2, 3.0, "min") and not G.near("x", 4.0, 3.0, "min")
    res = [G.result("R5 elements", True, 3, 3, near=[G.near("elements", 3, 3)])]
    assert "NEAR" in G.format_results("t", res)


def test_cli_exit_codes():
    d = _tmp()
    try:
        assert vfxcheck.main(["textures", str(d)]) == 1      # nothing checked
        try:
            vfxcheck.main(["recipe", str(d / "missing.json")])
        except SystemExit as e:
            assert e.code == 2
        else:
            raise AssertionError("a missing recipe file must be an argparse error")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T5_colour_bled_only_a_few_px():
    d = _tmp()
    try:
        from scipy import ndimage
        rgba = _soft_disc(64, radius=0.6, soft=0.3)
        vis = rgba[..., 3] > 0
        near = ndimage.binary_dilation(vis, iterations=1)       # bled one pixel out, black beyond
        rgba[..., :3] = np.where(near[..., None], 255, 0)
        ok, f = _fails(_png(d / "short.png", rgba), "T5")
        assert ok, f                                            # the mips a phone shows pull the black in
        rgba[..., :3] = 255                                     # a full bleed passes
        ok, f = _fails(_png(d / "full.png", rgba), "T5")
        assert not ok, f
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T16_ring_arcs_end_in_real_gaps():
    d = _tmp()
    try:
        p = d / "ring.png"
        vfxtex.save(vfxtex.fb_ring(size=256, grid=2), p)
        man = {"ring.png": {"file": "ring.png", "family": "ring"}}
        assert "T16" not in vfxcheck.check_file(p, manifest=man)["fail"]
        rgba = np.asarray(Image.open(p)).astype(np.float64)
        cell = rgba[128:, 128:]                                  # the last (break-up) frame
        y, x = np.mgrid[0:128, 0:128]
        r = np.hypot(x - 63.5, y - 63.5)
        line = np.abs(r - 50) < 0.8                              # a faint hairline joining the arcs
        cell[..., 3] = np.where(line & (cell[..., 3] < 40), 40, cell[..., 3])
        _png(p, rgba, kind="flipbook", layout="2x2", mode="OneShot")
        assert "T16" in vfxcheck.check_file(p, manifest=man)["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T17_rays_fade_and_taper():
    d = _tmp()
    try:
        man = {"rays.png": {"file": "rays.png", "family": "rays"}}
        p = d / "rays.png"
        vfxtex.save(vfxtex.rays(size=256), p)
        assert "T17" not in vfxcheck.check_file(p, manifest=man)["fail"]
        vfxtex.save(vfxtex.rays(size=256, fade_from=0.99), p)     # opaque to the tip: a petal
        assert "T17" in vfxcheck.check_file(p, manifest=man)["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_T0_manifest_matches_its_spec_and_bytes():
    d = _tmp()
    try:
        spec = {"preset": "t", "textures": [{"file": "g.png", "gen": "glow", "args": {"size": 64}}]}
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        vfxtex.build_pack(d / "pack.json")
        assert vfxcheck.main(["textures", str(d)]) == 0
        spec["textures"][0]["args"]["size"] = 128                 # the spec changed, the pack was not rebuilt
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        t0 = vfxcheck.manifest_current(d)
        assert t0["ok"] is False and "g.png: args" in t0["note"], t0
        vfxtex.build_pack(d / "pack.json")
        assert vfxcheck.manifest_current(d)["ok"] is True
        rgba = np.asarray(Image.open(d / "g.png")).copy()        # a PNG edited after the build
        rgba[0, 0] = (255, 255, 255, 0)
        rgba[1, 1] = (254, 254, 254, 0)
        Image.fromarray(rgba).save(d / "g.png")
        assert "T0" in vfxcheck.check_file(d / "g.png", manifest=vfxcheck.load_manifest(d / "manifest.json"))["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_R6_counts_baked_colours():
    d = _tmp()
    try:
        _tex(d)
        vfxtex.save(vfxtex.star(size=128), d / "rainbow.png", ramp="0:#FF3030,0.5:#30C040,1:#3060FF")
        _manifest(d, ["star.png", "glow.png", {"file": "rainbow.png", "hues": ["#FF3030", "#30C040", "#3060FF"]}])
        one = _recipe(d, [_burst("Stars", "hero", 3.0, texture="rainbow.png", Color="#FFFFFF")])
        assert _gate(one, "R6 colour")["ok"] is True             # one rainbow element is allowed
        two = _recipe(d, [_burst("Stars", "hero", 3.0, texture="rainbow.png", Color="#FFFFFF"),
                          _burst("Bits", "accent", 0.7, texture="rainbow.png", Color="#FFFFFF")])
        assert _gate(two, "R6 colour")["ok"] is False, _gate(two, "R6 colour")   # Color is white: baked hues
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_R12_counts_streamed_confetti():
    d = _tmp()
    try:
        _tex(d)
        top = {"class": "reward", "job": "reward", "duration": 1.0}
        burst = _burst("Bits", "hero", 1.0, role="confetti", EmitCount=20, texture="glow.png")
        assert _gate(_recipe(d, [burst], **top), "R12 budget")["ok"] is True
        stream = dict(burst, Rate=20, EmitDuration=1.0)          # 20 + 20 x 1 s = 40 > 30
        r12 = _gate(_recipe(d, [stream], **top), "R12 budget")
        assert r12["ok"] is False and "confetti 40" in r12["note"], r12
        endless = dict(burst, Rate=5)                             # a stream that never stops
        assert _gate(_recipe(d, [endless], **top), "R12 budget")["ok"] is False
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_R0_keys_follow_the_wiring_table():
    d = _tmp()
    try:
        _tex(d)
        top = {"scene": "ui", "units": "H"}
        ui = _burst("Bits", "hero", 1.0, texture="glow.png")
        ui.pop("LightInfluence")
        ui.pop("LightEmission")
        assert _gate(_recipe(d, [ui], **top), "R0 keys")["ok"] is True
        glowy = dict(ui, LightEmission=1)                         # additive on a UI sprite dodges R7/R15
        r0 = _gate(_recipe(d, [glowy], **top), "R0 keys")
        assert r0["ok"] is False and "no additive blend" in r0["note"], r0
        tilt = _burst("Ring", "hero", 3.0, texture="glow.png", PlaneRatio=0.5)
        r0 = _gate(_recipe(d, [tilt]), "R0 keys")
        assert r0["ok"] is False and "lies flat" in r0["note"], r0
        img = {"name": "Halo", "rank": "hero", "type": "image", "texture": "glow.png", "Size": 2.0}
        r0 = _gate(_recipe(d, [img]), "R0 keys")
        assert r0["ok"] is False and "scene ui" in r0["note"], r0  # an image is a UI ImageLabel
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_min_class_keeps_a_tier_look():
    d = _tmp()
    try:
        _tex(d)
        _manifest(d, ["star.png", {"file": "glow.png", "min_class": "cinematic"}])
        out = _recipe(d, [_burst("Stars", "hero", 3.0), _burst("Halo", "accent", 0.7, texture="glow.png")],
                      **{"class": "reward", "job": "reward", "duration": 1.0})
        r0 = _gate(out, "R0 textures")
        assert r0["ok"] is False and "cinematic texture" in r0["note"], r0
        out = _recipe(d, [_burst("Stars", "hero", 3.0), _burst("Halo", "accent", 0.7, texture="glow.png")],
                      **{"class": "cinematic", "job": "reward", "duration": 1.0})
        assert _gate(out, "R0 textures")["ok"] is True
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_R23_angles_are_thrown_not_placed():
    d = _tmp()
    try:
        _tex(d)
        mirror = _recipe(d, [_burst("Stars", "hero", 3.0, SpawnAngles=[30, 150, 210, 330])])
        assert _gate(mirror, "R23 angles")["ok"] is False
        thrown = _recipe(d, [_burst("Stars", "hero", 3.0, SpawnAngles=[30, 160, 265])])
        assert _gate(thrown, "R23 angles")["ok"] is True
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_recipe_R20_dim_colour_and_R13_flash_wash():
    d = _tmp()
    try:
        _tex(d)
        top = {"class": "cinematic", "job": "reward", "scene": "ui", "units": "H", "duration": 1.0}
        dim = {"name": "Dim", "rank": "stage", "type": "dim", "hold": True, "Start": -1.0, "Lifetime": 2.0,
               "Transparency": [[0, 1], [0.5, 0.5], [1, 0.5]], "Color": "#16123A"}
        hero = _burst("Bits", "hero", 1.0, texture="glow.png")
        hero.pop("LightInfluence")
        hero.pop("LightEmission")
        assert _gate(_recipe(d, [hero, dim], **top), "R20 dim colour")["ok"] is True
        grey = dict(dim, Color="#6E6A73")
        assert _gate(_recipe(d, [hero, grey], **top), "R20 dim colour")["ok"] is False
        flash = {"name": "Flash", "rank": "stage", "type": "flash", "Start": 0, "Lifetime": 0.2,
                 "Transparency": [[0, 0.6], [1, 1]], "Color": "#FFFFFF"}
        r13 = _gate(_recipe(d, [hero, dim, flash], **top), "R13 photosafe")
        assert r13["ok"] is False and "full-screen wash over a dim" in r13["note"], r13
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_results_resolve_textures_from_the_recipe_not_the_cwd():
    import os
    d, e = _tmp(), _tmp()
    try:
        _tex(d)
        _png(e / "star.png", _soft_disc(100))                   # a broken star.png in the working directory
        p = _write(d, [_burst("Stars", "hero", 3.0)])
        here = os.getcwd()
        try:
            os.chdir(e)
            out = vfxcheck.check_recipe(p)
        finally:
            os.chdir(here)
        assert not out["fail"], out["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)
        shutil.rmtree(e, ignore_errors=True)


def test_cli_errors_are_one_line():
    import contextlib
    import io
    d = _tmp()
    try:
        (d / "bad.json").write_text("{not json", encoding="utf-8")
        (d / "list.json").write_text("[1, 2]", encoding="utf-8")
        for f in ("bad.json", "list.json"):
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                try:
                    vfxcheck.main(["recipe", str(d / f)])
                except SystemExit as ex:
                    assert ex.code == 2
                else:
                    raise AssertionError(f"{f}: must be an argparse error")
            lines = [ln for ln in err.getvalue().splitlines() if ln.strip() and not ln.startswith("usage")]
            assert len(lines) == 1 and "Traceback" not in err.getvalue(), err.getvalue()
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_moment_without_its_frame_is_not_run():
    d = _tmp()
    try:
        _tex(d)
        _write(d, [_burst("Stars", "hero", 3.0)], name="a", **{"class": "reward", "job": "reward"})
        out = _moment(d, [{"recipe": "a.json"}], frame="missing")
        assert out.get("not_run") and not out["fail"], out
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
    sys.exit(1 if _run() else 0)
