/**
 * server/lib/luau/luau-typecheck.mjs
 * `script typecheck`: luau-lsp's type checker over the place's scripts. The
 * plugin only collects (asset_collect scripts_only, the feed script lint
 * reads); this writes each script to a temp file, builds a Rojo-style
 * sourcemap from the instance paths so require() resolves across modules, runs
 * `luau-lsp analyze` with Roblox's API types, and maps the errors back to paths.
 *
 *   runScriptTypecheck(args, deps)  -> the action's result
 *   buildProject(nodes)             -> { sourcemap, files }  (pure)
 *   parseDiagnostics(text, files)   -> errors               (pure)
 *   toolPaths(opts)                 -> the bundled luau-lsp and types, else the downloaded ones
 *   installTools(opts)              -> downloads the pinned luau-lsp and types
 *   unzipEntry(buf, want)           -> one file out of a zip  (pure)
 *
 * luau-lsp types DataModel instances (game, workspace, script.Parent) as `any`
 * in this mode, by design, to avoid false errors: no sourcemap guessing can
 * cause one, and mistakes on those instances go unseen unless the code types
 * them (`:: Humanoid`). Plain Luau, typed values and module APIs are checked.
 *
 * The plugin bundles the Windows build and the API types in luau-lsp/ (updated
 * by tools/update-luau-lsp.mjs). Elsewhere the build downloads, only when the
 * call says install:true, which the tool's hint tells the agent to ask the
 * user for. Downloads are pinned by SHA-256.
 */

import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { splitPath } from "../broker/effects.mjs";
import { collectScriptFeed } from "./luau-lint.mjs";
import { typecheckEnvelope } from "./lures.mjs";

const BUNDLE = fileURLToPath(new URL("../../../luau-lsp/", import.meta.url));
const REPO = "https://github.com/JohnnyMorganz/luau-lsp";

// The release zips and the game-script API types (security level None: what
// game Scripts and LocalScripts may call), pinned by GitHub's asset digests.
export const { version: LUAU_LSP_VERSION, files: PINS } = JSON.parse(readFileSync(join(BUNDLE, "pins.json"), "utf8"));
const pinUrl = (key) => key === "defs"
  ? `https://raw.githubusercontent.com/JohnnyMorganz/luau-lsp/${LUAU_LSP_VERSION}/scripts/${PINS.defs.file}`
  : `${REPO}/releases/download/${LUAU_LSP_VERSION}/${PINS[key].file}`;

/** The release zip for this OS: win32 (x64; arm64 runs it emulated), linux x64/arm64, darwin. */
export function pinKey(platform = process.platform, arch = process.arch) {
  if (platform === "win32") return "win32";
  if (platform === "darwin") return "darwin";
  if (platform === "linux" && (arch === "x64" || arch === "arm64")) return `linux-${arch}`;
  return null;
}

// Same per-user dir as the broker token (broker-client.mjs), not os.tmpdir().
function dataRoot(env) {
  return env.LOCALAPPDATA || (env.USERPROFILE ? join(env.USERPROFILE, "AppData", "Local") : join(env.HOME || ".", ".local", "share"));
}

/**
 * Where the binary and types live: the plugin's bundle, else the per-user dir
 * installTools fills. LUAU_LSP overrides the binary (CI, a dev build). `root`
 * (tests) replaces both.
 */
export function toolPaths({ env = process.env, root, platform = process.platform } = {}) {
  const dir = join(root ?? join(dataRoot(env), "Roblox-MCP"), "luau-lsp", LUAU_LSP_VERSION);
  const exe = platform === "win32" ? "luau-lsp.exe" : "luau-lsp";
  const at = (file) => (!root && existsSync(join(BUNDLE, file)) ? join(BUNDLE, file) : join(dir, file));
  return { dir, bin: env.LUAU_LSP || at(exe), exe, defs: at(PINS.defs.file), customBin: Boolean(env.LUAU_LSP) };
}

// ── install ──────────────────────────────────────────────────────────────────

const ZIP_MAX = 64 * 1024 * 1024;

