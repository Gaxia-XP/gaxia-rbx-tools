"""Tests for vfxtex.py: every generator yields a texture that passes vfxcheck, plus the save()
guarantees (straight alpha, border ring, colour bleed, greyscale tint textures, flipbook order).

Run: python scripts/tests/test_vfxtex.py   (or: python -m pytest scripts/tests)
"""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import vfxcheck  # noqa: E402
import vfxtex  # noqa: E402

# Small sizes keep the suite fast; each still has to pass every texture gate.
SMALL = {
    "glow": dict(size=64),
    "circle": dict(size=64),
    "sparkle": dict(size=128),
    "star": dict(size=128),
    "heart": dict(size=128),
    "ring": dict(size=256),
    "puff": dict(size=128),
    "noise": dict(size=64),
    "strip": dict(width=32, length=128),
    "streak": dict(size=128),
    "rays": dict(size=256),
    "shine": dict(size=128),
    "confetti": dict(size=128),
    "fb-ring": dict(size=512),
    "fb-puff": dict(size=512),
    "fb-twinkle": dict(size=256),
}


def _tmp():
    return Path(tempfile.mkdtemp(prefix="vfxtex_test_"))


def _save(tex, d, name, **kw):
    p = d / name
    vfxtex.save(tex, p, **kw)
    return p


def test_every_generator_passes_vfxcheck():
    d = _tmp()
    try:
        for name, args in SMALL.items():
            p = _save(vfxtex.GENERATORS[name](**args), d, f"{name}.png", gen={"gen": name})
            res = vfxcheck.check_file(p)
            assert not res["fail"], f"{name}: {res['fail']}"
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_rgba_straight_alpha_and_border_ring():
    d = _tmp()
    try:
        p = _save(vfxtex.sparkle(size=128), d, "s.png")
        im = Image.open(p)
        assert im.mode == "RGBA" and im.size == (128, 128)
        a = np.asarray(im)[..., 3]
        b = vfxtex.border_px(128)
        assert a[:b].max() == 0 and a[-b:].max() == 0 and a[:, :b].max() == 0 and a[:, -b:].max() == 0
        rgb = np.asarray(im)[..., :3].astype(int)
        # straight alpha: half-transparent edge pixels keep the full white value, not white * alpha
        edge = (a > 20) & (a < 200)
        assert edge.any() and rgb[edge].min() > 200
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_bleed_takes_nearest_visible_rgb():
    rgb = np.zeros((8, 8, 3), np.uint8)
    a = np.zeros((8, 8), np.uint8)
    rgb[2, 2] = (255, 0, 0)
    a[2, 2] = 255
    rgb[6, 6] = (0, 0, 255)
    a[6, 6] = 255
    out = vfxtex.bleed(rgb, a)
    assert tuple(out[0, 0]) == (255, 0, 0)        # nearest visible pixel is the red one
    assert tuple(out[7, 7]) == (0, 0, 255)        # ... and here the blue one
    assert tuple(out[2, 2]) == (255, 0, 0)        # visible pixels are untouched


def test_bleed_stays_inside_flipbook_cells():
    rgb = np.zeros((8, 8, 3), np.uint8)
    a = np.zeros((8, 8), np.uint8)
    rgb[1, 1] = (255, 0, 0)
    a[1, 1] = 255                                  # only cell (0, 0) has a visible pixel
    rgb[5, 5] = (0, 255, 0)
    a[5, 5] = 255                                  # cell (1, 1)
    out = vfxtex.bleed(rgb, a, cells=2)
    assert tuple(out[3, 3]) == (255, 0, 0)
    assert tuple(out[4, 4]) == (0, 255, 0)
    assert tuple(out[1, 6]) == (255, 255, 255)     # empty cell: neutral white, not a neighbour's colour


def test_no_black_under_transparent_pixels():
    d = _tmp()
    try:
        p = _save(vfxtex.star(size=128), d, "star.png")
        arr = np.asarray(Image.open(p)).astype(int)
        clear = arr[..., 3] == 0
        # the star's outline is dark grey, so the ring just outside it bleeds dark grey: never pure black
        assert arr[clear][:, :3].min() > 0
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_tint_textures_are_grey_and_ramp_makes_colour():
    d = _tmp()
    try:
        grey = _save(vfxtex.puff(size=128), d, "grey.png")
        col = _save(vfxtex.puff(size=128), d, "col.png", ramp="0:#4B3BB0,0.86:#E4DBFF,1:#FFFFFF")
        g = vfxcheck.check_file(grey)
        c = vfxcheck.check_file(col)
        assert g["meta"]["tint"] is True and not g["fail"]
        assert c["meta"]["tint"] is False
        rgb = np.asarray(Image.open(col))[..., :3].astype(int)
        assert (rgb.max(axis=2) - rgb.min(axis=2)).max() > 30
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_flipbook_layout_order():
    frames = []
    for i in range(4):
        a = np.zeros((16, 16), np.float32)
        a[4:12, 4:12] = (i + 1) / 4.0
        frames.append(vfxtex.Tex(np.ones((16, 16), np.float32), a, {}))
    t = vfxtex.layout(frames, 2, mode="Loop")
    assert t.meta["layout"] == "2x2" and t.meta["mode"] == "Loop"
    assert abs(t.alpha[8, 8] - 0.25) < 1e-6          # frame 0 top-left
    assert abs(t.alpha[8, 24] - 0.50) < 1e-6         # frame 1 top-right
    assert abs(t.alpha[24, 8] - 0.75) < 1e-6         # frame 2 bottom-left
    assert abs(t.alpha[24, 24] - 1.00) < 1e-6        # frame 3 bottom-right


