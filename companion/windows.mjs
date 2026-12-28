/**
 * companion/windows.mjs
 * Studio windows that cloud sessions open on this PC, WINDOW_LIMITS.slots at most at once
 * (docs/superpowers/specs/2026-12-28-cloud-studio-windows-design.md). A window is a process
 * this program started: its pid and start time are kept in the settings, so the count
 * outlives a restart, and a window the person opened is never counted or closed.
 */
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { placeKind, placeName } from "../server/lib/cloud/cloud-places.mjs";
import { findStudio } from "../server/lib/luau/headless-test.mjs";
import { WINDOW_LIMITS } from "../server/studio-windows-tool.mjs";

// Roblox's Baseplate template as a file. Opened by its id, every blank window auto-saves to
// the same Template_95206881_AutoRecovery_0.rbxl, which fails while another one holds it.
const BLANK = new URL("./baseplate.rbxlx", import.meta.url);
const CONNECT_WAIT_MS = 45_000; // MCP clients give a call 60 s by default
const LOOK_MS = 1_500;
const LOOK_AGAIN_MS = 300;
const RUN_MS = 20_000;
const FETCH_MS = 40_000;
const GONE_WAIT_MS = 30_000; // a large place takes over 5 s to end

class Refusal extends Error {
  constructor(code, message, more = {}) {
    super(message);
    this.code = code;
    this.more = more;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── Windows ──

const system32 = (...path) => join(process.env.SystemRoot || "C:\\Windows", "System32", ...path);

function run(file, args, env = process.env) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: RUN_MS, maxBuffer: 16 * 1024 * 1024, env }, (e, stdout) => (e ? reject(e) : resolve(stdout)));
  });
}
const powershell = (script, env) => run(system32("WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], env);

/** This program's own keys and tokens, which Studio has no use for, left out. */
const studioEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ROBLOX_OPEN_CLOUD_|ROBLOX_MCP_|BLENDER_MCP_|LUAU_CODE_SEARCH_)/i.test(name)));

export const windowsSystem = {
  /**
   * Start `exe`: { pid, started }. Start-Process, not spawn: Studio must not be a child of
   * this program, which the installer may end together with its children. It starts in its
   * own folder: Windows can't remove a folder that a running program works in, and this
   * program's is the version folder that the next install removes.
   */
  async start(exe, args) {
    const line = args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ");
    const out = await powershell(
      "$ErrorActionPreference='Stop'; $p = Start-Process -FilePath $env:GAXIA_EXE -ArgumentList $env:GAXIA_ARGS -WorkingDirectory $env:GAXIA_CWD -PassThru; \"$($p.Id) $($p.StartTime.ToFileTimeUtc())\"",
      { ...studioEnv(), GAXIA_EXE: exe, GAXIA_ARGS: line, GAXIA_CWD: dirname(exe) },
    );
    const [, pid, started] = /^(\d+) (\d+)\s*$/.exec(out) ?? [];
    if (!pid) throw new Error("Start-Process gave no process");
    return { pid: Number(pid), started };
  },

  /** The Studio processes that run: pid -> start time. */
  async studios() {
    const out = await powershell("foreach ($p in @(Get-Process RobloxStudioBeta -ErrorAction SilentlyContinue)) { if ($p.StartTime) { \"$($p.Id) $($p.StartTime.ToFileTimeUtc())\" } }; 'end'; exit 0");
    if (!/^end\s*$/m.test(out)) throw new Error("the list of processes was cut off");
    return new Map([...out.matchAll(/^(\d+) (\d+)\s*$/gm)].map(([, pid, started]) => [Number(pid), started]));
  },

  /** Local TCP port -> pid, of the connections from this PC to itself. */
  async ports() {
    const out = await run(system32("netstat.exe"), ["-ano", "-p", "TCP"]);
    return new Map([...out.matchAll(/^\s*TCP\s+127\.0\.0\.1:(\d+)\s+127\.0\.0\.1:\d+\s+\S+\s+(\d+)\s*$/gm)].map(([, port, pid]) => [Number(port), Number(pid)]));
  },

  end: (pid) => process.kill(pid),
};

/**
 * `settings` is the companion's. `askBroker(path, body)` posts to the local broker and gives
 * its answer, or null. `sessionId(identity)` is the broker's id of a cloud session.
 * The rest is for tests.
 */
