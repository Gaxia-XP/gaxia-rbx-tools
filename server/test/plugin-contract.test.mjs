// The server and the two in-app halves (Studio plugin, Blender add-on) ship
// together. These checks keep their command names and versions in step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { BLENDER_TOOLS } from "../../blender/tools.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");

const lua = read("plugin/MultiAIPlugin.lua");
const handlers = new Set([...lua.matchAll(/^handlers\.(\w+)\s*=/gm)].map((m) => m[1]));

test("every plugin command the server sends has a handler in the Studio plugin", () => {
  const src = read("server/lib/actions.mjs") + read("server/server.mjs");
  const commands = new Set([...src.matchAll(/(?:\bplugin|runPlugin|send|pin\.submit)\("(\w+)"/g)].map((m) => m[1]));
  assert.ok(commands.size > 60, `only found ${commands.size} commands`);
  const missing = [...commands].filter((c) => !handlers.has(c));
  assert.deepEqual(missing, []);
});

test("the Studio plugin version matches the server version", () => {
  const plugin = lua.match(/local PLUGIN_VERSION = "([^"]+)"/)?.[1];
  const server = read("server/server.mjs").match(/const SERVER_VERSION = "([^"]+)"/)?.[1];
  assert.ok(plugin && server);
  assert.equal(plugin, server);
});

test("the Studio plugin source is ASCII (Studio's script loader mangles some UTF-8)", () => {
  const bad = lua.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7F]/.test(l));
  assert.deepEqual(bad.slice(0, 3), []);
});

const addon = read("blender/addon/MultiAI_Blender.py");

test("every Blender tool action has an add-on handler", () => {
  const block = addon.slice(addon.indexOf("HANDLERS = {"), addon.indexOf("READ_ONLY = {"));
  for (const t of BLENDER_TOOLS) {
    if (t.name === "blender_python") {
      assert.match(addon, /if ctype == "blender_python":/);
      continue;
    }
    const start = block.indexOf(`"${t.name}": {`);
    assert.ok(start >= 0, `${t.name} missing from HANDLERS`);
    const body = block.slice(start, block.indexOf("}", start));
    for (const action of t.inputSchema.properties.action.enum) {
      if (t.name === "blender_scene" && action === "status") continue; // answered by the server
      assert.match(body, new RegExp(`"${action}":`), `${t.name} ${action}`);
    }
  }
});

test("the Blender add-on version matches the Blender server version", () => {
  const addonVersion = addon.match(/ADDON_VERSION = "([^"]+)"/)?.[1];
  const blInfo = addon.match(/"version": \((\d+), (\d+), (\d+)\)/)?.slice(1).join(".");
  const server = read("blender/server.mjs").match(/const SERVER_VERSION = "([^"]+)"/)?.[1];
  assert.equal(addonVersion, server);
  assert.equal(blInfo, server);
});
