// The planner's overhang law is written by hand in three places: Mover.luau (the planner) and the two
// proving-ground scripts that size the bench's courses from the facts note (they run in Studio and can't require
// the planner). A change to one that skips another would relabel the bench's percents silently.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (path) => readFileSync(join(repo, path), "utf8");
const num = (text, pattern, what) => {
  const m = pattern.exec(text);
  assert.ok(m, `${what} not found`);
  return m.slice(1).map(Number);
};

test("the proving ground's overhang numbers equal the planner's (R15)", () => {
  const mover = read("plugin/pathfinder/Mover.luau");
  const r15 = mover.slice(mover.indexOf("R15 = {"), mover.indexOf("R6 = {"));
  const [at16, at24] = num(r15, /overhang = \{ at16 = ([\d.]+), at24 = ([\d.]+) \}/, "Mover R15 overhang");
  const [cap] = num(mover, /math\.min\(walkSpeed, (\d+)\) - 16\) \/ 8/, "Mover's cap");

  const courses = read("plugin/test/proving-ground/courses.luau");
  assert.deepEqual(num(courses, /local OVERHANG16 = ([\d.]+)/, "courses OVERHANG16"), [at16]);
  assert.deepEqual(num(courses, /local OVERHANG24 = ([\d.]+)/, "courses OVERHANG24"), [at24]);
  assert.deepEqual(num(courses, /math\.min\(walk, (\d+)\) - 16\) \/ 8/, "courses' cap"), [cap]);

  const big = read("plugin/test/proving-ground/big.luau");
  assert.deepEqual(num(big, /local OVERHANG16, OVERHANG24 = ([\d.]+), ([\d.]+)/, "big.luau overhang"), [at16, at24]);
  assert.deepEqual(num(big, /math\.min\(walk, (\d+)\) - 16\) \/ 8/, "big.luau's cap"), [cap]);
});
