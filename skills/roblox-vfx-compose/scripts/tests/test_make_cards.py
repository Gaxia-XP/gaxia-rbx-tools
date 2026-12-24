"""Tests for make_cards.py helpers: twin inference, the study's `copies` semantics, and the Candy repair pass
(each repair clears its rule and is recorded in `fixes`).

Run: python scripts/tests/test_make_cards.py   (or: python scripts/tests/run_all.py)
"""
import copy
import sys
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import fxlint  # noqa: E402
import make_cards as M  # noqa: E402

FIX = HERE / "fixtures"


def layer(doc, name):
    return next(L for L in doc["layers"] if L["name"] == name)


def test_infer_twins_by_stem_then_texture():
    ls = [{"name": "Ring", "class": "ParticleEmitter", "texture": {"role": "kit.frosting_ring"}},
          {"name": "Ring2", "class": "ParticleEmitter", "texture": {"role": "kit.frosting_ring"}},
          {"name": "RingFC", "class": "ParticleEmitter", "texture": {"role": "kit.frosting_ring"}},
          {"name": "SwooshBody", "class": "ParticleEmitter", "texture": {"role": "kit.ribbon_swoosh"}},
          {"name": "SwooshUnderCopy", "role": "swoosh under-copy", "class": "ParticleEmitter",
           "texture": {"role": "kit.ribbon_swoosh"}},
          {"name": "Glow", "class": "ParticleEmitter", "texture": {"role": "kit.soft_halo"}}]
    M.infer_twins(ls)
    assert layer({"layers": ls}, "RingFC")["twinOf"] == "Ring"            # exact stem wins over Ring2
    assert layer({"layers": ls}, "SwooshUnderCopy")["twinOf"] == "SwooshBody"
    assert "twinOf" not in layer({"layers": ls}, "Glow")


def test_repair_pass_clears_its_rules_and_records_them():
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    g = layer(d, "GlintTail")
    g["props"]["LightEmission"] = 1.0                                      # R15 in a bright scene
    b = layer(d, "CandyBits")
    b["props"]["Drag"] = 2.0                                               # U3.3: Speed 24 > 5.2 x 2
    b["props"]["Acceleration"] = [0, -9, 0]                                # U3.5: Candy bits rise
    d["meta"]["reduced_motion"] = "keep"                                   # R16 on a reward
    d["provenance"] = {"fixes": []}
    before = {r["rule"] for r in fxlint.fails(fxlint.lint(d, FIX / "fixed_b1.json", card=True))}
    assert {"U3.3", "U3.5", "R15", "R16"} <= before, before
    d["firing"]["contract"]["preload"] = M.PRELOAD.format(name=d["meta"]["name"])     # R4: convert() writes it
    M.repair_card(d, FIX / "fixed_b1.json")
    fxlint.write_back(d, fxlint.lint(d, FIX / "fixed_b1.json", card=True))   # the derived block follows the repairs
    after = [r for r in fxlint.fails(fxlint.lint(d, FIX / "fixed_b1.json", card=True))
             if r["rule"] in ("U3.3", "U3.5", "R15", "R16", "R4", "U2.5", "TM3", "U9.5", "U4.1")]   # each repair clears its rule
    assert not after, [(r["rule"], r["where"]) for r in after]
    assert g["props"]["LightEmission"] == 0.3
    assert b["props"]["Drag"] >= 24 / 5.2 and b["props"]["Acceleration"] == [0, 4, 0]
    assert d["meta"]["reduced_motion"] == "hero_only"
    rules = {fx["rule"] for L in d["layers"] for fx in L.get("fixes") or []}
    assert {"R15", "U3.3", "U3.5"} <= rules, rules


def test_repairs_never_touch_a_pro_card():
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    d["meta"]["style"] = "pro"
    layer(d, "GlintTail")["props"]["LightEmission"] = 1.0
    M.repair_card(d, FIX / "fixed_b1.json")
    assert layer(d, "GlintTail")["props"]["LightEmission"] == 1.0


