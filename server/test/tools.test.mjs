import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, TOOL_NAMES, LOCAL_ONLY_TOOLS, actionsOf } from "../tools.mjs";

const byName = (n) => TOOLS.find((t) => t.name === n);

test("v7 exposes 15 discipline tools with unique names", () => {
  assert.deepEqual(
    TOOLS.map((t) => t.name),
    ["studio", "explore", "instance", "build", "terrain", "environment", "script", "ui",
      "animation", "vfx", "audio", "asset", "playtest", "view", "design"],
  );
  assert.equal(TOOL_NAMES.size, TOOLS.length);
});

test("every tool takes a required `action` enum and documents each action", () => {
  for (const t of TOOLS) {
    const actions = t.inputSchema.properties.action?.enum;
    assert.ok(Array.isArray(actions) && actions.length > 0, `${t.name} has no action enum`);
    assert.deepEqual(t.inputSchema.required, ["action"], `${t.name}: only action is required`);
    assert.deepEqual(actionsOf(t.name), actions);
    for (const a of actions) {
      assert.ok(t.description.includes(`${a}:`) || t.description.includes(`${a} `) || t.description.includes(`• ${a}`),
        `${t.name} description doesn't mention action ${a}`);
    }
  }
  assert.deepEqual(actionsOf("nope"), []);
});

test("studio_target is optional on every tool except local-only ones", () => {
  for (const t of TOOLS) {
    const has = Object.prototype.hasOwnProperty.call(t.inputSchema.properties, "studio_target");
    if (LOCAL_ONLY_TOOLS.has(t.name)) {
      assert.equal(has, false, `${t.name} must not take studio_target`);
    } else {
      assert.ok(has, `${t.name} should take studio_target`);
      assert.equal(t.inputSchema.properties.studio_target.type, "string");
    }
    assert.ok(!t.inputSchema.required.includes("studio_target"));
  }
});

test("domain `target` params stay separate from studio_target", () => {
  // build align and view camera/marker use `target` as a domain path.
  for (const n of ["build", "view"]) {
    const t = byName(n);
    assert.equal(t.inputSchema.properties.target.type, "string", `${n}.target`);
    assert.ok(t.inputSchema.properties.studio_target, `${n}.studio_target`);
  }
});

test("tool descriptions stay within a sane size budget", () => {
  const total = JSON.stringify(TOOLS).length;
  assert.ok(total < 60_000, `tool schemas are ${total} chars`);
  for (const t of TOOLS) assert.ok(t.description.length < 4000, `${t.name} description is ${t.description.length} chars`);
});
