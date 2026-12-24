/**
 * server/test/broker/broker-client.test.mjs
 * Integration suite for the FE broker client (broker-client.mjs):
 *   - per-cwd session_id persistence + the C4 machine-token load/mint
 *   - the §3.2 direct-bind election (STEP A in-proc win, STEP B connect,
 *     STEP C detached spawn) reconciled to the REAL createBrokerCore (registry
 *     injected; un-listened httpServer; HTTP-only session plane — there is no
 *     in-proc `core.submitFromSession`, so the in-proc leader talks to its own
 *     bound loopback exactly like a remote client, tagged role:"inproc").
 *   - the §3.4 detached-spawn env ALLOWLIST (no ROBLOX_OPEN_CLOUD_* / *_KEY leak)
 *   - the §3.3 older/stranger /health discrimination
 *   - the two-simultaneous-FE race (exactly one leader, the other connects)
 *
 * Runs under `node --test server/test/broker/broker-client.test.mjs` with NO node_modules.
 * Every server binds an EPHEMERAL port (0) — never 8765 (Roblox) / 8766 (Blender).
 *
 * Isolation: LOCALAPPDATA is repointed at a fresh temp dir BEFORE the module is
 * imported (dynamic import after the env mutation) so the exported SESSION_DIR /
 * BROKER_TOKEN_PATH constants resolve inside the sandbox — the real per-user
 * Roblox-MCP dir is never touched.
 */
import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort } from "../helpers/free-port.mjs";

// ── sandbox the per-user dir, then import the module under test ──
const SANDBOX = mkdtempSync(join(tmpdir(), "rbxmcp-bc-"));
process.env.LOCALAPPDATA = SANDBOX;
// Make sure no stray token from the real env forces auth in the election tests.
delete process.env.ROBLOX_MCP_TOKEN;
// Tests run inside Claude Code: per-cwd ids are the default here.
delete process.env.CLAUDE_CODE_SESSION_ID;
delete process.env.ROBLOX_MCP_SESSION_NAME;
process.env.ROBLOX_MCP_ALLOW_TOKENLESS = "1"; // tokenless election in tests

const mod = await import("../../lib/broker/broker-client.mjs");
const {
  loadOrMintSessionId,
  loadOrMintMachineToken,
  ensureBroker,
  SESSION_DIR,
  BROKER_TOKEN_PATH,
} = mod;

const CLIENT_URL = new URL("../../lib/broker/broker-client.mjs", import.meta.url).href;

after(() => { try { rmSync(SANDBOX, { recursive: true, force: true }); } catch {} });

// ── helpers ──────────────────────────────────────────────────────────────
// A real-clock delay (captured before any test mocks setTimeout).
const realSetTimeout = setTimeout;
const delayReal = (ms) => new Promise((r) => realSetTimeout(r, ms));
// GET /health JSON from a port.
function getHealth(port) {
  return new Promise((resolve, reject) => {
    const r = http.request(
      { host: "127.0.0.1", port, path: "/health", headers: { Host: `127.0.0.1:${port}` } },
      (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => { try { resolve({ status: res.statusCode, json: JSON.parse(d) }); } catch { resolve({ status: res.statusCode, json: null }); } });
      }
    );
    r.on("error", reject);
    r.end();
  });
}
// Stand up a REAL broker-core server (registry injected) on a concrete port.
async function startRealBroker(port, authToken = "") {
  const { createRegistry } = await import("../../lib/broker/registry.mjs");
  const { createBrokerCore } = await import("../../lib/broker/broker-core.mjs");
  const registry = createRegistry({ now: Date.now, thresholds: {} });
  const core = createBrokerCore({ registry, now: Date.now, authToken, brandPrefix: "[t-broker]" });
  await new Promise((r) => core.httpServer.listen(port, "127.0.0.1", r));
  return { core, registry, close: () => core.httpServer.close() };
}

// ───────────────────────────────────────────────────────────────────────────
// Step 1/3: per-cwd session_id persistence
// ───────────────────────────────────────────────────────────────────────────
test("loadOrMintSessionId: stable per-cwd, file persisted, distinct cwds differ", () => {
  const a = loadOrMintSessionId("C:/fake/cwd/alpha");
  const a2 = loadOrMintSessionId("C:/fake/cwd/alpha");
  const b = loadOrMintSessionId("C:/fake/cwd/beta");
  assert.match(a, /^[0-9a-f-]{36}$/i, "minted a UUID");
  assert.equal(a, a2, "same cwd -> same id across calls (persisted)");
  assert.notEqual(a, b, "different cwd -> different id");
  assert.ok(existsSync(SESSION_DIR), "session dir created");
});

// ───────────────────────────────────────────────────────────────────────────
// C4: machine token load-or-mint (single implementation, shared with broker.mjs)
// ───────────────────────────────────────────────────────────────────────────
test("loadOrMintMachineToken: mints once, persists to BROKER_TOKEN_PATH, stable across calls", () => {
  // Force the mint path (ignore the ALLOW_TOKENLESS we set for the election tests).
  const t1 = loadOrMintMachineToken({ allowTokenless: false });
  assert.ok(typeof t1 === "string" && t1.length >= 16, "minted a non-trivial token");
  assert.ok(existsSync(BROKER_TOKEN_PATH), "token file written");
  const onDisk = readFileSync(BROKER_TOKEN_PATH, "utf8").trim();
  assert.equal(onDisk, t1, "file holds exactly the minted token");
  const t2 = loadOrMintMachineToken({ allowTokenless: false });
  assert.equal(t2, t1, "second call reads the same persisted token");
});

