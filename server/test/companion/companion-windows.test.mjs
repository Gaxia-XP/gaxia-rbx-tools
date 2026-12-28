// Studio windows that cloud sessions open (companion/windows.mjs), with fake processes and a
// fake broker. The settings file and the copies of place files are real, in a temporary folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createWindows, windowsSystem } from "../../../companion/windows.mjs";
import { openSettings } from "../../../companion/settings.mjs";

const PLACE = Buffer.concat([Buffer.from("<roblox!\x89\xff\r\n\x1a\n", "latin1"), Buffer.from("the rest")]);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function setup(t, { connects = true, connectWaitMs = 60, goneWaitMs } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "companion-windows-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settings = openSettings(join(dir, "companion.json"));
  settings.set({ token: "device-token", server: "https://cloud.test" });
  const folder = join(dir, "cloud-places");
  const pc = {
    running: new Map([[7, "70"]]), // the person's own Studio
    commands: [], ended: [], unsaved: false, asked: [], fetched: [], sessions: new Map(), files: new Map(), next: 100, connects,
  };
  const system = {
    async start(exe, args) {
      const pid = pc.next++;
      if (!pc.crashes) pc.running.set(pid, String(pid * 10));
      pc.commands.push(args);
      return { pid, started: String(pid * 10) };
    },
    studios: async () => new Map(pc.running),
    ports: async () => new Map([...pc.running.keys()].map((pid) => [pid + 50_000, pid])),
    end(pid) {
      pc.ended.push(pid);
      if (pc.closesIn) setTimeout(() => pc.running.delete(pid), pc.closesIn).unref();
      else pc.running.delete(pid);
    },
  };
  const askBroker = async (path, body) => {
    pc.asked.push(path);
    if (pc.brokerGone) return null;
    if (path === "/companion/unsaved") return { ok: true, unsaved: pc.unsaved, body };
    return { ok: true, studios: pc.connects ? [...[...pc.running.keys()].map((pid) => ({
      studio_id: `studio-${pid}`, label: `Place ${pid}`, place_id: 0, live: !pc.hung, ports: [pid + 50_000], sessions: pc.sessions.get(pid) ?? [],
    })), ...(pc.reloaded ? [pc.reloaded] : [])] : [] };
  };
  const fetch = async (url, options) => {
    pc.fetched.push({ url: String(url), options });
    if (String(url).includes("/universe")) return Response.json({ universeId: String(url).includes("/404/") ? null : 55 });
    const { session, name } = JSON.parse(options.body);
    const file = pc.files.get(`${session}/${name}`);
    if (!file) return new Response("{}", { status: 404 });
    return new Response(file.bytes, { headers: { "content-length": String(file.bytes.length), "x-sha256": file.sha256 } });
  };
  const create = () => createWindows({
    settings, askBroker, sessionId: (identity) => `broker-${identity}`, folder, fetch, system,
    findExe: () => "Studio.exe", platform: "win32", connectWaitMs, goneWaitMs, lookMs: 1,
  });
  const caller = (windows, identity = "one") => (action, args) => new Promise((resolve) => {
    windows.open({ session: "s", identity, client: "Claude Test", onMessage: ({ result }) => resolve({ isError: result.isError === true, ...JSON.parse(result.content[0].text) }) })
      .send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "studio", arguments: { action, ...args } } });
  });
  const windows = create();
  return { pc, settings, folder, create, caller, call: caller(windows), other: caller(windows, "two") };
}

const code = async (answer, expected) => {
  const got = await answer;
  assert.equal(got.isError, true, JSON.stringify(got));
  assert.equal(got.code, expected);
  return got;
};

test("three windows at most, for all sessions together; the person's own isn't counted", async (t) => {
  const { pc, call, other } = setup(t);
  const first = await call("open");
  assert.equal(first.ok, true);
  assert.equal(first.studio, "studio-100");
  assert.equal(first.opened_by, "Claude Test");
  await call("open");
  await other("open");
  const full = await code(other("open"), "SLOTS_FULL");
  assert.equal(full.windows.length, 3);
  assert.equal(pc.commands.length, 3);
  assert.deepEqual(pc.ended, [], "nothing is closed to make room");
  assert.equal((await other("windows")).free_slots, 0);

  assert.deepEqual(await other("close", { window: first.window }), { isError: false, ok: true, closed: first.window, free_slots: 1 });
  assert.equal((await other("open")).ok, true);
});

test("opens at the same time don't share the last slot", async (t) => {
  const { pc, call } = setup(t);
  const answers = await Promise.all(Array.from({ length: 5 }, () => call("open")));
  assert.equal(answers.filter((a) => a.ok).length, 3);
  assert.deepEqual(answers.filter((a) => a.isError).map((a) => a.code), ["SLOTS_FULL", "SLOTS_FULL"]);
  assert.equal(pc.commands.length, 3);
});