export function createWindows({
  settings, askBroker, sessionId, folder, log = () => {}, fetch = globalThis.fetch,
  system = windowsSystem, findExe = findStudio, platform = process.platform,
  connectWaitMs = CONNECT_WAIT_MS, goneWaitMs = GONE_WAIT_MS, lookMs = LOOK_MS,
}) {
  const seen = new Map(); // window id -> the Studio ids it had in the broker
  let last = Promise.resolve();
  /** One at a time: two opens must not take the same slot. */
  function alone(job) {
    const mine = last.then(job);
    last = mine.catch(() => {});
    return mine;
  }

  const kept = () => {
    const { windows } = settings.get();
    return Array.isArray(windows) ? windows : [];
  };

  /** The windows that still run. Those that are gone leave the settings, and their file copy goes. */
  async function open() {
    const windows = kept();
    if (windows.length === 0) return [];
    const running = await system.studios();
    const left = windows.filter((w) => running.get(w.pid) === w.started);
    if (left.length < windows.length) {
      for (const w of windows) {
        if (left.includes(w)) continue;
        dropCopy(w);
        seen.delete(w.id);
      }
      settings.set({ windows: left });
    }
    return left;
  }

  /** Delete a window's copy of a place file, unless someone saved into it. */
  function dropCopy({ copy }) {
    if (!copy) return;
    try {
      if (statSync(copy.path).mtimeMs === copy.at) rmSync(copy.path);
      rmSync(`${copy.path}.lock`, { force: true });
    } catch {} // gone, or held open
  }

  /**
   * `windows`, each with the Studio its plugin is in the broker: { ...window, studio } (null:
   * not connected). Looks again for one it misses: a plugin between two polls has no port.
   * `sessions` are those of every Studio the window was: a reloaded plugin has a new one, and
   * one that hangs keeps its last. `asked`: whether the broker answered at all.
   */
  async function withStudios(windows, looks = 3) {
    if (windows.length === 0) return [];
    const [answer, ports] = await Promise.all([askBroker("/companion/studios", {}), system.ports()]);
    const studios = Array.isArray(answer?.studios) ? answer.studios : [];
    const found = windows.map((w) => {
      const polling = studios.filter((s) => s.live && s.ports.some((port) => ports.get(port) === w.pid));
      const known = seen.get(w.id) ?? new Set();
      for (const s of polling) known.add(s.studio_id);
      seen.set(w.id, known);
      return { ...w, asked: Array.isArray(answer?.studios), studio: polling.at(-1) ?? null, sessions: studios.filter((s) => known.has(s.studio_id)).flatMap((s) => s.sessions) };
    });
    if (looks <= 1 || found.every((w) => w.studio)) return found;
    await sleep(LOOK_AGAIN_MS);
    return withStudios(windows, looks - 1);
  }

  const view = ({ id, what, openedBy, at, studio }) => ({
    window: id, place: what, opened_by: openedBy, opened: at,
    ...(studio ? { studio: studio.studio_id, label: studio.label, sessions: studio.sessions.map(({ label, tag }) => ({ label, tag })) } : { connecting: true }),
  });

  async function list() {
    const windows = await withStudios(await alone(open));
    return { windows: windows.map(view), free_slots: WINDOW_LIMITS.slots - windows.length };
  }

  // ── open ──

  async function universeOf(placeId) {
    let answer;
    try {
      const res = await fetch(`https://apis.roblox.com/universes/v1/places/${placeId}/universe`, { signal: AbortSignal.timeout(RUN_MS) });
      if (!res.ok) throw new Error(`status ${res.status}`);
      answer = await res.json();
    } catch (e) {
      throw new Refusal("ROBLOX_UNREACHABLE", `Roblox didn't say which experience place ${placeId} is in (${e.message}). Nothing was opened; try again.`);
    }
    if (!Number.isSafeInteger(answer?.universeId)) throw new Refusal("PLACE_NOT_FOUND", `Roblox has no place with id ${placeId}.`);
    return answer.universeId;
  }

  /** The place file that this cloud session uploaded. */
  async function fetchPlace(name, identity) {
    const { server, token } = settings.get();
    const missing = new Refusal("FILE_NOT_FOUND", `No uploaded file "${name}" waits for this session. Send it with studio upload first; the cloud keeps it for ${WINDOW_LIMITS.keepMinutes} minutes.`);
    let bytes;
    let sha256;
    try {
      const res = await fetch(new URL("/companion/place", server), {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(FETCH_MS),
        headers: { "x-mcp-token": token, "content-type": "application/json" },
        body: JSON.stringify({ session: identity, name }),
      });
      if (res.status === 404) throw missing;
      if (!res.ok) throw new Error(`status ${res.status}`);
      if (!(Number(res.headers.get("content-length")) <= WINDOW_LIMITS.fileBytes)) throw new Error("it is too large");
      sha256 = res.headers.get("x-sha256");
      bytes = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (e === missing) throw e;
      throw new Refusal("FILE_FAILED", `The PC couldn't get the file from the cloud (${e.message}). Nothing was opened; try again.`);
    }
    const kind = placeKind(bytes);
    if (!kind || createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Refusal("FILE_FAILED", "The file arrived damaged. Nothing was opened; try again.");
    return { bytes, kind };
  }

  /** Where and what to open, before a slot is taken: { what, args } or { what, name, bytes, kind }. */
  async function wanted({ place_id: placeId, file }, identity) {
    if (placeId !== undefined && file !== undefined) throw new Refusal("BAD_ARGUMENT", "open takes `place_id` or `file`, not both.");
    if (file !== undefined) {
      const name = placeName(file);
      if (!name) throw new Refusal("BAD_ARGUMENT", "`file` is the plain name of an uploaded place, such as \"arena.rbxl\" (letters, digits, space, _ and -, 48 at most).");
      return { what: `file ${name}`, name, ...(await fetchPlace(name, identity)) };
    }
    if (placeId === undefined) return { what: "blank Baseplate", name: "Baseplate", bytes: readFileSync(BLANK), kind: "rbxlx" };
    if (!Number.isSafeInteger(placeId) || placeId <= 0) throw new Refusal("BAD_ARGUMENT", "`place_id` is the place's id on Roblox, a whole number.");
    return { what: `place ${placeId}`, args: placeArgs({ placeId, universeId: await universeOf(placeId) }) };
  }
  const placeArgs = ({ placeId, universeId }) => ["-task", "EditPlace", "-placeId", String(placeId), "-universeId", String(universeId)];

  async function assertSlot() {
    const windows = await open();
    if (windows.length < WINDOW_LIMITS.slots) return windows;
    throw new Refusal("SLOTS_FULL", `Cloud sessions already have ${WINDOW_LIMITS.slots} Studio windows open on this PC. Close one with studio close first; nothing was opened or closed.`,
      { windows: (await withStudios(windows)).map(view) });
  }

  async function start(target, { client }) {
    const windows = await assertSlot();
    const exe = findExe();
    if (!exe) throw new Refusal("STUDIO_NOT_FOUND", "Roblox Studio wasn't found on this PC.");
    const id = randomUUID().slice(0, 8);
    let copy;
    let { args } = target;
    if (target.bytes) {
      const path = join(folder, `${target.name} ${id}.${target.kind}`);
      try {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, target.bytes, { flag: "wx" });
      } catch (e) {
        throw new Refusal("FILE_FAILED", `The PC couldn't save the file (${e.code}). Nothing was opened.`);
      }
      copy = { path, at: statSync(path).mtimeMs };
      args = [path];
    }
    let started;
    try {
      started = await system.start(exe, args);
      const window = { id, ...started, what: target.what, openedBy: client ?? "Claude", at: new Date().toISOString(), ...(copy && { copy }) };
      settings.set({ windows: [...windows, window] });
      log(`Studio window ${id} opened (${target.what})`);
      return window;
    } catch (e) { // one that isn't counted must not stay
      if (started) try { system.end(started.pid); } catch {}
      dropCopy({ copy });
      throw new Refusal("STUDIO_FAILED", `Studio didn't start (${e.code ?? e.message}).`);
    }
  }

  async function openOne(args, caller) {
    const until = Date.now() + connectWaitMs; // the fetch and the start count too
    await alone(assertSlot); // before a file is fetched for nothing
    const target = await wanted(args, caller.identity);
    const window = await alone(() => start(target, caller));
    for (;;) {
      await sleep(lookMs);
      const [found] = await withStudios([window], 1).catch(() => [{ ...window, studio: null }]);
      if (found.studio) return { ok: true, ...view(found) };
      if (Date.now() < until) continue;
      if (!(await alone(open)).some((w) => w.id === window.id)) throw new Refusal("STUDIO_FAILED", "Studio closed again before it connected. Its slot is free.");
      return { ok: true, ...view(found), note: "Studio started, but its plugin hasn't connected yet. Look again with studio windows; a large place takes longer. If it never connects, Studio may wait for a sign-in, or the Gaxia RBX Tools plugin isn't installed there." };
    }
  }

  // ── close ──

  async function close({ window: id, discard }, { identity }) {
    const windows = await open();
    const mine = windows.find((w) => w.id === id);
    if (!mine) throw new Refusal("NOT_FOUND", "No window with this `window` id is open. studio windows lists those that cloud sessions opened; others can't be closed from here.");
    const [{ studio, sessions, asked }] = await withStudios([mine]);
    if (!asked) throw new Refusal("TRY_AGAIN", "The PC can't tell now whether another session works in this window. It wasn't closed; try again in a minute.");
    const others = sessions.filter((s) => s.session_id !== sessionId(identity));
    if (others.length > 0) {
      throw new Refusal("IN_USE", `Another session works in this window (${others.map((s) => `${s.label} #${s.tag}`).join(", ")}). It wasn't closed.`);
    }
    if (discard !== true) {
      const answer = studio && await askBroker("/companion/unsaved", { studio_id: studio.studio_id });
      if (answer?.unsaved !== false) {
        const why = answer?.unsaved === true ? "This window was changed and may hold unsaved work" : "This window doesn't answer, so it may hold unsaved work";
        throw new Refusal("UNSAVED", `${why}. It wasn't closed. Ask the user: they can save it in Studio, or say yes to losing it; then close it with discard: true.`);
      }
    }
    if ((await system.studios()).get(mine.pid) === mine.started) {
      try { system.end(mine.pid); } catch (e) {
        if (e.code !== "ESRCH") throw new Refusal("CLOSE_FAILED", `Windows didn't let the window be closed (${e.code}).`);
      }
    }
    for (const until = Date.now() + goneWaitMs; ;) {
      const left = await open();
      if (!left.some((w) => w.id === id)) {
        log(`Studio window ${id} closed${discard === true ? " (discard)" : ""}`);
        return { ok: true, closed: id, free_slots: WINDOW_LIMITS.slots - left.length };
      }
      if (Date.now() > until) throw new Refusal("CLOSE_FAILED", "Studio was told to end but hasn't yet, so it may still be closing. Look again with studio windows before you close it again.");
      await sleep(200);
    }
  }

  /** One tools/call, as an MCP result. Never throws. */
  async function call(params, caller) {
    const answer = (body, isError) => ({ content: [{ type: "text", text: JSON.stringify(body) }], ...(isError && { isError }) });
    try {
      if (platform !== "win32") throw new Refusal("WINDOWS_ONLY", "Opening Studio works on Windows only.");
      const args = params?.arguments ?? {};
      if (args.action === "open") return answer(await openOne(args, caller));
      if (args.action === "close") return answer(await alone(() => close(args, caller)));
      if (args.action === "windows") return answer(await list());
      throw new Refusal("ACTION_UNKNOWN", "This is not a known action.");
    } catch (e) {
      if (e instanceof Refusal) return answer({ error: e.message, code: e.code, ...e.more }, true);
      log(`studio ${params?.arguments?.action} failed: ${e.message}`);
      return answer({ error: "The PC couldn't do this; look with studio windows what is open.", code: "WINDOWS_FAILED" }, true);
    }
  }

  function answerTo(method, params) {
    if (method === "initialize") {
      const asked = params?.protocolVersion;
      return { result: { protocolVersion: typeof asked === "string" ? asked : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "gaxia-windows", version: "1" } } };
    }
    if (method === "ping") return { result: {} };
    if (method === "tools/list") return { result: { tools: [] } }; // the cloud lists them itself
    return { error: { code: -32601, message: "Method not found" } };
  }

  return {
    /** One channel of the link, in the place of a child process (child.mjs startChild). */
    open({ session, identity, client, onMessage }) {
      let gone = false;
      const say = (id, body) => { if (!gone) onMessage({ jsonrpc: "2.0", id, ...body }); };
      const caller = { identity: identity ?? session, client: typeof client === "string" ? client.slice(0, 80) : undefined };
      return {
        send({ id, method, params }) {
          if (id === undefined || method === undefined) return; // a cancelled open goes on: `windows` finds it
          if (method === "tools/call") return void call(params, caller).then((result) => say(id, { result }));
          const body = answerTo(method, params);
          queueMicrotask(() => say(id, body));
        },
        async stop() { gone = true; },
      };
    },
  };
}
