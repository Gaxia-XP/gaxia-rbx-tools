"""Tests for vfxpreview.py on a synthetic 320x180 frame: contact sheet, composite contrast (R15),
the recipe simulation and its measured gates (R8, R10, R12, R13, R14, R17-R21, R23), the metrics
gate that reads its output, and capture measurement (stills and video).

Run: python scripts/tests/test_vfxpreview.py   (or: python -m pytest scripts/tests)
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gates as G  # noqa: E402
import vfxcheck  # noqa: E402
import vfxpreview as P  # noqa: E402
import vfxtex  # noqa: E402


def _world(d):
    """A pastel 'lobby' frame, a hero icon, two textures and frames.json."""
    y, x = np.mgrid[0:180, 0:320]
    img = np.zeros((180, 320, 3), np.uint8)
    img[..., 0] = 200 + (x * 30 // 320)
    img[..., 1] = 190 + (y * 20 // 180)
    img[..., 2] = 235
    Image.fromarray(img).save(d / "frame.png")
    hero = np.zeros((64, 64, 4), np.uint8)
    yy, xx = np.mgrid[0:64, 0:64]
    inside = np.hypot(xx - 31.5, yy - 31.5) < 28
    hero[inside] = (240, 120, 60, 255)
    Image.fromarray(hero).save(d / "hero.png")
    vfxtex.save(vfxtex.star(size=64), d / "star.png")
    vfxtex.save(vfxtex.sparkle(size=64), d / "sparkle.png")
    vfxtex.save(vfxtex.rays(size=128), d / "rays.png")
    vfxtex.save(vfxtex.circle(size=64, soft=0.1), d / "dot.png")
    frames = {
        "bright": {"image": "frame.png", "anchor": [160, 100], "px_per_stud": 10, "units": "studs",
                   "scene": "bright", "keepout": {"label": [240, 80, 60, 40]}},
        "ui": {"image": "frame.png", "anchor": [160, 90], "H": 40, "units": "H", "scene": "ui",
               "hero": {"image": "hero.png", "center": [160, 90], "size": 40},
               "keepout": {"label": [0, 0, 40, 20]}},
        "bare": {"image": "frame.png", "anchor": [160, 100], "px_per_stud": 10, "units": "studs",
                 "scene": "bright"},
        "host": {"image": "frame.png", "anchor": [160, 100], "px_per_stud": 10, "units": "studs",
                 "scene": "bright", "host": {"size": [4, 4, 4]}, "keepout": {"label": [240, 80, 60, 40]}},
    }
    (d / "frames.json").write_text(json.dumps(frames), encoding="utf-8")
    return P.load_frames(d / "frames.json")


def _tmp():
    return Path(tempfile.mkdtemp(prefix="vfxpreview_test_"))


def _recipe(d, layers, **top):
    rc = {"name": "t", "class": "feedback", "job": "feedback", "scene": "bright", "units": "studs",
          "frame": "bright", "duration": 0.6, "reduced_motion": "off", "layers": layers}
    rc.update(top)
    p = d / f"{rc['name']}.json"
    p.write_text(json.dumps(rc), encoding="utf-8")
    return p


def _gate(res, name):
    return [r for r in res if r["gate"] == name][0]


def _burst(**kw):
    """Five stars at fixed angles on a 6-stud ring facing the camera (apart: R23)."""
    L = {"name": "Stars", "rank": "hero", "texture": "star.png", "EmitCount": 5,
         "Lifetime": [0.3, 0.3], "Speed": [0, 0], "Size": [[0, 1.2], [0.1, 1.4], [1, 0]],
         "Shape": "Disc", "ShapeSize": [6, 6, 1], "ShapePartial": 1, "EmissionDirection": "Front",
         "SpawnAngles": [90, 162, 234, 306, 18],
         "Transparency": [[0, 0], [0.8, 0], [1, 1]], "Color": "#FFC93C", "LightEmission": 0}
    L.update(kw)
    return L


def _sim(d, rp, gif=False, fps=30):
    """sim_cmd on the test frames: returns the measured gates (the status is checked separately).
    Another fps than the locked 30 is a scratch run."""
    res, _status = P.sim_cmd(rp, d / "frames.json", None, d / "out", fps, None, gif, False, 1, d,
                             scratch=fps != G.SIM_FPS)
    return res


def test_sheet_writes_a_png():
    d = _tmp()
    try:
        _world(d)
        out = d / "sheet.png"
        P.sheet([str(d / "star.png"), str(d / "sparkle.png")], str(out))
        im = Image.open(out)
        assert im.width > 600 and im.height > 300
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_composite_contrast_gate():
    d = _tmp()
    try:
        fr = _world(d)
        good = P.composite(d / "star.png", fr, "bright", d / "good.png", units=2.0, tint="#FFC93C")
        assert good["gate_R15"] is True and good["contrast_band_median"] >= G.CONTRAST_MIN
        bad = P.composite(d / "sparkle.png", fr, "bright", d / "bad.png", units=2.0, e=1.0)
        assert bad["gate_R15"] is False, bad          # additive white on pastel washes out
        assert bad["additive_ok"] is False
        assert (d / "good.png").exists()
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_outputs_and_live_count():
    d = _tmp()
    try:
        fr = _world(d)
        rp = _recipe(d, [_burst()])
        res = _sim(d, rp, gif=True, fps=30)
        for suffix in ("_peak.png", "_peak_phone.png", "_busy.png", "_busy_phone.png", "_squint.png",
                       "_strip.png", "_metrics.json", ".gif"):
            assert (d / "out" / f"t{suffix}").exists(), suffix
        assert _gate(res, "R12 live")["value"] == 5
        assert _gate(res, "R7 clip")["ok"] is None        # normal blending: nothing to clip
        assert not G.failed(res), G.failed(res)
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_catches_keepout():
    d = _tmp()
    try:
        fr = _world(d)
        rp = _recipe(d, [_burst(Speed=[40, 40], EmissionDirection="Right", Lifetime=[0.5, 0.5],
                                Transparency=[[0, 0], [1, 0.2]])])
        res = _sim(d, rp, gif=False, fps=30)
        assert _gate(res, "R10 keep-out")["ok"] is False
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_catches_busy_and_late_impact():
    d = _tmp()
    try:
        fr = _world(d)
        late = _recipe(d, [_burst(Lifetime=[0.5, 0.5], Size=[[0, 0.2], [0.9, 1.4], [1, 0]],
                                  Transparency=[[0, 0], [1, 0]])], name="late")
        res = _sim(d, late, gif=False, fps=30)
        assert _gate(res, "R8 impact")["ok"] is False        # grows to its peak at 90 % of its life
        flat = _recipe(d, [_burst(Lifetime=[0.5, 0.5], Size=[[0, 1.4], [1, 1.4]],
                                  Transparency=[[0, 0], [1, 0]])], name="flat")
        res = _sim(d, flat, gif=False, fps=30)
        assert _gate(res, "R8 impact")["ok"] is True
        assert _gate(res, "R8 busy")["ok"] is False          # full strength for 0.5 s > 0.3 s
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _rays(transparency):
    return [
        {"name": "Halo", "rank": "hero", "role": "glow", "type": "image", "texture": "star.png",
         "behind_hero": True, "hold": True, "Start": 0, "Lifetime": 1.0, "Size": 0.5,
         "Transparency": 0.5, "Color": "#FFFFFF"},
        {"name": "Rays", "rank": "backdrop", "role": "rays", "bars": 10, "type": "image",
         "texture": "rays.png", "behind_hero": True, "hold": True, "Start": 0, "Lifetime": 1.0,
         "Size": 4.0, "Transparency": transparency, "Color": "#FFFFFF", "RotSpeed": 20},
    ]


def test_sim_ray_pattern_gate():
    d = _tmp()
    try:
        fr = _world(d)
        # a dark backdrop makes white rays a high-contrast stripe pattern over most of the screen
        img = np.zeros((180, 320, 3), np.uint8)
        img[...] = (30, 26, 60)
        Image.fromarray(img).save(d / "frame.png")
        base = dict(name="r", **{"class": "cinematic"}, job="reward", scene="ui", units="H", frame="ui",
                    duration=1.0)
        loud = _sim(d, _recipe(d, _rays(0.0), **base), gif=False, fps=15)
        base["name"] = "q"
        quiet = _sim(d, _recipe(d, _rays(0.95), **base), gif=False, fps=15)
        assert _gate(loud, "R13 pattern")["ok"] is False
        assert _gate(quiet, "R13 pattern")["ok"] is True
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_measure_on_captures():
    d = _tmp()
    try:
        before = np.full((180, 320, 3), 180, np.uint8)
        after = before.copy()
        after[80:120, 240:300] = 255                   # the "effect" lands on a keep-out rect
        Image.fromarray(before).save(d / "b.png")
        Image.fromarray(after).save(d / "a.png")
        res = P.measure(d / "b.png", d / "a.png", keepouts=[(240, 80, 60, 40), (0, 0, 50, 50)])
        ko = [r for r in res if r["gate"].startswith("R10")]
        assert ko[0]["ok"] is False and ko[1]["ok"] is True
        assert _gate(res, "R11 calm")["ok"] is True
        assert _gate(res, "R7 clip")["ok"] is None
        res2 = P.measure(d / "b.png", d / "a.png", additive=True)
        assert _gate(res2, "R7 clip")["ok"] is False      # every changed pixel is pure white
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_frame_without_keepouts_fails_R10():
    d = _tmp()
    try:
        fr = _world(d)
        res = _sim(d, _recipe(d, [_burst()], frame="bare"), gif=False, fps=30)
        assert _gate(res, "R10 keep-out")["ok"] is False
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_host_hides_particles_R17():
    d = _tmp()
    try:
        fr = _world(d)
        inside = _recipe(d, [_burst(Shape="Sphere", ShapeStyle="Surface", ShapeSize=[2, 2, 2])],
                         frame="host", name="inside")
        res = _sim(d, inside, gif=False, fps=30)
        assert _gate(res, "R17 host")["ok"] is False           # spawned inside the 4-stud host box
        front = _recipe(d, [_burst(Shape="Disc", ShapeSize=[8, 4, 1], ShapePartial=1, Offset=[0, 0, 3],
                                   EmissionDirection="Front")], frame="host", name="front")
        res = _sim(d, front, gif=False, fps=30)
        assert _gate(res, "R17 host")["ok"] is True
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_mute_gate_R18():
    d = _tmp()
    try:
        fr = _world(d)
        faint = dict(_burst(), name="Dust", rank="accent", texture="sparkle.png", EmitCount=1,
                     Size=[[0, 0.1], [1, 0.1]], Transparency=[[0, 0.9], [1, 0.9]])
        res = _sim(d, _recipe(d, [_burst(), faint]), gif=False, fps=30)
        r18 = _gate(res, "R18 mute")
        assert r18["ok"] is False and "Dust" in r18["value"], r18
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_confetti_on_screen_R19():
    d = _tmp()
    try:
        fr = _world(d)
        conf = dict(_burst(), name="Confetti", role="confetti", EmitCount=10, Lifetime=[1.0, 1.0],
                    Size=[[0, 0.8], [1, 0.8]], Transparency=[[0, 0], [1, 0]])
        gone = _recipe(d, [dict(conf, Speed=[80, 80], EmissionDirection="Right")], name="gone",
                       **{"class": "reward", "job": "reward", "duration": 1.0})
        res = _sim(d, gone, gif=False, fps=30)
        assert _gate(res, "R19 on screen")["ok"] is False      # leaves the 32-stud-wide frame at once
        stay = _recipe(d, [conf], name="stay", **{"class": "reward", "job": "reward", "duration": 1.0})
        res = _sim(d, stay, gif=False, fps=30)
        assert _gate(res, "R19 on screen")["ok"] is True
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_r14_is_recorded_and_kept_while_the_recipe_is_unchanged():
    d = _tmp()
    try:
        fr = _world(d)
        rp = _recipe(d, [_burst()])
        res = _sim(d, rp, gif=False, fps=30)
        assert _gate(res, "R14 squint")["ok"] is None          # not recorded yet
        _res, msg = P.r14_cmd(d / "out" / "t_metrics.json", "yes", "stars read first")
        assert "busiest" in msg, msg
        res = _sim(d, rp, gif=False, fps=30)
        assert _gate(res, "R14 squint")["ok"] is True          # kept: same source
        _recipe(d, [_burst(EmitCount=4)])                      # the recipe changes: answer again
        res = _sim(d, rp, gif=False, fps=30)
        assert _gate(res, "R14 squint")["ok"] is None
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_status_and_metrics_gate():
    d = _tmp()
    try:
        _world(d)
        rp = _recipe(d, [_burst()])
        res, status = P.sim_cmd(rp, d / "frames.json", None, d / "out", 30, None, False, False, 1, d)
        assert status == "pending", status                     # R14 not answered yet
        mp = d / "out" / "t_metrics.json"
        assert vfxcheck.check_metrics(mp)["pending"] is True
        P.r14_cmd(mp, "yes")
        chk = vfxcheck.check_metrics(mp)
        assert not chk["fail"] and not chk["pending"], chk["results"]
        _recipe(d, [_burst(EmitCount=4)])                      # the recipe changed after the sim
        assert "M1" in vfxcheck.check_metrics(mp)["fail"]
        assert vfxcheck.main(["metrics", str(d / "out")]) == 1
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_r14_refuses_a_stale_sim():
    d = _tmp()
    try:
        _world(d)
        rp = _recipe(d, [_burst()])
        _sim(d, rp)
        _recipe(d, [_burst(EmitCount=3)])
        res, why = P.r14_cmd(d / "out" / "t_metrics.json", "yes")
        assert res is None and "sim" in why, why               # answer on the current images only
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_flipbook_timing():
    part = {"age": 0.0, "life": 1.0, "fps": 1.0, "f0": 0.0}
    blended = {"FlipbookMode": "OneShot", "FlipbookBlendFrames": True}
    stepped = {"FlipbookMode": "OneShot", "FlipbookBlendFrames": False}
    part["age"] = 0.5
    assert P.flip_frames(blended, part, 4)[:2] == (1, 2)       # blended: frame 3 is reached at the end
    a, _b, bl = P.flip_frames(stepped, part, 4)
    assert (a, bl) == (2, 0.0)                                  # unblended: a quarter of the life each
    part["age"] = 0.8
    assert P.flip_frames(stepped, part, 4)[0] == 3


def test_sim_mud_R20():
    d = _tmp()
    try:
        _world(d)
        grey = _burst(name="Haze", texture="dot.png", EmitCount=1, SpawnAngles=None, ShapeSize=[0, 0, 0],
                      Size=[[0, 6], [1, 6]], Transparency=[[0, 0.4], [1, 0.4]], Color="#8C8C96",
                      Lifetime=[0.5, 0.5])
        res = _sim(d, _recipe(d, [grey], name="grey"))
        assert _gate(res, "R20 mud")["ok"] is False            # a translucent grey veil over pastel
        candy = dict(grey, Color="#FF5C9E", Transparency=[[0, 0], [1, 0]])
        res = _sim(d, _recipe(d, [candy], name="candy"))
        assert _gate(res, "R20 mud")["ok"] is True
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_dark_mass_and_light_R21():
    d = _tmp()
    try:
        _world(d)
        blot = _burst(name="Blot", texture="dot.png", EmitCount=1, SpawnAngles=None, ShapeSize=[0, 0, 0],
                      Size=[[0, 4], [1, 4]], Transparency=[[0, 0], [1, 0]], Color="#0B0820", Lifetime=[0.5, 0.5])
        res = _sim(d, _recipe(d, [blot], name="blot"))
        r21 = _gate(res, "R21 light")
        assert r21["ok"] is False and "near-black" in r21["note"], r21
        wide = dict(blot, name="Veil", Size=[[0, 14], [1, 14]], Color="#7A68E0")   # 140 px of 320: > 25 %
        res = _sim(d, _recipe(d, [wide], name="wide"))
        assert "darkens the scene" in _gate(res, "R21 light")["note"]
        conf = dict(wide, role="confetti")                      # scattered pieces: dark mass only
        res = _sim(d, _recipe(d, [conf], name="conf", **{"class": "reward", "job": "reward"}))
        assert "darkens" not in (_gate(res, "R21 light")["note"] or "")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_touching_R23():
    d = _tmp()
    try:
        _world(d)
        apart = _sim(d, _recipe(d, [_burst()], name="apart"))
        assert _gate(apart, "R23 no touching")["ok"] is True
        heap = _burst(ShapeSize=[0, 0, 0], SpawnAngles=None, Shape="Point")   # five stars on one spot
        res = _sim(d, _recipe(d, [heap], name="heap"))
        assert _gate(res, "R23 no touching")["ok"] is False
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_band_contrast_ignores_edges_cut_by_ui():
    before = np.full((180, 320, 3), 0.8, np.float32)
    alpha = np.zeros((180, 320), np.float32)
    alpha[40:140, 100:130] = 1.0                                # the hero's visible part ...
    card = np.zeros((180, 320), np.float32)
    card[30:150, 130:170] = 1.0                                 # ... cut by a card drawn over it
    after = before.copy()
    after[40:140, 100:110] = 0.1                                # dark silhouette on the left
    ratio_all, _ = P.band_contrast(before, after, alpha)        # the light inside meets the cut
    ratio_cut, _ = P.band_contrast(before, after, alpha, card)
    assert ratio_all < G.CONTRAST_MIN <= ratio_cut, (ratio_all, ratio_cut)


def test_measure_video_counts_flashes():
    if not Path(P.FFMPEG).exists():
        print("  (skipped: no ffmpeg)")
        return
    import subprocess
    d = _tmp()
    try:
        for i in range(30):                                    # 1 s at 30 fps: 4 white flashes
            v = 255 if i % 8 in (0, 1) else 40
            Image.fromarray(np.full((90, 160, 3), v, np.uint8)).save(d / f"f_{i:03d}.png")
        mp4 = d / "flash.mp4"
        subprocess.run([P.FFMPEG, "-y", "-loglevel", "error", "-framerate", "30", "-i", str(d / "f_%03d.png"),
                        "-pix_fmt", "yuv420p", str(mp4)], check=True)
        res = P.measure_video(mp4, "feedback")
        assert _gate(res, "R13 flashes/s")["ok"] is False
        assert _gate(res, "R13 flashes")["ok"] is False        # feedback allows 0
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_settings_are_locked_and_scratch_fails_M1():
    d = _tmp()
    try:
        _world(d)
        rp = _recipe(d, [_burst()])
        try:
            P.sim_cmd(rp, d / "frames.json", None, d / "out", 15, None, False, False, 1, d)
        except P.InputError as e:
            assert "locked" in str(e), e
        else:
            raise AssertionError("fps 15 without --scratch must be refused")
        for kw in ({"seed": 2}, {"frame": "bare"}):
            try:
                P.sim_cmd(rp, d / "frames.json", kw.get("frame"), d / "out", 30, None, False, False,
                          kw.get("seed", 1), d)
            except P.InputError:
                pass
            else:
                raise AssertionError(f"{kw} without --scratch must be refused")
        P.sim_cmd(rp, d / "frames.json", None, d / "out", 15, None, False, False, 1, d, scratch=True)
        mp = d / "out" / "t_metrics.json"
        assert json.loads(mp.read_text(encoding="utf-8"))["source"]["scratch"] is True
        P.r14_cmd(mp, "yes")
        assert "M1" in vfxcheck.check_metrics(mp)["fail"]       # a scratch look never passes
        P.sim_cmd(rp, d / "frames.json", None, d / "out", 30, None, False, False, 1, d)
        P.r14_cmd(mp, "yes")
        assert not vfxcheck.check_metrics(mp)["fail"], vfxcheck.check_metrics(mp)["results"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _cinematic(d, layers, name):
    return _recipe(d, layers, name=name, **{"class": "cinematic", "job": "reward", "scene": "ui", "units": "H",
                                           "frame": "ui", "duration": 1.0})


def test_sim_R20_stage_catches_a_flash_wash_over_the_dim():
    d = _tmp()
    try:
        _world(d)
        dim = {"name": "Dim", "rank": "stage", "type": "dim", "hold": True, "Start": -0.6, "Lifetime": 1.6,
               "Transparency": [[0, 1], [0.375, 0.5], [1, 0.5]], "Color": "#16123A"}
        halo = {"name": "Halo", "rank": "hero", "role": "glow", "type": "image", "texture": "dot.png",
                "behind_hero": True, "hold": True, "Start": 0, "Lifetime": 1.0, "Size": 1.6,
                "Transparency": 0, "Color": "#FFC93C"}
        flash = {"name": "Flash", "rank": "stage", "type": "flash", "Start": 0, "Lifetime": 0.3,
                 "Transparency": [[0, 0.4], [1, 1]], "Color": "#FFE98A"}
        clean = _sim(d, _cinematic(d, [dim, halo], "clean"))
        assert _gate(clean, "R20 stage")["ok"] is True, _gate(clean, "R20 stage")
        wash = _sim(d, _cinematic(d, [dim, halo, flash], "wash"))
        assert _gate(wash, "R20 stage")["ok"] is False, _gate(wash, "R20 stage")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _ui_confetti(**kw):
    L = {"name": "Bits", "rank": "hero", "role": "confetti", "texture": "dot.png", "EmitCount": 6,
         "Lifetime": [0.6, 0.6], "Speed": [0, 0], "Size": [[0, 0.4], [1, 0.4]],
         "SpawnAt": [[-2.5, 0], [-1.5, 0.3], [-0.5, 0], [0.5, 0.3], [1.5, 0], [2.5, 0.3]],
         "Transparency": [[0, 0], [0.8, 0], [1, 1]], "Color": "#FFC93C"}
    L.update(kw)
    return L


def _ui_reward(d, layers, name):
    return _recipe(d, layers, name=name, **{"class": "reward", "job": "reward", "scene": "ui", "units": "H",
                                           "frame": "ui", "duration": 1.0})


def test_sim_R19_clip_catches_sprites_cut_by_their_frame():
    d = _tmp()
    try:
        _world(d)
        fits = _sim(d, _ui_reward(d, [_ui_confetti(Clip=[20, 40, 280, 100, 8])], "fits"))
        assert _gate(fits, "R19 clip")["ok"] is True, _gate(fits, "R19 clip")
        cut = _sim(d, _ui_reward(d, [_ui_confetti(Clip=[80, 40, 160, 100, 8])], "cut"))
        assert _gate(cut, "R19 clip")["ok"] is False, _gate(cut, "R19 clip")   # the outer pieces cross it
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_sim_R23_confetti_must_not_touch():
    d = _tmp()
    try:
        _world(d)
        apart = _sim(d, _ui_reward(d, [_ui_confetti()], "apart"))
        assert _gate(apart, "R23 no touching")["ok"] is True, _gate(apart, "R23 no touching")
        knot = _ui_confetti(SpawnAt=None, Shape="Point")                    # six pieces start on one spot
        knot.pop("SpawnAt")
        res = _sim(d, _ui_reward(d, [knot], "knot"))
        assert _gate(res, "R23 no touching")["ok"] is False, _gate(res, "R23 no touching")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_ground_ring_lies_flat_and_hides_behind_an_occluder():
    d = _tmp()
    try:
        _world(d)
        vfxtex.save(vfxtex.ring(size=128), d / "ring.png")
        fr = json.loads((d / "frames.json").read_text(encoding="utf-8"))
        fr["ground"] = dict(fr["bare"], ground_squash=0.25, keepout={"label": [0, 0, 20, 20]})
        fr["occl"] = dict(fr["ground"], occluders=[{"rect": [100, 40, 120, 60]}])   # stands above the anchor row
        (d / "frames.json").write_text(json.dumps(fr), encoding="utf-8")
        frames = P.load_frames(d / "frames.json")
        ring = {"name": "Ring", "rank": "hero", "role": "ring", "texture": "ring.png", "EmitCount": 1,
                "Lifetime": [0.5, 0.5], "Speed": [0.01, 0.01], "EmissionDirection": "Top",
                "Orientation": "VelocityPerpendicular", "Size": [[0, 12], [1, 12]],
                "Transparency": [[0, 0], [1, 0]], "Color": "#FFFFFF", "LightEmission": 0}

        def drawn(frame):
            rp = _recipe(d, [ring], name=f"ring_{frame}", frame=frame)
            _k, _c, base_fr, parts, _e = P.build_parts(rp, frames)
            sim = P.simulate(parts, base_fr, 30, 0.1, 1, None, collect=True)
            base = (P.frame_image(base_fr) * 255).astype(np.float32)
            diff = np.abs(sim["frames"][2].astype(np.float32) - base).max(axis=2) > 2   # white on pastel: faint edges
            ys, xs = np.nonzero(diff)
            return diff, ys, xs

        diff, ys, xs = drawn("ground")
        w, h = xs.max() - xs.min() + 1, ys.max() - ys.min() + 1
        assert abs(h / w - 0.25) < 0.06, (w, h)                # flat on the ground: the frame's squash
        occl, _ys, _xs = drawn("occl")
        assert diff[40:100, 100:220].any() and not occl[40:100, 100:220].any()   # the far half: behind it
        assert occl[100:, :].sum() == diff[100:, :].sum()       # the near half is untouched
        tilted = dict(ring, PlaneRatio=0.5)
        try:
            rp = _recipe(d, [tilted], name="tilted", frame="ground")
            P.build_parts(rp, frames)
            P.make_states(P.build_parts(rp, frames)[3], 1)
        except P.InputError as e:
            assert "PlaneRatio" in str(e), e
        else:
            raise AssertionError("PlaneRatio must be refused: nothing in Roblox tilts a ground particle")
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_measure_uses_the_frame_strokes_and_ink_masks():
    d = _tmp()
    try:
        base = np.full((180, 320, 3), 200, np.uint8)
        base[100:106, 250:270] = 10                             # an ink glyph inside the label rect
        Image.fromarray(base).save(d / "frame.png")
        frames = {"f": {"image": "frame.png", "anchor": [160, 90], "units": "H", "H": 40, "scene": "ui",
                        "keepout": {"button": [40, 40, 80, 40, 4],
                                    "label": {"rect": [240, 95, 40, 16], "mask": "ink"}}}}
        (d / "frames.json").write_text(json.dumps(frames), encoding="utf-8")
        fr = P.load_frames(d / "frames.json")["f"]
        Image.fromarray(base).save(d / "b.png")
        inside = base.copy()
        inside[50:70, 50:110] = 255                              # inside the button, off its 4 px stroke
        inside[96:99, 242:278] = 255                             # inside the label rect, off the glyph
        Image.fromarray(inside).save(d / "in.png")
        res = P.measure(d / "b.png", d / "in.png", fr=fr)
        assert all(r["ok"] for r in res if r["gate"].startswith("R10")), [r for r in res if r["gate"].startswith("R10")]
        stroke = base.copy()
        stroke[40:44, 50:110] = 255                              # on the stroke
        stroke[100:106, 250:270] = 255                           # over the glyph
        Image.fromarray(stroke).save(d / "on.png")
        res = P.measure(d / "b.png", d / "on.png", fr=fr)
        bad = {r["gate"] for r in res if r["gate"].startswith("R10") and r["ok"] is False}
        assert bad == {"R10 keep-out button", "R10 keep-out label"}, bad
        big = Image.fromarray(stroke).resize((640, 360), Image.NEAREST)    # a 2x capture is measured at the frame size
        Image.fromarray(base).resize((640, 360), Image.NEAREST).save(d / "b2.png")
        big.save(d / "on2.png")
        res = P.measure(d / "b2.png", d / "on2.png", fr=fr)
        assert {r["gate"] for r in res if r["gate"].startswith("R10") and r["ok"] is False} == bad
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
