// playtest input: VirtualInput first, the OS mouse and keyboard second (lib/input-route.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInput, virtualPlan, osBlocker, guiPath } from "../lib/input-route.mjs";
import { translate } from "../lib/actions.mjs";

// deps that record what each route was asked to do
function routes({ fail = [] } = {}) {
  const virtualCalls = [];
  const osCalls = [];
  return {
    virtualCalls,
    osCalls,
    deps: {
      virtual: async (tool, args) => {
        virtualCalls.push({ tool, args });
        const f = fail[virtualCalls.length - 1];
        return f ? { ok: false, error: f } : { ok: true, text: `${tool} ok` };
      },
      os: (actions) => {
        osCalls.push(actions);
        return { ok: true, executed: actions.length };
      },
    },
  };
}

test("playtest input passes mode on, and each action checks its own modes", () => {
  assert.deepEqual(translate("playtest", { action: "input", actions: [{ type: "wait" }] }), { kind: "local", op: "input", args: { actions: [{ type: "wait" }] } });
  assert.equal(translate("playtest", { action: "input", actions: [{ type: "wait" }], mode: "os" }).args.mode, "os");
  assert.match(translate("playtest", { action: "input", actions: [{ type: "wait" }], mode: "start_play" }).error, /mode is virtual or os/);
  assert.match(translate("playtest", { action: "start", mode: "virtual" }).error, /mode is start_play or run_server/);
  assert.match(translate("playtest", { action: "run", code: "return 1", mode: "os" }).error, /mode is start_play or run_server/);
  assert.equal(translate("playtest", { action: "start" }).payload.mode, "start_play");
});

test("gui paths start where the official tools want them", () => {
  assert.equal(guiPath("PlayerGui.Shop.Buy"), "LocalPlayer.PlayerGui.Shop.Buy");
  assert.equal(guiPath("StarterGui.Shop.Buy"), "LocalPlayer.PlayerGui.Shop.Buy");
  assert.equal(guiPath("Shop.Buy"), "LocalPlayer.PlayerGui.Shop.Buy");
  assert.equal(guiPath("LocalPlayer.PlayerGui.Hud"), "LocalPlayer.PlayerGui.Hud");
  assert.equal(guiPath("Workspace.Sign.SurfaceGui.Button"), "Workspace.Sign.SurfaceGui.Button");
});

test("the virtual plan groups keyboard and mouse steps in order", () => {
  const { groups } = virtualPlan([
    { type: "key_press", key: "E" },
    { type: "key_hold", key: "W", duration: 12 },
    { type: "wait", duration: 0.2 },
    { type: "mouse_click", gui: "PlayerGui.Shop.Buy" },
    { type: "scroll", gui: "PlayerGui.Shop.List", amount: -2 },
    { type: "text", text: "hello" },
    { type: "key_press", key: "Enter" },
  ]);
  assert.deepEqual(groups.map((g) => g.tool), ["user_keyboard_input", "user_mouse_input", "user_keyboard_input"]);
  assert.deepEqual(groups[0].actions, [
    { action: "keyPress", key_code: "E" },
    { action: "keyDown", key_code: "W" }, { action: "wait", wait_time_ms: 10000 }, { action: "wait", wait_time_ms: 2000 }, { action: "keyUp", key_code: "W" },
    { action: "wait", wait_time_ms: 200 },
  ]);
  assert.deepEqual(groups[1].actions, [
    { action: "mouseButtonClick", mouse_button: "left", instance_path: "LocalPlayer.PlayerGui.Shop.Buy" },
    { action: "moveTo", instance_path: "LocalPlayer.PlayerGui.Shop.List" },
    { action: "scrollDown" }, { action: "wait", wait_time_ms: 50 }, { action: "scrollDown" },
  ]);
  assert.deepEqual(groups[2].actions, [{ action: "textInput", text_inputs: "hello" }, { action: "keyPress", key_code: "Return" }]);
});

