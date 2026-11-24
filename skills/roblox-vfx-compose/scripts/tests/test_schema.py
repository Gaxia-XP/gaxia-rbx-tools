"""Tests for recipe.schema.json + fxschema.py (S0 and the G1-G12 gates): the fixed fixtures and every starter card
are clean; each red fixture trips the gate its baseline case names.

Run: python scripts/tests/test_schema.py   (or: python scripts/tests/run_all.py)
"""
import copy
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import fxschema  # noqa: E402

FIX = HERE / "fixtures"


def findings(name):
    return fxschema.validate(F.load_json(FIX / f"{name}.json"))


def has(fs, gate, text):
    return any(f["gate"] == gate and text in f"{f['where']} {f['msg']}" for f in fs)


def test_schema_file_is_valid_json_schema():
    import jsonschema
    s = json.loads((HERE.parent / "recipe.schema.json").read_text(encoding="utf-8"))
    jsonschema.Draft202012Validator.check_schema(s)
    layer = s["$defs"]["layer"]["properties"]
    assert "partOf" in layer and "twinOf" in layer


def test_fixed_fixtures_are_clean():
    for n in ("fixed_b1", "fixed_b2", "fixed_b3", "fixed_b3_idle", "fixed_b4", "fixed_b4_ui"):
        fs = findings(n)
        assert not fs, f"{n}: {fs[:3]}"


def test_red_fixtures_trip_their_gates():
    assert has(findings("red_b1"), "G1", "B1_Rig")                  # b1 host incomplete
    assert has(findings("red_b2"), "G2", "axis")                    # b2 attachment table (no axes)
    assert has(findings("red_b3"), "G2", "axis")                    # b3 axes
    assert has(findings("red_b3"), "G1", "rot")                     # b3 host rot
    assert has(findings("red_b4"), "G2", "Model")                   # b4 M1: attachment under a Model


def test_every_starter_card_is_clean():
    idx = F.load_json(F.TEMPLATES / "INDEX.json")
    assert len(idx["cards"]) >= 92
    for c in idx["cards"]:
        fs = fxschema.validate(F.load_json(F.TEMPLATES / c["card"]))
        assert not fs, f"{c['card']}: {fs[:3]}"


def test_unknown_layer_key_is_refused():
    d = copy.deepcopy(F.load_json(FIX / "fixed_b1.json"))
    d["layers"][0]["FlipbookBlendFrames"] = True                    # C12: not a layer key (it lives in extra)
    assert any(f["gate"] == "S0" for f in fxschema.validate(d))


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
