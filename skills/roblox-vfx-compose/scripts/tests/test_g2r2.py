"""Tests for the g2r2 lint rules (what the second fresh-agent round got wrong while every older row passed): one
change at a time to the worked example or to a starter card makes exactly the rule under test FAIL.

K6 the tier floor, TM3 stepped slots and "the tail follows the hero", X5 (no hop for a build-up, the anchor's tiers,
per-place layers), L4b (a hero behind the solid, the solid's sweep), C5 (eroding and colour-baked sheets), TM5b loop
piles, TM4 hero sweeps and static gathers, C2 for UI glints, one ZIndex per ray sheet, U10.5 FlipbookFramerate, the
new auto-unknowns, the SIM rows read from the sim's own metrics, and the builder's EmitDelayStep / FxPlaces.

Run: python scripts/tests/test_g2r2.py   (or: python scripts/tests/run_all.py)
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
OUT = HERE / "fixtures" / "g2r2_case.json"        # a path outside templates/: the copy's rules run
MANIFEST = HERE / "fixtures" / "test_manifest.json"


def base():
    return copy.deepcopy(F.load_json(EXAMPLE))


def card(rel):
    return copy.deepcopy(F.load_json(F.TEMPLATES / rel))


def layer(d, name):
    return next(L for L in d["layers"] if L["name"] == name)


def att(d, name):
    return next(a for a in d["attachments"] if a["name"] == name)


def rows(d, rule, status=None, text=None, **kw):
    out = []
    for r in fxlint.lint(d, OUT, **kw)["rows"]:
        blob = f"{r['gate']} | {r['value']} | {r['note']}"
        if r["rule"] == rule and (status is None or r["status"] == status) and (text is None or text in blob):
            out.append(r)
    return out


def fails(d, rule, text=None, **kw):
    return rows(d, rule, "FAIL", text, **kw)


def sim(**kw):
    """A sim metrics file as vfxpreview.py sim3d writes it (the keys fxlint reads)."""
    m = {"peakMs": 100.0, "t50Ms": 300.0, "t10Ms": 380.0, "peakCoverage": 0.004, "whiteMax": 0.0, "liveMax": 5,
         "extentMax": {"studs": [6.0, 3.0], "H": [1.2, 0.6], "t_ms": 200.0}, "pxPerStudAtAnchor": 22.85,
         "keepouts": {"RollTag": {"contain": False, "pxWorst": 0, "gapPx1080": 40.0, "gapPxPhone": 13.0}},
         "curve": [{"t_ms": t, "coverage": c} for t, c in ((0, 0.001), (100, 0.004), (300, 0.002), (380, 0.0))],
         "settings": {"tier": "Rare", "camera": "CameraRoll at 22.5 studs (gameplay)", "viewport": [1280, 720],
                      "sizeMult": 2.0, "viewer": "spectator", "dim": False},
         "notDrawn": [], "warnings": [], "standIns": [], "skipped": []}
    m.update(kw)
    return m


# ---------------------------------------------------------------------------------------------
def test_k6_a_rare_tier_keeps_its_size():
    d = base()
    # 2026-10-03 scale-up: the worked Rare ring (0.62 H) is now under Rare's 0.9 H floor
    assert fails(d, "K6", "hero width") and "0.9 H" in fails(d, "K6", "hero width")[0]["limit"]
    wing = copy.deepcopy(layer(d, "JellyRing"))                # a hero in parts: wings beside the dice
    wing.update(name="Wings", partOf="JellyRing", parent=["GlintSlot1", "GlintSlot3"])
    d["layers"].append(wing)
    assert rows(d, "K6", "PASS", "JellyRing, Wings") and not fails(d, "U12.1")     # one element, one hero
    d["layers"].remove(wing)
    d["meta"]["tiers"] = ["Legendary"]                         # the same small pop with a Legendary label (g2r2 b1)
    assert fails(d, "K6", "hero width") and "2.1 H" in fails(d, "K6", "hero width")[0]["limit"]   # 2026-10-03: was 1.4
    assert fails(d, "K6", "3 elements") and fails(d, "K6", "12 particles")
    j = layer(d, "JellyRing")
    j["props"]["Size"] = [[k[0], round(k[1] * 3.5, 3), 0] for k in j["props"]["Size"]]
    assert not fails(d, "K6", "hero width")                    # 2.17 H (the 2026-10-03 floor is 2.1): the size is back
    assert not rows(d, "K6", card=True)                        # a starter card is not a tier's moment yet
    d = base()
    d["meta"]["class"] = "feedback"
    assert not rows(d, "K6")                                   # a press or hit takes no tier floor


def test_k6_each_tier_steps_up():
    d = base()
    d["meta"]["tiers"] = ["Epic", "Legendary"]
    assert rows(d, "K6", "PASS", "Legendary steps up from Epic")       # the bits join at Legendary
    layer(d, "CandyBits")["tiers"] = ["Epic", "Legendary", "Mythic"]
    r = fails(d, "K6", "Legendary steps up from Epic")
    assert r and "a tint is not a tier" in r[0]["note"]


def test_k6_an_anticipation_takes_its_own_floor():
    d = card("energy.charge/candy.json")
    r = rows(d, "K6", text="tier floor: hero width")
    assert {x["gate"].rsplit("@", 1)[1] for x in r} == {"Epic", "Legendary", "Mythic"}
    assert all("anticipation" in x["limit"] for x in r)
    assert not rows(d, "K6", text="tier floor: particles")     # a build-up is <= 20 live (TM4): no particle floor


def test_tm3_slots_step_and_the_tail_follows_the_hero():
    d = base()
    g = layer(d, "SugarGlints")
    assert rows(d, "TM3", "PASS", "steps its slots") and rows(d, "TM3", "PASS", "follows the hero")
    assert not rows(d, "U10.3", "FAIL") and not rows(d, "TM2", "FAIL")     # stepped slots are not beats
    g["attributes"]["EmitDelayStep"] = 0.03
    assert fails(d, "TM3", "EmitDelayStep 30 ms")
    g["attributes"].pop("EmitDelayStep")
    assert fails(d, "TM3", "no EmitDelayStep")                 # placed glints with a random Lifetime: order by chance
    d = base()
    layer(d, "SugarGlints")["props"]["Lifetime"] = [0.3, 0.9]
    assert fails(d, "U2.4")                                    # a stepped tail keeps Lifetime max / min <= 2
    d = base()
    layer(d, "CandyBits")["attributes"]["EmitDelayStep"] = 0.08
    assert fails(d, "TM3", "is for a glint tail's slots")
    d = base()                                                 # every glint spikes while the ring is at full size
    g = layer(d, "SugarGlints")
    g["props"]["Lifetime"] = [0.12, 0.2]
    g["attributes"]["EmitDelayStep"] = 0.06
    r = fails(d, "TM3", "follows the hero")
    assert r and "last spike at 310 ms" in r[0]["value"] and "270 ms" in r[0]["value"]


def test_builder_writes_each_slot_its_own_delay_and_places():
    d = base()
    layer(d, "SugarGlints")["places"] = ["above", "shrunk"]
    _, readback = B.build(d, F.load_json(MANIFEST))
    mine = [r["attributes"] for r in readback if (r.get("attributes") or {}).get("FxLayer") == "SugarGlints"]
    assert sorted(a.get("EmitDelay", 0) for a in mine) == [0, 0.08, 0.16, 0.24], mine
    assert all("EmitDelayStep" not in a for a in mine)
    assert all(a.get("FxPlaces") == "above,shrunk" for a in mine)
    other = [r["attributes"] for r in readback if (r.get("attributes") or {}).get("FxLayer") == "CandyBits"]
    assert other and all("FxPlaces" not in a for a in other)


def test_x5_a_build_up_ends_before_the_hop():
    d = base()

    def bits():        # CandyBits lives to 900 ms: the free band (the ring, gone by 450 ms, takes the brief band)
        return [r for r in rows(d, "X5", text="ink from") if r["where"] == "CandyBits"][0]["limit"]
    assert "+2.78" in bits()
    d["meta"]["job"] = "anticipation (the spin-up before R)"
    d["meta"]["event"] = {"name": "Rolled", "origin": "R", "lead_ms": 600}
    assert "+4.1" in bits()                                            # it ends on R: the whole band


def test_x5_a_flat_card_is_measured_as_the_ellipse_it_shows():
    d = base()
    for n in ("JellyRing", "InkRing"):                         # a ring 7.4 studs wide: taller than the band
        layer(d, n)["props"]["Size"] = [[k[0], round(k[1] * 2.4, 3), 0] for k in layer(d, n)["props"]["Size"]]
    tall = [r for r in fails(d, "X5", "free band") if r["where"] == "JellyRing"]
    assert tall and "4.92" in tall[0]["value"]                 # facing the camera it is as tall as it is wide
    for n in ("JellyRing", "InkRing"):                         # the same ring lying flat, seen from CameraRoll
        layer(d, n)["props"].update(Orientation="VelocityPerpendicular", EmissionDirection="Top")
    assert not [r for r in fails(d, "X5", "free band") if r["where"] in ("JellyRing", "InkRing")]
    assert rows(d, "K6", "PASS", "hero width")                 # and it keeps its width


def test_x5_a_layer_plays_only_in_its_places():
    d = base()
    d["meta"]["tiers"] = ["Legendary"]
    d["anchor"] = {"kind": "follow", "ref": "PetPop", "follows": "PetRoot", "modes": ["above", "beside"]}
    d["solids"], d["existing"] = [], []
    assert len(fails(d, "X5", "place `beside`")) == 2
    for n in ("CandyBits", "SugarGlints"):                     # the wide layers stay out of the `beside` place
        layer(d, n)["places"] = ["above"]
    r = rows(d, "X5", text="place `beside`")
    assert r and all(x["where"] == "JellyRing" for x in r)
    assert "<= 0 " in r[0]["limit"]                            # ScreenFit builds the place at the minimum gap


def test_l4b_a_hero_behind_the_solid_shows_past_it():
    d = base()
    j = layer(d, "JellyRing")
    for n in ("JellyRing", "InkRing"):
        layer(d, n)["props"]["ZOffset"] = -0.5                 # behind the dice: the dice hides its middle
    r = fails(d, "L4b", "shows past the solid")
    assert r and "3.15" in r[0]["value"]
    j["props"]["Size"] = [[k[0], round(k[1] * 2.6, 3), 0] for k in j["props"]["Size"]]
    j["texture"]["ink"] = {"up": 0.35, "down": 0.35}           # a wide low ring: 4.03 studs to each side
    assert rows(d, "L4b", "PASS", "shows past the solid")
    assert not [x for x in fails(d, "X5") if x["where"] == "JellyRing"]


def test_l4b_small_sprites_keep_clear_of_the_spinning_dice():
    d = base()
    g = layer(d, "SugarGlints")
    assert not rows(d, "L4b", text="spinning")                 # in front of the dice (Z 6.3): nothing sweeps them
    g["props"]["ZOffset"] = -1.0
    assert rows(d, "L4b", "PASS", "spinning")                  # behind it, 4.0 studs out and more
    att(d, "GlintSlot1")["pos"] = [3.3, 0.3, 0.0]
    r = fails(d, "L4b", "spinning")
    assert r and "GlintSlot1 is 3.31" in r[0]["value"]         # inside the 3.45-stud sweep plus the sprite


def test_c5_sheets_end_by_their_frames():
    d = base()
    j = layer(d, "JellyRing")
    assert rows(d, "C5", "PASS", "not a fade")
    j["props"]["Transparency"] = [[0, 0, 0], [0.45, 0, 0], [0.68, 1, 0], [1, 1, 0]]     # g2r2 b2's fade
    assert fails(d, "C5", "partly transparent for 18%")
    d = base()
    j = layer(d, "JellyRing")
    j["texture"]["tint"] = False                               # a colour-baked sheet under a tint
    assert fails(d, "C5", "keeps Color white")
    j["props"]["Color"] = [[0, "#FFFFFF"], [1, "#FFFFFF"]]
    j.pop("tierProps")
    assert rows(d, "C5", "PASS", "keeps Color white")
    d = base()
    layer(d, "JellyRing")["attributes"]["EmitCount"] = 3       # three copies of one sheet, one Lifetime
    assert fails(d, "C5", "3 copies, Lifetime max / min 1")
    layer(d, "JellyRing")["props"]["Lifetime"] = [0.36, 0.47]
    assert not fails(d, "C5", "out of step")


def test_u105_flipbook_framerate_is_the_real_fps():
    d = base()
    assert rows(d, "U10.5", "PASS", "FlipbookFramerate")       # 35.6 fps, capped at the engine's 30
    layer(d, "JellyRing")["props"]["FlipbookFramerate"] = [1, 1]
    assert fails(d, "U10.5", "FlipbookFramerate")
    j = layer(d, "JellyRing")
    j["props"]["Lifetime"] = [0.8, 0.8]                        # 20 fps
    j["props"]["FlipbookFramerate"] = [20, 20]
    assert not fails(d, "U10.5", "FlipbookFramerate")


def test_u41_a_kit_bit_plays_at_the_size_it_is_drawn_for():
    d = base()                                                 # the example's crumbs are specks (kit.sugar_dot)
    assert not rows(d, "U4.1", None, "the kit draws")
    b = layer(d, "CandyBits")
    b["texture"]["role"] = "kit.candy_bits"                    # g2r2 b1: kit bits at Size 0.46-0.6 were ink crumbs
    assert fails(d, "U4.1", "the kit draws") and "0.65" in fails(d, "U4.1", "the kit draws")[0]["limit"]
    b["props"]["Size"] = [[0, 0.05, 0.01], [0.15, 0.65, 0.14], [0.7, 0.58, 0.12], [1, 0, 0]]
    assert rows(d, "U4.1", "PASS", "the kit draws")
    for c in ("burst.explosion/candy.json", "burst.ground/candy.json", "ground.T4/candy.json"):
        assert not fails(card(c), "U4.1", "the kit draws", card=True), c      # the cards: bigger bits or specks


def test_tm5b_loop_sprites_do_not_pile_up():
    d = card("body.anchor_aura/candy.json")
    assert not fails(d, "TM5b", card=True)
    layer(d, "FlankStar")["props"]["Rate"] = 1.0               # 1.95 live in one point slot
    assert fails(d, "TM5b", "1.95 live in FlankL", card=True)
    d = card("body.pet_aura/candy.json")                       # a mote layer in the twinkles' own box
    m = copy.deepcopy(layer(d, "Twinkles"))
    m.update(name="SugarMotes", role="sugar motes", roleClass="mote")
    m["props"].update(Size=[[0, 0, 0], [0.2, 0.1, 0.02], [1, 0, 0]], ZOffset=-0.4)
    m["texture"] = {"role": "kit.sugar_dot", "kind": "dot"}
    d["layers"].append(m)
    assert fails(d, "TM5b", "share a column", card=True)


def test_tm4_hero_sweeps_overlap_and_gathers_reach_past_the_dice():
    d = card("energy.charge/candy.json")
    assert not fails(d, "TM4", "sweeps overlap")
    s = copy.deepcopy(layer(d, "CollapseRing"))                # a second sweep of the hero that starts after a hole
    s.update(name="SwooshLead", role="lead sweep", partOf="TeaseStrands", tiers=["Epic", "Legendary", "Mythic"])
    s["attributes"] = {"EmitCount": 1, "EmitDelay": 0.0}
    s["props"]["Lifetime"] = [0.05, 0.05]
    s.pop("tierAttributes", None)
    s.pop("tierProps", None)
    d["layers"].append(s)
    r = fails(d, "TM4", "sweeps overlap")
    assert r and "SwooshLead shows" in r[0]["value"] and "TeaseStrands starts at" in r[0]["value"]
    d = card("energy.charge/candy.json")
    g = copy.deepcopy(layer(d, "CollapseRing"))                # static lines that shrink on a face of the dice
    g.update(name="Strands", role="converging sugar streaks", roleClass="streak", tiers=["Legendary", "Mythic"])
    g["props"].update(Size=[[0, 1.5, 0.3], [1, 0, 0]], Speed=[0, 0], ZOffset=4.4)
    g["texture"] = {"role": "kit.sugar_streak", "kind": "streak"}
    d["layers"].append(g)
    r = fails(d, "TM4", "static gather")
    assert r and "2.8" in r[0]["limit"]                        # the face (2.5) + 0.3 studs


def test_ui_glints_spike_and_ray_sheets_take_their_own_zindex():
    d = card("ui.pop/candy.json")
    assert rows(d, "C2", "PASS", "UI glint", card=True)
    layer(d, "PopSparks")["ui"]["sizeKeysH"] = [[0, 0], [0.2, 0.35], [1, 0]]
    assert fails(d, "C2", "peak at 20%", card=True)
    d = card("ui.rays/candy.json")
    assert not fails(d, "UI", card=True)
    layer(d, "RaysCounter")["props"]["ZIndex"] = 2
    assert fails(d, "UI", "Rays, RaysCounter at ZIndex 2", card=True)


def test_unknowns_of_a_copy():
    d = base()
    assert not fails(d, "UNK")
    d["unknowns"] = [u for u in d["unknowns"] if u["id"] != "S7.2"]
    assert fails(d, "UNK", "S7.2")
    need = fxlint.lint(card("body.pet_aura/candy.json"), OUT)["unknowns"]
    assert "E10" in need                                       # a loop's hero card: a quality cut must not blink it
    assert "S7.2" not in fxlint.lint(card("body.pet_aura/candy.json"), OUT, card=True)["unknowns"]


def test_sim_rows_read_the_sims_own_metrics():
    d = base()
    res = fxlint.lint(d, OUT, metrics=[sim()])
    srows = [r for r in res["rows"] if r["gate"].startswith("SIM[")]
    assert srows and all(r["status"] in ("PASS", "N/A") for r in srows), [(r["gate"], r["value"]) for r in srows
                                                                           if r["status"] not in ("PASS", "N/A")]
    assert not [r for r in res["rows"] if r["rule"] == "U12.3" and r["status"] == "N/A"]   # no white.json needed
    assert fails(d, "TM1", "t10", metrics=[sim(t10Ms=700.0)])
    assert fails(d, "TM1", "| never |", metrics=[sim(t10Ms=None)])
    assert fails(d, "U12.3", "20.00%", metrics=[sim(whiteMax=0.2)])
    # 2026-10-03: Rare's extent cap is 2.0 H (was 1.5)
    assert fails(d, "SIM", "K4 extent", metrics=[sim(extentMax={"studs": [11.0, 3.0], "H": [2.2, 0.6], "t_ms": 200.0})])
    assert fails(d, "SIM", "everything drawn", metrics=[sim(warnings=["X is a Grid2x2 sheet but the layer plays it"])])
    tight = {"RollTag": {"contain": False, "pxWorst": 0, "gapPx1080": 7.5, "gapPxPhone": 2.5}}
    assert fails(d, "X5", "gap to RollTag", metrics=[sim(keepouts=tight)])
    over = {"RollTag": {"contain": False, "pxWorst": 49, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    assert fails(d, "X5", "49 px inside", metrics=[sim(keepouts=over)])
    d["keepouts"] = [{"name": "RollTag", "kind": "box", "center": [0, -3, 0], "size": [7, 2.2, 0.1], "gap": False}]
    # gap false: a subject the effect frames. It may touch it, it never covers it
    assert not fails(d, "X5", "RollTag", metrics=[sim(keepouts=tight)])
    assert fails(d, "X5", "no cover of RollTag", metrics=[sim(keepouts=over)])
    d.pop("keepouts")
    assert fails(d, "K6", "ink at the peak", metrics=[sim(peakCoverage=0.001)])       # 1.8 studs^2 under Rare's 5.6
    assert rows(d, "SIM", "N/A", "metrics for this tier", metrics=[sim(settings=dict(sim()["settings"], tier="Epic"))])
    one = sim(settings=dict(sim()["settings"], sizeMult=1.0), peakCoverage=0.001)
    got = [r["gate"] for r in fxlint.fails(fxlint.lint(d, OUT, metrics=[sim(), one]))]  # the 1 x reading only NEARs
    assert got == ["K6 tier floor: hero width@Rare"], got      # (the example's ring, under the 2026-10-03 floor)
    old = fxlint.lint(d, OUT, metrics={"Rare": {"near_white_max": 0.5}})               # the old white.json still reads
    assert [r for r in old["rows"] if r["rule"] == "U12.3" and r["status"] == "FAIL"]


def test_sim_rows_of_a_loop_and_of_a_build_up():
    d = card("body.pet_aura/candy.json")
    m = sim(loop=True, loopCV=0.35, settings=dict(sim()["settings"], tier="Legendary"))
    r = [x for x in fxlint.lint(d, OUT, metrics=[m], tier="Legendary")["rows"] if "loop steadiness" in x["gate"]]
    assert r and r[0]["status"] == "FAIL" and r[0]["rule"] == "TM5"
    assert not [x for x in fxlint.lint(d, OUT, metrics=[m], tier="Legendary")["rows"] if "TM1" in x["gate"]]
    d = card("energy.charge/candy.json")                       # Legendary: lead 600 ms
    curve = [{"t_ms": t, "coverage": c} for t, c in ((0, 0.004), (150, 0.004), (300, 0.0), (450, 0.003), (590, 0.002),
                                                     (650, 0.0))]
    m = sim(curve=curve, settings=dict(sim()["settings"], tier="Legendary"))
    got = {x["gate"].split("] ")[1].split("@")[0]: x["status"]
           for x in fxlint.lint(d, OUT, metrics=[m], tier="Legendary")["rows"] if x["gate"].startswith("SIM[")}
    assert got["TM4 the build-up builds"] == "FAIL" and got["TM4 no hole in the build-up"] == "FAIL", got
    assert got["TM4 ends on R"] == "PASS" and "TM1 peak" not in got, got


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
