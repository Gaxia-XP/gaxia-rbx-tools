import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS } from "../tools.mjs";
import { BLENDER_TOOLS } from "../../blender/tools.mjs";
import { POLICY, checkCall, allowedTools } from "../lib/companion-policy.mjs";

test("every action of every tool is classified", () => {
  for (const [server, tools] of [["roblox", TOOLS], ["blender", BLENDER_TOOLS]])
    for (const t of tools)
      for (const a of t.inputSchema.properties.action?.enum ?? ["*"])
        assert.ok(["ok", "files", "off"].includes(POLICY[server][t.name]?.[a]), `${t.name} ${a} is not classified`);
});
test("checkCall", () => {
  assert.deepEqual(checkCall("roblox", "explore", { action: "tree" }), { ok: true });
  assert.equal(checkCall("roblox", "asset", { action: "import", file: "C:/x.glb" }).code, "FILES_OFF");
  assert.equal(checkCall("roblox", "monetize", { action: "create" }).code, "ACTION_OFF");
  assert.equal(checkCall("blender", "blender_python", { code: "1" }).code, "ACTION_OFF");
  for (const bad of [["roblox", "nope", {}], ["roblox", "explore", { action: "__proto__" }], ["roblox", "explore", {}], ["other", "explore", { action: "tree" }]])
    assert.equal(checkCall(...bad).code, "ACTION_UNKNOWN");
});
test("allowedTools hides what is refused and stays Gemini-safe", () => {
  const tools = allowedTools(TOOLS, "roblox");
  assert.ok(!tools.some((t) => t.name === "design"));
  assert.deepEqual(tools.find((t) => t.name === "asset").inputSchema.properties.action.enum, ["search", "info", "insert", "scan", "kit_audit"]);
  assert.ok(tools.find((t) => t.name === "studio").inputSchema.properties.action.enum.includes("lease"));
  assert.equal(JSON.stringify(tools).match(/"(oneOf|anyOf|allOf|\$ref)"/), null);
});