def test_oneshot_flipbooks_end_small_and_centred():
    d = _tmp()
    try:
        for name in ("fb-ring", "fb-puff"):
            p = _save(vfxtex.GENERATORS[name](**SMALL[name]), d, f"{name}.png")
            res = vfxcheck.check_file(p)
            t7 = [r for r in res["results"] if r["gate"] == "T7 flipbook"][0]
            assert t7["ok"] is True, (name, t7)
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_strip_wraps_along_its_length():
    t = vfxtex.strip(width=32, length=128, variation=0.4, cycles=2)
    wrap, step = vfxcheck.seam(np.round(t.alpha * 255).astype(np.uint8), 0)
    assert wrap <= 2.0 * step + 1 / 255


def test_sparkle_refuses_a_big_halo():
    for kw in (dict(halo=0.3), dict(halo_alpha=0.6)):
        try:
            vfxtex.sparkle(size=64, **kw)
        except ValueError:
            continue
        raise AssertionError(f"sparkle accepted {kw}")


def test_pack_builds_manifest():
    d = _tmp()
    try:
        spec = {"preset": "t", "out": ".", "textures": [
            {"file": "g.png", "gen": "glow", "args": {"size": 64}, "role": "test"},
            {"file": "c.png", "gen": "confetti", "args": {"size": 128}, "role": "test",
             "settings": {"ParticleEmitter": {"FlipbookMode": "Loop"}}}]}
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        man, bad = vfxtex.build_pack(d / "pack.json")
        assert (d / "manifest.json").exists() and bad == 0
        assert [t["check"] for t in man["textures"]] == ["pass", "pass"]
        assert all(t["decalId"] is None and t["imageId"] is None for t in man["textures"])
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_pack_keeps_upload_ids_only_while_the_bytes_match():
    d = _tmp()
    try:
        spec = {"preset": "t", "out": ".", "textures": [
            {"file": "g.png", "gen": "glow", "args": {"size": 64}, "role": "test"}]}
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        vfxtex.build_pack(d / "pack.json")
        mp = d / "manifest.json"
        man = json.loads(mp.read_text(encoding="utf-8"))
        man["textures"][0]["decalId"] = 111
        mp.write_text(json.dumps(man), encoding="utf-8")
        man, _ = vfxtex.build_pack(d / "pack.json")                  # same bytes: the id stays
        assert man["textures"][0]["decalId"] == 111 and "stale_ids" not in man["textures"][0]
        spec["textures"][0]["args"] = {"size": 128}
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        man, _ = vfxtex.build_pack(d / "pack.json")                  # new bytes: the id is stale
        t = man["textures"][0]
        assert t["decalId"] is None and t["stale_ids"] == {"decalId": 111}
        assert mp.read_bytes().count(b"\r") == 0                     # LF line endings
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_pack_only_keeps_the_other_manifest_entries():
    d = _tmp()
    try:
        spec = {"preset": "t", "out": ".", "textures": [
            {"file": "g.png", "gen": "glow", "args": {"size": 64}, "role": "test"},
            {"file": "c.png", "gen": "circle", "args": {"size": 64}, "role": "test"}]}
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        vfxtex.build_pack(d / "pack.json")
        spec["textures"][0]["args"] = {"size": 128}
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        vfxtex.build_pack(d / "pack.json", only=["g.png"])
        man = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
        assert [t["file"] for t in man["textures"]] == ["g.png", "c.png"]
        assert man["textures"][0]["size"] == [128, 128]
        try:
            vfxtex.build_pack(d / "pack.json", only=["nope.png"])
        except ValueError:
            pass
        else:
            raise AssertionError("--only with an unknown file must fail")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_cli_refuses_tiny_and_non_power_of_two_sizes():
    d = _tmp()
    try:
        for size in ("4", "100"):
            try:
                vfxtex.main(["glow", "--size", size, "--out", str(d / "g.png")])
            except SystemExit as e:
                assert e.code == 2, (size, e.code)
            else:
                raise AssertionError(f"--size {size} was accepted")
        assert not (d / "g.png").exists()
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_confetti_outline_stays_dark_under_tint():
    t = vfxtex.confetti(size=128, outline=0.08)
    a, v = t.alpha, t.value
    edge = (a > 0.9) & (v < 0.2)                   # the ink band: grey 0.14, near-black under any Color
    assert edge.mean() > 0.02
    body = (a > 0.9) & (v > 0.75)
    assert body.mean() > 0.05


