#!/usr/bin/env node
// agent-board (gaxia-rbx-tools plugin hook): a shared, pull-based board for Claude sessions working on the same repo.
// Sessions read it when they are already working, so nobody gets woken up (unlike SendMessage).
//
// Board file: <git common dir>/agent-board/board.jsonl (shared by every worktree of the repo,
// never committed). Outside git: ~/.claude/agent-board/boards/<folder>/board.jsonl.
//
// CLI (from any folder inside the project):
//   node agent-board.mjs read [--all]                 active claims + recent notes
//   node agent-board.mjs claim <pattern...> [--why "..."] [--ttl 2h]
//        pattern = repo-relative path or glob (server/lib/**, README.md) or a resource
//        (git:main, git:*, studio:<place>, deploy:<name>, release)
//   node agent-board.mjs release [id...]              no id = all of this session's claims
//   node agent-board.mjs note <text...>               leave a message / status for the others
// Hooks (stdin = hook JSON), wired in hooks/hooks.json:
//   node agent-board.mjs hook session                 SessionStart: teach the rule, with this script's path
//   node agent-board.mjs hook prompt                  UserPromptSubmit: show what is new from others
//   node agent-board.mjs hook pretool                 PreToolUse: stop once on a clash with another claim

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url).replace(/\\/g, "/");
const RUN = `node "${SELF}"`;

const DEFAULT_TTL_MS = 2 * 3600e3;
const FIRST_LOOK_MS = 6 * 3600e3; // a new session sees notes this recent
const MAX_LINES_SHOWN = 12;
const WIN = process.platform === "win32";

/** Board location and identity for a folder. Outside git the board belongs to nonGitRoot (the session's cwd),
 * so a claim made at the project root still covers files in its subfolders. */
function locate(dir, nonGitRoot) {
  dir = path.resolve(dir);
  while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir); // a file about to be created
  let common = null, top = dir, branch = "";
  try {
    const out = execFileSync("git", ["-C", dir, "rev-parse", "--git-common-dir", "--show-toplevel", "--abbrev-ref", "HEAD"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).split(/\r?\n/);
    common = path.resolve(dir, out[0]);
    top = out[1];
    branch = out[2] === "HEAD" ? "detached" : out[2];
  } catch { if (nonGitRoot) top = path.resolve(nonGitRoot); }
  const boardDir = common
    ? path.join(common, "agent-board")
    : path.join(os.homedir(), ".claude", "agent-board", "boards", path.resolve(top).replace(/[:\\/]+/g, "_"));
  return { boardDir, file: path.join(boardDir, "board.jsonl"), top: path.resolve(top), branch };
}

/** Hooks get session_id in their input; CLI calls get it from the env (AGENT_BOARD_SESSION_ID is written by the
 * SessionStart hook through CLAUDE_ENV_FILE), so claims and the session's own edits carry the same id. */
function sessionId(hookInput) {
  return (hookInput && hookInput.session_id) || process.env.CLAUDE_CODE_SESSION_ID || process.env.AGENT_BOARD_SESSION_ID || null;
}

/** A git call that changes history, with any -C directory; git's global options may come before the command. */
const GIT_OP = /\bgit((?:\s+(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)|-c\s+\S+|--[\w-]+(?:=\S+)?|-[a-zA-Z]+))*)\s+(?:push|merge|rebase|reset\s+--hard|cherry-pick|commit)\b|\bgh\s+pr\s+merge\b/;
function gitOp(cmd) {
  if (typeof cmd !== "string") return null;
  const m = GIT_OP.exec(cmd);
  if (!m) return null;
  const c = m[1] && /-C\s+(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(m[1]);
  return { dir: c ? (c[1] ?? c[2] ?? c[3]) : null };
}

function readEntries(file) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return { entries: [], size: 0 }; }
  const entries = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const len = Buffer.byteLength(line, "utf8") + 1;
    if (line.trim()) { try { entries.push({ ...JSON.parse(line), _end: offset + len }); } catch { /* torn line */ } }
    offset += len;
  }
  return { entries, size: Buffer.byteLength(text, "utf8") };
}

function append(loc, entry) {
  fs.mkdirSync(loc.boardDir, { recursive: true });
  fs.appendFileSync(loc.file, JSON.stringify(entry) + "\n");
}

/** Claims still in force: not released, not expired. */
function activeClaims(entries, now = Date.now()) {
  const claims = new Map();
  for (const e of entries) {
    if (e.kind === "claim") claims.set(e.id, e);
    else if (e.kind === "release") {
      for (const [id, c] of claims) if (c.sid === e.sid && (e.ids.length === 0 || e.ids.includes(id))) claims.delete(id);
    }
  }
  return [...claims.values()].filter((c) => c.until > now);
}

const seenPath = (loc, sid) => path.join(loc.boardDir, "seen", `${sid}.json`);
function loadSeen(loc, sid) {
  try { return JSON.parse(fs.readFileSync(seenPath(loc, sid), "utf8")); } catch { return null; }
}
function saveSeen(loc, sid, seen) {
  fs.mkdirSync(path.dirname(seenPath(loc, sid)), { recursive: true });
  fs.writeFileSync(seenPath(loc, sid), JSON.stringify(seen));
}

