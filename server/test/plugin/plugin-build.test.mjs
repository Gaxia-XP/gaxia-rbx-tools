// plugin/build.mjs joins plugin/src and the embedded folders into plugin/GaxiaRbxTools.lua. The other plugin tests
// read that built file, so a stale one would let them pass on old code: the first test here is what catches it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PARTS, build, buildText, staleness, whereIs } from "../../../plugin/build.mjs";

const PLUGIN = fileURLToPath(new URL("../../../plugin/", import.meta.url));

// A scratch copy of what the build reads and writes.
function copy(t) {
  const root = mkdtempSync(join(tmpdir(), "plugin-build-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ["build.mjs", "GaxiaRbxTools.lua", "src", "pathfinder", "follower"]) cpSync(join(PLUGIN, name), join(root, name), { recursive: true });
  return root;
}
const edit = (file, from, to) => {
  const src = readFileSync(file, "utf8");
  assert.ok(src.includes(from), `${from} is in ${file}`);
  writeFileSync(file, src.replace(from, to));
};

test("plugin/GaxiaRbxTools.lua is what plugin/src builds", () => {
  assert.equal(staleness(), null);
});

test("a changed part, a changed embedded source and a hand edit of the built file are each stale until a build", (t) => {
  const root = copy(t);
  const built = join(root, "GaxiaRbxTools.lua");
  edit(join(root, "src", "audio.lua"), "-- audio", "-- audio!");
  assert.match(staleness(root), /line \d+ differs \(plugin\/src\/audio\.lua:2\)/);
  assert.equal(build(root), true);
  assert.equal(staleness(root), null);
  assert.equal(build(root), false, "nothing to write the second time");

  appendFileSync(join(root, "follower", "Live.luau"), "-- more\n");
  assert.match(staleness(root), /differs/);
  build(root);
  assert.ok(readFileSync(built, "utf8").includes("-- more\n"));

  appendFileSync(built, "-- EDITED BY HAND\n");
  assert.match(staleness(root), /Edit plugin\/src/);
  assert.equal(spawnSync(process.execPath, [join(root, "build.mjs"), "--check"]).status, 1);
  execFileSync(process.execPath, [join(root, "build.mjs")]);
  assert.ok(!readFileSync(built, "utf8").includes("EDITED BY HAND"));
  assert.equal(spawnSync(process.execPath, [join(root, "build.mjs"), "--check"]).status, 0);
});

test("a CRLF checkout is not stale, and a build keeps the built file's line endings", (t) => {
  const root = copy(t);
  const built = join(root, "GaxiaRbxTools.lua");
  const crlf = (file) => writeFileSync(file, readFileSync(file, "utf8").replace(/\r?\n/g, "\r\n"));
  crlf(built);
  crlf(join(root, "src", "core.lua"));
  crlf(join(root, "pathfinder", "Arc.luau"));
  assert.equal(staleness(root), null);
  edit(join(root, "src", "audio.lua"), "-- audio", "-- audio!");
  build(root);
  const out = readFileSync(built, "utf8");
  assert.ok(out.includes("-- audio!\r\n"));
  assert.doesNotMatch(out, /[^\r]\n/, "no line end is a bare LF");
});

test("whereIs names the part or embedded source behind each line", () => {
  const lines = buildText().split("\n");
  const files = new Map();
  const source = (path) => {
    if (!files.has(path)) files.set(path, readFileSync(join(PLUGIN, "..", path), "utf8").replace(/\r\n/g, "\n").split("\n"));
    return files.get(path);
  };
  for (let n = 1; n < lines.length; n += 997) {
    const at = whereIs(n);
    if (!at) continue;
    const [, path, line] = /^(.+):(\d+)$/.exec(at);
    assert.equal(source(path)[line - 1], lines[n - 1], `line ${n} is ${at}`);
  }
  for (const path of ["plugin/src/core.lua", "plugin/src/panel.lua", "plugin/pathfinder/Arc.luau"]) assert.ok(files.has(path), path);
  assert.equal(whereIs(lines.length + 10), null);
});

test("what the build refuses: a part it doesn't list, non-ASCII text, and a require it can't rewrite", (t) => {
  const root = copy(t);
  writeFileSync(join(root, "src", "new-part.lua"), "local x = 1\n");
  assert.throws(() => buildText(root), /new-part\.lua is not in PARTS/);
  rmSync(join(root, "src", "new-part.lua"));
  const vfx = join(root, "src", "vfx.lua");
  const before = readFileSync(vfx, "utf8");
  writeFileSync(vfx, before + "-- \u2014\n");
  assert.throws(() => buildText(root), /plugin\/src\/vfx\.lua:\d+: non-ASCII character U\+2014/);
  writeFileSync(vfx, before);
  appendFileSync(join(root, "pathfinder", "World.luau"), 'local y = require("../follower/Live")\n');
  assert.throws(() => buildText(root), /plugin\/pathfinder\/World\.luau:\d+: a require must be exactly/);
  assert.equal(new Set(PARTS).size, PARTS.length);
});
