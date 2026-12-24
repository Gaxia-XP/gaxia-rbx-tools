"""Tests for protex/sim.py (the 3D preview simulator for gaxia.vfx.recipe/2 recipes) and for the v2 path of
vfxpreview.py sim. Every recipe and texture is synthesized here: no library pixels, no booth paths.

Run: python scripts/tests/test_protex_sim.py   (or: python scripts/tests/run_all.py)
sim.py is imported by path, so the tests do not depend on protex/__init__.py.
"""
import copy
import importlib.util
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

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
SCRIPTS = Path(__file__).resolve().parents[1]
SIM_PATH = SCRIPTS / "protex" / "sim.py"


def _load():
    name = "protex_sim_under_test"
    spec = importlib.util.spec_from_file_location(name, SIM_PATH)
    m = importlib.util.module_from_spec(spec)
    sys.modules[name] = m
    spec.loader.exec_module(m)
    return m


sim = _load()
WHITE_SQ = "white_square.png"


def _tmp():
    return Path(tempfile.mkdtemp(prefix="protex_sim_test_"))


def _opts(**kw):
    o = {"tier": None, "viewer": "spectator", "dim": False, "view": "recipe", "camera": None, "cam_pos": None,
         "cam_look": None, "fov": None, "res": (320, 180), "crop_top": None, "backdrop": "dark", "frames": None,
         "frame": None, "size_mult": 2.0, "assume": sim.parse_assume([]), "fps": 30.0, "engine_fps": 60.0, "seed": 1,
         "duration": None, "textures": None, "scene": None, "body": "none", "pop_scale": None, "reduced": False,
         "mp4": False, "tiles": 12, "ui_h": None, "ui_anchor": None, "times_out": False}
    o.update(kw)
    return o


def _att(name, pos=(0, 0, 0), axis=(1, 0, 0), sec=(0, 1, 0), parent="Host"):
    return {"name": name, "parent": parent, "pos": list(pos), "axis": {"Axis": list(axis), "SecondaryAxis": list(sec)}}


def _particle(name="P", parent="A", count=1, **props):
    p = {"Speed": [0, 0], "Lifetime": [1, 1], "SpreadAngle": {"x": 0, "y": 0}, "Size": [[0, 1, 0], [1, 1, 0]],
         "Transparency": [[0, 0, 0], [1, 0, 0]], "LightEmission": 1, "Brightness": 1,
         "Color": [[0, "#FFFFFF"], [1, "#FFFFFF"]], "Rate": 0, "Orientation": "FacingCamera"}
    p.update(props)
    return {"name": name, "class": "ParticleEmitter", "parent": parent, "props": p,
            "attributes": {"EmitCount": count}, "fire": {"mode": "burst"}}


def _doc(layers, atts=None, host=None, kind="burst", meta=None, parts=None, cam=((0, 0, 10), (0, 0, 0))):
    d = {"schema": sim.SCHEMA_ID,
         "meta": {"name": "t", "kind": kind, "viewers": "all", **(meta or {})},
         "anchor": {"kind": "world", "pos": [0, 0, 0]},
         "camera": {"name": "test", "pos": list(cam[0]), "lookAt": list(cam[1]), "fovDeg": 70},
         "host": host or {"name": "Host", "size": [1, 1, 1], "Transparency": 1, "cframe": {"pos": [0, 0, 0]}},
         "attachments": atts if atts is not None else [_att("A")],
         "layers": layers, "firing": {"contract": {"cleanup_ms": 600}}}
    if parts:
        d["parts"] = parts
    return d


def _eff(doc, **kw):
    o = _opts(**kw)
    cam = sim.make_camera(doc, o)
    return sim.EffectSim(doc, o, cam, sim.TexLib(None, None), tag="t")


def _white_square(d):
    a = np.full((32, 32, 4), 255, np.uint8)
    Image.fromarray(a, "RGBA").save(d / WHITE_SQ)


def _write(d, doc, name="r.json"):
    p = d / name
    p.write_text(json.dumps(doc), encoding="utf-8")
    return p


