// The bundled copies of luau-code-search and roblox-project-setup (tools/update-luau-code-search.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS = fileURLToPath(new URL("../../../skills/", import.meta.url));
const SCRIPT = join(SKILLS, "luau-code-search", "scripts", "code-search.mjs");
const SETUP = join(SKILLS, "roblox-project-setup", "SKILL.md");

test("code-search lists what a project lacks and points to the bundled setup skill", () => {
  const dir = mkdtempSync(join(tmpdir(), "code-search-test-"));
  try {
    const r = spawnSync(process.execPath, [SCRIPT, "check", dir], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not a Rojo project/);
    assert.ok(r.stderr.includes(SETUP), r.stderr);
    assert.ok(existsSync(SETUP));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the copies don't send agents to the standalone install or to its git pull", () => {
  const script = readFileSync(SCRIPT, "utf8");
  assert.doesNotMatch(script, /updateNotice|'pull'|run: update/);
  assert.equal(spawnSync(process.execPath, [SCRIPT, "update"]).status, 2);
  for (const file of [join(SKILLS, "luau-code-search", "SKILL.md"), SETUP]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /\.agents|INSTALL\.md|roblox-mcp|code-search\.mjs update/, file);
  }
});
