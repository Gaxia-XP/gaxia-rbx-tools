"""Tests for the g2r1 lint rules (properties and placement the first fresh-agent round got wrong): the worked
example (references/examples/rare_pop_altar.json) passes all of them inside the altar scene, and one change to it
at a time makes exactly the rule under test FAIL. Also: loops (C2, TM5), anticipations (TM4), gathers (U3.4c),
follow-anchor places (X5 on PetPop), UI rays, and the builder's FxPhase.

Run: python scripts/tests/test_g2r1.py   (or: python scripts/tests/run_all.py)
"""
import copy
import sys
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import fxlint  # noqa: E402
import recipe2luau as B  # noqa: E402

EXAMPLE = HERE.parents[1] / "references" / "examples" / "rare_pop_altar.json"
OUT = HERE / "fixtures" / "g2r1_case.json"        # a path outside templates/: the scene rules run


def base():
    return copy.deepcopy(F.load_json(EXAMPLE))


def card(rel):
    return copy.deepcopy(F.load_json(F.TEMPLATES / rel))


def layer(d, name):
    return next(L for L in d["layers"] if L["name"] == name)


def rows(d, rule, status=None, text=None, **kw):
    out = []
    for r in fxlint.lint(d, OUT, **kw)["rows"]:
        blob = f"{r['gate']} | {r['value']} | {r['note']}"
        if r["rule"] == rule and (status is None or r["status"] == status) and (text is None or text in blob):
            out.append(r)
    return out


def fails(d, rule, text=None, **kw):
    return rows(d, rule, "FAIL", text, **kw)


def test_the_worked_example_passes_inside_the_scene():
    d = base()
    res = fxlint.lint(d, EXAMPLE)
    # 2026-10-03 scale-up: the example's 0.62 H ring is under Rare's new 0.9 H floor; that is its only fail
    got = [(r["rule"], r["gate"], r["where"]) for r in fxlint.fails(res)]
    assert got == [("K6", "K6 tier floor: hero width@Rare", "JellyRing")], got
    for rule in ("X5", "X1", "U9.4", "L4", "U5.5", "TM1", "TM2", "TM3", "C1", "U2.5", "U2.6b", "R4", "U3.3"):
        assert any(r["rule"] == rule and r["status"] == "PASS" for r in res["rows"]), rule


def test_u55_the_dice_needs_z_4_3():
    d = base()
    layer(d, "JellyRing")["props"]["ZOffset"] = 3.8          # over CameraRoll's 3.69, under any camera's 4.22
    assert fails(d, "U5.5", "Z 3.8")
    layer(d, "JellyRing")["props"]["ZOffset"] = -0.5         # behind: the solid hides its middle
    assert not fails(d, "U5.5")


def test_u25_pieces_need_an_envelope():
    d = base()
    b = layer(d, "CandyBits")
    b["props"]["Size"] = [[k[0], k[1], 0] for k in b["props"]["Size"]]
    b["attributes"]["EmitCount"] = 4
    assert fails(d, "U2.5", "0 x peak")


def test_tm3_a_glint_tail_spreads_its_lifetime():
    d = base()                                                 # a thrown tail: one attachment, EmitCount 4, no steps
    g = layer(d, "SugarGlints")
    g["parent"] = "GlintSlot1"
    g["attributes"] = {"EmitCount": 4}
    g["props"]["Lifetime"] = [0.4, 0.6]
    assert fails(d, "TM3", "1.5x")
    g["props"]["Lifetime"] = [0.25, 1.0]                       # 4x: U2.4's cap for a thrown tail
    assert not fails(d, "TM3") and not fails(d, "U2.4")


def test_c1_and_tm1_the_hero_is_opaque_from_its_seed_frame():
    d = base()
    j = layer(d, "JellyRing")
    j["props"]["Transparency"] = [[0, 0.2, 0], [0.75, 0.2, 0], [1, 1, 0]]
    assert fails(d, "C1", "peak opacity 0.8")
    j["props"]["Transparency"] = [[0, 1, 0], [0.1, 0, 0], [0.75, 0, 0], [1, 1, 0]]
    assert fails(d, "TM1", "opacity 0 at birth") and not fails(d, "C1")


def test_u95_large_sprites_are_placed():
    d = base()
    g = layer(d, "SugarGlints")
    g["parent"] = "PopAtt"
    g["attributes"]["EmitCount"] = 6
    g["props"].update(Speed=[8, 12], Drag=6, SpreadAngle={"x": 360, "y": 360},
                      Size=[[0, 0, 0], [0.2, 1.5, 0.3], [1, 0, 0]])
    assert fails(d, "U9.5", "6 sprites of Size 1.5")
    assert fails(d, "U4.1", "1.5")                             # K3: a tail glint is 0.5-0.95 (NEAR to 1.43)
    d = base()                                                 # slots that overlap at one depth
    for a in d["attachments"]:
        if a["name"].startswith("GlintSlot"):
            a["pos"] = [a["pos"][0] * 0.02 + 4.6, a["pos"][1], 0.0]
    assert fails(d, "U9.5", "at one depth")


