// launch.mjs installs an entry's npm dependencies on first start. These tests run the
// real launch.mjs against a temp package dir, with a fake `npm` first on PATH that logs
// each call and fills node_modules slowly (like a real install), so concurrent launchers
// overlap without touching the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, delimiter } from "node:path";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";

const LAUNCH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "launch.mjs");
const PACKAGES = 20;

const FAKE_NPM = `
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
appendFileSync(process.env.FAKE_NPM_LOG, process.argv.slice(2).join(" ") + "\\n");
rmSync("node_modules", { recursive: true, force: true }); // npm ci starts from scratch
await sleep(300);
for (let i = 0; i < ${PACKAGES}; i++) {
  mkdirSync(join("node_modules", "pkg" + i), { recursive: true });
  writeFileSync(join("node_modules", "pkg" + i, "index.js"), "export default " + i + ";\\n");
  await sleep(15);
}
`;

function setup() {
  const root = mkdtempSync(join(tmpdir(), "launch-test-"));
  const bin = join(root, "bin");
  const pkg = join(root, "pkg");
  mkdirSync(bin);
  mkdirSync(pkg);
  const fake = join(bin, "fake-npm.mjs");
  writeFileSync(fake, FAKE_NPM);
  writeFileSync(join(bin, "npm"), `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`);
  chmodSync(join(bin, "npm"), 0o755);
  writeFileSync(join(bin, "npm.cmd"), `@"${process.execPath}" "${fake}" %*\r\n`);
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "fixture", type: "module", private: true }));
  writeFileSync(join(pkg, "entry.mjs"), "");

  const log = join(root, "npm-calls.log");
  writeFileSync(log, "");
  const env = { ...process.env, FAKE_NPM_LOG: log };
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") || "PATH";
  env[pathKey] = bin + delimiter + (env[pathKey] || "");

  return {
    root, pkg, env,
    npmCalls: () => readFileSync(log, "utf8").split("\n").filter(Boolean).length,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function launch(fx, entry, ...args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [LAUNCH, join(fx.pkg, entry), ...args], { env: fx.env });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code, stderr }));
  });
}

function assertCompleteInstall(pkg) {
  for (let i = 0; i < PACKAGES; i++) {
    assert.ok(existsSync(join(pkg, "node_modules", "pkg" + i, "index.js")), `node_modules/pkg${i}/index.js missing`);
  }
  assert.ok(existsSync(join(pkg, "node_modules", ".gaxia-rbx-tools-installed")), "install marker missing");
}

test("concurrent first starts run exactly one install and leave node_modules complete", { timeout: 60_000 }, async () => {
  const fx = setup();
  try {
    const results = await Promise.all([1, 2, 3, 4].map(() => launch(fx, "entry.mjs", "--install-only")));
    for (const r of results) assert.equal(r.code, 0, r.stderr);
    assert.equal(fx.npmCalls(), 1);
    assertCompleteInstall(fx.pkg);
    assert.ok(!existsSync(join(fx.pkg, ".gaxia-rbx-tools-install.lock")), "install lock left behind");
  } finally {
    fx.cleanup();
  }
});

test("a lock left by a dead launcher is taken over instead of waited on", { timeout: 30_000 }, async () => {
  const fx = setup();
  try {
    const deadPid = spawnSync(process.execPath, ["-e", ""]).pid;
    writeFileSync(join(fx.pkg, ".gaxia-rbx-tools-install.lock"), JSON.stringify({ pid: deadPid, at: Date.now() }));
    const r = await launch(fx, "entry.mjs", "--install-only");
    assert.equal(r.code, 0, r.stderr);
    assert.equal(fx.npmCalls(), 1);
    assertCompleteInstall(fx.pkg);
    assert.ok(!existsSync(join(fx.pkg, ".gaxia-rbx-tools-install.lock")), "stale lock not cleaned up");
  } finally {
    fx.cleanup();
  }
});

test("a module missing from an installed node_modules drops the marker so the next start reinstalls", { timeout: 60_000 }, async () => {
  const fx = setup();
  try {
    assert.equal((await launch(fx, "entry.mjs", "--install-only")).code, 0);
    // Corrupt the install the way the 2026-09-24 race did: a package's files vanish.
    writeFileSync(join(fx.pkg, "entry.mjs"), 'import "./node_modules/pkg7/index.js";\n');
    unlinkSync(join(fx.pkg, "node_modules", "pkg7", "index.js"));

    const broken = await launch(fx, "entry.mjs");
    assert.notEqual(broken.code, 0);
    assert.ok(!existsSync(join(fx.pkg, "node_modules", ".gaxia-rbx-tools-installed")), "marker still trusted");
    assert.match(broken.stderr, /reconnect/i);

    assert.equal((await launch(fx, "entry.mjs")).code, 0);
    assert.equal(fx.npmCalls(), 2);
    assertCompleteInstall(fx.pkg);
  } finally {
    fx.cleanup();
  }
});