test("loadOrMintMachineToken: ROBLOX_MCP_ALLOW_TOKENLESS=1 (or allowTokenless) -> '' when no file & no override", () => {
  // Use a throwaway sandbox path so the persisted token above doesn't satisfy it.
  const saved = process.env.LOCALAPPDATA;
  const tmp = mkdtempSync(join(tmpdir(), "rbxmcp-tokenless-"));
  process.env.LOCALAPPDATA = tmp;
  try {
    // The module's BROKER_TOKEN_PATH was bound at import to the original sandbox,
    // so exercise the explicit knobs instead: allowTokenless short-circuits to "".
    const tok = loadOrMintMachineToken({ allowTokenless: true, tokenPath: join(tmp, "broker-token") });
    assert.equal(tok, "", "tokenless opt-out returns empty string (no mint)");
    assert.equal(existsSync(join(tmp, "broker-token")), false, "no file written under tokenless");
  } finally {
    process.env.LOCALAPPDATA = saved;
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("loadOrMintMachineToken: allowTokenless=true returns '' even when token file exists (bug fix)", () => {
  // BUG: prior to fix, the function read token file BEFORE checking allowTokenless,
  // so the opt-out was ignored when a persisted token existed. This test reproduces
  // the bug — it creates a token file first, then calls with allowTokenless:true.
  const tmp = mkdtempSync(join(tmpdir(), "rbxmcp-tokenless-bug-"));
  const tokenPath = join(tmp, "broker-token");
  try {
    // 1. Create a persisted token file (simulate prior mint)
    writeFileSync(tokenPath, "persisted-token-from-earlier-run", { mode: 0o600 });
    assert.ok(existsSync(tokenPath), "pre-condition: token file exists");

    // 2. Call with allowTokenless:true — should return "" (ignore file)
    const tok = loadOrMintMachineToken({ allowTokenless: true, tokenPath });
    assert.equal(tok, "", "allowTokenless:true must return '' even when token file exists");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("C4 token agreement: spawned broker.mjs and loadOrMintMachineToken read the SAME token from the SAME path", async () => {
  // A fresh sandbox with NO pre-existing token and NO tokenless opt-out: the
  // real broker.mjs entry must MINT a broker-token, and the shared helper (what
  // ensureBroker's in-proc leader uses) must then read back the exact same value.
  const tmp = mkdtempSync(join(tmpdir(), "rbxmcp-c4-"));
  const tokenPath = join(tmp, "Roblox-MCP", "broker-token");
  const brokerPath = fileURLToPath(new URL("../../broker.mjs", import.meta.url));
  const port = await freePort();
  const child = spawn(process.execPath, [brokerPath], {
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      LOCALAPPDATA: tmp, MCP_BROKER_PORT: String(port), MCP_BROKER_HOST: "127.0.0.1",
      // no ROBLOX_MCP_TOKEN, no ROBLOX_MCP_ALLOW_TOKENLESS -> default-ON mint
    },
    stdio: ["ignore", "ignore", "pipe"], windowsHide: true,
  });
  child.stderr.setEncoding("utf8");
  let err = "";
  child.stderr.on("data", (c) => (err += c));
  try {
    // Wait until the broker reports it is listening (auth ON => it minted a token).
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error(`broker did not start; stderr=${err}`)), 5_000);
      child.stderr.on("data", () => { if (/listening/.test(err)) { clearTimeout(to); resolve(); } });
      child.on("error", reject);
    });
    assert.match(err, /auth ON/, "broker.mjs minted a machine token (auth ON)");
    assert.ok(existsSync(tokenPath), "broker.mjs persisted broker-token under the sandbox path");
    const onDisk = readFileSync(tokenPath, "utf8").trim();
    // The shared helper, pointed at the SAME path, returns the SAME token the
    // broker minted — the single-implementation agreement C4 requires.
    // Override allowTokenless:false because the test suite's global env sets it to "1".
    const viaHelper = loadOrMintMachineToken({ tokenPath, allowTokenless: false });
    assert.equal(viaHelper, onDisk, "in-proc leader's helper agrees with the spawned broker's token");
  } finally {
    child.kill();
    await new Promise((r) => child.on("close", r));
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Step 5/7: STEP B — connect as a CLIENT to an already-running broker
// ───────────────────────────────────────────────────────────────────────────
test("ensureBroker STEP B: connects as CLIENT to an already-running broker; submit round-trips", async () => {
  const port = await freePort();
  const { close } = await startRealBroker(port, "");
  try {
    const client = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "deadbeef-dead-dead-dead-deadbeef0001" });
    assert.equal(client.role, "client", "second arrival is a CLIENT, not the in-proc leader");
    assert.equal(typeof client.brokerId, "string");
    assert.equal(client.httpServer, null, "a remote client owns no httpServer");

    // register mints + holds a session_token (round-trips through HTTP).
    const reg = await client.register();
    assert.equal(reg.ok, true);
    assert.equal(typeof reg.session_token, "string");

    // submit() is byte-identical signature; with no plugin/studio the real broker
    // resolves the session-plane result to a NO_TARGET typed error (not a timeout).
    const r = await client.submit("ping", { x: 1 }, 300);
    assert.ok(r && r.error, "submit resolves a typed-error object when no studio is reachable");
    assert.equal(r.code, "NO_TARGET", "no studio paired -> NO_TARGET (today's session-plane contract)");

    // getStatus() ALWAYS returns a Promise, resolving to the 5 legacy keys.
    const statusP = client.getStatus();
    assert.equal(typeof statusP.then, "function", "getStatus() is a Promise");
    const status = await statusP;
    for (const k of ["pluginConnected", "msSinceLastPoll", "queued", "inFlight", "ready"]) assert.ok(k in status, `status has ${k}`);
    assert.equal(typeof status.then, "undefined", "resolved status is a plain object, not a thenable");

    // listStudios round-trips the registry snapshot.
    const list = await client.listStudios();
    assert.ok(Array.isArray(list.studios), "listStudios returns a studios array");

    client.stopHeartbeat();
    await client.deregister();
  } finally {
    close();
  }
});

// ───────────────────────────────────────────────────────────────────────────
// FIX 1: detach_studio admin-steal is REACHABLE — self-unpair leaves another
// session's pair intact; a targeted detach_studio force-frees it (the only
// documented escape from STUDIO_BUSY).
// ───────────────────────────────────────────────────────────────────────────
test("detach_studio: self-unpair does NOT free another session's studio; targeted detach_studio admin-steals it", async () => {
  const port = await freePort();
  const { registry, close } = await startRealBroker(port, "");
  try {
    // A live studio S that session A will attach.
    const t = Date.now();
    registry.upsertStudio({ studioId: "5d1ea101", label: "Steal", connId: 1 }, t);
    registry.touchStudio("5d1ea101", t);

    const clientA = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "aaaa1111-aaaa-1111-aaaa-1111aaaa1111" });
    const clientB = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "bbbb2222-bbbb-2222-bbbb-2222bbbb2222" });
    assert.equal(clientB.role, "client", "second arrival is a CLIENT");
    try {
      await clientA.register();
      await clientB.register();

      // A attaches S → A is paired to S.
      const att = await clientA.attachStudio("5d1ea101");
      assert.equal(att.ok, true);
      assert.equal(att.studio_id, "5d1ea101");
      assert.equal(registry.getStudio("5d1ea101").pairedSessionId, "aaaa1111-aaaa-1111-aaaa-1111aaaa1111");

      // B's SELF-unpair (no target) must NOT touch A's pair of S.
      const selfUnpair = await clientB.detachStudio();
      assert.equal(selfUnpair.ok, true);
      assert.equal(registry.getStudio("5d1ea101").pairedSessionId, "aaaa1111-aaaa-1111-aaaa-1111aaaa1111",
        "self-unpair by B leaves A↔S intact");

      // B attaching S now hits STUDIO_BUSY (it is paired to A).
      const busy = await clientB.attachStudio("5d1ea101");
      assert.equal(busy.code, "STUDIO_BUSY", "attach onto another session's studio is busy");

      // B's TARGETED detach_studio { target:S } admin-steals it → A no longer paired.
      const steal = await clientB.detachStudio("5d1ea101");
      assert.equal(steal.ok, true, `admin steal envelope: ${JSON.stringify(steal)}`);
      assert.equal(steal.freed.studio_id, "5d1ea101");
      assert.equal(steal.freed.former_session_id, "aaaa1111-aaaa-1111-aaaa-1111aaaa1111");
      assert.equal(registry.getStudio("5d1ea101").pairedSessionId, null, "S is freed after the steal");

      // B can now attach S with no STUDIO_BUSY.
      const ok = await clientB.attachStudio("5d1ea101");
      assert.equal(ok.ok, true, `attach after steal succeeds: ${JSON.stringify(ok)}`);
      assert.equal(registry.getStudio("5d1ea101").pairedSessionId, "bbbb2222-bbbb-2222-bbbb-2222bbbb2222");

      // A targeted detach against a NON-EXISTENT label surfaces a typed error (resolution).
      const miss = await clientB.detachStudio("no-such-studio-xyz");
      assert.ok(miss && miss.error, "unresolved target → typed error envelope");
    } finally {
      clientA.stopHeartbeat();
      clientB.stopHeartbeat();
    }
  } finally {
    close();
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Step 9: STEP A — first arrival wins the direct bind, becomes the in-proc leader
// ───────────────────────────────────────────────────────────────────────────
test("ensureBroker STEP A: first arrival wins the direct bind and becomes the in-proc leader", async () => {
  const port = await freePort();
  const leader = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001" });
  try {
    assert.equal(leader.role, "inproc", "lone session is the in-proc leader (zero-config short-circuit)");
    assert.ok(leader.httpServer, "in-proc leader exposes its httpServer for idle-reap");
    // /health is served by the in-proc broker, classifying as a real broker.
    const h = await getHealth(leader.httpServer.address().port);
    assert.equal(h.status, 200);
    assert.equal(h.json.role, "broker");
    assert.equal(h.json.proto, 1);
    // submit() round-trips to the in-proc broker over loopback; no plugin -> NO_TARGET.
    const r = await leader.submit("ping", { x: 1 }, 300);
    assert.ok(r && r.error, "in-proc submit returns a typed-error object with no studio");
    assert.equal(r.code, "NO_TARGET");
    // getStatus is still a Promise even in-proc.
    const sp = leader.getStatus();
    assert.equal(typeof sp.then, "function");
    const st = await sp;
    assert.ok("pluginConnected" in st);
    leader.stopHeartbeat();
  } finally {
    leader.httpServer.close();
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Step 11: REQUIRED — two simultaneous FEs race the same port
// ───────────────────────────────────────────────────────────────────────────
test("REQUIRED: two simultaneous FEs race the same port — exactly one leader, the other connects", async () => {
  // Each racer loads the client, says "ready", and waits for "go", so both
  // call ensureBroker at the same moment however long node takes to start (on
  // a loaded machine one start can lag the other by more than a second, and
  // the later one would then find the port free instead of racing for it).
  // The leader holds the port until the parent says "exit", after both
  // racers have reported.
  // NOTE: under \`node --input-type=module -e <script> A B\`, the user args land
  // at process.argv[1]/[2] (there is no script-path slot for -e), so port=argv[1].
  const childScript = `
    import { ensureBroker } from ${JSON.stringify(CLIENT_URL)};
    const port = Number(process.argv[1]);
    const sid = process.argv[2];
    const lines = [];
    let wake = null;
    let buf = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\\n")) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1); }
      if (wake) wake();
    });
    const next = async (want) => {
      for (;;) {
        const i = lines.indexOf(want);
        if (i >= 0) { lines.splice(i, 1); return; }
        await new Promise((r) => (wake = r));
      }
    };
    process.stdout.write("ready\\n");
    await next("go");
    const c = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[race]", sessionId: sid });
    process.stdout.write(JSON.stringify({ role: c.role, brokerId: c.brokerId }) + "\\n");
    c.stopHeartbeat();
    if (c.role === "inproc") { await next("exit"); c.httpServer.close(); }
    process.stdin.destroy();
  `;
  const spawnChild = (port, sid) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", childScript, String(port), sid],
      // IDLE_MS 0: a STEP C broker, if the race ends at one, exits ~5s after its racers do.
      { env: { ...process.env, LOCALAPPDATA: SANDBOX, ROBLOX_MCP_ALLOW_TOKENLESS: "1", ROBLOX_MCP_BROKER_IDLE_MS: "0" } });
    const child = { p, out: "", err: "" };
    p.stdout.setEncoding("utf8");
    p.stderr.setEncoding("utf8");
    p.stderr.on("data", (c) => (child.err += c));
    // A racer that has already closed its stdin makes the parent's "exit" write fail with EPIPE.
    p.stdin.on("error", () => {});
    const waiters = [];
    p.stdout.on("data", (c) => { child.out += c; for (const w of waiters.splice(0)) w(); });
    // Resolves when stdout has `n` lines, or the child has exited.
    child.lines = (n) => new Promise((resolve) => {
      const check = () => {
        const got = child.out.split("\n").filter(Boolean);
        if (got.length >= n || p.exitCode !== null) return resolve(got);
        waiters.push(check);
      };
      p.once("close", () => resolve(child.out.split("\n").filter(Boolean)));
      check();
    });
    child.closed = new Promise((resolve) => { if (p.exitCode !== null) resolve(); else p.once("close", resolve); });
    return child;
  };
  // One race on `port`: each racer's report ({role, brokerId} or null) and stderr.
  const race = async (port) => {
    const racers = [
      spawnChild(port, "11111111-1111-1111-1111-111111111111"),
      spawnChild(port, "22222222-2222-2222-2222-222222222222"),
    ];
    try {
      const ready = await Promise.all(racers.map((r) => r.lines(1)));
      assert.deepEqual(ready.map((l) => l[0]), ["ready", "ready"], `both racers started (a.err=${racers[0].err} b.err=${racers[1].err})`);
      for (const r of racers) r.p.stdin.write("go\n");
      const lines = await Promise.all(racers.map((r) => r.lines(2)));
      const reports = lines.map((l) => { try { return JSON.parse(l[1]); } catch { return null; } });
      return { reports, errs: racers.map((r) => r.err) };
    } finally {
      for (const r of racers) { if (r.p.exitCode === null) r.p.stdin.end("exit\n"); }
      await Promise.race([Promise.all(racers.map((r) => r.closed)), new Promise((r) => setTimeout(r, 5000))]);
      for (const r of racers) if (r.p.exitCode === null) r.p.kill();
    }
  };
  // On Linux both racers can lose STEP A's bind (see elect's STEP B); the next
  // test reproduces that outcome on demand.
  const { reports, errs: [aErr, bErr] } = await race(await freePort());
  const roles = reports.map((r) => r?.role ?? null);
  const leaders = roles.filter((r) => r === "inproc").length;
  const clients = roles.filter((r) => r === "client").length;
  const seen = `reports=${JSON.stringify(reports)}`;
  assert.equal(leaders, 1, `exactly one leader (${seen}; a.err=${aErr} b.err=${bErr})`);
  assert.equal(clients, 1, `the other connected as a client (${seen})`);
  // Some other broker on the port would also turn a racer into a "client".
  const leader = reports.find((r) => r.role === "inproc");
  const client = reports.find((r) => r.role === "client");
  assert.equal(client.brokerId, leader.brokerId, `the client reached the leader's broker, not another one on the port (${seen})`);
});

// Both FEs can lose STEP A's bind and leave nobody on the port: on Linux, two
// SO_REUSEADDR binds of one port can both pass bind() and then both fail
// listen() with EADDRINUSE. A holder that lets go right after STEP A stands in
// for that here. The port is free again, so an election must still pick one
// in-proc leader, not wait for nobody and fall to STEP C's detached broker.
test("both FEs lose the bind and the port frees up — STEP B binds again, exactly one leader", async () => {
  const port = await freePort();
  // Holds the port and resets every connection (no broker answers, and the RST
  // leaves no TIME_WAIT on the port), until it closes 150ms in.
  const holder = net.createServer((s) => s.resetAndDestroy());
  await new Promise((r) => holder.listen(port, "127.0.0.1", r));
  const savedIdle = process.env.ROBLOX_MCP_BROKER_IDLE_MS;
  process.env.ROBLOX_MCP_BROKER_IDLE_MS = "0"; // a STEP C broker, if one is spawned, exits ~5s after its sessions
  const elect = (sessionId) => ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId });
  const conns = [];
  try {
    // allSettled: when one FE throws, the other's in-proc server still gets closed below,
    // or its listener would keep node --test from exiting.
    const both = Promise.allSettled([elect("cccccccc-cccc-cccc-cccc-cccccccc0001"), elect("cccccccc-cccc-cccc-cccc-cccccccc0002")]);
    setTimeout(() => holder.close(), 150);
    const settled = await both;
    for (const s of settled) if (s.status === "fulfilled") conns.push(s.value);
    assert.deepEqual(settled.filter((s) => s.status === "rejected").map((s) => String(s.reason)), [], "both FEs elected without an error");
    const roles = conns.map((c) => c.role).sort();
    const seen = JSON.stringify(conns.map((c) => ({ role: c.role, brokerId: c.brokerId })));
    assert.deepEqual(roles, ["client", "inproc"], `one leader, one client (${seen})`);
    assert.equal(conns[0].brokerId, conns[1].brokerId, `the client reached the leader's broker (${seen})`);
  } finally {
    for (const c of conns) { c.stopHeartbeat(); c.httpServer?.close(); }
    holder.close();
    if (savedIdle === undefined) delete process.env.ROBLOX_MCP_BROKER_IDLE_MS; else process.env.ROBLOX_MCP_BROKER_IDLE_MS = savedIdle;
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Re-election: when the in-proc leader's session exits, its broker dies with
// it. The surviving sessions must re-run the election on their next call
// instead of failing with ECONNREFUSED until they are restarted.
// ───────────────────────────────────────────────────────────────────────────
// Kill a leader the way its process exit would: no heartbeat, no listener,
// and every open socket (keep-alive included) dropped.
function killLeader(leader) {
  leader.stopHeartbeat();
  leader.httpServer.close();
  leader.httpServer.closeAllConnections();
}

test("re-election: a client whose leader died becomes the leader; listStudios and submit then work", async () => {
  const port = await freePort();
  const a = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "a0a0a0a0-0000-0000-0000-00000000000a" });
  const bSid = "b0b0b0b0-0000-0000-0000-00000000000b";
  const b = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: bSid });
  assert.equal(a.role, "inproc");
  assert.equal(b.role, "client");
  await b.register();
  const oldBrokerId = b.brokerId;
  killLeader(a);
  try {
    const list = await b.listStudios();
    assert.ok(Array.isArray(list.studios), `listStudios works after the leader died: ${JSON.stringify(list)}`);
    assert.equal(b.role, "inproc", "B re-ran the election and won the bind");
    assert.ok(b.httpServer, "the new leader exposes its httpServer (server.mjs teardown closes it)");
    assert.equal(b.httpServer.address().port, port, "the new leader holds the configured port");
    assert.notEqual(b.brokerId, oldBrokerId, "B registered with the new broker");
    const h = await getHealth(port);
    assert.equal(h.json.brokerId, b.brokerId);

    const r = await b.submit("ping", { x: 1 }, 300);
    assert.equal(r.code, "NO_TARGET", `submit reaches the new broker: ${JSON.stringify(r)}`);
    const st = await b.getStatus();
    assert.equal(st.code, undefined, `getStatus reaches the new broker: ${JSON.stringify(st)}`);
  } finally {
    b.stopHeartbeat();
    b.httpServer?.close();
  }
});

