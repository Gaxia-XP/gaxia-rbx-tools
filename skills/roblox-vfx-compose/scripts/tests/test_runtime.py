"""Tests for runtime/FxPlayer.luau and runtime/FxPlayerExample.client.luau: the Luau checker (luau-lsp with the
Roblox definitions) finds no error or warning; every attribute FxPlayer reads is one recipe2luau writes; the
example plays starter cards that exist.

Run: python scripts/tests/test_runtime.py   (or: python scripts/tests/run_all.py)
"""
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True           # the skill folder syncs over Google Drive: no __pycache__
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import fxcommon as F  # noqa: E402
import recipe2luau as B  # noqa: E402

RUNTIME = HERE.parents[1] / "runtime"
PLAYER = RUNTIME / "FxPlayer.luau"
EXAMPLE = RUNTIME / "FxPlayerExample.client.luau"


def test_runtime_files_exist_and_are_strict():
    for p in (PLAYER, EXAMPLE):
        text = p.read_text(encoding="utf-8")
        assert text.startswith("--!strict"), p.name
        assert "\r" not in text, f"{p.name} has CRLF line ends"


def test_luau_check():
    res = B.luau_check(RUNTIME)
    if not res["ran"]:
        print(f"      luau check not run: {res['checker']} (no checker installed: syntax unchecked)")
        return
    assert res["ok"], res["errors"][:10]
    assert not res["warnings"], res["warnings"][:10]
    print(f"      {res['checker']}: 0 errors, 0 warnings")


def test_every_attribute_read_is_written():
    read = set(re.findall(r'"(Fx[A-Za-z0-9]+)"', PLAYER.read_text(encoding="utf-8")))
    written = set(re.findall(r'["\'](Fx[A-Za-z0-9]+)["\']', (HERE.parent / "recipe2luau.py").read_text(encoding="utf-8")))
    assert read and not (read - written), sorted(read - written)
    for a in ("Viewers", "Motion"):                       # plain layer attributes the gates read
        assert f'"{a}"' in PLAYER.read_text(encoding="utf-8")


def test_time_scale_stretches_every_wall_clock():
    """FxPlayer.timeScale (slow motion for captures) defaults to 1, and every wall-clock wait or tween in the
    firing and cleanup code goes through the slow factor, so a slowed effect keeps its beats in step."""
    text = PLAYER.read_text(encoding="utf-8")
    assert re.search(r"^FxPlayer\.timeScale = 1 ", text, re.M), "FxPlayer.timeScale must default to 1"
    delays = [line.strip() for line in text.splitlines() if "task.delay(" in line]
    unscaled = [d for d in delays if "slow" not in d and "task.delay(tail + FxPlayer.CLEANUP_MARGIN" not in d]
    assert delays and not unscaled, unscaled
    assert "TweenInfo.new(time * slow," in text and "delay * slow)" in text
    assert "(os.clock() - startedAt) * timeScale" in text           # UI keys run on effect time
    for prop in ("d.TimeScale *= timeScale", "d.Lifetime *= slow", "d.TextureSpeed *= timeScale"):
        assert prop in text, prop


def test_a_loop_primes_one_particle_when_it_turns_on():
    # the engine emits a Rate layer's first particle only 1 / Rate after Enabled (2 s at Rate 0.5): a loop
    # with no EmitCount gets one :Emit(1) when its copy turns on, so it shows at once, still staggered by FxPhase
    text = PLAYER.read_text(encoding="utf-8")
    body = text[text.index("local function fireEmitter("):text.index("local function fireWindow(")]
    on = body[body.index("e.Enabled = true"):]
    on = on[:on.index("end)")]
    assert 'mode == "loop"' in on and "e:Emit(1)" in on and "count == 0" in on, on


def test_a_ui_effect_in_a_screengui_subtracts_its_origin():
    # in Play an IgnoreGuiInset ScreenGui starts at (0, -inset) in AbsolutePosition space and an inset layer at 0:
    # a UI effect parented straight to a ScreenGui must subtract that origin, or it lands one top-bar inset high
    text = PLAYER.read_text(encoding="utf-8")
    body = text[text.index("local function place()"):]
    body = body[:body.index("hostGui.Position =")]
    assert 'parentGui:IsA("GuiBase2d")' in body and "AbsoluteSize * 0.5 - origin" in body, body
    assert 'parentGui:IsA("GuiObject")' not in body, body


def test_a_layer_destroyed_with_its_holder_is_not_kept():
    # dropping a holder layer destroys the layers inside it: they must not count as kept, or play() builds an empty
    # host instead of returning nil (the reduced-motion reveal in Studio, 2026-10-04)
    text = PLAYER.read_text(encoding="utf-8")
    body = text[text.index("-- per-layer gates"):text.index("-- budget guard")]
    assert "IsDescendantOf(clone)" in body, body


def test_example_plays_existing_cards():
    names = {c["name"] for c in F.load_json(F.TEMPLATES / "INDEX.json")["cards"]}
    used = set(re.findall(r'"([a-z0-9_]+_(?:candy|pro))"', EXAMPLE.read_text(encoding="utf-8")))
    assert used and used <= names, sorted(used - names)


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