test("a window that is gone frees its slot, also when Windows gave its pid to another", async (t) => {
  const { pc, call } = setup(t);
  await call("open");
  await call("open");
  pc.running.delete(100); // closed by the person
  pc.running.set(101, "999"); // another Studio with the pid of the second
  assert.deepEqual(await call("windows"), { isError: false, windows: [], free_slots: 3 });
});

test("a new companion still knows its windows", async (t) => {
  const { create, caller, call } = setup(t);
  const { window } = await call("open");
  const later = caller(create());
  assert.deepEqual((await later("windows")).windows.map((w) => w.window), [window]);
  assert.equal((await later("close", { window })).ok, true);
});

test("a window that may hold unsaved work stays until discard", async (t) => {
  const { pc, call } = setup(t);
  const { window } = await call("open");
  pc.unsaved = true;
  assert.match((await code(call("close", { window }), "UNSAVED")).error, /Ask the user/);
  pc.unsaved = null; // no answer
  await code(call("close", { window }), "UNSAVED");
  pc.connects = false; // no plugin
  await code(call("close", { window }), "UNSAVED");
  await code(call("close", { window, discard: "yes" }), "UNSAVED");
  assert.deepEqual(pc.ended, []);
  assert.equal((await call("close", { window, discard: true })).ok, true);
  assert.deepEqual(pc.ended, [100]);
});

test("a Studio that takes over 5 s to end is closed, not failed", async (t) => {
  const { pc, call } = setup(t);
  const { window } = await call("open");
  pc.closesIn = 5_500; // a real place took over 5 s on 2026-12-28
  assert.deepEqual(await call("close", { window }), { isError: false, ok: true, closed: window, free_slots: 3 });
});

test("a Studio that still hasn't ended is told as such and keeps its slot", async (t) => {
  const { pc, call } = setup(t, { goneWaitMs: 20 });
  const { window } = await call("open");
  pc.closesIn = 60_000;
  assert.match((await code(call("close", { window }), "CLOSE_FAILED")).error, /may still be closing/);
  assert.equal((await call("windows")).free_slots, 2);
});