const hhmm = (t) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
function fmt(e) {
  if (e.kind === "claim") return `[claim ${e.id}] ${e.who}: ${e.patterns.join(", ")}${e.why ? ` (${e.why})` : ""} until ${hhmm(e.until)}`;
  if (e.kind === "release") return `[release] ${e.who}: ${e.ids.length ? e.ids.join(", ") : "all claims"}`;
  return `[note ${hhmm(e.t)}] ${e.who}: ${e.text}`;
}

// ---- matching ----
const norm = (p) => { const s = p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, ""); return WIN ? s.toLowerCase() : s; };
function globMatch(pattern, rel) {
  const p = norm(pattern), r = norm(rel);
  if (!/[*?]/.test(p)) return r === p || r.startsWith(p + "/");
  const re = p.replace(/[.+^${}()|[\]]/g, "\\$&").replace(/\*\*\/?/g, "\0").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\0/g, ".*");
  return new RegExp(`^${re}$`).test(r);
}
const isResource = (p) => /^[a-z]+:/i.test(p) && !/^[a-z]:[\\/]/i.test(p);

/** Which of the others' claims does this tool call touch? Returns [{claim, target}] */
function clashes(toolName, input, loc, others) {
  const found = [];
  const file = input.file_path || input.notebook_path;
  if (file) {
    const rel = path.relative(loc.top, path.resolve(file));
    if (rel.startsWith("..") || path.isAbsolute(rel)) return found;
    for (const c of others) for (const p of c.patterns) if (!isResource(p) && globMatch(p, rel)) { found.push({ claim: c, target: rel }); break; }
    return found;
  }
  const cmd = input.command;
  if (gitOp(cmd)) {
    for (const c of others) for (const p of c.patterns) {
      const m = /^git:(.+)$/i.exec(p);
      if (m && (m[1] === "*" || m[1] === loc.branch || cmd.includes(m[1]))) { found.push({ claim: c, target: p }); break; }
    }
  }
  return found;
}

function parseTtl(s) {
  const m = /^(\d+(?:\.\d+)?)\s*(m|h|d)?$/.exec(s || "");
  if (!m) return DEFAULT_TTL_MS;
  return Number(m[1]) * ({ m: 60e3, h: 3600e3, d: 86400e3 }[m[2] || "m"]);
}

// ---- hooks ----
function readStdin() {
  try { return JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch { return {}; }
}

/** Entries from other sessions this session has not seen yet (first look: recent notes + live claims). */
function unseen(loc, sid, entries, size, seen) {
  const now = Date.now();
  if (!seen) {
    const live = new Set(activeClaims(entries, now).map((c) => c.id));
    return entries.filter((e) => e.sid !== sid && (e.kind === "claim" ? live.has(e.id) : e.kind === "note" && now - e.t < FIRST_LOOK_MS));
  }
  if (seen.offset > size) return entries.filter((e) => e.sid !== sid); // board was cleared
  return entries.filter((e) => e._end > seen.offset && e.sid !== sid);
}

function render(news) {
  const shown = news.slice(-MAX_LINES_SHOWN).map(fmt);
  if (news.length > MAX_LINES_SHOWN) shown.unshift(`(${news.length - MAX_LINES_SHOWN} older entries: board read --all)`);
  return shown.join("\n");
}

function hookPrompt() {
  const input = readStdin();
  const loc = locate(input.cwd || process.cwd(), input.cwd || process.cwd());
  const sid = sessionId(input);
  if (!sid) return;
  const { entries, size } = readEntries(loc.file);
  const seen = loadSeen(loc, sid);
  const news = unseen(loc, sid, entries, size, seen);
  saveSeen(loc, sid, { offset: size, warned: seen?.warned || [] });
  if (news.length) {
    process.stdout.write(`agent-board (other sessions on this repo, new since you last looked):\n${render(news)}\n` +
      `Respect their claims; reply with \`${RUN} note "..."\`, not SendMessage.\n`);
  }
}

function hookPretool() {
  const input = readStdin();
  const ti = input.tool_input || {};
  const file = ti.file_path || ti.notebook_path;
  const cwd = input.cwd || process.cwd();
  const op = file ? null : gitOp(ti.command);
  const dir = file ? path.dirname(path.resolve(cwd, file)) : op && op.dir ? path.resolve(cwd, op.dir) : cwd;
  const loc = locate(dir, cwd);
  if (!fs.existsSync(loc.file)) return;
  const sid = sessionId(input);
  if (!sid) return;
  const { entries, size } = readEntries(loc.file);
  const others = activeClaims(entries).filter((c) => c.sid !== sid);
  const seen = loadSeen(loc, sid) || { offset: 0, warned: [] };

  const fresh = clashes(input.tool_name, ti, loc, others).filter(({ claim, target }) => !seen.warned.includes(`${claim.id}|${target}`));
  if (fresh.length) {
    seen.warned.push(...fresh.map(({ claim, target }) => `${claim.id}|${target}`));
    saveSeen(loc, sid, seen);
    process.stderr.write(`agent-board: another session has claimed this.\n` +
      fresh.map(({ claim, target }) => `  ${target} <- ${fmt(claim)}`).join("\n") +
      `\nWait, work elsewhere, or coordinate with \`${RUN} note "..."\`.` +
      ` If you have checked it is safe, run the same call again: it will go through.\n`);
    process.exit(2);
  }

  const news = unseen(loc, sid, entries, size, loadSeen(loc, sid));
  saveSeen(loc, sid, { offset: size, warned: seen.warned });
  if (news.length) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse",
      additionalContext: `agent-board (new from other sessions on this repo):\n${render(news)}` } }));
  }
}