def _bbox(img, base):
    m = np.abs(img - base).sum(2) * 255 > 40
    if not m.any():
        return None
    ys, xs = np.nonzero(m)
    return xs.min(), xs.max(), ys.min(), ys.max(), m


# ---------------------------------------------------------------------------------------------------------------
# camera and placement
# ---------------------------------------------------------------------------------------------------------------
def test_camera_is_a_70_degree_pinhole_with_514_px_focal_at_720p():
    cam = sim.Camera.look(np.array([0, 0, 10.0]), np.array([0, 0, 0.0]), fov_deg=70, W=1280, H=720)
    uv, d = cam.project(np.array([[0.0, 0, 0], [1.0, 0, 0], [0, 1.0, 0]]))
    assert abs(uv[0, 0] - 640) < 1e-6 and abs(uv[0, 1] - 360) < 1e-6 and abs(d[0] - 10) < 1e-9
    f = 360 / math.tan(math.radians(35))
    assert abs(f - 514.1) < 0.1
    assert abs((uv[1, 0] - 640) - f / 10) < 1e-6          # +X is right on screen
    assert abs((360 - uv[2, 1]) - f / 10) < 1e-6          # +Y is up on screen
    assert abs(cam.ppu(10) - f / 10) < 1e-6


def test_attachment_follows_host_orientation_and_spin():
    host = {"name": "Host", "size": [1, 1, 1], "Transparency": 1, "cframe": {"pos": [0, 2, 0], "rot": [0, 90, 0]}}
    doc = _doc([_particle()], atts=[_att("A", pos=(1, 0, 0))], host=host)
    e = _eff(doc)
    pos, R = e.place.frame("A", 0.0)
    assert np.allclose(pos, [0, 2, -1], atol=1e-9), pos          # Orientation Y 90 turns +X to -Z
    assert np.allclose(R[:, 0], [0, 0, -1], atol=1e-9)           # the attachment Axis turns with it
    host2 = copy.deepcopy(host)
    host2["cframe"]["rot"] = [0, 0, 0]
    host2["motion"] = {"axis": [0, 1, 0], "omega_dps": 90}
    e2 = _eff(_doc([_particle()], atts=[_att("A", pos=(1, 0, 0))], host=host2))
    p1, _ = e2.place.frame("A", 1.0)
    assert np.allclose(p1, [0, 2, -1], atol=1e-6), p1              # a quarter turn after 1 s at 90 deg/s


def test_booth_still_backdrop_is_the_top_of_the_viewport():
    d = _tmp()
    try:
        still = np.zeros((706, 1280, 3), np.uint8)
        still[:, :, 0] = np.arange(706)[:, None] % 256
        Image.fromarray(still).save(d / "still.png")
        bd = sim.backdrop_image(str(d / "still.png"), 1280, 720)
        assert bd.shape == (720, 1280, 3)
        assert np.allclose(bd[:706, :, 0] * 255, still[:, :, 0], atol=0.6)      # not stretched to 720 rows
        assert np.allclose(bd[706:, :, 0], bd[705, :, 0])
    finally:
        shutil.rmtree(d, ignore_errors=True)


# ---------------------------------------------------------------------------------------------------------------
# motion
# ---------------------------------------------------------------------------------------------------------------
def _speed_after(assume, t=1.0, **props):
    doc = _doc([_particle(Speed=[10, 10], Drag=2, Lifetime=[5, 5], **props)])
    e = _eff(doc, assume=sim.parse_assume(assume))
    lay = e.layers[0]
    lay.emit(1, 0.0)
    for k in range(int(round(t * 60))):
        lay.step(1 / 60, k / 60)
    return float(np.linalg.norm(lay.V[0])), lay


def test_drag_half_life_and_exponential_readings():
    v_half, _ = _speed_after([])
    v_exp, _ = _speed_after(["E1=exp"])
    assert abs(v_half - 10 * 2 ** -2) < 1e-6, v_half               # E1=half: v0 * 2^(-Drag t)
    assert abs(v_exp - 10 * math.exp(-2)) < 1e-6, v_exp            # E1=exp:  v0 * e^(-Drag t)


