import { test } from "node:test";
import assert from "node:assert/strict";
import { readGaxiaBundle, runGaxiaInstall } from "../../lib/luau/gaxia.mjs";
import { translate } from "../../lib/actions.mjs";
import { classify } from "../../lib/broker/effects.mjs";

const FAKE = { manifest: { bundle: "1.0.0+abc1234", version: "1.0.0", commit: "abc1234" }, bytes: Buffer.from("rbxm") };

// A plugin stand-in: answers gaxia_status with `status`, records every command.
function fakeStudio(status, install = { ok: true, status: "installed", installed: [] }) {
  const sent = [];
  const send = async (command, payload) => {
    sent.push({ command, payload });
    return command === "gaxia_status" ? status : install;
  };
  return { sent, send, readBundle: async () => FAKE };
}

test("the bundled payload matches its manifest", async () => {
  const { manifest, bytes } = await readGaxiaBundle();
  assert.match(manifest.bundle, /^\d+\.\d+\.\d+\+[0-9a-f]{7}$/);
  assert.equal(bytes.length, manifest.bytes);
  assert.deepEqual(Object.keys(manifest.roots).sort(), ["Gaxia_ClientBootstrap", "Gaxia_ServerBootstrap", "__GaxPkgs", "__GaxPkgs_Server"]);
});

test("install_gaxia installs into a place without Gaxia", async () => {
  const io = fakeStudio({ ok: true, installed: false, roots: {} });
  const r = await runGaxiaInstall({ force: false }, io);
  assert.equal(r.ok, true);
  assert.equal(r.bundle, "1.0.0+abc1234");
  assert.deepEqual(io.sent.map((s) => s.command), ["gaxia_status", "gaxia_install"]);
  assert.equal(io.sent[1].payload.data, Buffer.from("rbxm").toString("base64"));
  assert.equal(io.sent[1].payload.bundle, "1.0.0+abc1234");
});

test("install_gaxia ships nothing when the place is up to date", async () => {
  const io = fakeStudio({ ok: true, installed: true, complete: true, bundle: "1.0.0+abc1234", roots: {} });
  const r = await runGaxiaInstall({}, io);
  assert.equal(r.status, "up_to_date");
  assert.deepEqual(io.sent.map((s) => s.command), ["gaxia_status"]);
});

test("install_gaxia repairs this bundle when a root is missing, without force", async () => {
  const io = fakeStudio({ ok: true, installed: true, complete: false, bundle: "1.0.0+abc1234", roots: { Gaxia_ServerBootstrap: false } });
  const r = await runGaxiaInstall({}, io);
  assert.equal(r.ok, true);
  assert.deepEqual(io.sent.map((s) => s.command), ["gaxia_status", "gaxia_install"]);
  assert.equal(io.sent[1].payload.force, false);
});

test("install_gaxia refuses to replace another Gaxia unless forced", async () => {
  const io = fakeStudio({ ok: true, installed: true, bundle: undefined, roots: { __GaxPkgs: { path: "ReplicatedStorage.__GaxPkgs" } } });
  const r = await runGaxiaInstall({ force: false }, io);
  assert.equal(r.ok, false);
  assert.equal(r.code, "GAXIA_PRESENT");
  assert.deepEqual(io.sent.map((s) => s.command), ["gaxia_status"]);

  const forced = fakeStudio({ ok: true, installed: true, bundle: "0.9.0+0000000", roots: {} });
  const f = await runGaxiaInstall({ force: true }, forced);
  assert.equal(f.ok, true);
  assert.equal(forced.sent[1].payload.force, true);
});

test("install_gaxia refuses a place with the old Gaxia_Packages names unless forced, and says how to migrate", async () => {
  const io = fakeStudio({ ok: true, installed: true, roots: {}, legacy: ["ReplicatedStorage.Gaxia_Packages"] });
  const r = await runGaxiaInstall({}, io);
  assert.equal(r.code, "GAXIA_PRESENT");
  assert.deepEqual(r.legacy, ["ReplicatedStorage.Gaxia_Packages"]);
  assert.match(r.error, /__GaxPkgs/);
  assert.deepEqual(io.sent.map((s) => s.command), ["gaxia_status"]);

  const forced = fakeStudio({ ok: true, installed: true, roots: {}, legacy: ["ReplicatedStorage.Gaxia_Packages"] },
    { ok: true, status: "replaced", installed: [], replaced: ["ReplicatedStorage.Gaxia_Packages"] });
  const f = await runGaxiaInstall({ force: true }, forced);
  assert.equal(f.ok, true);
  assert.match(f.migrate, /explore grep Gaxia_Packages/);
});

test("install_gaxia reports a plugin without the handler", async () => {
  const io = fakeStudio({ error: "unknown command: gaxia_status" });
  const r = await runGaxiaInstall({}, io);
  assert.equal(r.ok, false);
  assert.equal(r.step, "status");
});

test("install_gaxia translates to the local op and leases the Gaxia roots", () => {
  assert.deepEqual(translate("script", { action: "install_gaxia", force: "true" }), { kind: "local", op: "gaxia_install", args: { force: true } });
  const c = classify("gaxia_install", { force: true });
  assert.equal(c.effect, "write");
  assert.equal(c.destructive, true);
  assert.ok(c.paths.includes("ReplicatedStorage.__GaxPkgs"));
  assert.ok(c.paths.includes("ReplicatedStorage.Gaxia_Packages")); // forced: the old roots go too
  assert.ok(!classify("gaxia_install", {}).paths.includes("ReplicatedStorage.Gaxia_Packages"));
  assert.equal(classify("gaxia_status", {}).effect, "read");
});
