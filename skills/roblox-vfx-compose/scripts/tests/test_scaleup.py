"""Tests for the 2026-10-03 scale-up (the user's decision on the real CameraRoll captures): the tier caps and floors,
the altar dice's brief band (a layer gone by 0.6 s may reach +8.5 studs) and the sign rule (ink over the ROLL /
PET SHOP signs is allowed in frames up to 600 ms; never over the RollTag, the odds text).

Run: python scripts/tests/test_scaleup.py   (or: python scripts/tests/run_all.py)
"""
import copy
import sys
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import fxlint  # noqa: E402

EXAMPLE = HERE.parents[1] / "references" / "examples" / "rare_pop_altar.json"
OUT = HERE / "fixtures" / "scaleup_case.json"      # a path outside templates/: the scene rules run


def base():
    return copy.deepcopy(F.load_json(EXAMPLE))


def layer(d, name):
    return next(L for L in d["layers"] if L["name"] == name)


def att(d, name):
    return next(a for a in d["attachments"] if a["name"] == name)


def lint_rows(d, **kw):
    return fxlint.lint(d, OUT, **kw)["rows"]


def band_row(d, where):
    r = [x for x in lint_rows(d) if x["rule"] == "X5" and "ink from" in x["value"] and x["where"] == where]
    assert len(r) == 1, r
    return r[0]


def ring_at(d, y, life, delay=0.0):
    """The worked example's JellyRing (no speed: its reach does not change with its life) raised to y."""
    att(d, "PopAtt")["pos"] = [0.0, y, 0.0]
    for n in ("JellyRing", "InkRing"):
        layer(d, n)["props"]["Lifetime"] = [life, life]
        if delay:
            layer(d, n)["attributes"]["EmitDelay"] = delay


def sim(**kw):
    m = {"peakMs": 100.0, "t50Ms": 300.0, "t10Ms": 380.0, "peakCoverage": 0.004, "whiteMax": 0.0, "liveMax": 5,
         "extentMax": {"studs": [6.0, 3.0], "H": [1.2, 0.6], "t_ms": 200.0}, "pxPerStudAtAnchor": 22.85,
         "keepouts": {"RollTag": {"contain": False, "pxWorst": 0, "gapPx1080": 40.0, "gapPxPhone": 13.0}},
         "curve": [{"t_ms": t, "coverage": c} for t, c in ((0, 0.001), (100, 0.004), (300, 0.002), (380, 0.0))],
         "settings": {"tier": "Rare", "camera": "CameraRoll at 22.5 studs (gameplay)", "viewport": [1280, 720],
                      "sizeMult": 2.0, "viewer": "spectator", "dim": False},
         "notDrawn": [], "warnings": [], "standIns": [], "skipped": []}
    m.update(kw)
    return m


def sim_rows(d, m, text):
    return [x for x in lint_rows(d, metrics=[m]) if x["gate"].startswith("SIM[") and text in x["gate"]]


# ---------------------------------------------------------------------------------------------
def test_the_new_numbers():
    assert F.SIZE_CAP == {"Press": 2.5, "Common": 2.5, "Rare": 5.0, "Epic": 7.5, "Legendary": 12.0, "Mythic": 15.0}
    assert F.TIER_EXTENT_H["Rare"] == 2.0 and F.TIER_EXTENT_H["Mythic"] == 6.0
    assert F.TIER_FLOOR_WIDTH["reward"]["Legendary"] == 2.1 and F.TIER_FLOOR_WIDTH["anticipation"]["Mythic"] == 1.9
    assert F.TIER_FLOOR_AREA == {"Rare": 5.6, "Epic": 11.0, "Legendary": 22.0, "Mythic": 34.0}
    sc = F.SCENES["altar.dice_centre"]
    assert sc["freeBand"] == (-0.5, 4.1) and sc["briefBand"] == (-0.5, 8.5) and sc["briefMs"] == 600.0


def test_brief_band_a_half_second_layer_may_reach_plus_7():
    d = base()
    ring_at(d, 5.5, 0.5)                                        # ink to +7.04, gone by 500 ms
    r = band_row(d, "JellyRing")
    assert r["status"] == "PASS", r
    assert float(r["value"].split(" to ")[1].split()[0]) >= 7.0 and "+7.18" in r["limit"] and "brief band" in r["limit"], r     # 8.5 minus the hop
    d["meta"]["event"] = {"name": "trigger", "origin": "trigger"}            # not at R: no hop, the whole +8.5
    assert "+8.5" in band_row(d, "JellyRing")["limit"]


