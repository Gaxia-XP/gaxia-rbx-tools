import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// The Luau fixtures only run inside Studio (via run_luau), but their builders
// cut real plugin code at fixed markers. Build them here so a moved or renamed
// marker fails CI instead of the next Studio run.

const FIXTURES = [
  ["build-place-label-fixture.mjs", ["local function refreshStudioLabel("]],
  ["build-poll-loop-fixture.mjs", ["local function requestHeaders(", "local function loop()", "local function startPolling()"]],
];

for (const [builder, expected] of FIXTURES) {
  test(`${builder} still finds its plugin code`, () => {
    const out = execFileSync(process.execPath, [fileURLToPath(new URL(`./${builder}`, import.meta.url))], { encoding: "utf8" });
    assert.ok(!out.includes("SOURCE_BLOCK"), "insertion point was not filled");
    for (const needle of expected) assert.ok(out.includes(needle), `missing ${needle}`);
  });
}
