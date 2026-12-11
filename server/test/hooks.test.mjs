// The plugin's PreToolUse reminders (hooks/guardrails.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reminderFor } from "../../hooks/guardrails.mjs";

const SCRIPT = "mcp__plugin_gaxia-rbx-tools_roblox__script";
const hookFile = fileURLToPath(new URL("../../hooks/guardrails.mjs", import.meta.url));

test("a __ script written into a play-time home gets the playtest run reminder", () => {
  for (const item of [
    { path: "StarterPlayer.StarterPlayerScripts.__TestCosmetics", source: "", type: "LocalScript" },
    { parent: "ServerScriptService", name: "__probe", type: "Script", source: "" },
    { path: "game.ServerScriptService.Tests.__x", source: "" },
  ]) {
    assert.match(reminderFor({ tool_name: SCRIPT, tool_input: { action: "write", items: [item] } }), /playtest run takes `code`/, JSON.stringify(item));
  }
  // clients that stringify arrays
  assert.ok(reminderFor({ tool_name: SCRIPT, tool_input: { action: "write", items: JSON.stringify([{ parent: "ServerScriptService", name: "__a" }]) } }));
});

test("ordinary scripts, other homes and other actions get nothing", () => {
  const none = [
    { action: "write", items: [{ path: "ServerScriptService.ShopService", source: "" }] },
    { action: "write", items: [{ path: "ReplicatedStorage.__Shared", source: "" }] },
    { action: "write", items: [{ path: "ServerScriptService.__Folder.Main", source: "" }] },
    { action: "run", code: "print(1)" },
    { action: "write", items: "{bad" },
  ];
  for (const tool_input of none) assert.equal(reminderFor({ tool_name: SCRIPT, tool_input }), null, JSON.stringify(tool_input));
});

test("computer-use access to Roblox Studio gets the tools reminder; other apps don't", () => {
  assert.match(reminderFor({ tool_name: "mcp__computer-use__request_access", tool_input: { apps: ["Roblox Studio"] } }), /`roblox` MCP tools already drive Roblox Studio/);
  assert.match(reminderFor({ tool_name: "mcp__computer-use__request_access", tool_input: { applications: [{ name: "RobloxStudio" }] } }), /view device/);
  assert.equal(reminderFor({ tool_name: "mcp__computer-use__request_access", tool_input: { apps: ["Notepad"] } }), null);
});

test("the hook prints additionalContext only, with no permission decision; bad input prints nothing", () => {
  const run = (input) => spawnSync(process.execPath, [hookFile], { input, encoding: "utf8" });
  const hit = run(JSON.stringify({ tool_name: "mcp__computer-use__request_access", tool_input: { apps: ["Roblox Studio"] } }));
  assert.equal(hit.status, 0);
  const out = JSON.parse(hit.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.ok(out.hookSpecificOutput.additionalContext);
  assert.equal(out.hookSpecificOutput.permissionDecision, undefined);
  for (const input of ["not json", JSON.stringify({ tool_name: SCRIPT, tool_input: { action: "run" } })]) {
    const r = run(input);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  }
});

test("hooks.json runs guardrails.mjs for exactly the two tools", () => {
  const cfg = JSON.parse(readFileSync(fileURLToPath(new URL("../../hooks/hooks.json", import.meta.url)), "utf8"));
  const [entry] = cfg.hooks.PreToolUse;
  const re = new RegExp(entry.matcher);
  assert.ok(re.test(SCRIPT) && re.test("mcp__computer-use__request_access"));
  assert.ok(!re.test("mcp__plugin_gaxia-rbx-tools_roblox__scripts") && !re.test("mcp__computer-use__screenshot"));
  assert.match(entry.hooks[0].command, /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/guardrails\.mjs"$/);
});