def test_l4_the_dice_stays_visible():
    d = base()
    next(a for a in d["attachments"] if a["name"] == "PopAtt")["pos"] = [0.0, 0.0, 0.0]
    j = layer(d, "JellyRing")
    j["props"]["Size"] = [[k[0], round(k[1] * 2.4, 3), 0] for k in j["props"]["Size"]]
    assert fails(d, "L4", "the solid stays visible")
    j["texture"]["hole"] = 0.99                               # a ring drawn hollow past the silhouette
    assert not fails(d, "L4", "the solid stays visible")
    d = base()
    layer(d, "CandyBits")["parent"] = "PopAtt"                 # born inside the dice, 1.2 studs from its centre
    assert fails(d, "L4", "rest outside the solid")


def test_r4_x1_u94_the_scene_contract():
    d = base()
    d["firing"]["contract"].pop("preload")
    assert fails(d, "R4")
    d = base()
    d["existing"][0]["status"] = "kept"
    assert fails(d, "X1", "SparkleShell")
    d["existing"] = []
    assert len(fails(d, "X1", "not listed")) == 2
    d = base()
    d["firing"]["contract"]["steps"] = [s for s in d["firing"]["contract"]["steps"] if "SparkleShell" not in s["action"]]
    assert fails(d, "X1", "paused needs a contract step")
    d = base()
    d["anchor"]["kind"] = "world"
    d["anchor"].pop("follows")
    assert fails(d, "U9.4")
    d = base()
    d["host"]["facing"] = "anchor"                             # would spin with the dice
    assert fails(d, "U9.4")


def test_x5_the_free_band():
    d = base()
    next(a for a in d["attachments"] if a["name"] == "PopAtt")["pos"] = [0.0, 0.0, 0.0]
    r = fails(d, "X5", "ink from -1.55")
    # the ring is gone by 450 ms: the brief band, 8.5 minus the hop's 1.32 overshoot (2026-10-03)
    assert r and r[0]["where"] == "JellyRing" and "+7.18" in r[0]["limit"] and "brief band" in r[0]["limit"]
    bits = [x for x in rows(d, "X5", text="ink from") if x["where"] == "CandyBits"]
    assert "+2.78" in bits[0]["limit"]                                         # alive to 900 ms: 4.1 minus the hop
    d["meta"]["event"] = {"name": "trigger", "origin": "trigger"}             # not at R: no hop
    assert "+8.5" in rows(d, "X5", text="ink from")[0]["limit"]
    assert "+4.1" in [x for x in rows(d, "X5", text="ink from") if x["where"] == "CandyBits"][0]["limit"]
    d = base()
    layer(d, "JellyRing")["texture"]["ink"] = {"down": 0.0}                    # an upper arc: no ink below centre
    next(a for a in d["attachments"] if a["name"] == "PopAtt")["pos"] = [0.0, -0.4, 0.0]
    assert not fails(d, "X5", "JellyRing") and not [r for r in fails(d, "X5") if r["where"] == "JellyRing"]
    d = base()
    assert not fails(d, "X5", card=True) and rows(d, "X5", "N/A", card=True)   # a starter card: run on the copy


def test_tm2_co1_u26b_u33():
    d = base()
    layer(d, "SugarGlints")["attributes"].pop("EmitDelayStep")  # (a stepped tail is not a beat: TM3 judges it)
    for name in ("CandyBits", "SugarGlints"):                  # two of the three elements wait 80 ms
        layer(d, name)["attributes"]["EmitDelay"] = 0.08
        next(s for s in d["firing"]["contract"]["steps"] if s["layer"] == name)["t_ms"] = 80
    r = fails(d, "TM2")
    assert r and "1 of 3" in r[0]["value"]
    d = base()
    layer(d, "CandyBits")["props"]["Color"] = [[0, "#FFE98A"], [1, "#FF9F1C"]]
    assert fails(d, "CO1")
    d = base()
    layer(d, "SugarGlints")["props"]["Rotation"] = [0, 360]
    assert fails(d, "U2.6b")
    layer(d, "SugarGlints")["texture"]["directional"] = False
    assert not fails(d, "U2.6b")
    d = base()
    layer(d, "CandyBits")["props"]["Lifetime"] = [0.5, 1.0]    # t90 0.639 s (half-life) is inside the max, past the min
    assert fails(d, "U3.3", "0.443 / 0.639")


def test_c2_tm5_loops():
    d = card("ground.T7/candy.json")
    assert not fails(d, "C2") and not fails(d, "TM5")
    t = layer(d, "Twinkle")
    t["props"]["Size"] = [[0, 0, 0], [0.15, 0.32, 0], [0.85, 0.32, 0], [1, 0, 0]]
    assert fails(d, "C2", "0.7")                               # holds its size for 0.70 of its life: a dot
    t["props"]["Squash"] = [[0, 0, 0], [0.5, -2, 0], [1, 0, 0]]
    assert not fails(d, "C2")                                  # a Squash blink is a twinkle
    t["props"]["Lifetime"] = [1.6, 2.2]
    assert fails(d, "TM5", "1.38")