def test_emission_direction_follows_the_attachment_axes():
    # an attachment whose SecondaryAxis (up) points along +X: Top emission leaves along +X
    doc = _doc([_particle(Speed=[4, 4], Lifetime=[5, 5])], atts=[_att("A", axis=(0, 1, 0), sec=(1, 0, 0))])
    e = _eff(doc)
    lay = e.layers[0]
    lay.emit(1, 0.0)
    assert np.allclose(lay.V[0], [4, 0, 0], atol=1e-9), lay.V[0]


def test_locked_to_part_and_velocity_inheritance_on_a_moving_host():
    host = {"name": "Host", "size": [1, 1, 1], "Transparency": 1, "cframe": {"pos": [0, 0, 0]},
            "motion": {"velocity": [5, 0, 0]}}
    out = {}
    for label, props in (("free", {}), ("locked", {"LockedToPart": True}), ("inherit", {"VelocityInheritance": 1})):
        doc = _doc([_particle(Lifetime=[5, 5], **props)], host=host)
        e = _eff(doc)
        lay = e.layers[0]
        lay.emit(1, 0.0)
        for k in range(60):
            lay.step(1 / 60, k / 60)
        wp = lay.drawables(1.0, e.cam)[0][2][0]
        out[label] = wp[0]
    assert abs(out["free"]) < 1e-6, out            # left behind where it was born
    assert abs(out["locked"] - 5) < 1e-6, out      # rides with the host
    assert abs(out["inherit"] - 5) < 0.05, out     # born with the host's velocity


# ---------------------------------------------------------------------------------------------------------------
# beams and trails
# ---------------------------------------------------------------------------------------------------------------
def _beam_mid(assume):
    atts = [_att("A0", pos=(0, 0, 0), axis=(0, 1, 0), sec=(1, 0, 0)),
            _att("A1", pos=(4, 0, 0), axis=(0, 1, 0), sec=(1, 0, 0))]
    L = {"name": "B", "class": "Beam", "parent": "A0", "a0": "A0", "a1": "A1", "fire": {"mode": "burst"},
         "props": {"CurveSize0": 2, "CurveSize1": 2, "Segments": 10, "Width0": 1, "Width1": 1}, "attributes": {}}
    e = _eff(_doc([L], atts=atts), assume=sim.parse_assume(assume))
    b = e.layers[0]
    pts = b.geometry(0.0, e.cam)[0]
    return pts[5]


def test_beam_curve_sign_readings():
    # P1 = P0 + A0.Axis*C0; E19=minus: P2 = P3 - A1.Axis*C1 (an S), E19=plus: P2 = P3 + A1.Axis*C1 (a C)
    m_minus = _beam_mid([])
    m_plus = _beam_mid(["E19=plus"])
    assert np.allclose(m_minus, [2, 0, 0], atol=1e-9), m_minus
    assert np.allclose(m_plus, [2, 1.5, 0], atol=1e-9), m_plus


def _trail_points(engine_fps):
    host = {"name": "Host", "size": [1, 1, 1], "Transparency": 1, "cframe": {"pos": [0, 0, 0]},
            "motion": {"velocity": [10, 0, 0]}}
    atts = [_att("T0", pos=(0, 0.5, 0)), _att("T1", pos=(0, -0.5, 0))]
    L = {"name": "Tr", "class": "Trail", "parent": "T0", "a0": "T0", "a1": "T1", "fire": {"mode": "burst"},
         "props": {"Lifetime": 5, "MinLength": 0.45}, "attributes": {"StartDelay": 0, "EndDelay": 5}}
    e = _eff(_doc([L], atts=atts, host=host))
    tr = e.layers[0]
    tr.on = True
    h = 1.0 / engine_fps
    for k in range(int(round(engine_fps))):
        tr.step(h, k * h)
    return tr.segments(), tr


def test_trail_segments_depend_on_min_length_and_the_engine_step():
    n60, tr = _trail_points(60)
    n30, _ = _trail_points(30)
    # 10 studs/s for 1 s, MinLength 0.45: a point on the first engine step that is >= 0.45 from the last one,
    # so 0.5 stud apart at 60 Hz (3 steps) and 0.67 at 30 Hz (2 steps)
    assert n60 == 19, n60
    assert n30 == 14, n30
    mids = np.array([(q[1] + q[2]) / 2 for q in tr.pts])
    gaps = np.linalg.norm(np.diff(mids, axis=0), axis=1)
    assert np.allclose(gaps, 0.5, atol=1e-6), gaps