def _cells(t, g):
    c = t.alpha.shape[0] // g
    return [(t.alpha[(i // g) * c:(i // g + 1) * c, (i % g) * c:(i % g + 1) * c],
             t.value[(i // g) * c:(i // g + 1) * c, (i % g) * c:(i % g + 1) * c]) for i in range(g * g)]


def test_fb_ring_area_peaks_early():
    for g in (2, 4):
        cells = _cells(vfxtex.fb_ring(size=256 * g // 2, grid=g, arc_w=0.07), g)
        fill = [a.mean() for a, _ in cells]
        assert int(np.argmax(fill)) == 0, fill      # impact first (gate R8), then thin and break up


def test_fb_ring_rims_follow_the_band_and_stripes_are_hard():
    kw = dict(size=512, grid=2, w0=0.5, w1=0.28, rim=0.045, inner_rim=0.04, inner_soft=0.02, arc_w=0.14)
    for follow in (False, True):
        cells = _cells(vfxtex.fb_ring(rim_follow=follow, **kw), 2)
        dark = [((a > 0.9) & (v < 0.75)).sum() / max(1, (a > 0.9).sum()) for a, v in cells[:3]]
        if follow:                                  # the dark share stays put as the band thins (R21)
            assert max(dark) - min(dark) < 0.05, dark
        else:                                       # fixed rims take a growing share of a thinner band
            assert dark[2] > dark[0] + 0.05, dark
    a, v = _cells(vfxtex.fb_ring(core=0.3, **kw), 2)[0]
    body = v[a > 0.9]
    mid = ((body > 0.905) & (body < 0.955)) | ((body > 0.965) & (body < 0.995))
    assert mid.mean() < 0.12, mid.mean()            # hard stripes: few in-between greys (R20)
    assert (body > 0.995).mean() > 0.15             # a real white core (R21)


def test_fb_ring_arcs_end_by_width_not_alpha():
    kw = dict(size=512, grid=2, w1=0.28, arc_w=0.14, inner_soft=0.02)
    soft = _cells(vfxtex.fb_ring(arc_fade=True, **kw), 2)[3][0]
    hard = _cells(vfxtex.fb_ring(arc_fade=False, **kw), 2)[3][0]
    from scipy import ndimage

    def part(a):                                    # half-transparent pixels away from the silhouette edge
        inside = ndimage.binary_erosion(a > 0.05, iterations=2)
        return ((a < 0.9) & inside).sum() / max(1, inside.sum())
    assert part(hard) < 0.02 < part(soft), (part(hard), part(soft))


def test_svg_renders_when_chrome_exists():
    if not Path(vfxtex.CHROME).exists() and not shutil.which("chrome"):
        print("  (skipped: no Chrome)")
        return
    d = _tmp()
    try:
        src = d / "dot.svg"
        src.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
                       '<circle cx="50" cy="50" r="40" fill="#808080"/></svg>', encoding="utf-8")
        p = _save(vfxtex.svg(src=str(src), size=64), d, "dot.png")
        res = vfxcheck.check_file(p)
        assert not res["fail"], res["fail"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _cli_error(argv):
    """Runs vfxtex.main, expects an argparse error: returns the stderr text (one line, no traceback)."""
    import contextlib
    import io
    err = io.StringIO()
    with contextlib.redirect_stderr(err):
        try:
            vfxtex.main(argv)
        except SystemExit as e:
            assert e.code == 2, (argv, e.code)
        else:
            raise AssertionError(f"{argv} was accepted")
    text = err.getvalue()
    lines = [ln for ln in text.splitlines() if ln.strip() and not ln.startswith(("usage", " "))]
    assert len(lines) == 1 and "Traceback" not in text, text
    return lines[0]


def test_pack_runs_protex_generators():
    d = _tmp()
    try:
        spec = {"preset": "t", "textures": [
            {"file": "heart.png", "gen": "protex:sticker.heart", "args": {"res": 128, "tier": "mythic"}},
            {"file": "needle.png", "gen": "protex:line.needle_twinkle", "args": {"size": 128}},
            {"file": "dot.png", "gen": "protex:soft.sugar_dot", "args": {"size": 128}},
            {"file": "g.png", "gen": "glow", "args": {"size": 64}}]}
        (d / "pack.json").write_text(json.dumps(spec), encoding="utf-8")
        man, bad = vfxtex.build_pack(d / "pack.json")
        assert bad == 0, [(t["file"], t["check"]) for t in man["textures"]]
        ents = {t["file"]: t for t in man["textures"]}
        assert ents["heart.png"]["gen"] == "protex:sticker.heart" and ents["heart.png"]["tint"] is False
        assert len(ents["heart.png"]["hues"]) >= 2 and ents["needle.png"]["lint"] and ents["needle.png"]["layout"] == "4x4"
        assert Image.open(d / "needle.png").text.get("vfx:tool") == "protex"
        chk = vfxcheck.check_file(d / "needle.png", manifest=vfxcheck.load_manifest(d / "manifest.json"))
        assert any(r["gate"].startswith("PX.T5") for r in chk["results"]) and not chk["fail"]
        rim = [r for r in chk["results"] if r["gate"] == "PX.rimPx"][0]      # g2r2: the lit-first twinkle's 1.3x ink
        assert rim["ok"] and "twin" in rim["limit"]                          # twin travels in the PNG (vfx:measure)
        assert "PX" not in " ".join(r["gate"] for r in vfxcheck.check_file(d / "g.png")["results"])
        assert vfxcheck.manifest_current(d)["ok"] is True                   # T0: lint and hues are built keys
        for bad_entry, word in (({"gen": "protex:soft.nope"}, "soft.nope"), ({"ramp": "candy:gold"}, "ramp"),
                                ({"args": {"size": 128, "sise": 2}}, "sise")):
            e = dict(spec["textures"][2], **bad_entry)
            (d / "bad.json").write_text(json.dumps({"preset": "t", "textures": [e]}), encoding="utf-8")
            line = _cli_error(["pack", str(d / "bad.json")])
            assert word in line, (bad_entry, line)
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_cli_pack_refuses_bad_specs_with_one_line():
    d = _tmp()
    try:
        good = {"file": "g.png", "gen": "glow", "args": {"size": 64}}
        cases = {
            "outside": ({"preset": "t", "out": "..", "textures": [good]}, "out"),
            "gen": ({"preset": "t", "textures": [dict(good, gen="nope")]}, "nope"),
            "arg": ({"preset": "t", "textures": [dict(good, args={"size": 64, "sise": 2})]}, "sise"),
            "folder": ({"preset": "t", "textures": [dict(good, file="../g.png")]}, "g.png"),
            "grid": ({"preset": "t", "textures": [{"file": "r.png", "gen": "fb-ring", "args": {"grid": 3}}]}, "grid"),
            "list": ([1, 2], "object"),
        }
        for name, (spec, word) in cases.items():
            sp = d / f"{name}.json"
            sp.write_text(json.dumps(spec), encoding="utf-8")
            line = _cli_error(["pack", str(sp)])
            assert word in line, (name, line)
        assert not (d.parent / "g.png").exists() or (d.parent / "g.png").stat().st_mtime < d.stat().st_mtime
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_cli_help_prints():
    import contextlib
    import io
    for argv in (["-h"], ["rays", "-h"], ["fb-ring", "-h"]):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            try:
                vfxtex.main(argv)
            except SystemExit as e:
                assert e.code == 0, (argv, e.code)
        assert "usage" in out.getvalue(), argv


def test_rays_fade_to_the_tip_and_taper():
    t = vfxtex.rays(size=256, count=12)
    a = t.alpha
    n = a.shape[0]
    c = (n - 1) / 2
    y, x = np.mgrid[0:n, 0:n]
    r = np.hypot(x - c, y - c) / (n / 2)
    assert a[r < 0.15].max() == 0                             # an empty centre behind the hero
    ring = lambda lo, hi: a[(r >= lo) & (r < hi)]            # noqa: E731
    assert ring(0.40, 0.45).max() > 0.9                       # opaque at mid-length ...
    assert ring(0.84, 0.88).max() < 0.5 * ring(0.40, 0.45).max()   # ... fading toward the tip
    assert (ring(0.40, 0.45) > 0.5).mean() > (ring(0.70, 0.74) > 0.5).mean()   # and narrower out there
    try:
        vfxtex.rays(size=256, fade_from=1.0)
    except ValueError:
        pass
    else:
        raise AssertionError("fade_from 1.0 (no fade) must be refused")


def test_fb_ring_arc_rims_can_be_left_off():
    t = vfxtex.fb_ring(size=256, grid=2, rim=0.04, inner_rim=0.04, rim_follow=True, core=0.5, arc_rims=False)
    cells = _cells(t, 2)
    band, arcs = cells[0], cells[-1]
    assert ((band[0] > 0.5) & (band[1] < 0.75)).any()        # the band keeps its dark rims (R15)
    assert not ((arcs[0] > 0.5) & (arcs[1] < 0.75)).any()    # the arcs have none (R21 as the ring ends)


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