def test_brief_band_a_one_second_layer_reaching_plus_7_fails():
    d = base()
    ring_at(d, 5.5, 1.0)                                        # the same ring alive to 1,000 ms: the free band
    r = band_row(d, "JellyRing")
    assert r["status"] == "FAIL" and "+2.78" in r["limit"] and "free band" in r["limit"], r
    d = base()
    ring_at(d, 5.5, 0.5, delay=0.2)                             # 0.2 + 0.5 s: its whole life ends at 700 ms
    r = band_row(d, "JellyRing")
    assert r["status"] == "FAIL" and "alive to 700 ms" in r["limit"], r
    d = base()
    ring_at(d, 4.0, 1.0)                                        # top about +5.6: inside the brief band's reach
    assert "end the layer's whole life by 600 ms" in band_row(d, "JellyRing")["note"]


def test_brief_band_never_under_the_odds_text():
    d = base()
    ring_at(d, 0.0, 0.3)                                        # brief, but its ink goes to -1.55
    r = band_row(d, "JellyRing")
    assert r["status"] == "FAIL" and "brief band" in r["limit"] and "-0.5" in r["limit"], r
    assert "RollTag" in r["note"]
    d = base()
    ring_at(d, 0.0, 1.0)
    assert band_row(d, "JellyRing")["status"] == "FAIL"


def test_a_stopped_loop_and_a_spurt_count_their_whole_life():
    d = base()
    L = layer(d, "JellyRing")
    L["attributes"] = {"EmitDuration": 0.3}                     # a spurt: Rate for 0.3 s, then 0.45 s of life
    L["props"]["Rate"] = 10
    assert "alive to 750 ms" in band_row(d, "JellyRing")["limit"]
    L["attributes"] = {}                                        # a loop with no stop: never brief
    L["fire"] = {"mode": "loop"}
    assert "a loop" in band_row(d, "JellyRing")["limit"]
    steps = d["firing"]["contract"]["steps"]
    steps.append({"t_ms": 100, "layer": "JellyRing", "action": "JellyRing.Enabled = false"})
    assert "a loop" in band_row(d, "JellyRing")["limit"]        # an off step with no start before it is no stop
    steps.insert(0, {"t_ms": 0, "layer": "JellyRing", "action": "JellyRing.Enabled = true"})
    r = band_row(d, "JellyRing")                                # on at 0, stopped at 100 ms: gone at 550
    assert "brief band: gone by 550 ms" in r["limit"], r


def test_a_loop_reset_then_started_is_never_stopped():
    """review P3: a reset to false at t 0, then Enabled = true at 100 ms and no stop: a loop, never brief."""
    d = base()
    ring_at(d, 5.5, 0.45)
    L = layer(d, "JellyRing")
    L["attributes"], L["fire"] = {}, {"mode": "loop"}
    L["props"]["Rate"] = 10
    steps = d["firing"]["contract"]["steps"]
    steps += [{"t_ms": 0, "layer": "JellyRing", "action": "JellyRing.Enabled = false (reset before the trigger)"},
              {"t_ms": 100, "layer": "JellyRing", "action": "JellyRing.Enabled = true"}]
    r = band_row(d, "JellyRing")
    assert r["status"] == "FAIL" and "a loop" in r["limit"] and "+2.78" in r["limit"], r
    steps.append({"t_ms": 120, "layer": "JellyRing", "action": "JellyRing.Enabled = false"})
    steps.append({"t_ms": 140, "layer": "JellyRing", "action": "JellyRing.Enabled = true"})     # on again: no stop
    assert "a loop" in band_row(d, "JellyRing")["limit"]
    steps.pop()
    assert "gone by 570 ms" in band_row(d, "JellyRing")["limit"]          # the last step is the stop at 120