test("re-election: the heartbeat notices a dead leader and re-elects", async () => {
  const port = await freePort();
  const a = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "a1a1a1a1-0000-0000-0000-00000000000a" });
  const b = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "b1b1b1b1-0000-0000-0000-00000000000b" });
  await b.register();
  killLeader(a);
  try {
    const hb = await b.heartbeat();
    assert.equal(hb.ok, true, `heartbeat succeeds against the new broker: ${JSON.stringify(hb)}`);
    assert.equal(b.role, "inproc");
  } finally {
    b.stopHeartbeat();
    b.httpServer?.close();
  }
});

test("re-election: two orphaned clients — exactly one becomes leader, the other connects to it", async () => {
  const port = await freePort();
  const a = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "a2a2a2a2-0000-0000-0000-00000000000a" });
  const b = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "b2b2b2b2-0000-0000-0000-00000000000b" });
  const c = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "c2c2c2c2-0000-0000-0000-00000000000c" });
  await b.register();
  await c.register();
  killLeader(a);
  const clients = [b, c];
  try {
    const [lb, lc] = await Promise.all([b.listStudios(), c.listStudios()]);
    assert.ok(Array.isArray(lb.studios) && Array.isArray(lc.studios), `both calls succeed: ${JSON.stringify([lb, lc])}`);
    const leaders = clients.filter((x) => x.role === "inproc");
    const followers = clients.filter((x) => x.role === "client");
    assert.equal(leaders.length, 1, `exactly one leader (roles=${clients.map((x) => x.role)})`);
    assert.equal(followers.length, 1, "the other connected as a client");
    assert.equal(followers[0].brokerId, leaders[0].brokerId, "the follower talks to the new leader's broker");
    // Both sessions are registered with the one surviving broker.
    const list = await leaders[0].listStudios();
    const ids = list.sessions.map((s) => s.sessionId).sort();
    assert.deepEqual(ids, ["b2b2b2b2-0000-0000-0000-00000000000b", "c2c2c2c2-0000-0000-0000-00000000000c"],
      "both sessions kept their ids and registered with the new broker");
  } finally {
    for (const x of clients) x.stopHeartbeat();
    for (const x of clients) x.httpServer?.close();
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Step 13: REQUIRED — detached-spawn env ALLOWLIST (no secret leakage)
// ───────────────────────────────────────────────────────────────────────────
test("REQUIRED: detached spawn env is an allowlist — no ROBLOX_OPEN_CLOUD_* / *_KEY leaks", async () => {
  // Build the allowlist EXACTLY as spawnDetachedBroker() does and spawn a probe
  // that dumps its env — asserting forbidden vars are absent, required ones present.
  const probe = `process.stdout.write(JSON.stringify(process.env));`;
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    MCP_BROKER_PORT: "65000",
    MCP_BROKER_HOST: "127.0.0.1",
    MCP_BROKER_ROLE: "spawned",
    ROBLOX_MCP_TOKEN: "tok123",
    ROBLOX_MCP_BROKER_IDLE_MS: process.env.ROBLOX_MCP_BROKER_IDLE_MS ?? "",
  };
  const child = await new Promise((resolve) => {
    const p = spawn(process.execPath, ["-e", probe], { env, windowsHide: true });
    let out = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c) => (out += c));
    p.on("close", () => resolve(out));
  });
  const got = JSON.parse(child);
  for (const k of Object.keys(got)) {
    assert.ok(!/^ROBLOX_OPEN_CLOUD_/i.test(k), `leaked ${k}`);
    assert.ok(!/_KEY$/i.test(k), `leaked ${k}`);
    assert.ok(!/_API_KEY$/i.test(k), `leaked ${k}`);
  }
  assert.equal(got.MCP_BROKER_PORT, "65000");
  assert.equal(got.MCP_BROKER_ROLE, "spawned");
  assert.equal(got.ROBLOX_MCP_TOKEN, "tok123");
});