test("a window another session works in stays, with discard too; one's own doesn't", async (t) => {
  const { pc, call } = setup(t);
  const { window } = await call("open");
  pc.sessions.set(100, [{ session_id: "broker-one", label: "me", tag: "aaaaaa" }, { session_id: "broker-two", label: "Game", tag: "bbbbbb" }]);
  assert.match((await code(call("close", { window, discard: true }), "IN_USE")).error, /Game #bbbbbb/);
  pc.sessions.set(100, [{ session_id: "broker-one", label: "me", tag: "aaaaaa" }]);
  assert.equal((await call("close", { window })).ok, true);
});

test("a window that hangs still belongs to the session that works in it", async (t) => {
  const { pc, call } = setup(t);
  const { window } = await call("open");
  pc.sessions.set(100, [{ session_id: "broker-two", label: "Game", tag: "bbbbbb" }]);
  pc.hung = true;
  await code(call("close", { window, discard: true }), "IN_USE");
  pc.sessions.clear();
  await code(call("close", { window }), "UNSAVED");
  assert.equal((await call("close", { window, discard: true })).ok, true);
});

test("while the broker doesn't answer nothing is closed, with discard too", async (t) => {
  const { pc, call } = setup(t);
  const { window } = await call("open");
  pc.brokerGone = true;
  await code(call("close", { window, discard: true }), "TRY_AGAIN");
  assert.deepEqual(pc.ended, []);
  pc.brokerGone = false;
  assert.equal((await call("close", { window, discard: true })).ok, true);
});

test("after a plugin reload the sessions of both its Studio ids count", async (t) => {
  const { pc, call } = setup(t);
  const { window } = await call("open");
  pc.reloaded = { studio_id: "studio-new", label: "Place", place_id: 0, live: true, ports: [50_100], sessions: [{ session_id: "broker-two", label: "Game", tag: "bbbbbb" }] };
  await code(call("close", { window, discard: true }), "IN_USE");
  assert.equal((await call("windows")).windows[0].studio, "studio-new");
});

test("a window cloud sessions didn't open can't be closed", async (t) => {
  const { pc, call } = setup(t);
  for (const window of ["7", "studio-7", undefined]) await code(call("close", { window, discard: true }), "NOT_FOUND");
  assert.deepEqual(pc.ended, []);
});

test("a place on Roblox opens with its universe; an unknown one takes no slot", async (t) => {
  const { pc, call } = setup(t);
  assert.equal((await call("open", { place_id: 1234 })).place, "place 1234");
  assert.deepEqual(pc.commands[0], ["-task", "EditPlace", "-placeId", "1234", "-universeId", "55"]);
  await code(call("open", { place_id: 404 }), "PLACE_NOT_FOUND");
  for (const place_id of [0, -1, 1.5, "12", null]) await code(call("open", { place_id }), "BAD_ARGUMENT");
  assert.equal(pc.commands.length, 1);
});

test("a blank Baseplate opens as a copy of its own name, so auto-saves don't share a file", async (t) => {
  const { pc, folder, call } = setup(t);
  const first = await call("open");
  const second = await call("open");
  const paths = pc.commands.map(([path, ...rest]) => { assert.deepEqual(rest, []); return path; });
  assert.deepEqual(paths, [first, second].map(({ window }) => join(folder, `Baseplate ${window}.rbxlx`)));
  assert.match(readFileSync(paths[0], "utf8"), /^<roblox [^]*<string name="Name">Baseplate<\/string>[^]*<\/roblox>\s*$/);
  assert.equal(first.place, "blank Baseplate");

  await call("close", { window: first.window });
  assert.deepEqual(readdirSync(folder), [`Baseplate ${second.window}.rbxlx`]);
});

test("an uploaded file opens as a copy, which goes with its window unless it was saved into", async (t) => {
  const { pc, folder, call, other } = setup(t);
  pc.files.set("one/arena", { bytes: PLACE, sha256: sha256(PLACE) });
  const { window, place } = await call("open", { file: "arena.rbxl" });
  assert.equal(place, "file arena");
  const [path] = pc.commands[0];
  assert.ok(path.startsWith(folder) && path.endsWith(".rbxl"));
  assert.deepEqual(readFileSync(path), PLACE);
  assert.equal(pc.fetched[0].url, "https://cloud.test/companion/place");
  assert.equal(pc.fetched[0].options.headers["x-mcp-token"], "device-token");
  await call("close", { window });
  assert.ok(!existsSync(path));

  const second = await call("open", { file: "arena" });
  await new Promise((r) => setTimeout(r, 20));
  writeFileSync(pc.commands[1][0], "saved by the person");
  await call("close", { window: second.window });
  assert.equal(readFileSync(pc.commands[1][0], "utf8"), "saved by the person");
  await code(other("open", { file: "arena" }), "FILE_NOT_FOUND"); // another session's file
});

test("a bad name or a damaged file opens nothing", async (t) => {
  const { pc, folder, call } = setup(t);
  for (const file of ["..\\x.rbxl", "C:/a.rbxl", "a/b", "", 5, null]) await code(call("open", { file }), "BAD_ARGUMENT");
  await code(call("open", { file: "a", place_id: 1 }), "BAD_ARGUMENT");
  pc.files.set("one/cut", { bytes: PLACE.subarray(0, 16), sha256: sha256(PLACE) });
  await code(call("open", { file: "cut" }), "FILE_FAILED");
  const program = Buffer.from("MZ program");
  pc.files.set("one/program", { bytes: program, sha256: sha256(program) });
  await code(call("open", { file: "program" }), "FILE_FAILED");
  assert.deepEqual(pc.commands, []);
  assert.ok(!existsSync(folder) || readdirSync(folder).length === 0);
});

test("a Studio that doesn't connect in time keeps its slot; one that closed again is an error", async (t) => {
  const { pc, call } = setup(t, { connects: false, connectWaitMs: 20 });
  const slow = await call("open");
  assert.equal(slow.ok, true);
  assert.equal(slow.connecting, true);
  assert.equal((await call("windows")).free_slots, 2);
  pc.crashes = true;
  await code(call("open"), "STUDIO_FAILED");
});

test("an unknown action, and a PC that isn't Windows", async (t) => {
  const { call } = setup(t);
  await code(call("format"), "ACTION_UNKNOWN");
});

test("Windows itself: start times and ports of real processes", { skip: process.platform !== "win32" }, async () => {
  const [studios, ports] = await Promise.all([windowsSystem.studios(), windowsSystem.ports()]);
  assert.ok(studios instanceof Map);
  for (const [pid, started] of studios) assert.ok(Number.isInteger(pid) && /^\d+$/.test(started));
  assert.ok(ports instanceof Map);
  const { pid, started } = await windowsSystem.start(process.execPath, ["-e", "setTimeout(()=>{},20000)"]);
  assert.match(started, /^\d{17,19}$/);
  process.kill(pid, 0);
  windowsSystem.end(pid);
});

test("Windows itself: a program starts in its own folder, so the companion's can be removed while it runs", { skip: process.platform !== "win32" }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "companion-windows-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [script, out] = [join(dir, "where.cjs"), join(dir, "where.txt")];
  writeFileSync(script, "const fs = require('fs'); fs.writeFileSync(process.argv[2] + '.part', process.cwd()); fs.renameSync(process.argv[2] + '.part', process.argv[2]);");
  await windowsSystem.start(process.execPath, [script, out]);
  for (let tries = 0; !existsSync(out) && tries < 100; tries++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(readFileSync(out, "utf8").toLowerCase(), dirname(process.execPath).toLowerCase());
});
