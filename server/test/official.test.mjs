// The `official` bridge (lib/official.mjs): Roblox's own Studio MCP behind
// roblox-mcp's gates. A fake client stands in for StudioMCP.exe, and one test
// talks to a real MCP server process over stdio.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createOfficial, officialCommand, matchStudio, parseStudios, policyOf, DENY, CONFIRM, USE_INSTEAD,
} from "../lib/official.mjs";
import { translate } from "../lib/actions.mjs";

const sid = { studio_id: { type: "string" } };
const FAKE_TOOLS = [
  { name: "list_roblox_studios", inputSchema: { type: "object", properties: {} }, annotations: { title: "List Roblox Studios", readOnlyHint: true } },
  { name: "generate_mesh", description: "Generates a mesh. More text.", inputSchema: { type: "object", properties: { textPrompt: { type: "string" }, ...sid }, required: ["studio_id"] } },
  { name: "execute_luau", inputSchema: { type: "object", properties: { code: { type: "string" }, datamodel_type: { type: "string" }, ...sid }, required: ["code", "studio_id"] } },
  { name: "multi_edit", inputSchema: { type: "object", properties: { file_path: { type: "string" }, edits: { type: "array" }, ...sid } } },
  { name: "save_place", inputSchema: { type: "object", properties: { notes: { type: "string" }, ...sid } } },
  { name: "open_cloud_invoke", inputSchema: { type: "object", properties: { method: { type: "string" }, endpoint: { type: "string" }, ...sid } } },
  { name: "submit_feedback", inputSchema: { type: "object", properties: { feedback: { type: "string" }, ...sid } } },
];

function fakeClient(studios) {
  const calls = [];
  return {
    calls,
    connects: 0,
    async listTools() { return { tools: FAKE_TOOLS }; },
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "list_roblox_studios") return { content: [{ type: "text", text: JSON.stringify({ studios }) }] };
      return { content: [{ type: "text", text: `ran ${name}` }] };
    },
    async close() {},
  };
}

function bridge(studios = [{ id: "S1", name: "Place1", mode: "Edit", placeId: 0 }], opts = {}) {
  const c = fakeClient(studios);
  let connects = 0;
  const o = createOfficial({ connect: async () => { connects++; return c; }, ...opts });
  return { o, c, connects: () => connects };
}

const meta = (r) => JSON.parse(r.content[0].text);

test("official translates tools and call, and checks call's arguments before any server", () => {
  assert.deepEqual(translate("official", { action: "tools" }), { kind: "local", op: "official_tools", args: {} });
  assert.deepEqual(translate("official", { action: "tools", tool: " generate_mesh " }).args, { tool: "generate_mesh" });
  assert.deepEqual(translate("official", { action: "call", tool: "generate_mesh", args: "{\"textPrompt\":\"crate\"}" }),
    { kind: "local", op: "official_call", args: { tool: "generate_mesh", args: { textPrompt: "crate" }, confirmed: false } });
  assert.match(translate("official", { action: "call" }).error, /missing `tool`/);
  assert.match(translate("official", { action: "call", tool: "x", args: "not json" }).error, /args must be an object/);
  assert.match(translate("official", { action: "call", tool: "x", args: [1] }).error, /args must be an object/);
  assert.match(translate("official", { action: "call", tool: "x", confirmed: "maybe" }).error, /confirmed must be true or false/);
  assert.equal(translate("official", { action: "call", tool: "x", confirmed: "true" }).args.confirmed, true);
  assert.deepEqual(translate("official", { action: "call", tool: "execute_luau", approve: ["remote_code"] }).args.approve, ["remote_code"]);
  assert.equal(translate("official", { action: "call", tool: "x", approve: ["everything"] }).kind, "error");
});