def test_timescale_stretches_a_layers_life():
    """review P2: Lifetime 0.45 at TimeScale 0.5 lives 900 ms on the clock: the free band, not the brief band."""
    d = base()
    ring_at(d, 5.5, 0.45)
    assert band_row(d, "JellyRing")["status"] == "PASS"
    for n in ("JellyRing", "InkRing"):
        layer(d, n)["props"]["TimeScale"] = 0.5
    r = band_row(d, "JellyRing")
    assert r["status"] == "FAIL" and "alive to 900 ms" in r["limit"] and "+2.78" in r["limit"], r
    d["keepouts"] = [{"name": "RollSignText", "kind": "box", "center": [0, 5.5, 0], "size": [9, 2, 0.1]}]
    r = [x for x in lint_rows(d) if x["gate"] == "U0.1 keepout RollSignText" and x["where"] == "JellyRing"]
    assert r and r[0]["status"] == "FAIL", r
    sign = {"RollSignText": {"contain": False, "pxWorst": 140, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    late = [{"t_ms": t, "coverage": c} for t, c in ((0, 0.001), (100, 0.004), (700, 0.002), (1200, 0.001), (1300, 0.0))]
    r = sim_rows(d, sim(keepouts=dict(sim()["keepouts"], **sign), curve=late), "gap to RollSignText")
    assert r and r[0]["status"] == "FAIL", r


def test_a_sign_beside_the_dice_needs_the_last_ink_by_600_ms():
    """review P3b: the free band limits height only, so a long-lived layer inside it can cover the PET SHOP sign."""
    d = base()
    shop = {"PetShopSign": {"contain": False, "pxWorst": 30, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    late = [{"t_ms": t, "coverage": c} for t, c in ((0, 0.001), (100, 0.004), (450, 0.002), (900, 0.001), (1000, 0.0))]
    r = sim_rows(d, sim(keepouts=dict(sim()["keepouts"], **shop), curve=late), "gap to PetShopSign")
    assert r and r[0]["status"] == "FAIL" and "beside the dice" in r[0]["note"], r
    roll = {"RollSignText": {"contain": False, "pxWorst": 30, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    r = sim_rows(d, sim(keepouts=dict(sim()["keepouts"], **roll), curve=late), "gap to RollSignText")
    assert r and r[0]["status"] == "NEAR", r                   # the same layers clear the ROLL sign over the band


def test_a_late_beam_blocks_the_free_band_reading():
    """review P3b: every layer class counts; a Beam with no known end may be the one over the sign."""
    d = base()
    d["layers"].append({"name": "Ribbon", "role": "streak", "class": "Beam", "props": {"Width0": 1, "Width1": 1},
                        "attributes": {}, "fire": {"mode": "loop"}, "tag": "[Choice] test"})
    sign = {"RollSignText": {"contain": False, "pxWorst": 140, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    late = [{"t_ms": t, "coverage": c} for t, c in ((0, 0.001), (100, 0.004), (450, 0.002), (900, 0.001), (1000, 0.0))]
    m = sim(keepouts=dict(sim()["keepouts"], **sign), curve=late)
    r = sim_rows(d, m, "gap to RollSignText")
    assert r and r[0]["status"] == "FAIL", r
    d["firing"]["contract"]["steps"] += [{"t_ms": 0, "layer": "Ribbon", "action": "Ribbon.Enabled = true"},
                                         {"t_ms": 300, "layer": "Ribbon", "action": "Ribbon.Enabled = false"}]
    r = sim_rows(d, m, "gap to RollSignText")                   # the Beam is off at 300 ms: the ring and it covered
    assert r and r[0]["status"] == "NEAR" and "gone by 450 ms" in r[0]["note"], r


def test_only_a_reward_burst_may_cover_a_sign():
    """review 4: a build-up (spin-up) never takes the brief band nor a sign cover; the burst at R does, once."""
    d = base()
    d["meta"]["job"] = "spin-up before the reveal"
    d["meta"]["event"] = {"name": "trigger", "origin": "trigger"}
    ring_at(d, 5.5, 0.45)
    r = band_row(d, "JellyRing")
    assert r["status"] == "FAIL" and "free band" in r["limit"] and "+4.1" in r["limit"], r
    assert "end the layer's whole life" not in r["note"], r
    sign = {"RollSignText": {"contain": False, "pxWorst": 140, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    r = sim_rows(d, sim(keepouts=dict(sim()["keepouts"], **sign)), "gap to RollSignText")
    assert r and r[0]["status"] == "FAIL" and "a sign" not in r[0]["limit"], r
    d["keepouts"] = [{"name": "RollSignText", "kind": "box", "center": [0, 5.5, 0], "size": [9, 2, 0.1]}]
    r = [x for x in lint_rows(d) if x["gate"] == "U0.1 keepout RollSignText" and x["where"] == "JellyRing"]
    assert r and r[0]["status"] == "FAIL", r


def test_the_sign_pattern():
    for n in ("RollSign", "RollSignText", "roll_sign_text", "PetShopSign", "PET SHOP sign", "pet_shop_sign"):
        assert F.SIGN_KEEPOUT.search(n), n
    for n in ("RollTag", "PetShopEgg", "pet_shop_pet", "Design", "Signal", "PetShop", "AvatarFace"):
        assert not F.SIGN_KEEPOUT.search(n), n
    assert F.SIGN_ABOVE_BAND.search("roll_sign_text") and not F.SIGN_ABOVE_BAND.search("PetShopSign")


def test_the_ring_band_grows_with_the_tier():
    """review 5: the burst ring's upper limit is 5.6 x 1.8 = 10.08 at Legendary / Mythic (x 1.4 Rare, x 1.5 Epic)."""
    def ring_row(d):
        r = [x for x in lint_rows(d) if x["gate"] == "U4.1 peak Size in the role ladder" and x["where"] == "JellyRing"]
        assert len(r) == 1, r
        return r[0]
    d = base()
    L = layer(d, "JellyRing")
    L["role"] = "ring"
    L["props"]["Size"] = [[0, 0.5, 0], [0.3, 10.0, 0], [1, 10.0, 0]]
    d["meta"]["tiers"] = ["Legendary"]
    r = ring_row(d)
    assert r["status"] == "PASS" and "2.4-10.08" in r["limit"] and "x 1.8 at Legendary" in r["limit"], r
    d["meta"]["tiers"] = ["Rare"]
    r = ring_row(d)                                             # 10 > 5.6 x 1.4 = 7.84, under 1.5 x that
    assert r["status"] == "NEAR" and "2.4-7.84" in r["limit"], r
    d["meta"]["style"] = "pro"
    assert "2.4-5.6 " in ring_row(d)["limit"]                   # only Candy scales


def test_sign_cover_before_600_ms_is_a_near():
    d = base()
    sign = {"RollSignText": {"contain": False, "pxWorst": 140, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    keep = dict(sim()["keepouts"], **sign)
    r = sim_rows(d, sim(keepouts=keep), "gap to RollSignText")  # the default curve: the last ink is at 300 ms
    assert r and r[0]["status"] == "NEAR" and "300 ms" in r[0]["note"], r
    late = [{"t_ms": t, "coverage": c} for t, c in ((0, 0.001), (100, 0.004), (450, 0.002), (900, 0.001), (1000, 0.0))]
    r = sim_rows(d, sim(keepouts=keep, curve=late), "gap to RollSignText")
    # ink at 900 ms, but every layer alive then (CandyBits, SugarGlints) holds the free band: the ring covered it
    assert r and r[0]["status"] == "NEAR" and "gone by 450 ms" in r[0]["note"], r


def test_sign_cover_by_a_late_layer_fails():
    d = base()
    for a in ("FanR", "FanL"):                                  # the bits (alive to 900 ms) thrown up past +2.78
        att(d, a)["pos"][1] = 4.5
    sign = {"RollSignText": {"contain": False, "pxWorst": 140, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    late = [{"t_ms": t, "coverage": c} for t, c in ((0, 0.001), (100, 0.004), (450, 0.002), (900, 0.001), (1000, 0.0))]
    r = sim_rows(d, sim(keepouts=dict(sim()["keepouts"], **sign), curve=late), "gap to RollSignText")
    assert r and r[0]["status"] == "FAIL" and "after 600 ms" in r[0]["limit"], r


def test_the_odds_text_and_a_pet_shop_sign():
    d = base()
    over = {"RollTag": {"contain": False, "pxWorst": 49, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    r = sim_rows(d, sim(keepouts=over), "gap to RollTag")       # early, but the RollTag is never covered
    assert r and r[0]["status"] == "FAIL", r
    shop = {"PetShopSign": {"contain": False, "pxWorst": 30, "gapPx1080": 0.0, "gapPxPhone": 0.0}}
    r = sim_rows(d, sim(keepouts=dict(sim()["keepouts"], **shop)), "gap to PetShopSign")
    assert r and r[0]["status"] == "NEAR", r                   # the last ink is at 300 ms


def test_a_declared_sign_keepout_reads_the_layers_life():
    d = base()
    d["keepouts"] = [{"name": "RollSignText", "kind": "box", "center": [0, 5.5, 0], "size": [9, 2, 0.1]}]
    ring_at(d, 4.0, 0.5)
    r = [x for x in lint_rows(d) if x["gate"] == "U0.1 keepout RollSignText" and x["where"] == "JellyRing"]
    assert r and r[0]["status"] == "NEAR" and "gone by 500 ms" in r[0]["note"], r
    ring_at(d, 4.0, 1.0)
    r = [x for x in lint_rows(d) if x["gate"] == "U0.1 keepout RollSignText" and x["where"] == "JellyRing"]
    assert r and r[0]["status"] == "FAIL", r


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
