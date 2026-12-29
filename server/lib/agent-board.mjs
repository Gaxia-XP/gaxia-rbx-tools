/**
 * server/lib/agent-board.mjs
 * The agent board's file: its entries, claims and patterns. Two programs use it: the hook
 * and command line (hooks/agent-board.mjs) and the companion's `board` tool for cloud
 * sessions (companion/board.mjs). What the board is for: hooks/agent-board.mjs.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WIN = process.platform === "win32";
export const DEFAULT_TTL_MS = 2 * 3600e3;

/** The board's folder and file for a project outside Git, by its folder. */
export const plainBoardDir = (top, home = os.homedir()) => path.join(home, ".claude", "agent-board", "boards", path.resolve(top).replace(/[:\\/]+/g, "_"));
export const boardFile = (boardDir) => path.join(boardDir, "board.jsonl");

/**
 * The Git project that `dir` is in, read from Git's files without running Git: { gitDir,
 * common, top, branch }, or null. Opens nothing above the folder `highest`. `may(path)` is asked
 * before a folder that a .git file or a commondir file names is opened; on a no it throws.
 */
export function findGit(dir, { highest = path.parse(dir).root, may = () => true } = {}) {
  const read = (file) => { try { return fs.readFileSync(file, "utf8").trim(); } catch { return null; } };
  const named = (from, to) => {
    const full = path.resolve(from, to);
    if (!may(full)) throw new Error("this project's Git folder is out of reach");
    return full;
  };
  for (let top = dir; ; top = path.dirname(top)) {
    const dotGit = path.join(top, ".git");
    const stat = fs.lstatSync(dotGit, { throwIfNoEntry: false });
    let gitDir = null;
    if (stat?.isDirectory()) gitDir = dotGit;
    else if (stat?.isFile()) {
      const to = /^gitdir: (.+)$/m.exec(read(dotGit) ?? "")?.[1];
      if (to) gitDir = named(top, to);
    }
    const head = gitDir && read(path.join(gitDir, "HEAD"));
    if (head) {
      const shared = read(path.join(gitDir, "commondir"));
      const branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? "detached";
      return { gitDir, common: shared ? named(gitDir, shared) : gitDir, top, branch };
    }
    if (top === highest || path.dirname(top) === top) return null;
  }
}

function readEnd(file, last) {
  if (last === Infinity || fs.statSync(file).size <= last) return fs.readFileSync(file, "utf8");
  const fd = fs.openSync(file, "r");
  try {
    const bytes = Buffer.alloc(last);
    const read = fs.readSync(fd, bytes, 0, last, fs.fstatSync(fd).size - last);
    return bytes.toString("utf8", bytes.indexOf(10) + 1, read); // the first line is cut
  } finally { fs.closeSync(fd); }
}

/** `last`: only the entries in that many bytes at the file's end. */
export function readEntries(file, last = Infinity) {
  let text = "";
  try { text = readEnd(file, last); } catch { return { entries: [], size: 0 }; }
  const entries = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const len = Buffer.byteLength(line, "utf8") + 1;
    if (line.trim()) { try { entries.push({ ...JSON.parse(line), _end: offset + len }); } catch { /* torn line */ } }
    offset += len;
  }
  return { entries, size: Buffer.byteLength(text, "utf8") };
}

export function append(loc, entry) {
  fs.mkdirSync(loc.boardDir, { recursive: true });
  fs.appendFileSync(loc.file, JSON.stringify(entry) + "\n");
}

/** Claims still in force: not released, not expired. */
export function activeClaims(entries, now = Date.now()) {
  const claims = new Map();
  for (const e of entries) {
    if (e.kind === "claim") claims.set(e.id, e);
    else if (e.kind === "release") {
      for (const [id, c] of claims) if (c.sid === e.sid && (e.ids.length === 0 || e.ids.includes(id))) claims.delete(id);
    }
  }
  return [...claims.values()].filter((c) => c.until > now);
}

export const hhmm = (t) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export function fmt(e) {
  if (e.kind === "claim") return `[claim ${e.id}] ${e.who}: ${e.patterns.join(", ")}${e.why ? ` (${e.why})` : ""} until ${hhmm(e.until)}`;
  if (e.kind === "release") return `[release] ${e.who}: ${e.ids.length ? e.ids.join(", ") : "all claims"}`;
  return `[note ${hhmm(e.t)}] ${e.who}: ${e.text}`;
}

// ---- matching ----
export const norm = (p) => { const s = p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, ""); return WIN ? s.toLowerCase() : s; };

/**
 * Whether `pattern` matches the whole of `rel`: * is any letters but /, ** (and a / behind it)
 * any letters, ? one letter but /. Every position is tried at once instead of one after the
 * other, so no pattern takes long: other sessions' patterns are matched on each edit.
 */
function matches(pattern, rel) {
  let at = new Uint8Array(rel.length + 1); // at[i]: the pattern so far matches the first i letters
  at[0] = 1;
  for (const [part] of pattern.matchAll(/\*\*\/?|[^]/g)) {
    const next = new Uint8Array(rel.length + 1);
    const any = part.startsWith("**");
    let alive = false;
    for (let i = 0; i <= rel.length; i++) {
      if (any || part === "*") next[i] = at[i] || (i > 0 && next[i - 1] && (any || rel[i - 1] !== "/")) ? 1 : 0;
      else next[i] = i > 0 && at[i - 1] && (part === "?" ? rel[i - 1] !== "/" : rel[i - 1] === part) ? 1 : 0;
      alive ||= next[i] === 1;
    }
    if (!alive) return false;
    at = next;
  }
  return at[rel.length] === 1;
}
export function globMatch(pattern, rel) {
  const p = norm(pattern), r = norm(rel);
  return /[*?]/.test(p) ? matches(p, r) : r === p || r.startsWith(p + "/");
}
export const isResource = (p) => /^[a-z]+:/i.test(p) && !/^[a-z]:[\\/]/i.test(p);

/** The claims among `claims` that touch the same paths as `patterns`. */
export const overlapping = (claims, patterns) => claims.filter((c) => c.patterns.some((p) => patterns.some((m) => globMatch(p, m) || globMatch(m, p))));

/** The claims among `claims` on the file `rel` (a path in the project). */
export const claimsOn = (claims, rel) => claims.filter((c) => c.patterns.some((p) => !isResource(p) && globMatch(p, rel)));