def test_loop_beam_without_end_delay_is_flagged_like_fxplayer_runs_it():
    atts = [_att("A0"), _att("A1", pos=(0, 3, 0))]
    L = {"name": "B", "class": "Beam", "parent": "A0", "a0": "A0", "a1": "A1", "fire": {"mode": "loop"},
         "props": {"Width0": 1, "Width1": 1}, "attributes": {}}
    e = _eff(_doc([L], atts=atts))
    assert any("EndDelay" in w for w in e.warnings), e.warnings
    offs = [ev for ev in e.events if ev[1] == "off"]
    assert offs and abs(offs[0][0] - 0.25) < 1e-9          # FxPlayer's default EndDelay


# ---------------------------------------------------------------------------------------------------------------
# firing and viewers
# ---------------------------------------------------------------------------------------------------------------
def test_emit_delay_and_count_fire_on_time():
    L = _particle(count=5, Lifetime=[2, 2])
    L["attributes"]["EmitDelay"] = 0.2
    R = _particle(name="R", Rate=20, Lifetime=[2, 2])
    R["attributes"] = {"EmitCount": 0, "EmitDuration": 0.5}
    doc = _doc([L, R])
    got = {}
    for T in (0.1, 0.3, 1.0):                                # Scene.run replays from the pre-roll: one scene per time
        scene = sim.Scene([(doc, None, 0.0)], _opts())
        scene.run([T], want_frames=False)
        burst, rate = scene.effects[0].layers
        got[T] = (burst.emitted, rate.emitted, rate.on)
    assert got[0.1] == (0, 2, True), got                     # 20/s from t 0: 2 by 0.1 s; the burst waits for 0.2 s
    assert got[0.3][0] == 5, got
    assert got[1.0] == (5, 10, False), got                   # Rate 20 for EmitDuration 0.5 s, then off


def test_copies_of_a_loop_layer_start_out_of_step():
    """recipe2luau's FxPhase and FxPlayer: copy i of n of a loop layer starts i / n of an emission period late."""
    R = _particle(name="R", parent=["A", "B"], Rate=2, Lifetime=[2, 2])
    R["attributes"], R["fire"] = {}, {"mode": "loop"}
    doc = _doc([R], atts=[_att("A"), _att("B", pos=(2, 0, 0))])
    got = {}
    for T in (0.2, 0.3):                                     # the period is 0.5 s: the second copy waits 0.25 s
        scene = sim.Scene([(doc, None, 0.0)], _opts())
        scene.run([T], want_frames=False)
        got[T] = tuple(lay.on for lay in scene.effects[0].layers)
    assert got == {0.2: (True, False), 0.3: (True, True)}, got
    B = _particle(name="B", parent=["A", "B"], count=3)      # a burst's copies fire together
    scene = sim.Scene([(_doc([B], atts=[_att("A"), _att("B", pos=(2, 0, 0))]), None, 0.0)], _opts())
    scene.run([0.05], want_frames=False)
    assert [lay.emitted for lay in scene.effects[0].layers] == [3, 3]


def test_viewers_and_x4():
    own = _particle(name="Own")
    own["attributes"]["Viewers"] = "owner"
    doc = _doc([own, _particle(name="All")])
    e = _eff(doc)
    assert [lay.name for lay in e.layers] == ["All"] and any("Own" in s for s in e.skipped)
    e2 = _eff(doc, viewer="owner", dim=True)
    assert not e2.layers and all("X4" in s for s in e2.skipped), e2.skipped
    e3 = _eff(_doc([own], meta={"dim": True}), viewer="owner", dim=True)
    assert [lay.name for lay in e3.layers] == ["Own"]


# ---------------------------------------------------------------------------------------------------------------
# look: drawn size, orientation, see-through parts
# ---------------------------------------------------------------------------------------------------------------
def _render_one(d, doc, t=0.1, **kw):
    p = _write(d, doc)
    scene, res, base = sim.simulate([(doc, str(p), 0.0)], _opts(**kw), times=[t])
    return res[0]["img"], base, scene


