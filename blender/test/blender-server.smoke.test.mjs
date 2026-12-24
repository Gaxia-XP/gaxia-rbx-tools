// Smoke tests for the Blender MCP server's pieces that don't need Blender.
// The add-on's handlers are tested headless in addon_headless.py (needs bpy);
// schema and validation tests run in CI from server/test/blender/blender-tools.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createBridge } from "../../server/lib/broker/http-bridge.mjs";
import { BLENDER_TOOLS, validateBlenderCall } from "../tools.mjs";

test("BLENDER_TOOLS: 7 tools, each with a name, description, and object schema", () => {
  assert.equal(BLENDER_TOOLS.length, 7);
  const names = new Set();
  for (const t of BLENDER_TOOLS) {
    assert.equal(typeof t.name, "string");
    assert.equal(typeof t.description, "string");
    assert.equal(t.inputSchema.type, "object");
    assert.ok(!names.has(t.name), `duplicate tool ${t.name}`);
    names.add(t.name);
  }
  assert.equal(validateBlenderCall("blender_scene", { action: "status" }), null);
});

test("bridge getStatus reports disconnected before any /poll", async () => {
  const bridge = createBridge({ port: 0, brandPrefix: "[blender-test]" });
  await new Promise((r) => bridge.httpServer.on("listening", r));
  const s = bridge.getStatus();
  assert.equal(s.pluginConnected, false);
  assert.equal(s.queued, 0);
  bridge.httpServer.close();
});