test("screen x/y and the middle button can't be virtual; game-view x/y can with mode virtual", () => {
  assert.match(virtualPlan([{ type: "mouse_click", x: 10, y: 20 }]).reason, /screen pixels/);
  assert.match(virtualPlan([{ type: "mouse_click", gui: "A", button: "middle" }]).reason, /middle/);
  assert.match(virtualPlan([{ type: "mouse_drag", from_x: 1, from_y: 1, to_x: 5, to_y: 5 }]).reason, /mouse_drag/);
  const v = virtualPlan([{ type: "mouse_drag", from_x: 1, from_y: 2, to_x: 5, to_y: 6, button: "right" }], { coords: true });
  assert.deepEqual(v.groups[0].actions, [
    { action: "moveTo", x: 1, y: 2 }, { action: "mouseButtonDown", mouse_button: "right" },
    { action: "moveTo", x: 5, y: 6 }, { action: "mouseButtonUp", mouse_button: "right" },
  ]);
  assert.deepEqual(virtualPlan([{ type: "mouse_click", x: 3, y: 4 }], { coords: true }).groups[0].actions, [{ action: "mouseButtonClick", mouse_button: "left", x: 3, y: 4 }]);
});

test("OS input can't type text, scroll, or click a GUI path", () => {
  assert.equal(osBlocker([{ type: "key_press", key: "W" }, { type: "mouse_click", x: 1, y: 2 }]), null);
  assert.match(osBlocker([{ type: "text", text: "x" }]), /needs VirtualInput/);
  assert.match(osBlocker([{ type: "scroll" }]), /needs VirtualInput/);
  assert.match(osBlocker([{ type: "mouse_click", gui: "Shop.Buy" }]), /can't find a GUI path/);
});

test("virtual comes first and the OS mouse is never touched when it works", async () => {
  const r = routes();
  const out = await runInput([{ type: "key_press", key: "Space" }, { type: "mouse_click", gui: "Shop.Buy" }], undefined, r.deps);
  assert.deepEqual(out, { ok: true, via: "virtual", executed: 2, results: ["user_keyboard_input ok", "user_mouse_input ok"] });
  assert.deepEqual(r.virtualCalls.map((c) => c.args.datamodel_type), ["Client", "Client"]);
  assert.equal(r.osCalls.length, 0);
});

test("when virtual can't start, the same steps go to the OS with the reason", async () => {
  const r = routes({ fail: ["NO_OFFICIAL_STUDIO"] });
  const actions = [{ type: "key_press", key: "W" }];
  const out = await runInput(actions, undefined, r.deps);
  assert.equal(out.via, "os");
  assert.equal(out.virtual_error, "NO_OFFICIAL_STUDIO");
  assert.deepEqual(r.osCalls, [actions]);
});

test("screen x/y skip virtual and go to the OS; mode os never tries virtual", async () => {
  let r = routes();
  let out = await runInput([{ type: "mouse_click", x: 100, y: 200 }], undefined, r.deps);
  assert.equal(out.via, "os");
  assert.match(out.virtual_skipped, /screen pixels/);
  assert.equal(r.virtualCalls.length, 0);
  r = routes();
  out = await runInput([{ type: "key_press", key: "W" }], "os", r.deps);
  assert.equal(out.via, "os");
  assert.equal(r.virtualCalls.length, 0);
});

test("a failure after virtual input was sent stops instead of sending it again", async () => {
  const r = routes({ fail: [null, "lost focus"] });
  const out = await runInput([{ type: "key_press", key: "E" }, { type: "mouse_click", gui: "Shop.Buy" }], undefined, r.deps);
  assert.equal(out.error, "virtual_input_stopped");
  assert.equal(out.calls_done, 1);
  assert.equal(r.osCalls.length, 0);
});

test("steps only VirtualInput can do fail clearly when it is unavailable; mode virtual never falls back", async () => {
  let r = routes({ fail: ["OFFICIAL_MISSING"] });
  let out = await runInput([{ type: "text", text: "hi" }], undefined, r.deps);
  assert.equal(out.error, "input_failed");
  assert.equal(out.virtual_error, "OFFICIAL_MISSING");
  assert.equal(r.osCalls.length, 0);
  r = routes({ fail: ["NO_OFFICIAL_STUDIO"] });
  out = await runInput([{ type: "key_press", key: "W" }], "virtual", r.deps);
  assert.equal(out.error, "virtual_input_failed");
  assert.equal(r.osCalls.length, 0);
});