def test_drawn_width_is_size_mult_times_size():
    d = _tmp()
    try:
        _white_square(d)
        L = _particle()
        L["texture"] = {"file": WHITE_SQ}
        doc = _doc([L])
        f = 90 / math.tan(math.radians(35))                  # 320 x 180
        for mult in (1.0, 2.0):
            img, base, _ = _render_one(d, doc, size_mult=mult)
            x0, x1, y0, y1, _ = _bbox(img, base)
            assert abs((x1 - x0 + 1) - mult * f / 10) <= 1.5, (mult, x1 - x0 + 1, mult * f / 10)
            assert abs((y1 - y0 + 1) - mult * f / 10) <= 1.5
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_velocity_perpendicular_lies_across_the_velocity():
    d = _tmp()
    try:
        _white_square(d)
        L = _particle(Speed=[0.001, 0.001], Orientation="VelocityPerpendicular", Size=[[0, 2, 0], [1, 2, 0]])
        L["texture"] = {"file": WHITE_SQ}
        side = _render_one(d, _doc([L], cam=((0, 0, 10), (0, 0, 0))))
        pitch = math.atan2(6, 8)
        top = _render_one(d, _doc([L], cam=((0, 6, 8), (0, 0, 0))))
        bs, bt = _bbox(*side[:2]), _bbox(*top[:2])
        assert bs is None or bs[4].sum() < 0.1 * bt[4].sum()          # edge-on from the side
        w, h = bt[1] - bt[0] + 1, bt[3] - bt[2] + 1
        assert abs(h / w - math.sin(pitch)) < 0.12, (h / w, math.sin(pitch))   # a flat card, foreshortened
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_see_through_host_does_not_hide_particles_but_an_opaque_one_does():
    d = _tmp()
    try:
        _white_square(d)
        L = _particle(Size=[[0, 0.5, 0], [1, 0.5, 0]])
        L["texture"] = {"file": WHITE_SQ}
        centre = {}
        for tr in (0.75, 0.0):
            host = {"name": "Host", "size": [2, 2, 2], "Transparency": tr, "Color": "#303040",
                    "cframe": {"pos": [0, 0, 0]}}
            img, base, _ = _render_one(d, _doc([L], host=host))
            centre[tr] = float(img[90, 160].mean() - base[90, 160].mean())
        assert centre[0.75] > 0.3, centre      # the particle shows through a Transparency 0.75 part
        assert abs(centre[0.0]) < 1e-6, centre  # an opaque part hides it
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_flipbook_oneshot_steps_through_the_cells_over_life():
    L = _particle(FlipbookLayout="Grid2x2", FlipbookMode="OneShot", Lifetime=[1, 1])
    e = _eff(_doc([L]))
    lay = e.layers[0]
    lay.emit(1, 0.0)
    seen = []
    for k in range(60):
        seen.append(lay._frame_idx(0)[0])
        lay.step(1 / 60, k / 60)
    assert seen[0] == 0 and seen[-1] == 3 and sorted(set(seen)) == [0, 1, 2, 3], seen


# ---------------------------------------------------------------------------------------------------------------
# metrics, outputs, CLI
# ---------------------------------------------------------------------------------------------------------------
def test_frame_metrics_coverage_white_and_darker():
    plate = np.full((10, 10, 3), 0.5, np.float32)
    img = plate.copy()
    img[:2] = 1.0                   # 20 % white
    img[2:4] = 0.1                  # 20 % darker
    m, ch = sim.frame_metrics(img, plate)
    assert abs(m["coverage"] - 0.4) < 1e-9 and abs(m["white"] - 0.2) < 1e-9
    assert abs(m["darker"] - 0.5) < 1e-9, m