def test_kit_layout_fix_plays_each_kit_texture_as_drawn():
    """G13 (lead decision 2026-09-29): a variant sheet plays static, a sheet shown as one image takes the single-image
    variant, a texture note that names another shape takes a kit.x role at the layer's layout, any other layer takes
    the sheet's layout; every change is recorded."""
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    d["provenance"] = {"fixes": []}
    bits, glint = layer(d, "CandyBits"), layer(d, "GlintTail")
    bits["props"].update(FlipbookLayout="None", FlipbookMode="OneShot", FlipbookFramerate=[1, 1], FlipbookStartRandom=False)
    glint["texture"]["role"] = "kit.needle_twinkle"
    pe = {"class": "ParticleEmitter", "props": {"FlipbookLayout": "None", "FlipbookMode": "OneShot", "Lifetime": [0.4, 0.4]}}
    wisp = copy.deepcopy(dict(pe, name="Wisp", texture={"role": "kit.sugar_puff", "kind": "NEW wisp_8x8.png: 8x8 wisp"}))
    wisp["props"]["FlipbookLayout"] = "Grid8x8"
    swirl = copy.deepcopy(dict(pe, name="Swirl", texture={"role": "kit.frosting_ring", "kind": "swirl ring, single image"}))
    shock = copy.deepcopy(dict(pe, name="Shock", texture={"role": "kit.frosting_ring", "kind": "thin shock ring"}))
    d["layers"] += [wisp, swirl, shock]
    M._kit_layouts(d)
    b = bits["props"]
    assert (b["FlipbookLayout"], b["FlipbookMode"], b["FlipbookFramerate"], b["FlipbookStartRandom"]) == \
        ("Grid2x2", "Loop", [0, 0], True), b
    assert glint["texture"]["role"] == "kit.needle_twinkle.single"
    assert wisp["texture"]["role"] == "kit.x.floss_wisp" and wisp["props"]["FlipbookLayout"] == "Grid8x8"
    assert swirl["texture"]["role"] == "kit.x.swirl_ring" and swirl["props"]["FlipbookLayout"] == "None"
    assert shock["props"]["FlipbookLayout"] == "Grid4x4" and shock["texture"]["frames"] == 16
    assert not [L["name"] for L in d["layers"] if F.kit_layout_problem(L)]
    for L in (bits, glint, wisp, swirl, shock):
        assert any(fx["rule"] == "G13" for fx in L.get("fixes") or []), L["name"]


def test_ink_twin_repair_lands_at_the_view_opacity():
    """U7.3 repair: a twin at opacity 0.4 is scaled to peak at 0.65 (the curve's shape kept); a darkest-shade colour
    stays, #000000 becomes ink."""
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    d["provenance"] = {"fixes": []}
    base = layer(d, "Burst")
    base["props"]["Color"] = [[0, "#FF7AB6"], [1, "#FF7AB6"]]
    tw = copy.deepcopy(base)
    tw.update(name="BurstInk", role="ink twin of the burst", twinOf="Burst", rank="support")
    tw["props"]["Size"] = [[t, round(v * 1.3, 4)] for t, v, *_ in base["props"]["Size"]]
    tw["props"]["ZOffset"] = base["props"]["ZOffset"] - 0.2
    tw["props"]["Color"] = [[0, "#000000"], [1, "#000000"]]
    tw["props"]["Transparency"] = [[0, 0.6], [0.85, 0.6], [1, 1]]
    d["layers"].append(tw)
    M._ink_twin(d, tw, None)
    assert tw["props"]["Color"] == [[0, F.INK], [1, F.INK]]
    assert abs(F.peak_opacity(tw["props"]["Transparency"]) - F.TWIN_VIEW_OPACITY) < 1e-6
    assert F.seq_keys(tw["props"]["Transparency"])[-1][1] == 1                   # the fade-out end stays
    rows = [r for r in fxlint.lint(d, FIX / "fixed_b1.json")["rows"] if r["rule"] == "U7.3" and r["where"] == "BurstInk"]
    assert rows and rows[0]["status"] == "PASS", rows
    shade = F.darkest_shade("#FF7AB6")
    tw["props"]["Color"] = [[0, shade], [1, shade]]
    M._ink_twin(d, tw, None)
    assert tw["props"]["Color"] == [[0, shade], [1, shade]]


def _g2r1_doc():
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    d["provenance"] = {"fixes": []}
    return d


