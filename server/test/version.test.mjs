import { test } from "node:test";
import assert from "node:assert/strict";
import { compareRelease, versionHint } from "../lib/version.mjs";

test("patch releases of the same major.minor are compatible in either direction", () => {
  assert.equal(compareRelease("7.0.0", "7.0.1"), 0);
  assert.equal(compareRelease("7.0.1", "7.0.0"), 0);
  assert.equal(compareRelease("7.0.9", "7.0.10"), 0);
});

test("a different major or minor reports which side is older", () => {
  assert.equal(compareRelease("7.0.5", "7.1.0"), -1);
  assert.equal(compareRelease("6.2.0", "7.0.1"), -1);
  assert.equal(compareRelease("7.1.0", "7.0.5"), 1);
  assert.equal(compareRelease("8.0.0", "7.9.9"), 1);
  assert.equal(compareRelease("7.10.0", "7.9.0"), 1); // numeric, not string, compare
});

test("a missing or malformed version counts as older", () => {
  assert.equal(compareRelease(undefined, "7.0.1"), -1);
  assert.equal(compareRelease("", "7.0.1"), -1);
  assert.equal(compareRelease("dev", "7.0.1"), -1);
});

test("no hint when only the patch differs", () => {
  assert.equal(versionHint("plugin", "7.0.0", "7.0.1"), null);
  assert.equal(versionHint("addon", "7.0.1", "7.0.0"), null);
});

test("an older plugin or add-on is told to reinstall", () => {
  const plugin = versionHint("plugin", "7.0.1", "7.1.0");
  assert.match(plugin, /Studio plugin \(v7\.0\) is older than this MCP server \(v7\.1\)/);
  assert.match(plugin, /gaxia-rbx-tools:setup/);
  const addon = versionHint("addon", "6.2.0", "7.0.1");
  assert.match(addon, /Blender add-on \(v6\.2\) is older than this MCP server \(v7\.0\)/);
  assert.match(addon, /GaxiaRbxTools_Blender\.py/);
});

test("a newer plugin or add-on says the server needs updating, not the plugin", () => {
  const plugin = versionHint("plugin", "7.1.0", "7.0.1");
  assert.match(plugin, /Studio plugin \(v7\.1\) is newer than this MCP server \(v7\.0\)/);
  assert.match(plugin, /restart/i);
  assert.doesNotMatch(plugin, /older/);
  assert.match(versionHint("addon", "7.1.0", "7.0.1"), /Blender add-on \(v7\.1\) is newer/);
});

test("a plugin that doesn't report a version gets the reinstall hint", () => {
  assert.match(versionHint("plugin", undefined, "7.0.1"), /Studio plugin is older than this MCP server \(v7\.0\)/);
});