/**
 * One entry of a zip (stored or deflated, no zip64): the first whose name
 * passes want(name), or null. Throws on a malformed archive.
 */
export function unzipEntry(buf, want) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad zip directory");
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen);
    p += 46 + nlen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (!want(name)) continue;
    if (csize === 0xffffffff || usize === 0xffffffff) throw new Error("zip64 isn't supported");
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("bad zip entry");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    let out;
    if (method === 0) out = Buffer.from(data);
    else if (method === 8) out = inflateRawSync(data);
    else throw new Error(`zip method ${method} isn't supported`);
    if (out.length !== usize) throw new Error("zip entry size mismatch");
    return out;
  }
  return null;
}

async function fetchPinned(key, { fetchImpl, pins }) {
  const pin = pins[key];
  const url = pinUrl(key);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 120_000);
  try {
    const res = await fetchImpl(url, { redirect: "follow", signal: abort.signal });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const tooBig = new Error(`${url}: larger than ${ZIP_MAX} bytes`);
    if (Number(res.headers?.get?.("content-length")) > ZIP_MAX) throw tooBig;
    // Count while reading, so a huge body is cut off rather than held in memory.
    const parts = [];
    let size = 0;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > ZIP_MAX) {
          abort.abort();
          throw tooBig;
        }
        parts.push(Buffer.from(value));
      }
    } else {
      parts.push(Buffer.from(await res.arrayBuffer()));
      size = parts[0].length;
      if (size > ZIP_MAX) throw tooBig;
    }
    const buf = Buffer.concat(parts);
    const got = createHash("sha256").update(buf).digest("hex");
    if (got !== pin.sha256) throw new Error(`${pin.file}: SHA-256 ${got} isn't the pinned ${pin.sha256}`);
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

// Write next to the target, then rename: a reader never sees half a file. A
// concurrent install that got there first wins (Windows can't replace a
// running exe); the leftover temp file is removed either way.
function writeAtomic(path, buf, mode) {
  if (existsSync(path)) return;
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, buf);
    if (mode) chmodSync(tmp, mode);
    renameSync(tmp, path);
  } catch (e) {
    if (!existsSync(path)) throw e;
  } finally {
    rmSync(tmp, { force: true });
  }
}

/**
 * Download whatever of luau-lsp and the API types is missing into
 * toolPaths().dir. Returns the names installed. deps: fetchImpl, pins (tests),
 * platform/arch, env, root.
 */
export async function installTools({ env = process.env, root, platform = process.platform, arch = process.arch, fetchImpl = fetch, pins = PINS } = {}) {
  const t = toolPaths({ env, root, platform });
  const done = [];
  mkdirSync(t.dir, { recursive: true });
  if (!existsSync(t.bin)) {
    if (t.customBin) throw new Error(`LUAU_LSP is ${t.bin}, which doesn't exist`);
    const key = pinKey(platform, arch);
    if (!key) throw new Error(`no luau-lsp build for ${platform}-${arch}; set LUAU_LSP to a luau-lsp ${LUAU_LSP_VERSION} binary`);
    const zip = await fetchPinned(key, { fetchImpl, pins });
    const exe = unzipEntry(zip, (name) => basename(name) === t.exe);
    if (!exe) throw new Error(`${pins[key].file} has no ${t.exe}`);
    writeAtomic(t.bin, exe, platform === "win32" ? 0 : 0o755);
    done.push(`luau-lsp ${LUAU_LSP_VERSION}`);
  }
  if (!existsSync(t.defs)) {
    writeAtomic(t.defs, await fetchPinned("defs", { fetchImpl, pins }));
    done.push("Roblox API types");
  }
  return done;
}

// ── the project luau-lsp reads ───────────────────────────────────────────────

const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript"]);
// A script the plugin couldn't send in full still exists: requires of it resolve to `any`.
const STUB = "return (nil :: any)\n";
// Containers under StarterPlayer whose class is their name; other unknown ancestors are Folders.
const PLAYER_CONTAINERS = new Set(["StarterPlayerScripts", "StarterCharacterScripts"]);