test("REQUIRED: spawnDetachedBroker source carries no {...process.env} spread", () => {
  const src = readFileSync(new URL("../../lib/broker/broker-client.mjs", import.meta.url), "utf8");
  // Guard against a future regression that copies the full env into the child.
  assert.ok(!/spawn\([\s\S]*?env:\s*\{\s*\.\.\.process\.env/.test(src), "spawn env must be an explicit allowlist, not a spread");
  assert.ok(!/env:\s*\{[\s\S]*?ROBLOX_OPEN_CLOUD/.test(src), "ROBLOX_OPEN_CLOUD_* must never appear in the spawn env block");
});

// ───────────────────────────────────────────────────────────────────────────
// Step 15: §3.3 older / stranger /health discrimination
// ───────────────────────────────────────────────────────────────────────────
test("ensureBroker STEP B: older same-family server on the port -> clear restart error (no competitor spawn)", async () => {
  const port = await freePort();
  // An OLD inline createBridge answers /health as { ok, queued, inFlight } — no role/proto.
  const old = http.createServer((req, res) => {
    if (req.url === "/health") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ok: true, queued: 0, inFlight: 0 })); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => old.listen(port, "127.0.0.1", r));
  try {
    await assert.rejects(
      ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "cccccccc-cccc-cccc-cccc-cccccccc0001" }),
      /older\/incompatible/i,
    );
  } finally { old.close(); }
});

test("ensureBroker STEP B: unrelated process on the port -> FATAL non-broker error after retry window", async () => {
  const port = await freePort();
  const stranger = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  await new Promise((r) => stranger.listen(port, "127.0.0.1", r));
  try {
    await assert.rejects(
      ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "dddddddd-dddd-dddd-dddd-dddddddd0001" }),
      /non-broker process/i,
    );
  } finally { stranger.close(); }
});

// ───────────────────────────────────────────────────────────────────────────
// Transport-level watchdog injection (v6.1 review 2026-09-05): every COMMAND
// transport budgets payload.timeout_s at the transport layer; submitControl
// stays pristine; an explicit payload.timeout_s is preserved.
// ───────────────────────────────────────────────────────────────────────────
test("watchdog transport injection: submit/submitTo/fanoutSubmit budget payload.timeout_s; submitControl does not", async () => {
  const seen = [];
  const fake = http.createServer((rq, rs) => {
    let data = "";
    rq.on("data", (c) => (data += c));
    rq.on("end", () => {
      if (rq.method === "GET" && rq.url === "/health") {
        rs.setHeader("content-type", "application/json");
        return rs.end(JSON.stringify({ ok: true, role: "broker", proto: 1, brokerId: "fake-broker-w1" }));
      }
      if (rq.method === "POST" && rq.url === "/fe/register") {
        return rs.end(JSON.stringify({ ok: true, session_token: "st-fake", brokerId: "fake-broker-w1" }));
      }
      if (rq.method === "POST" && rq.url === "/session/submit") {
        seen.push(JSON.parse(data));
        return rs.end(JSON.stringify({ ok: true }));
      }
      return rs.end(JSON.stringify({ ok: true })); // heartbeats / deregister
    });
  });
  const port = await freePort();
  await new Promise((r) => fake.listen(port, "127.0.0.1", r));
  try {
    const client = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "feedface-feed-feed-feed-feedface0001" });
    await client.submit("op_a", { x: 1 }, 30_000);                 // → 35
    await client.submit("op_b", { x: 2, timeout_s: 99 }, 30_000);  // explicit preserved
    await client.submit("op_c", { x: 3 }, 300);                    // → floor 30
    await client.submitTo("aa11bb33", "op_d", { x: 4 }, 60_000);   // → 65, target kept
    await client.fanoutSubmit("op_e", { x: 5 }, 45_000);           // → 50, target "all"
    await client.submitControl(null, "__stop_play", {}, 30_000);   // NOT budgeted
    client.stopHeartbeat();
    await client.deregister();

    assert.equal(seen.length, 6);
    assert.equal(seen[0].payload.timeout_s, 35);
    assert.equal(seen[1].payload.timeout_s, 99);
    assert.equal(seen[2].payload.timeout_s, 30);
    assert.equal(seen[3].payload.timeout_s, 65);
    assert.equal(seen[3].target, "aa11bb33");
    assert.equal(seen[4].payload.timeout_s, 50);
    assert.equal(seen[4].target, "all");
    assert.equal(seen[5].payload.timeout_s, undefined); // control path untouched
  } finally { fake.close(); }
});