/** SessionStart: the rule, short, with the path agents run. */
function hookSession() {
  const input = readStdin();
  const sid = String(input.session_id || "").replace(/[^\w-]/g, "");
  if (sid && process.env.CLAUDE_ENV_FILE) fs.appendFileSync(process.env.CLAUDE_ENV_FILE, `export AGENT_BOARD_SESSION_ID=${sid}\n`);
  process.stdout.write(`agent-board: other Claude sessions may be working on this repo. Coordinate through the board, not SendMessage
(a message wakes an idle session and re-reads its whole context). Run ${RUN} <read|claim|release|note> inside the project.
Before work that could collide: read, then claim what you will touch (repo-relative paths/globs like server/lib/**, or
git:main before merging/pushing/rebasing it, studio:<place>, release, deploy:<name>; --why "...", --ttl defaults to 2h);
release when done. Tell others things with note "...". SendMessage a session only when it must act now.
An edit or git push on another session's claim is stopped once: check the board before you retry.
`);
}

// ---- CLI ----
function cli(args) {
  const loc = locate(process.cwd(), process.cwd());
  const sid = sessionId(null);
  if (!sid) throw new Error("no session id: run this from a Claude Code session (CLAUDE_CODE_SESSION_ID or AGENT_BOARD_SESSION_ID)");
  const who = `${loc.branch || path.basename(loc.top)}#${sid.slice(0, 6)}`;
  const flag = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const cmd = args.shift();
  const now = Date.now();

  if (cmd === "read" || !cmd) {
    const all = args.includes("--all");
    const { entries, size } = readEntries(loc.file);
    const claims = activeClaims(entries, now);
    console.log(`board: ${loc.file}`);
    console.log(claims.length ? `Active claims:\n${claims.map((c) => "  " + fmt(c) + (c.sid === sid ? "  (yours)" : "")).join("\n")}` : "Active claims: none");
    const notes = entries.filter((e) => e.kind === "note" && (all || now - e.t < 24 * 3600e3));
    console.log(notes.length ? `Notes${all ? "" : " (last 24h)"}:\n${notes.slice(all ? 0 : -20).map((e) => "  " + fmt(e)).join("\n")}` : "Notes: none");
    const seen = loadSeen(loc, sid);
    saveSeen(loc, sid, { offset: size, warned: seen?.warned || [] });
  } else if (cmd === "claim") {
    const why = flag("--why"), ttl = parseTtl(flag("--ttl"));
    if (!args.length) throw new Error("claim needs at least one path, glob or resource");
    const { entries } = readEntries(loc.file);
    const mine = new Set(args.map(norm));
    const overlap = activeClaims(entries, now).filter((c) => c.sid !== sid && c.patterns.some((p) => [...mine].some((m) => globMatch(p, m) || globMatch(m, p))));
    const id = crypto.randomBytes(3).toString("hex");
    append(loc, { t: now, kind: "claim", id, sid, who, patterns: args, why, until: now + ttl });
    console.log(`claimed ${id}: ${args.join(", ")} until ${hhmm(now + ttl)}`);
    if (overlap.length) console.log(`WARNING, overlaps another session's claim:\n${overlap.map((c) => "  " + fmt(c)).join("\n")}`);
  } else if (cmd === "release") {
    append(loc, { t: now, kind: "release", sid, who, ids: args });
    console.log(args.length ? `released ${args.join(", ")}` : "released all your claims");
  } else if (cmd === "note") {
    if (!args.length) throw new Error("note needs text");
    append(loc, { t: now, kind: "note", sid, who, text: args.join(" ") });
    console.log("noted");
  } else {
    throw new Error(`unknown command ${cmd}: use read | claim | release | note`);
  }
}

try {
  const args = process.argv.slice(2);
  if (args[0] === "hook") { if (args[1] === "prompt") hookPrompt(); else if (args[1] === "pretool") hookPretool(); else if (args[1] === "session") hookSession(); }
  else cli(args);
} catch (err) {
  if (process.argv[2] === "hook") process.exit(0); // a broken board must never block work
  console.error(`agent-board: ${err.message}`);
  process.exit(1);
}