/**
 * The feed's nodes as a sourcemap ({name, className, filePaths?, children}
 * from a DataModel root) and the files to write: [{rel, text, path, segs,
 * checked}]. A node's `epath` (names with dots in ["..."]) wins over its
 * GetFullName `path`. Files are named by index (src/<n>.luau), so instance
 * names never reach the disk. Scripts that share a path (copies of a model,
 * same-named siblings) get distinct names in the map ("Open#2"): luau-lsp
 * checks only one file per path otherwise.
 */
export function buildProject(nodes) {
  const root = { name: "Game", className: "DataModel", children: [] };
  const byKey = new Map();
  const files = [];
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    const path = typeof node.epath === "string" && node.epath ? node.epath : node.path;
    if (typeof path !== "string") continue;
    const segs = splitPath(path);
    if (!segs.length) continue;
    const isScript = SCRIPT_CLASSES.has(node.class) || "source" in node || node.source_unreadable === true;
    let parent = root;
    let key = "";
    for (let i = 0; i < segs.length; i++) {
      key += `\u0000${segs[i]}`;
      const last = i === segs.length - 1;
      let n = byKey.get(key);
      if (n && last && isScript && n.filePaths) {
        let k = 2;
        while (byKey.has(`${key}#${k}`)) k++;
        key = `${key}#${k}`;
        n = { name: `${segs[i]}#${k}`, className: "Folder", children: [] };
        parent.children.push(n);
        byKey.set(key, n);
      } else if (!n) {
        const cls = i === 0 ? segs[0] : segs[0] === "StarterPlayer" && i === 1 && PLAYER_CONTAINERS.has(segs[1]) ? segs[1] : "Folder";
        n = { name: segs[i], className: cls, children: [] };
        parent.children.push(n);
        byKey.set(key, n);
      }
      parent = n;
    }
    // a remote that shares a script's path keeps out of the script's node
    if (!isScript && parent.filePaths) continue;
    if (typeof node.class === "string" && node.class) parent.className = node.class;
    if (!isScript) continue;
    const readable = typeof node.source === "string" && !node.source_truncated && !node.invalid_utf8 && !node.source_unreadable;
    const rel = `src/${files.length}.luau`;
    parent.filePaths = [rel];
    files.push({ rel, text: readable ? node.source : STUB, path, segs, checked: readable });
  }
  return { sourcemap: root, files };
}

// <dir>/src/<n>.luau [game/...](line,col): Kind: message   (the virtual path only with a sourcemap)
const DIAG = /[\\/]?src[\\/](\d+)\.luau(?: \[.*?\])?\((\d+),(\d+)\): ([A-Za-z]+): (.*)$/;
const KEEP = new Set(["SyntaxError", "TypeError"]);
const LOG = /^\[(?:INFO|WARN|ERROR|DEBUG)\]/;

// A temp file named inside a message (e.g. "Cannot require module <tmp>/src/3.luau [game/...]").
const TEMP_FILE = /\S*[\\/]src[\\/](\d+)\.luau(?: \[[^\]\n]*\])?/g;

/**
 * luau-lsp analyze's output as [{path, line, column, kind, message, copy?}]:
 * type and syntax errors only (lints are dropped), continuation lines joined,
 * temp file names in messages shown as instance paths, and
 * `require(<asset id or variable>)` (which it can't follow) not counted.
 * `copy` (1-based) tells apart scripts that share a path.
 */