def test_tm4_an_anticipation_builds_to_r():
    d = card("energy.charge/candy.json")
    tm4 = rows(d, "TM4")
    assert tm4 and all(r["status"] == "PASS" for r in tm4), [(r["gate"], r["value"]) for r in tm4 if r["status"] != "PASS"]
    assert {r["gate"].rsplit("@", 1)[1] for r in tm4} == {"Epic", "Legendary", "Mythic"}     # each tier's own lead
    assert not rows(d, "U10.3")                                # the beat rule is not for a build-up
    e = copy.deepcopy(d)
    e["meta"]["event"].pop("lead_ms")
    assert fails(e, "TM4", "lead_ms missing")
    e = copy.deepcopy(d)
    layer(e, "TeaseStrands")["attributes"]["EmitDuration"] = 0.6
    assert fails(e, "TM4", "past R")
    e = copy.deepcopy(d)
    layer(e, "TeaseStrands")["attributes"].update(EmitDelay=0.0, EmitDuration=0.1)
    layer(e, "TeaseStrands")["tierAttributes"] = {}
    assert fails(e, "TM4", "the build-up")                     # empty before R, and front-loaded


def test_u34c_a_gather_arrives_from_all_round():
    d = base()
    g = copy.deepcopy(layer(d, "CandyBits"))
    g.update(name="GatherMotes", role="motes gathering into the dice", roleClass="mote", motion="converge")
    g["props"].update(Speed=[2, 2], Drag=6, Lifetime=[0.4, 0.4], Size=[[0, 0.3, 0.06], [1, 0, 0]],
                      EmissionDirection="Left")
    gate = d["attachments"][1]                                 # gates 6 studs out: 2.31 studs from the dice's edge
    d["attachments"] += [dict(copy.deepcopy(gate), name=n, pos=p) for n, p in
                         (("GateR", [6.0, 0.0, 0.0]), ("GateL", [-6.0, 0.0, 0.0]), ("GateUp", [0.0, 6.0, 0.0]),
                          ("GateDown", [0.0, -6.0, 0.0]))]
    g["parent"] = ["GateR", "GateL"]
    d["layers"].append(g)
    assert fails(d, "U3.4c", "travels 0.3")                    # parks short of the core
    assert fails(d, "U3.4c", "largest empty sector 180")       # two facing gates read as one line
    g["props"].update(Speed=[9, 9], Drag=0, Lifetime=[0.3, 0.3])
    g["parent"] = ["GateR", "GateL", "GateUp", "GateDown"]
    assert not fails(d, "U3.4c")


def test_x5_places_of_a_follow_anchor():
    d = base()
    d["anchor"] = {"kind": "follow", "ref": "PetPop", "follows": "PetRoot"}
    d["solids"], d["existing"] = [], []
    assert fails(d, "X5", "anchor.modes missing")
    assert fails(d, "X5", "the anchor's tiers")                # the PetPop exists at Legendary and Mythic only
    d["meta"]["tiers"] = ["Legendary"]
    assert not fails(d, "X5", "the anchor's tiers")
    d["anchor"]["modes"] = ["above", "beside"]
    r = fails(d, "X5", "place `beside`")
    assert len(r) == 2 and {x["where"] for x in r} <= {"CandyBits", "SugarGlints"}   # left and right pass the canvas
    d["anchor"]["modes"] = ["above"]
    assert not fails(d, "X5")
    d["anchor"]["modes"] = ["lowered"]
    assert fails(d, "X5", "place `lowered`")                   # the ring's top passes the canvas top


def test_ui_rays_show_past_the_hero():
    d = card("ui.rays/candy.json")
    assert not fails(d, "UI") and not fails(d, "R3")
    assert rows(d, "R3", "NEAR", "rays under the card")        # sized by what shows, not by backdrop mass
    r = layer(d, "Rays")
    r["ui"]["sizeKeysH"] = [[0, 0.6], [0.16, 1.48], [0.3, 1.44], [1, 1.44]]
    assert fails(d, "UI", "rim 0.134")
    r = layer(card("ui.rays/candy.json"), "Rays")
    d = card("ui.rays/candy.json")
    layer(d, "Rays")["ui"]["transparencyKeys"] = [[0, 1], [0.02, 0.3], [0.2, 0.55], [1, 0.55]]
    assert fails(d, "UI", "held 0.45")


def test_builder_phases_the_copies_of_a_loop():
    """TM5: copies of one loop layer start out of step: copy i of n carries FxPhase i / n (FxPlayer waits
    FxPhase / Rate); a burst layer's copies carry none."""
    d = card("body.limb_aura/candy.json")
    _, readback = B.build(d, F.load_json(HERE / "fixtures" / "test_manifest.json"))

    def phases(name):
        return sorted(r["attributes"]["FxPhase"] for r in readback
                      if (r.get("attributes") or {}).get("FxLayer") == name and "FxPhase" in r["attributes"])
    n = len(layer(d, "AuraLight")["parent"])
    assert phases("AuraLight") == [round(i / n, 4) for i in range(n)], phases("AuraLight")
    assert phases("Sparkles") == [] and phases("FloorSwirl") == []        # a burst; a single instance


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
