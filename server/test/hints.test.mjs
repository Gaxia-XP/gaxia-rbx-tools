import { test } from "node:test";
import assert from "node:assert/strict";
import { serviceHint, closestService, SERVICES } from "../lib/hints.mjs";

test("serviceHint: a failed run with a made-up service names the real one (and the tool for it)", () => {
  const code = `local s = game:GetService("StudioDeviceEmulatorService")\ns:SetDeviceAsync("iphone_17_pro")`;
  const h = serviceHint({ error: `[string "MCPCommand"]:2: attempt to index nil with 'SetDeviceAsync'` }, { code });
  assert.match(h, /"StudioDeviceEmulatorService" is not a Roblox service/);
  assert.match(h, /did you mean "StudioDeviceSimulatorService"/);
  assert.match(h, /view device/);
});

test("serviceHint: the 'not a valid Service name' error alone is enough", () => {
  const h = serviceHint({ ok: false, error: "'Plyers' is not a valid Service name" }, { code: "local x = 1" });
  assert.match(h, /did you mean "Players"/);
});

test("serviceHint: client_code failures count; client errors are read too", () => {
  const h = serviceHint({ success: true, client: { ok: false, error: "attempt to index nil" } }, { client_code: `game:GetService('UserInputServce')` });
  assert.match(h, /did you mean "UserInputService"/);
});

test("serviceHint: nothing when the run succeeded or every service is real", () => {
  assert.equal(serviceHint({ ok: true, return_value: 1 }, { code: `game:GetService("Nope")` }), null);
  assert.equal(serviceHint({ error: "boom" }, { code: `game:GetService("Players") game:GetService("StudioDeviceSimulatorService")` }), null);
  assert.equal(serviceHint({ error: "boom" }, undefined), null);
  assert.equal(serviceHint(undefined, { code: "" }), null);
});

test("closestService and the list", () => {
  assert.equal(closestService("tweenservice"), "TweenService");
  for (const s of ["Workspace", "ReplicatedStorage", "StudioDeviceSimulatorService", "TextChatService"]) assert.ok(SERVICES.has(s), s);
});

test("serviceHint: no false hint for real Provider services, warnings, or failures unrelated to nil", () => {
  // ContentProvider and KeyframeSequenceProvider are real services without the Service suffix
  assert.equal(serviceHint({ error: "attempt to index nil with 'X'" }, { code: `game:GetService("ContentProvider") game:GetService("KeyframeSequenceProvider")` }), null);
  // playtest run's `errors` holds warnings too: a warning is not a failure
  assert.equal(serviceHint({ success: true, errors: [{ level: "warning", message: "attempt to index nil" }] }, { code: `game:GetService("Nope")` }), null);
  // the run failed, but not on a nil value: the code's unknown name isn't the cause
  assert.equal(serviceHint({ error: "timeout after 30 seconds" }, { code: `game:GetService("Nope")` }), null);
  // an error-level log on a nil value counts
  assert.match(serviceHint({ success: true, errors: [{ level: "error", message: "attempt to index nil with 'Fire'" }] }, { code: `game:GetService("Nope")` }), /"Nope" is not a Roblox service/);
});