def test_window_repair_fires_on_the_first_frame():
    """TM2 repair: EmitDelay 0.08 -> 0 with Lifetime + 0.08 and the first share of the life hidden."""
    d = _g2r1_doc()
    g = layer(d, "GlintTail")
    g["attributes"]["EmitDelay"] = 0.08
    lo, hi = F.rng(g["props"]["Lifetime"])
    assert M._window(d, g, {"gate": "TM2 beat 1 fires on its first frame", "rule": "TM2"})
    assert g["attributes"]["EmitDelay"] == 0
    assert g["props"]["Lifetime"] == [round(lo + 0.08, 3), round(hi + 0.08, 3)]
    f = 0.08 / ((lo + hi) / 2 + 0.08)
    assert F.seq_at(g["props"]["Transparency"], f * 0.5, 0.0) == 1          # hidden while it waits
    assert F.seq_at(g["props"]["Transparency"], min(1.0, f + 0.02), 0.0) < 1
    assert not M._window(d, g, {"gate": "TM2", "rule": "TM2"})             # nothing left to move


def test_piece_repairs_envelope_tail_rotation_and_drag():
    d = _g2r1_doc()
    b, g = layer(d, "CandyBits"), layer(d, "GlintTail")
    assert M._envelope(d, b, {"rule": "U2.5"})
    pk = max(F.seq_keys(b["props"]["Size"]), key=lambda k: k[1])
    assert abs(pk[2] - 0.25 * pk[1]) < 1e-3                                # the envelope is 0.25 x the key
    g["props"]["Lifetime"] = [0.4, 0.6]
    assert M._tail(d, g, {"gate": "TM3 glint tail Lifetime spread", "rule": "TM3"})
    assert g["props"]["Lifetime"] == [0.2, 0.6]                            # 3x, the max kept
    g["props"]["Rotation"], g["props"]["RotSpeed"] = [0, 360], [-90, 90]
    assert M.directional(g) and M._rotation(d, g, {"rule": "U2.6b", "gate": ""})
    assert g["props"]["Rotation"] == [-15.0, 15.0] and g["props"]["RotSpeed"] == [-15.0, 15.0]
    b["props"]["Rotation"] = [0, 0]                                        # the bits sheet has no lit side
    assert M._rotation(d, b, {"rule": "U2.6", "gate": ""}) and b["props"]["Rotation"] == [0, 360]
    b["props"].update(Speed=[10, 10], Drag=5.0, Lifetime=[0.4, 0.9])       # t90 0.66 > Lifetime min 0.4
    assert M._drag(d, b, {"rule": "U3.3", "gate": "U3.3 t90 under both Drag readings"})
    assert b["props"]["Drag"] == 8.4 and abs(b["props"]["Speed"][1] / b["props"]["Drag"] - 2.0) < 0.01   # reach kept


def test_slot_repair_places_few_large_sprites():
    d = _g2r1_doc()
    L = layer(d, "Burst")
    att = F.layer_parents(L)[0]
    L["attributes"]["EmitCount"] = 3
    L["props"].update(Speed=[4, 8], Drag=6.0)
    n0 = len(d["attachments"])
    assert M._slots(d, L, {"gate": "U9.5 few large sprites take slots", "rule": "U9.5"})
    assert L["attributes"]["EmitCount"] == 1 and len(L["parent"]) == 3 and len(d["attachments"]) == n0 + 3
    new = [a for a in d["attachments"] if a["name"] in L["parent"]]
    base = next(a for a in d["attachments"] if a["name"] == att)
    rad = {round(F.v_len(F.v_sub(a["pos"], base["pos"])), 1) for a in new}
    assert rad <= {1.0, 1.1}, rad                                          # the throw's rest radius (6 / 6 = 1)
    assert not [r for r in fxlint.lint(d, FIX / "fixed_b1.json", card=True)["rows"]
                if r["rule"] == "U9.5" and r["status"] == "FAIL" and r["where"] == "Burst"]


def test_loop_repairs_detune_and_blink():
    d = _g2r1_doc()
    g = layer(d, "GlintTail")
    g["props"]["Lifetime"] = [1.0, 1.0]
    assert M._detune(d, g, {"gate": "TM5 Lifetime randomised", "rule": "TM5"}) and g["props"]["Lifetime"] == [0.7, 1.3]
    g["props"]["Size"] = [[0, 0], [0.15, 0.4], [0.85, 0.4], [1, 0]]
    assert M._blink(d, g, {"rule": "C2", "gate": ""})
    ks = F.seq_keys(g["props"]["Size"])
    assert min(k[1] for k in ks[1:-1]) <= 0.4 * 0.4 and max(k[1] for k in ks) == 0.4


def test_waivers_are_registered_with_reasons():
    assert M.WAIVERS
    for key, ws in M.WAIVERS.items():
        for rule, why, lay in ws:
            assert rule and len(why) >= 40 and lay, (key, rule)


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