test("policy: feedback is refused, outside writes confirm, code is guarded, GET is allowed", () => {
  assert.equal(policyOf("submit_feedback"), "deny");
  assert.equal(policyOf("save_place"), "confirm");
  assert.equal(policyOf("open_cloud_invoke", { method: "POST" }), "confirm");
  assert.equal(policyOf("open_cloud_invoke", { method: "get" }), "allow");
  assert.equal(policyOf("execute_luau"), "guarded");
  assert.equal(policyOf("multi_edit"), "guarded");
  assert.equal(policyOf("generate_mesh"), "allow");
  for (const t of [...Object.keys(DENY), ...Object.keys(CONFIRM)]) assert.ok(typeof (DENY[t] ?? CONFIRM[t]) === "string", t);
  assert.equal(USE_INSTEAD.execute_luau, "script run / playtest run");
});

test("the launcher: an explicit command, a JSON array, Windows mcp.bat, else an error", () => {
  assert.deepEqual(officialCommand({ ROBLOX_MCP_OFFICIAL_COMMAND: "/opt/StudioMCP" }, "darwin"), { command: "/opt/StudioMCP", args: [] });
  assert.deepEqual(officialCommand({ ROBLOX_MCP_OFFICIAL_COMMAND: "[\"node\",\"x.mjs\"]" }, "linux"), { command: "node", args: ["x.mjs"] });
  assert.ok(officialCommand({ ROBLOX_MCP_OFFICIAL_COMMAND: "[1]" }, "linux").error);
  const win = officialCommand({ LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" }, "win32", () => true);
  assert.match(win.command, /Roblox[\\/]mcp\.bat$/);
  assert.match(officialCommand({ LOCALAPPDATA: "C:\\x" }, "win32", () => false).error, /isn't installed/);
  assert.match(officialCommand({}, "darwin").error, /ROBLOX_MCP_OFFICIAL_COMMAND/);
});

test("studio matching: the only window, the place id (Edit first), else the candidates", () => {
  const s = (id, placeId, mode = "Edit") => ({ id, name: id, mode, placeId });
  assert.equal(matchStudio([], null).error.error, "NO_OFFICIAL_STUDIO");
  assert.equal(matchStudio(null, null).error.error, "OFFICIAL_STUDIOS_UNREADABLE");
  assert.equal(matchStudio([s("A", 0)], null).id, "A");
  assert.equal(matchStudio([s("A", 5), s("B", 7)], { placeId: 7 }).id, "B");
  assert.equal(matchStudio([s("A", 7, "Play"), s("B", 7, "Edit")], { placeId: 7 }).id, "B");
  const unsaved = matchStudio([s("A", 0), s("B", 0)], { placeId: 0, label: "Place1" });
  assert.equal(unsaved.error.error, "AMBIGUOUS_OFFICIAL_STUDIO");
  assert.equal(unsaved.error.studios.length, 2);
  assert.equal(matchStudio([s("A", 7), s("B", 7)], { placeId: 7 }).error.error, "AMBIGUOUS_OFFICIAL_STUDIO");
  assert.deepEqual(parseStudios({ content: [{ type: "text", text: "{\"studios\":[{\"studio_id\":\"x\",\"place_id\":\"9\"}]}" }] }), [{ id: "x", name: null, mode: null, placeId: 9 }]);
  assert.equal(parseStudios({ content: [{ type: "text", text: "oops" }] }), null);
});

test("tools lists policies and use_instead, and one tool's schema without studio_id", async () => {
  const { o } = bridge();
  const all = meta(await o.tools({}));
  assert.equal(all.count, FAKE_TOOLS.length);
  const byName = Object.fromEntries(all.tools.map((t) => [t.name, t]));
  assert.equal(byName.submit_feedback.policy, "deny");
  assert.equal(byName.execute_luau.use_instead, "script run / playtest run");
  assert.equal(byName.generate_mesh.about, "Generates a mesh.");
  const one = meta(await o.tools({ tool: "generate_mesh" }));
  assert.deepEqual(Object.keys(one.input.properties), ["textPrompt"]);
  assert.deepEqual(one.input.required, []);
  const bad = await o.tools({ tool: "generate" });
  assert.equal(bad.isError, true);
  assert.deepEqual(meta(bad).did_you_mean, ["generate_mesh"]);
});

test("call fills studio_id, passes the result through, and starts the server once", async () => {
  const { o, c, connects } = bridge();
  const r = await o.call({ tool: "generate_mesh", args: { textPrompt: "crate" } });
  assert.equal(r.isError, undefined);
  assert.deepEqual(meta(r), { official: "generate_mesh", studio_id: "S1" });
  assert.equal(r.content[1].text, "ran generate_mesh");
  assert.deepEqual(c.calls.at(-1), { name: "generate_mesh", args: { textPrompt: "crate", studio_id: "S1" } });
  await o.call({ tool: "generate_mesh", args: { studio_id: "MINE" } });
  assert.equal(c.calls.at(-1).args.studio_id, "MINE", "an explicit studio_id is kept");
  assert.equal(c.calls.filter((x) => x.name === "list_roblox_studios").length, 1, "no lookup when the call names its studio");
  assert.equal(connects(), 1);
});

test("call matches this session's place among several windows, and refuses when it can't", async () => {
  const studios = [{ id: "A", mode: "Edit", placeId: 11 }, { id: "B", mode: "Edit", placeId: 22 }];
  const { o, c } = bridge(studios, { ourStudio: async () => ({ placeId: 22, label: "Arena" }) });
  await o.call({ tool: "generate_mesh", args: {} });
  assert.equal(c.calls.at(-1).args.studio_id, "B");
  const lost = bridge(studios, { ourStudio: async () => null }).o;
  const r = await lost.call({ tool: "generate_mesh", args: {} });
  assert.equal(r.isError, true);
  assert.equal(meta(r).error, "AMBIGUOUS_OFFICIAL_STUDIO");
});

test("submit_feedback never reaches the server; unknown tools are named", async () => {
  const { o, c, connects } = bridge();
  const r = await o.call({ tool: "submit_feedback", args: { feedback: "x" } });
  assert.equal(meta(r).error, "official_denied");
  assert.equal(connects(), 0);
  const u = await o.call({ tool: "nope", args: {} });
  assert.equal(meta(u).error, "unknown_official_tool");
  assert.equal(c.calls.length, 0);
});

test("confirm writes: the dialog decides; without one, confirmed:true after the user agreed", async () => {
  // no dialog, no confirmed: refused before the call
  let { o, c } = bridge();
  let r = await o.call({ tool: "save_place", args: {}, confirmed: false });
  assert.equal(meta(r).error, "needs_user_confirmation");
  assert.match(meta(r).hint, /confirmed: true/);
  assert.ok(!c.calls.some((x) => x.name === "save_place"));
  r = await o.call({ tool: "save_place", args: {}, confirmed: true });
  assert.equal(meta(r).approved_by, "agent");
  assert.equal(c.calls.at(-1).name, "save_place");

  // a dialog: confirmed can't skip it, and the user's no stops the call
  const asked = [];
  ({ o, c } = bridge(undefined, { elicit: () => async (p) => { asked.push(p.message); return { action: "decline" }; } }));
  r = await o.call({ tool: "open_cloud_invoke", args: { method: "POST", endpoint: "/x" }, confirmed: true });
  assert.equal(meta(r).declined, true);
  assert.match(meta(r).hint, /declined/);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /Open Cloud/);
  ({ o, c } = bridge(undefined, { elicit: () => async () => ({ action: "accept", content: { allow: true } }) }));
  r = await o.call({ tool: "save_place", args: { notes: "v2" } });
  assert.equal(meta(r).approved_by, "user");

  // GET needs no confirmation
  ({ o, c } = bridge());
  r = await o.call({ tool: "open_cloud_invoke", args: { method: "GET", endpoint: "/x" } });
  assert.equal(r.isError, undefined);
});

test("execute_luau and multi_edit pass the tripwire; approve lets a flagged call through", async () => {
  const { o, c } = bridge();
  let r = await o.call({ tool: "execute_luau", args: { code: "return 1 + 1", datamodel_type: "Edit" } });
  assert.equal(r.isError, undefined);
  assert.equal(c.calls.at(-1).name, "execute_luau");

  const remote = "local m = require(1234567)\nreturn m";
  r = await o.call({ tool: "execute_luau", args: { code: remote } });
  assert.equal(meta(r).error, "needs_user_approval");
  assert.ok(meta(r).findings.some((f) => f.capability === "remote_code"));
  assert.notEqual(c.calls.at(-1).args.code, remote);
  r = await o.call({ tool: "execute_luau", args: { code: remote }, approve: ["remote_code"] });
  assert.deepEqual(meta(r).approved, ["remote_code"]);
  assert.equal(c.calls.at(-1).args.code, remote);

  r = await o.call({ tool: "multi_edit", args: { file_path: "game.ServerScriptService.Main", edits: [{ old_string: "a", new_string: "game:GetService(\"HttpService\").HttpEnabled = true" }] } });
  assert.equal(meta(r).error, "needs_user_approval");
  assert.ok(meta(r).findings.some((f) => f.capability === "security_settings"));
});

test("a server that can't start is an error result, and the next call tries again", async () => {
  let tries = 0;
  const o = createOfficial({ connect: async () => { tries++; throw Object.assign(new Error("not installed"), { code: "OFFICIAL_MISSING" }); } });
  const r = await o.tools({});
  assert.equal(r.isError, true);
  assert.equal(meta(r).error, "OFFICIAL_MISSING");
  await o.call({ tool: "generate_mesh", args: {} });
  assert.equal(tries, 2);
});

test("over stdio: a real MCP server process is listed and called", async () => {
  const dir = mkdtempSync(join(tmpdir(), "official-"));
  const sdk = new URL("../node_modules/@modelcontextprotocol/sdk/dist/esm/", import.meta.url).href;
  const file = join(dir, "fake-official.mjs");
  writeFileSync(file, `
    const { McpServer } = await import(${JSON.stringify(sdk + "server/mcp.js")});
    const { StdioServerTransport } = await import(${JSON.stringify(sdk + "server/stdio.js")});
    const { z } = await import(${JSON.stringify(new URL("../node_modules/zod/index.js", import.meta.url).href)});
    const s = new McpServer({ name: "fake", version: "1" });
    s.tool("list_roblox_studios", {}, async () => ({ content: [{ type: "text", text: JSON.stringify({ studios: [{ id: "only", mode: "Edit", placeId: 0 }] }) }] }));
    s.tool("generate_material", { materialDescription: z.string(), studio_id: z.string() }, async (a) => ({ content: [{ type: "text", text: a.studio_id + ":" + a.materialDescription }] }));
    await s.connect(new StdioServerTransport());
  `);
  const prev = process.env.ROBLOX_MCP_OFFICIAL_COMMAND;
  process.env.ROBLOX_MCP_OFFICIAL_COMMAND = JSON.stringify([process.execPath, file]);
  const o = createOfficial();
  try {
    const list = meta(await o.tools({}));
    assert.deepEqual(list.tools.map((t) => t.name).sort(), ["generate_material", "list_roblox_studios"]);
    const r = await o.call({ tool: "generate_material", args: { materialDescription: "mossy stone" } });
    assert.equal(r.content[1].text, "only:mossy stone");
  } finally {
    await o.close();
    if (prev === undefined) delete process.env.ROBLOX_MCP_OFFICIAL_COMMAND;
    else process.env.ROBLOX_MCP_OFFICIAL_COMMAND = prev;
  }
});