export function parseDiagnostics(text, files) {
  const out = [];
  const seen = new Set();
  let last = null;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line || LOG.test(line)) continue;
    const m = DIAG.exec(line);
    if (!m) {
      if (last) last.message += `\n${line.trim()}`;
      continue;
    }
    const idx = Number(m[1]);
    last = { idx, line: Number(m[2]), column: Number(m[3]), kind: m[4], message: m[5], keep: KEEP.has(m[4]) && Boolean(files[idx]) };
    out.push(last);
  }
  const copies = new Map();
  files.forEach((f, i) => {
    const list = copies.get(f.path) ?? [];
    list.push(i);
    copies.set(f.path, list);
  });
  const errors = [];
  for (const d of out) {
    if (!d.keep || d.message.startsWith("Unknown require: unsupported path")) continue;
    const k = `${d.idx}\u0000${d.line}\u0000${d.column}\u0000${d.message}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const file = files[d.idx];
    const message = d.message.replace(TEMP_FILE, (all, n) => (files[Number(n)] ? files[Number(n)].path : all));
    const e = { path: file.path, line: d.line, column: d.column, kind: d.kind, message };
    const same = copies.get(file.path);
    if (same.length > 1) e.copy = same.indexOf(d.idx) + 1;
    errors.push(e);
  }
  return errors;
}

// ── running luau-lsp ─────────────────────────────────────────────────────────

const OUTPUT_CAP = 8 * 1024 * 1024;

/** Run a process to completion: {code, stdout, stderr, timedOut} or {error}. */
export function runProcess(bin, args, { cwd, timeoutMs }) {
  return new Promise((resolve) => {
    const chunks = { stdout: [], stderr: [] };
    let size = 0;
    let timedOut = false;
    let settled = false;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    let child;
    try {
      child = spawn(bin, args, { cwd, windowsHide: true });
    } catch (e) {
      resolve({ error: e.message });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    for (const s of ["stdout", "stderr"]) {
      child[s].on("data", (d) => {
        if (size < OUTPUT_CAP) chunks[s].push(d);
        size += d.length;
      });
    }
    child.on("error", (e) => finish({ error: e.message }));
    child.on("close", (code) => finish({
      code, timedOut, overflow: size > OUTPUT_CAP,
      stdout: Buffer.concat(chunks.stdout).toString("utf8"),
      stderr: Buffer.concat(chunks.stderr).toString("utf8"),
    }));
  });
}

const LUAURC = { languageMode: "nonstrict", lint: { "*": false }, lintErrors: false, typeErrors: true };
const RUN_MS = 60_000;
const RUN_MS_PER_MB = 30_000;

/**
 * Check the feed's nodes: {errors, files} or {error}. deps: bin, defs,
 * runImpl (tests), timeoutMs.
 */
export async function checkNodes(nodes, { bin, defs, runImpl = runProcess, timeoutMs }) {
  const { sourcemap, files } = buildProject(nodes);
  if (!files.length) return { errors: [], files };
  const dir = mkdtempSync(join(tmpdir(), "gaxia-rbx-tools-typecheck-"));
  try {
    mkdirSync(join(dir, "src"));
    let bytes = 0;
    for (const f of files) {
      writeFileSync(join(dir, f.rel), f.text);
      bytes += f.text.length;
    }
    writeFileSync(join(dir, "sourcemap.json"), JSON.stringify(sourcemap));
    // Our own config: no lints (they'd fill the output), Roblox's default mode,
    // and no .luaurc from a parent folder (a shared /tmp) applies.
    writeFileSync(join(dir, ".luaurc"), JSON.stringify(LUAURC));
    // luau-lsp 1.71 made the new solver analyze's default. It types game and
    // workspace strictly, so it reports instances this sourcemap doesn't have.
    const args = ["analyze", "--platform=roblox", "--flag:LuauSolverV2=false", `--definitions=@roblox=${defs}`, "--sourcemap=sourcemap.json", "src"];
    const r = await runImpl(bin, args, { cwd: dir, timeoutMs: timeoutMs ?? RUN_MS + Math.ceil((bytes / (1024 * 1024)) * RUN_MS_PER_MB) });
    if (r.error) return { error: `couldn't run luau-lsp (${r.error})` };
    if (r.timedOut) return { error: "luau-lsp timed out" };
    const text = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
    const errors = parseDiagnostics(text, files);
    // 0: clean, 1: diagnostics. Anything else with nothing parsed is luau-lsp failing.
    if (r.code !== 0 && r.code !== 1 && !errors.length) {
      const tail = text.split(/\r?\n/).filter((l) => l.trim() && !LOG.test(l)).slice(-5).join("\n");
      return { error: `luau-lsp exited with ${r.code}${tail ? `: ${tail}` : ""}` };
    }
    return { errors, files, ...(r.overflow ? { output_truncated: true } : {}) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ── the action ───────────────────────────────────────────────────────────────

// The plugin's default roots (LINT_ROOTS in GaxiaRbxTools.lua) plus TestService,
// where TestService runner tests (_Test scripts) live. Every check reads them
// all, a scoped one too, so requires out of the scope resolve.
const DEFAULT_ROOTS = [
  "Workspace", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer",
  "Lighting", "SoundService", "ReplicatedFirst", "Teams", "Chat", "TextChatService", "TestService",
];
const MAX_ISSUES = 200;
const LIST_CAP = 200;
const LIMITS = "Instances reached through game, workspace or script are typed `any` here (luau-lsp does that to avoid false errors), so mistakes on them show only where the code types them (`:: Humanoid`). Scripts without --!strict get nonstrict checks.";

const under = (segs, root) => root.length <= segs.length && root.every((s, i) => s === segs[i]);

// LUAU_LSP_MISSING: what is missing and what install:true would fetch.
function missingTools(t) {
  const noBin = !existsSync(t.bin);
  const noDefs = !existsSync(t.defs);
  if (!noBin && !noDefs) return null;
  if (noBin && t.customBin) {
    return { error: `script typecheck: LUAU_LSP is ${t.bin}, which doesn't exist`, code: "LUAU_LSP_MISSING", hint: "Point LUAU_LSP at a luau-lsp binary, or unset it so install:true can download one." };
  }
  const fetches = [noBin && `luau-lsp ${LUAU_LSP_VERSION} (MIT, about 5 MB)`, noDefs && "Roblox's API types (about 0.7 MB)"].filter(Boolean);
  return {
    error: `script typecheck: ${noBin ? `luau-lsp ${LUAU_LSP_VERSION}` : "Roblox's API types"}${noBin && noDefs ? " and Roblox's API types aren't" : " isn't"} installed`,
    code: "LUAU_LSP_MISSING",
    hint: `Ask the user first. install:true downloads ${fetches.join(" and ")} from ${REPO} into ${t.dir}, checked against pinned SHA-256s. With their OK, call script typecheck with install:true.`,
  };
}

const ELICIT_MS = 120_000;
const unsupported = (e) => e?.code === -32601 || /method not found|not supported|does not support/i.test(String(e?.message ?? e));

// The user's yes for the download, asked through MCP elicitation when the
// client offers it: "yes", "no", "unsupported" (no dialog: the agent's
// install:true stands, as it asked in chat), or "no-answer".
async function askInstall(elicit, what, timeoutMs) {
  const message = `script typecheck wants to download ${what}. It is checked against pinned SHA-256s and runs on this computer to type-check your place's scripts.`;
  const requestedSchema = {
    type: "object",
    properties: { allow: { type: "boolean", title: "Download and use luau-lsp", default: false } },
    required: ["allow"],
  };
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error("no answer"), { timedOut: true })), timeoutMs);
    });
    const r = await Promise.race([elicit({ message, requestedSchema }, { timeout: timeoutMs }), timeout]);
    return r?.action === "accept" && r.content?.allow === true ? "yes" : "no";
  } catch (e) {
    return unsupported(e) ? "unsupported" : "no-answer";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * script typecheck {scope?, paths?, max_issues?, install?}. deps: send to one
 * pinned Studio; elicit (MCP elicitation, or null) for the install's yes;
 * env, root, platform, arch, fetchImpl, pins, runImpl, maxPages, elicitMs
 * (tests).
 */
export async function runScriptTypecheck(a, deps) {
  const { send, elicit = null, env = process.env, root, platform = process.platform, arch, fetchImpl, pins, runImpl, maxPages, elicitMs = ELICIT_MS } = deps;
  let tools = toolPaths({ env, root, platform });
  let installed = [];
  const lacking = missingTools(tools);
  if (lacking) {
    if (a.install !== true || (tools.customBin && !existsSync(tools.bin))) return lacking;
    if (typeof elicit === "function") {
      const what = lacking.hint.match(/downloads (.*) into /)?.[1] ?? `luau-lsp ${LUAU_LSP_VERSION}`;
      const answer = await askInstall(elicit, what, elicitMs);
      if (answer === "no") return { error: "script typecheck: the user declined the luau-lsp download", code: "INSTALL_DECLINED", hint: "Don't ask again unless the user brings it up." };
      if (answer === "no-answer") return { error: "script typecheck: the download dialog got no answer", code: "LUAU_LSP_MISSING", hint: "The user hasn't refused. Ask them in chat, then call script typecheck with install:true again." };
    }
    try {
      installed = await installTools({ env, root, platform, arch, fetchImpl, pins });
    } catch (e) {
      return { error: `script typecheck: the install failed: ${e.message}`, hint: `Check the connection to github.com, or set LUAU_LSP to a luau-lsp ${LUAU_LSP_VERSION} binary.` };
    }
    tools = toolPaths({ env, root, platform });
  }

  const scope = Array.isArray(a.paths) && a.paths.length ? a.paths : typeof a.scope === "string" && a.scope ? [a.scope] : null;
  const roots = scope ? [...DEFAULT_ROOTS, ...scope.filter((p) => !DEFAULT_ROOTS.includes(p))] : DEFAULT_ROOTS;
  const feed = await collectScriptFeed({ roots, send, maxPages, label: "script typecheck" });
  if (feed.error) return feed;
  const notFound = scope ? scope.filter((p) => feed.missing.has(p)) : [];
  if (scope && notFound.length === scope.length) return { error: `script typecheck: not found: ${notFound.slice(0, LIST_CAP).join(", ")}` };

  const run = await checkNodes(feed.nodes, { bin: tools.bin, defs: tools.defs, runImpl });
  if (run.error) return { error: `script typecheck: ${run.error}`, ...(installed.length ? { installed } : {}) };

  const scopeSegs = scope ? scope.map((p) => splitPath(p)) : null;
  const inScope = (f) => !scopeSegs || scopeSegs.some((s) => under(f.segs, s));
  const files = run.files.filter(inScope);
  const keep = new Set(files.map((f) => f.path));
  const errors = run.errors.filter((e) => keep.has(e.path));
  const cap = Number.isInteger(a.max_issues) && a.max_issues >= 1 ? a.max_issues : MAX_ISSUES;
  const skipped = files.filter((f) => !f.checked).map((f) => f.path);

  const out = {
    ok: true,
    checker: `luau-lsp ${LUAU_LSP_VERSION}, Roblox API types for game scripts`,
    summary: {
      scripts: files.length - skipped.length,
      errors: errors.length,
      scripts_with_errors: new Set(errors.map((e) => `${e.path}\u0000${e.copy ?? 1}`)).size,
      skipped: skipped.length,
      truncated: feed.truncated || Boolean(run.output_truncated),
    },
    errors: errors.slice(0, cap),
  };
  if (errors.length > cap) out.errors_omitted = errors.length - cap;
  if (skipped.length) out.skipped = skipped.slice(0, LIST_CAP);
  if (notFound.length) out.missing = notFound.slice(0, LIST_CAP);
  if (installed.length) out.installed = installed;
  const notes = [LIMITS];
  if (feed.truncated) notes.push(`Not every script was read: the scan stopped early (${feed.nodes.length} of ${feed.total} scripts and remotes), so errors may be missing, and a require of a module that wasn't read shows as Unknown require.`);
  if (run.output_truncated) notes.push("luau-lsp's output passed 8 MB and the rest was cut, so errors may be missing.");
  if (skipped.length) notes.push(`${skipped.length} script${skipped.length === 1 ? "" : "s"} couldn't be read in full (skipped lists them) and weren't checked.`);
  if (errors.some((e) => e.copy)) notes.push("Scripts that share a path (copies of a model) are told apart by `copy`, in the order Studio lists them.");
  if (notFound.length) notes.push(`${notFound.length} path${notFound.length === 1 ? "" : "s"} didn't resolve (missing).`);
  out.note = notes.join(" ");
  return typecheckEnvelope(out);
}
