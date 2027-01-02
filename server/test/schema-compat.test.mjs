import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS } from "../tools.mjs";
import { BLENDER_TOOLS } from "../../blender/tools.mjs";
import { SHELL_TOOLS } from "../shell-tool.mjs";
import { FILE_TOOLS } from "../files-tool.mjs";

// Cross-client schema guard. Every MCP client relays these schemas to its
// model provider, and Gemini (Gemini CLI, and any client on a Gemini model)
// rejects the WHOLE request, not just one tool, when a schema uses
// oneOf/anyOf/allOf, $ref/$defs, a type array, or an array without `items`.
// Keep every tool schema inside that subset.

const BANNED_KEYS = ["oneOf", "anyOf", "allOf", "$ref", "$defs", "definitions"];

function problems(schema, path) {
  const out = [];
  const walk = (node, p) => {
    if (!node || typeof node !== "object") return;
    for (const key of BANNED_KEYS) {
      if (Object.prototype.hasOwnProperty.call(node, key)) out.push(`${p}: uses ${key}`);
    }
    if (Array.isArray(node.type)) out.push(`${p}: type is an array`);
    if (node.type === "array" && !Object.prototype.hasOwnProperty.call(node, "items")) {
      out.push(`${p}: array without items`);
    }
    if (node.properties) {
      for (const [name, sub] of Object.entries(node.properties)) walk(sub, `${p}.${name}`);
    }
    if (node.items && typeof node.items === "object") walk(node.items, `${p}[]`);
  };
  walk(schema, path);
  return out;
}

for (const [label, tools] of [["roblox", TOOLS], ["blender", BLENDER_TOOLS], ["shell", SHELL_TOOLS], ["files", FILE_TOOLS]]) {
  test(`${label} tool schemas stay inside the Gemini-safe JSON Schema subset`, () => {
    const found = tools.flatMap((t) => problems(t.inputSchema, t.name));
    assert.deepEqual(found, []);
  });

  test(`${label} tool schemas are objects`, () => {
    for (const t of tools) assert.equal(t.inputSchema?.type, "object", `${t.name} inputSchema.type`);
  });
}