def test_cli_outputs_metrics_and_is_deterministic():
    d = _tmp()
    try:
        doc = _doc([_particle(count=6, Speed=[2, 4], SpreadAngle={"x": 60, "y": 60}, Lifetime=[0.4, 0.6])])
        p = _write(d, doc)
        runs = []
        for k in (1, 2):
            out = d / f"o{k}"
            rc = sim.main([str(p), "--out-dir", str(out), "--res", "320x180"])
            assert rc == 0
            m = json.loads((out / "t_metrics.json").read_text(encoding="utf-8"))
            for key in ("peakMs", "t50Ms", "t10Ms", "peakCoverage", "whiteMax", "darkerAtPeak", "liveMax",
                        "extentAtPeak", "pxPerStudAtAnchor", "curve", "settings"):
                assert key in m, key
            assert m["liveMax"] == 6 and m["settings"]["sizeMult"] == 2.0
            for f in ("t_strip.png", "t_peak.png", "t_phone.png"):
                assert (out / f).exists(), f
            assert Image.open(out / "t_phone.png").size == (640, 360)
            runs.append((out / "t_peak.png").read_bytes())
        assert runs[0] == runs[1]
        rc = sim.main([str(p), "--out-dir", str(d / "c"), "--res", "320x180", "--compare"])
        assert rc == 0 and (d / "c" / "t_compare.png").exists()
        m1 = json.loads((d / "c" / "t_x1_metrics.json").read_text(encoding="utf-8"))
        m2 = json.loads((d / "c" / "t_x2_metrics.json").read_text(encoding="utf-8"))
        assert m2["peakCoverage"] > 2.5 * m1["peakCoverage"], (m1["peakCoverage"], m2["peakCoverage"])
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_a_sheet_played_with_another_flipbook_layout_is_a_warning():
    from PIL.PngImagePlugin import PngInfo
    d = _tmp()
    try:
        info = PngInfo()
        info.add_text("vfx:layout", "2x2")
        Image.fromarray(np.full((64, 64, 4), 255, np.uint8), "RGBA").save(d / "kit.candy_bits.png", pnginfo=info)
        L = _particle()
        L["texture"] = {"role": "kit.candy_bits"}
        p = _write(d, _doc([L]))
        rc = sim.main([str(p), "--out-dir", str(d / "o"), "--res", "320x180", "--textures", str(d)])
        m = json.loads((d / "o" / "t_metrics.json").read_text(encoding="utf-8"))
        assert rc == 0 and any("2x2 sheet" in w for w in m["warnings"]), m["warnings"]
        assert m["textureFiles"] == ["kit.candy_bits.png"]
        L["props"]["FlipbookLayout"] = "Grid2x2"                     # played as the sheet it is: no warning
        p = _write(d, _doc([L]))
        sim.main([str(p), "--out-dir", str(d / "o2"), "--res", "320x180", "--textures", str(d)])
        m = json.loads((d / "o2" / "t_metrics.json").read_text(encoding="utf-8"))
        assert not any("sheet" in w for w in m["warnings"]), m["warnings"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_old_format_is_refused_with_exit_2():
    d = _tmp()
    try:
        p = _write(d, {"name": "old", "layers": []})
        rc = sim.main([str(p), "--out-dir", str(d / "o")])
        assert rc == 2
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_vfxpreview_sim_reads_v2_without_frames_and_old_format_still_needs_them():
    d = _tmp()
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    try:
        p = _write(d, _doc([_particle(count=3, Lifetime=[0.3, 0.3])]))
        r = subprocess.run([sys.executable, str(SCRIPTS / "vfxpreview.py"), "sim", str(p), "--out-dir", str(d / "o")],
                           capture_output=True, text=True, env=env)
        assert r.returncode == 0, r.stderr
        assert (d / "o" / "t_metrics.json").exists()
        old = _write(d, {"name": "old", "class": "feedback", "layers": []}, "old.json")
        r = subprocess.run([sys.executable, str(SCRIPTS / "vfxpreview.py"), "sim", str(old), "--out-dir", str(d / "p")],
                           capture_output=True, text=True, env=env)
        assert r.returncode == 2 and "--frames is required" in r.stderr, r.stderr
        r = subprocess.run([sys.executable, str(SCRIPTS / "vfxpreview.py"), "sim3d", str(p), "--out-dir", str(d / "q"),
                            "--res", "320x180", "--view", "close"], capture_output=True, text=True, env=env)
        assert r.returncode == 0 and (d / "q" / "t_peak.png").exists(), r.stderr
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