test("a command result keeps characters whose bytes are split between two chunks", async () => {
  const source = "สวัสดี 🎮";
  const reply = Buffer.from(JSON.stringify({ source }));
  const thai = reply.indexOf(Buffer.from("ส"));
  let cut = 0;
  const fake = http.createServer((rq, rs) => {
    rq.resume();
    rq.on("end", () => {
      if (rq.url === "/session/submit") {
        rs.write(reply.subarray(0, cut));
        setTimeout(() => rs.end(reply.subarray(cut)), 50);
        return;
      }
      rs.end(JSON.stringify({ ok: true, role: "broker", proto: 1, session_token: "st-fake", brokerId: "fake-broker-u1" }));
    });
  });
  const port = await freePort();
  await new Promise((r) => fake.listen(port, "127.0.0.1", r));
  let client;
  try {
    client = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "feedface-feed-feed-feed-feedface0002" });
    // Inside the second Thai character, then inside the emoji (the last 2 bytes are `"}`).
    for (cut of [thai + 4, reply.length - 4]) {
      assert.deepEqual(await client.submit("read_script", {}, 5000), { source }, `split after byte ${cut}`);
    }
  } finally {
    client?.stopHeartbeat();
    fake.closeAllConnections();
    fake.close();
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Shared Studio (spec 2026-11-09 §2a, §6): identity, session ops, notices,
// HTTP budget, BROKER_TIMEOUT, replay after a broker restart.
// ───────────────────────────────────────────────────────────────────────────
const { defaultLabel, HANDLES, appendNotices, submitHttpTimeout, rewriteSessionId } = mod;

test("loadOrMintSessionId: keyed by CLAUDE_CODE_SESSION_ID when set, per-cwd otherwise", () => {
  const a = loadOrMintSessionId("C:/fake/shared", "cs-session-one");
  const b = loadOrMintSessionId("C:/fake/shared", "cs-session-two");
  const a2 = loadOrMintSessionId("C:/fake/elsewhere", "cs-session-one");
  assert.notEqual(a, b, "two Claude sessions in one folder get different ids");
  assert.equal(a, a2, "one Claude session keeps its id across folders");
  const files = readdirSync(SESSION_DIR);
  const csFile = `session-cs-${createHash("sha256").update("cs-session-one").digest("hex").slice(0, 16)}.json`;
  assert.ok(files.includes(csFile), `persisted as ${csFile}`);
  // Unset (or blank) keeps the old per-cwd file.
  const c = loadOrMintSessionId("C:/fake/shared", "");
  assert.equal(loadOrMintSessionId("C:/fake/shared", "  "), c);
  assert.notEqual(c, a);
  // A 409 `suggested` id rewrites the same keyed file.
  rewriteSessionId("C:/fake/shared", "11111111-2222-3333-4444-555555555555", "cs-session-two");
  assert.equal(loadOrMintSessionId("C:/fake/shared", "cs-session-two"), "11111111-2222-3333-4444-555555555555");
});

test("defaultLabel: '<folder> · <Handle>' from a fixed ASCII list; ROBLOX_MCP_SESSION_NAME overrides", () => {
  assert.equal(HANDLES.length, 64);
  assert.equal(new Set(HANDLES).size, 64);
  for (const h of HANDLES) assert.match(h, /^[A-Z][a-z]+$/);
  const one = defaultLabel({ cwd: "C:/dev/gaxia-rbx-tools", csId: "cs-1", sessionId: "s-1", name: "" });
  assert.match(one, /^gaxia-rbx-tools \u00b7 [A-Z][a-z]+$/);
  assert.ok(HANDLES.includes(one.split(" \u00b7 ")[1]));
  assert.equal(defaultLabel({ cwd: "C:/x/gaxia-rbx-tools", csId: "cs-1", sessionId: "other", name: "" }), one, "handle follows the Claude session id");
  const handles = new Set(Array.from({ length: 40 }, (_, i) => defaultLabel({ cwd: "/p", csId: "", sessionId: `sid-${i}`, name: "" })));
  assert.ok(handles.size > 10, "without CLAUDE_CODE_SESSION_ID the broker session id picks the handle");
  assert.equal(defaultLabel({ cwd: "/p", csId: "cs-1", name: "  HUD UI " }), "HUD UI");
});

test("submitHttpTimeout: 2*timeoutMs + 130000", () => {
  assert.equal(submitHttpTimeout(30_000), 190_000);
  assert.equal(submitHttpTimeout(0), 130_000);
});

test("appendNotices: merges into a JSON object result once, else a trailing text block", () => {
  const r = { content: [{ type: "text", text: JSON.stringify({ ok: true, notices: ["A: x"] }) }] };
  const out = appendNotices(r, [{ code: "A", message: "x" }, { code: "B", message: "y" }, "C"]);
  assert.deepEqual(JSON.parse(out.content[0].text), { ok: true, notices: ["A: x", "B: y", "C"] });
  assert.equal(appendNotices(r, []), r, "no notices leaves the result untouched");
  const err = { content: [{ type: "text", text: "boom" }], isError: true };
  const out2 = appendNotices(err, [{ code: "B", message: "y" }]);
  assert.equal(out2.isError, true);
  assert.equal(out2.content[0].text, "boom");
  assert.deepEqual(JSON.parse(out2.content[1].text), { notices: ["B: y"] });
  const img = { content: [{ type: "text", text: "[1,2]" }, { type: "image", data: "x", mimeType: "image/png" }] };
  assert.equal(appendNotices(img, ["N"]).content.length, 3, "an array result keeps its blocks and gains one");
});

// A fake broker that records every request; `state` steers its answers.
async function fakeBroker(state) {
  const seen = [];
  const server = http.createServer((rq, rs) => {
    let data = "";
    rq.on("data", (c) => (data += c));
    rq.on("end", () => {
      const body = data ? JSON.parse(data) : null;
      const url = rq.url;
      seen.push({ method: rq.method, url, body, headers: rq.headers });
      rs.setHeader("content-type", "application/json");
      const send = (j) => rs.end(JSON.stringify(j));
      if (url === "/health") return send({ ok: true, role: "broker", proto: 1, brokerId: state.brokerId, features: state.features || ["shared-studio"] });
      if (url === "/fe/register") return send({ ok: true, session_token: "st", brokerId: state.brokerId, label: body.label, tag: "a1b2c3", ...(state.created ? { created: true } : {}) });
      if (url === "/fe/heartbeat") {
        if (state.hb401) { state.hb401 = false; rs.statusCode = 401; return send({ error: "unauthorized" }); }
        const notices = state.notices || [];
        state.notices = [];
        return send({ ok: true, brokerId: state.brokerId, notices, ...(state.hb || {}) });
      }
      if (url === "/session/submit") {
        if (state.hangSubmit) { state.onSubmit?.(); return undefined; } // never answers
        if (state.resetSubmit) { rq.socket.destroy(); return undefined; } // the broker dies mid-command
        if (state.submit401 > 0) { state.submit401--; rs.statusCode = 401; return send({ error: "unauthorized" }); } // a broker that does not know the session
        if (state.submitReply) return send(state.submitReply);
        return send({ ok: true });
      }
      // studioGone: the studio has not polled the (new) broker yet.
      const gone = () => send({ error: "UNKNOWN_TARGET", code: "UNKNOWN_TARGET" });
      if (url === "/session/attach") {
        if (state.studioGone) return gone();
        if (state.attachBusy) return send({ error: "STUDIO_BUSY", code: "STUDIO_BUSY" });
        return send({ ok: true, studio_id: body.target });
      }
      if (url === "/session/join") return state.studioGone ? gone() : send({ ok: true, studio_id: "S1", role: "member", ...(state.joinExtra || {}) });
      if (url === "/session/rename") return send({ ok: true, label: body.label, tag: "a1b2c3" });
      if (url === "/session/lease") {
        if (state.studioGone) return gone();
        const taken = (state.taken || []).find((p) => body.paths.includes(p));
        if (taken) return send({ error: "LEASE_CONFLICT", code: "LEASE_CONFLICT", conflicts: [{ path: taken, held_by: { label: "Other", tag: "ffffff" }, lease_path: taken }] });
        return send({ ok: true, studio_id: "S1" });
      }
      if (url === "/session/release") return send({ ok: true, released: body.paths || [] });
      if (url === "/session/unpair") return send({ ok: true });
      if (url.startsWith("/session/who")) return send({ studio_id: "S1", you: { label: "x", tag: "a1b2c3", role: "member" } });
      return send({ ok: true });
    });
  });
  const port = await freePort();
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { port, seen, close: () => { server.closeAllConnections(); server.close(); } };
}

test("shared-Studio ops hit the session plane; register's label and tag are kept", async () => {
  const state = { brokerId: "fb-1" };
  const fb = await fakeBroker(state);
  const client = await ensureBroker({ port: fb.port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "5ee5ee00-0000-0000-0000-000000000001" });
  try {
    await client.register();
    const reg = fb.seen.find((s) => s.url === "/fe/register");
    assert.match(reg.body.label, / \u00b7 [A-Z][a-z]+$/, "default label is '<folder> · <Handle>'");
    assert.equal(client.tag, "a1b2c3");
    assert.equal(client.label, reg.body.label);

    assert.equal((await client.joinStudio("Place1")).role, "member");
    assert.equal((await client.renameSession("HUD UI")).label, "HUD UI");
    assert.equal(client.label, "HUD UI");
    assert.equal((await client.leasePaths(["Workspace.A"], "arena", undefined)).ok, true);
    assert.deepEqual((await client.releaseLeases(["Workspace.A"], true, "S1")).released, ["Workspace.A"]);
    assert.equal((await client.who("Place 1")).you.role, "member");
    const by = (u) => fb.seen.find((s) => s.url.startsWith(u));
    assert.deepEqual(by("/session/join").body, { session_id: client.sessionId, target: "Place1" });
    assert.deepEqual(by("/session/rename").body, { session_id: client.sessionId, label: "HUD UI" });
    assert.deepEqual(by("/session/lease").body, { session_id: client.sessionId, paths: ["Workspace.A"], note: "arena" });
    assert.deepEqual(by("/session/release").body, { session_id: client.sessionId, target: "S1", paths: ["Workspace.A"], force: true });
    const w = by("/session/who");
    assert.equal(w.method, "GET");
    assert.equal(w.url, "/session/who?target=Place%201");
    assert.equal(w.headers["x-session-id"], client.sessionId);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("heartbeat notices are buffered (cap 20) and drained once", async () => {
  const state = { brokerId: "fb-2" };
  const fb = await fakeBroker(state);
  const client = await ensureBroker({ port: fb.port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "5ee5ee00-0000-0000-0000-000000000002" });
  try {
    state.notices = [{ t: 1, code: "MEMBER_JOINED", message: "HUD UI #a1b2c3 joined" }];
    await client.heartbeat();
    assert.deepEqual(client.drainNotices().map((n) => n.code), ["MEMBER_JOINED"]);
    assert.deepEqual(client.drainNotices(), []);
    state.notices = Array.from({ length: 25 }, (_, i) => ({ t: i, code: `N${i}`, message: "m" }));
    await client.heartbeat();
    const got = client.drainNotices();
    assert.equal(got.length, 20);
    assert.equal(got[0].code, "N5", "the oldest are dropped");
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("a client-side submit timeout is BROKER_TIMEOUT, delivered unknown, never 'rerun'", async () => {
  const state = { brokerId: "fb-3", hangSubmit: true };
  const fb = await fakeBroker(state);
  const client = await ensureBroker({ port: fb.port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "5ee5ee00-0000-0000-0000-000000000003" });
  await client.register();
  const arrived = new Promise((r) => { state.onSubmit = r; });
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let settled = false;
    const p = client.submit("get_tree", {}, 1_000).then((r) => { settled = true; return r; });
    await arrived;
    mock.timers.tick(submitHttpTimeout(1_000) - 1);
    await delayReal(50);
    assert.equal(settled, false, "still waiting just before 2*timeout + 130 s");
    mock.timers.tick(1);
    const r = await p;
    assert.equal(r.code, "BROKER_TIMEOUT");
    assert.equal(r.delivered, "unknown");
    assert.match(r.hint, /studio who/);
    assert.doesNotMatch(JSON.stringify(r), /rerun/i);
  } finally {
    mock.timers.reset();
    client.stopHeartbeat();
    fb.close();
  }
});

test("after a broker restart the client replays name, join and leases, and queues notices", async () => {
  const state = { brokerId: "fb-4a" };
  const fb = await fakeBroker(state);
  const client = await ensureBroker({ port: fb.port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: "5ee5ee00-0000-0000-0000-000000000004" });
  try {
    await client.register();
    await client.renameSession("HUD UI");
    await client.joinStudio("Place1");
    await client.leasePaths(["Workspace.A", "Workspace.B"], "hud", undefined);
    client.drainNotices();

    // The broker restarts; Workspace.B is now someone else's.
    state.brokerId = "fb-4b";
    state.taken = ["Workspace.B"];
    const mark = fb.seen.length;
    await client.heartbeat();
    await client.submit("get_tree", {}, 1_000); // waits for the replay
    const after = fb.seen.slice(mark).map((s) => s.url);
    assert.deepEqual(after.filter((u) => u !== "/fe/heartbeat"),
      ["/fe/register", "/session/join", "/session/lease", "/session/lease", "/session/submit"]);
    const reg = fb.seen.slice(mark).find((s) => s.url === "/fe/register");
    assert.equal(reg.body.label, "HUD UI", "the chosen name rides the new register");
    const join = fb.seen.slice(mark).find((s) => s.url === "/session/join");
    assert.equal(join.body.target, "S1", "rejoins the studio the broker resolved");
    const leases = fb.seen.slice(mark).filter((s) => s.url === "/session/lease").map((s) => s.body);
    assert.deepEqual(leases.map((b) => [b.paths, b.note, b.target]), [[["Workspace.A"], "hud", "S1"], [["Workspace.B"], "hud", "S1"]]);
    const notes = client.drainNotices();
    assert.deepEqual(notes.map((n) => n.code), ["BROKER_RESTARTED", "LEASE_LOST"]);
    assert.match(notes[0].message, /restored name "HUD UI", join S1, 1 lease/);
    assert.equal(notes[1].path, "Workspace.B");
    assert.deepEqual(notes[1].held_by, { label: "Other", tag: "ffffff" });

    // Self-detach leaves: the next restart has nothing to rejoin.
    await client.detachStudio();
    state.brokerId = "fb-4c";
    const mark2 = fb.seen.length;
    await client.heartbeat();
    await client.who();
    assert.deepEqual(fb.seen.slice(mark2).map((s) => s.url).filter((u) => u !== "/fe/heartbeat"), ["/fe/register", "/session/who"]);
    assert.deepEqual(client.drainNotices().map((n) => n.code), ["BROKER_RESTARTED"]);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Review fixes (2026-11-09): thresholds + sweep (B1), broker feature flag (B8),
// replay pending / owned / mirrored / after a drop (F1 F2 F3 F8), no resend (F4).
// ───────────────────────────────────────────────────────────────────────────
const { buildSpawnEnv } = mod;
const sid = (n) => `5ee5ee00-0000-0000-0000-0000000001${String(n).padStart(2, "0")}`;
const clientOn = (fb, n) => ensureBroker({ port: fb.port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: sid(n) });
const replayUrls = (fb, mark) => fb.seen.slice(mark).map((s) => s.url).filter((u) => u !== "/fe/heartbeat");

test("B1: the spawn env carries ROBLOX_MCP_LEASE_IDLE_MS", () => {
  const saved = process.env.ROBLOX_MCP_LEASE_IDLE_MS;
  try {
    process.env.ROBLOX_MCP_LEASE_IDLE_MS = "1234";
    assert.equal(buildSpawnEnv({ port: 1, host: "127.0.0.1" }).ROBLOX_MCP_LEASE_IDLE_MS, "1234");
    delete process.env.ROBLOX_MCP_LEASE_IDLE_MS;
    assert.equal(buildSpawnEnv({ port: 1, host: "127.0.0.1" }).ROBLOX_MCP_LEASE_IDLE_MS, "");
  } finally {
    if (saved === undefined) delete process.env.ROBLOX_MCP_LEASE_IDLE_MS; else process.env.ROBLOX_MCP_LEASE_IDLE_MS = saved;
  }
});

test("B1: the in-proc broker applies ROBLOX_MCP_LEASE_IDLE_MS and sweeps every 5 s until it closes", async () => {
  const saved = process.env.ROBLOX_MCP_LEASE_IDLE_MS;
  const realSetInterval = globalThis.setInterval, realClearInterval = globalThis.clearInterval;
  const intervals = [];
  const cleared = new Set();
  globalThis.setInterval = (fn, ms, ...rest) => { const h = realSetInterval(fn, ms, ...rest); intervals.push({ fn, ms, h }); return h; };
  globalThis.clearInterval = (h) => { cleared.add(h); return realClearInterval(h); };
  process.env.ROBLOX_MCP_LEASE_IDLE_MS = "60";
  const port = await freePort();
  let client, poll;
  try {
    client = await ensureBroker({ port, host: "127.0.0.1", authToken: "", brandPrefix: "[t]", sessionId: sid(1) });
    assert.equal(client.role, "inproc");
    await client.register();
    // One studio poll: the studio appears and the 1:1 auto-pair makes this session its owner.
    poll = http.request({ host: "127.0.0.1", port, path: "/studio/poll", agent: false, headers: { "x-studio-id": "b1b1b1b10000400080000000000000b1", "x-studio-label": "B1" } });
    poll.on("error", () => {});
    poll.end();
    let lease;
    for (let i = 0; i < 100 && !(lease && lease.ok); i++) { await delayReal(20); lease = await client.leasePaths(["Workspace.A"], "b1"); }
    assert.equal(lease.ok, true, JSON.stringify(lease));
    await delayReal(150);
    const w = await client.who();
    assert.equal(w.leases.find((l) => l.path === "Workspace.A").live, false, "idle past 60 ms: the lease no longer blocks");

    const sweep = intervals.find((i) => i.ms === 5_000);
    assert.ok(sweep, "a 5 s sweep runs in the in-proc broker");
    sweep.fn(); // one tick does not throw
    client.stopHeartbeat();
    const closed = new Promise((r) => client.httpServer.once("close", r));
    poll.destroy();
    client.httpServer.closeAllConnections();
    client.httpServer.close();
    await closed;
    assert.ok(cleared.has(sweep.h), "closing the broker stops its sweep");
  } finally {
    globalThis.setInterval = realSetInterval;
    globalThis.clearInterval = realClearInterval;
    if (saved === undefined) delete process.env.ROBLOX_MCP_LEASE_IDLE_MS; else process.env.ROBLOX_MCP_LEASE_IDLE_MS = saved;
    try { poll?.destroy(); client?.stopHeartbeat(); client?.httpServer?.close(); } catch {}
  }
});

test("B8: a broker without the shared-studio feature: Shared Studio ops say BROKER_OUTDATED, status warns", async () => {
  const state = { brokerId: "fb-b8", features: [] };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 2);
  try {
    await client.register();
    const mark = fb.seen.length;
    for (const r of [await client.joinStudio("S1"), await client.renameSession("x"), await client.leasePaths(["Workspace.A"], "n"),
      await client.releaseLeases(["Workspace.A"]), await client.who()]) {
      assert.equal(r.code, "BROKER_OUTDATED");
      assert.match(r.hint, /older gaxia-rbx-tools broker holds the port; close the old sessions or restart Claude Code/);
    }
    assert.deepEqual(replayUrls(fb, mark), [], "nothing was sent to the old broker");
    assert.match((await client.getStatus()).warning, /older gaxia-rbx-tools broker/);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
  const fb2 = await fakeBroker({ brokerId: "fb-b8b" });
  const c2 = await clientOn(fb2, 3);
  try {
    assert.equal((await c2.getStatus()).warning, undefined, "a current broker: no warning");
  } finally {
    c2.stopHeartbeat();
    fb2.close();
  }
});

test("F4: a command whose connection resets is not resent: BROKER_RESTARTED, delivered unknown", async () => {
  const state = { brokerId: "fb-f4", resetSubmit: true };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 4);
  try {
    await client.register();
    const r = await client.submit("set_properties", { items: [] }, 1_000);
    assert.equal(r.code, "BROKER_RESTARTED");
    assert.equal(r.delivered, "unknown");
    assert.match(r.hint, /studio who \/ explore before retrying/);
    assert.equal(fb.seen.filter((s) => s.url === "/session/submit").length, 1, "sent once, never resent");
    const f = await client.fanoutSubmit("get_tree", {}, 1_000);
    assert.equal(f.fanout, true);
    assert.equal(f.code, "BROKER_RESTARTED");
    // The client re-elected, so the next command goes through.
    state.resetSubmit = false;
    assert.equal((await client.submit("get_tree", {}, 1_000)).ok, true);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("F1: a replay whose studio is not back yet stays pending, retries on heartbeats, then gives up after 60 s", async () => {
  const state = { brokerId: "fb-f1a" };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 5);
  try {
    await client.register();
    await client.joinStudio("Place1");
    await client.leasePaths(["Workspace.A"], "hud");
    client.drainNotices();
    // Restart before the plugin polled the new broker.
    state.brokerId = "fb-f1b";
    state.studioGone = true;
    await client.heartbeat();
    await client.submit("get_tree", {}, 1_000); // not blocked by the pending replay
    const waiting = client.drainNotices();
    assert.deepEqual(waiting.map((n) => n.code), ["BROKER_RESTARTED"], "the wait is reported at once (G11)");
    assert.match(waiting[0].message, /restarted; restoring: member of S1, 1 lease\(s\); waiting for Studio to reconnect$/);
    // The plugin polls again: the next heartbeat finishes the replay.
    state.studioGone = false;
    const mark = fb.seen.length;
    await client.heartbeat();
    assert.deepEqual(replayUrls(fb, mark), ["/session/join", "/session/lease"]);
    const notes = client.drainNotices();
    assert.deepEqual(notes.map((n) => n.code), ["BROKER_RESTARTED"]);
    assert.match(notes[0].message, /restored join S1, 1 lease/);

    // Another restart, and the studio never comes back: after 60 s the replay fails.
    state.brokerId = "fb-f1c";
    state.studioGone = true;
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    try {
      await client.heartbeat();
      await client.who(); // waits for the first replay attempt
      assert.deepEqual(client.drainNotices().map((n) => n.code), ["BROKER_RESTARTED"], "waiting");
      mock.timers.tick(61_000);
      await client.heartbeat();
    } finally { mock.timers.reset(); }
    const lost = client.drainNotices();
    assert.deepEqual(lost.map((n) => n.code), ["BROKER_RESTARTED", "LEASE_LOST"]);
    assert.match(lost[0].message, /could not restore join S1 \(UNKNOWN_TARGET\)/);
    assert.equal(lost[1].path, "Workspace.A");
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("F1: a self-detach while the replay waits cancels it", async () => {
  const state = { brokerId: "fb-f1d" };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 8);
  try {
    await client.register();
    await client.joinStudio("Place1");
    state.brokerId = "fb-f1e";
    state.studioGone = true;
    await client.heartbeat();
    await client.detachStudio();
    state.studioGone = false;
    const mark = fb.seen.length;
    await client.heartbeat();
    assert.deepEqual(replayUrls(fb, mark), [], "nothing is rejoined after the session left");
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("F2+F3: heartbeats mirror the broker (owned studio, pruned leases); a replay attaches the owned studio first", async () => {
  const state = { brokerId: "fb-f2a" };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 6);
  try {
    await client.register();
    await client.leasePaths(["Workspace.A", "Workspace.B"], "arena");
    // Auto-paired by the broker; Workspace.B was revoked there.
    state.hb = { paired_studio_id: "S1", joined_studio_id: null, my_leases: [{ studio_id: "S1", path: "Workspace.A", note: "arena", live: true }] };
    await client.heartbeat();
    client.drainNotices();
    state.hb = null;
    state.brokerId = "fb-f2b";
    const mark = fb.seen.length;
    await client.heartbeat();
    await client.submit("get_tree", {}, 1_000);
    assert.deepEqual(replayUrls(fb, mark), ["/fe/register", "/session/attach", "/session/lease", "/session/submit"]);
    const by = (u) => fb.seen.slice(mark).filter((s) => s.url === u).map((s) => s.body);
    assert.equal(by("/session/attach")[0].target, "S1", "ownership is restored with attach, not join");
    assert.deepEqual(by("/session/lease").map((b) => b.paths), [["Workspace.A"]], "the revoked lease is not replayed");
    assert.match(client.drainNotices()[0].message, /restored pair S1, 1 lease/);

    // Someone else took the studio meanwhile: stay as a member.
    state.brokerId = "fb-f2c";
    state.attachBusy = true;
    const mark2 = fb.seen.length;
    await client.heartbeat();
    await client.who();
    assert.deepEqual(replayUrls(fb, mark2), ["/fe/register", "/session/attach", "/session/join", "/session/lease", "/session/who"]);
    assert.match(client.drainNotices()[0].message, /restored join S1, 1 lease\(s\); could not restore pair S1 \(STUDIO_BUSY\)/);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("F8: a re-register on the same broker that created the session anew replays join and leases", async () => {
  const state = { brokerId: "fb-f8" };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 7);
  try {
    await client.register();
    await client.joinStudio("Place1");
    await client.leasePaths(["Workspace.A"], "hud");
    client.drainNotices();
    // The broker dropped the session (missed heartbeats): its token is gone.
    state.hb401 = true;
    state.created = true;
    const mark = fb.seen.length;
    await client.heartbeat();
    await client.who();
    assert.deepEqual(replayUrls(fb, mark), ["/fe/register", "/session/join", "/session/lease", "/session/who"]);
    const notes = client.drainNotices();
    assert.deepEqual(notes.map((n) => n.code), ["BROKER_RESTARTED"]);
    assert.match(notes[0].message, /had dropped this session; restored join S1, 1 lease/);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Review fixes 2 (2026-11-09): replay roles (G2, G9), live leases only (G4),
// 401 re-register (G8), the replay wait is visible (G11).
// ───────────────────────────────────────────────────────────────────────────

test("G2+G9: a replay sends replay:true and was_shared, attach first; the notice says undo protection resumes", async () => {
  const state = { brokerId: "fb-g2a" };
  const fb = await fakeBroker(state);
  const owner = await clientOn(fb, 10);
  const member = await clientOn(fb, 11);
  const solo = await clientOn(fb, 12);
  try {
    await owner.register();
    await owner.attachStudio("S1");
    state.notices = [{ t: 1, code: "MEMBER_JOINED", message: "x #ffffff joined S1" }];
    await owner.heartbeat(); // a notice showed S1 shared
    await member.register();
    state.joinExtra = { label: "Place1", shared: true };
    await member.joinStudio("Place1"); // the join result showed it shared
    await solo.register();
    await solo.attachStudio("S2"); // never seen shared
    for (const c of [owner, member, solo]) c.drainNotices();

    state.brokerId = "fb-g2b";
    const mark = fb.seen.length;
    for (const c of [owner, member, solo]) { await c.heartbeat(); await c.who(); }
    const bodies = (u) => fb.seen.slice(mark).filter((s) => s.url === u).map((s) => s.body);
    const pick = (b) => ({ target: b.target, replay: b.replay, was_shared: b.was_shared });
    assert.deepEqual(bodies("/session/attach").map(pick), [
      { target: "S1", replay: true, was_shared: true },
      { target: "S2", replay: true, was_shared: false },
    ]);
    assert.deepEqual(bodies("/session/join").map(pick), [{ target: "S1", replay: true, was_shared: true }]);
    const note = owner.drainNotices().find((n) => n.code === "BROKER_RESTARTED");
    assert.match(note.message, /restored pair S1/);
    assert.match(note.message, /undo protection \(undo only your own steps\) resumes once the sessions rejoin/);
  } finally {
    for (const c of [owner, member, solo]) c.stopHeartbeat();
    fb.close();
  }
});

test("G4: heartbeats mirror only live leases, so a lapsed lease is not replayed", async () => {
  const state = { brokerId: "fb-g4a" };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 13);
  try {
    await client.register();
    await client.joinStudio("Place1");
    state.hb = { paired_studio_id: null, joined_studio_id: "S1", my_leases: [
      { studio_id: "S1", path: "Workspace.A", note: "a", live: true },
      { studio_id: "S1", path: "Workspace.B", note: "b", live: false },
    ] };
    await client.heartbeat();
    client.drainNotices();
    state.hb = null;
    state.brokerId = "fb-g4b";
    const mark = fb.seen.length;
    await client.heartbeat();
    await client.who();
    const leased = fb.seen.slice(mark).filter((s) => s.url === "/session/lease").map((s) => s.body.paths);
    assert.deepEqual(leased, [["Workspace.A"]], "the lapsed Workspace.B lease does not come back");
    assert.match(client.drainNotices()[0].message, /restored join S1, 1 lease\(s\)/);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("G8: a 401 from a broker that took the port re-registers once, starts the replay, then resends", async () => {
  const state = { brokerId: "fb-g8a" };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 14);
  try {
    await client.register();
    await client.joinStudio("Place1");
    client.drainNotices();
    // Another process took the port: it has a new brokerId and no record of this session.
    state.brokerId = "fb-g8b";
    state.submit401 = true;
    const mark = fb.seen.length;
    const r = await client.submit("set_properties", { items: [] }, 1_000);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(replayUrls(fb, mark), ["/session/submit", "/fe/register", "/session/join", "/session/submit"]);
    const notes = client.drainNotices();
    assert.deepEqual(notes.map((n) => n.code), ["BROKER_RESTARTED"]);
    assert.match(notes[0].message, /restarted; restored join S1/);
    // A 401 that persists is returned after one re-register (no loop).
    state.submit401 = 2;
    const mark2 = fb.seen.length;
    assert.equal((await client.submit("get_tree", {}, 1_000)).error, "unauthorized");
    assert.deepEqual(replayUrls(fb, mark2), ["/session/submit", "/fe/register", "/session/submit"]);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("G11: while a replay waits, studio-missing errors say the broker restarted", async () => {
  const state = { brokerId: "fb-g11a" };
  const fb = await fakeBroker(state);
  const client = await clientOn(fb, 15);
  try {
    await client.register();
    state.joinExtra = { label: "Place1" };
    await client.joinStudio("Place1");
    await client.leasePaths(["Workspace.A"], "hud");
    client.drainNotices();
    state.brokerId = "fb-g11b";
    state.studioGone = true;
    state.submitReply = { error: "no studio", code: "NO_TARGET", hint: 'studio join studio:"x"' };
    await client.heartbeat();
    const r = await client.submit("get_tree", {}, 1_000);
    assert.equal(r.code, "NO_TARGET");
    assert.equal(r.hint, 'studio join studio:"x"; the broker just restarted; your role and leases are restored when Studio reconnects (up to 60 s)');
    const notes = client.drainNotices();
    assert.deepEqual(notes.map((n) => n.code), ["BROKER_RESTARTED"]);
    assert.equal(notes[0].message, "the Studio broker restarted; restoring: member of Place1, 1 lease(s); waiting for Studio to reconnect");
    // Once the replay is done, the same error has no such hint.
    state.studioGone = false;
    await client.heartbeat();
    state.submitReply = { error: "no studio", code: "NO_TARGET" };
    assert.equal((await client.submit("get_tree", {}, 1_000)).hint, undefined);
  } finally {
    client.stopHeartbeat();
    fb.close();
  }
});

test("sessionTitle: the last custom-title in the session's transcript; '' when there is none", () => {
  const { sessionTitle } = mod;
  const NL = String.fromCharCode(10);
  const configDir = mkdtempSync(join(tmpdir(), "rbxmcp-title-"));
  try {
    const cache = new Map();
    assert.equal(sessionTitle({ csId: "cs-title-0001", configDir, cache }), "", "no projects folder");
    const dir = join(configDir, "projects", "C--proj");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "cs-title-0001.jsonl");
    writeFileSync(file, JSON.stringify({ type: "user", message: "hi" }) + NL);
    assert.equal(sessionTitle({ csId: "cs-title-0001", configDir, cache }), "", "no title yet");
    appendFileSync(file, JSON.stringify({ type: "custom-title", customTitle: "First" }) + NL + JSON.stringify({ type: "custom-title", customTitle: "  Second  " }) + NL);
    assert.equal(sessionTitle({ csId: "cs-title-0001", configDir, cache }), "Second");
    // A user message that only mentions the marker is not a title.
    appendFileSync(file, JSON.stringify({ type: "user", message: 'say "custom-title"', customTitle: "Fake" }) + NL + "{not json" + NL);
    assert.equal(sessionTitle({ csId: "cs-title-0001", configDir, cache }), "Second");
    // A tail with no title line keeps the last one found.
    appendFileSync(file, "x".repeat(1100 * 1024) + NL);
    assert.equal(sessionTitle({ csId: "cs-title-0001", configDir, cache }), "Second");
    assert.equal(sessionTitle({ csId: "../../etc", configDir, cache }), "", "an id that is not a plain token is not used as a path");
    assert.equal(sessionTitle({ csId: "", configDir, cache }), "");
  } finally { rmSync(configDir, { recursive: true, force: true }); }
});

test("defaultLabel: ROBLOX_MCP_SESSION_NAME, then the session title, then folder + handle", () => {
  assert.equal(defaultLabel({ cwd: "/p", csId: "cs-1", name: "", title: " Shop UI " }), "Shop UI");
  assert.equal(defaultLabel({ cwd: "/p", csId: "cs-1", name: "Env", title: "Shop UI" }), "Env");
  assert.match(defaultLabel({ cwd: "/p", csId: "cs-1", name: "", title: "" }), /^p \u00b7 [A-Z][a-z]+$/);
});
