/**
 * companion/files.mjs
 * The `files` and `board` tools of cloud sessions, run by the companion itself so that one
 * place checks, orders and logs what they touch. Every path goes through the gate of
 * folders.mjs; design: docs/superpowers/specs/2026-12-29-cloud-files-design.md.
 *
 * A file is read through one handle, and the gate is asked again once it is open, so a link
 * put in its place meanwhile is noticed. Writes run one at a time: the old bytes are copied
 * to the backup folder, the change is logged, and only then a new file takes the old one's
 * place, if the old one is still what the caller read.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdir, open, opendir, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { FILE_LIMITS, FILE_TOOLS } from "../server/files-tool.mjs";
import { createBoard } from "./board.mjs";
import { Refusal } from "./folders.mjs";

const DAY_MS = 24 * 3_600_000;
const RENAME_TRIES = 5;
const RENAME_WAIT_MS = 60;
const MAX_WARNED = 1_000;
const HASH = /^[0-9a-f]{64}$/;
const BOM = "\uFEFF";
const SKIPPED_FOLDERS = new Set(["node_modules", ".git"]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;
const bad = (message) => new Refusal("BAD_ARGUMENT", message);
const notText = () => new Refusal("NOT_TEXT", "This file isn't UTF-8 text, so it can't be read or changed as text. fetch gives its bytes.");

// ── text ──

/** { text, bom, eol } of UTF-8 bytes: `text` without its mark, with \n line ends when all are \r\n. Null when it isn't text. */
function decode(bytes) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; }
  if (text.includes("\0")) return null;
  const bom = text.startsWith(BOM);
  if (bom) text = text.slice(1);
  const all = text.split("\n").length - 1;
  const crlf = text.split("\r\n").length - 1;
  const lone = text.split("\r").length - 1 - crlf; // a \r with no \n behind it
  const eol = all === 0 ? "none" : crlf === 0 ? "lf" : crlf === all && lone === 0 ? "crlf" : "mixed";
  return { text: eol === "crlf" ? text.replaceAll("\r\n", "\n") : text, bom, eol };
}

/** The bytes of `text` with the mark and line ends of the file it replaces. */
function encode(text, { bom = false, eol = "lf" } = {}) {
  const lines = eol === "crlf" ? text.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n") : text;
  return Buffer.from((bom && !lines.startsWith(BOM) ? BOM : "") + lines, "utf8");
}

function newText(value, what) {
  if (typeof value !== "string" || !value.isWellFormed() || value.includes("\0")) throw bad(`${what} is text.`);
  return value;
}

/** Where `find` is in `text`, from the start and without overlaps. In one pass whatever the two hold: indexOf can take a minute for a long `find`. */
function places(text, find) {
  const back = new Int32Array(find.length); // how much of `find` still fits after a miss at each letter
  for (let i = 1, fits = 0; i < find.length; i++) {
    while (fits > 0 && find[i] !== find[fits]) fits = back[fits - 1];
    if (find[i] === find[fits]) fits++;
    back[i] = fits;
  }
  const found = [];
  for (let i = 0, fits = 0; i < text.length; i++) {
    while (fits > 0 && text[i] !== find[fits]) fits = back[fits - 1];
    if (text[i] === find[fits]) fits++;
    if (fits < find.length) continue;
    found.push(i + 1 - find.length);
    fits = 0;
  }
  return found;
}

/** `text` after `edits`, each applied to the result of the one before. All or nothing. */
function applyEdits(text, edits, eol) {
  if (!Array.isArray(edits) || edits.length === 0 || edits.length > FILE_LIMITS.edits) throw bad(`edit needs 1 to ${FILE_LIMITS.edits} \`edits\`.`);
  const same = (value) => (eol === "mixed" ? value : value.replaceAll("\r\n", "\n"));
  return edits.reduce((now, edit, i) => {
    const which = `edits[${i + 1}]`;
    const find = same(newText(edit?.find, `${which}: \`find\``));
    const replace = same(newText(edit.replace, `${which}: \`replace\``));
    if (find === "") throw bad(`${which}: \`find\` is empty.`);
    const found = places(now, find);
    const count = found.length;
    if (count === 0) throw new Refusal("NO_MATCH", `${which}: the text to find isn't in the file. Nothing was changed.`);
    if (count > 1 && edit.all !== true) throw new Refusal("NO_MATCH", `${which}: the text to find is there ${count} times. Give more of the text around it, or all: true. Nothing was changed.`);
    // Before it is made: a few edits that each grow the text tenfold would end this program.
    if (now.length + count * (replace.length - find.length) > FILE_LIMITS.textBytes) throw new Refusal("TOO_BIG", `${which}: the text would be larger than ${kb(FILE_LIMITS.textBytes)}. Nothing was changed.`);
    let from = 0;
    const parts = found.map((at) => {
      const before = now.slice(from, at);
      from = at + find.length;
      return before;
    });
    return [...parts, now.slice(from)].join(replace);
  }, text);
}

/** Whether `name` fits `wanted`, in any case: * stands for any letters, and without one a part is enough. */
export function nameFits(wanted, name) {
  const text = name.toLowerCase();
  const parts = wanted.toLowerCase().split(/\*+/);
  if (parts.length === 1) return text.includes(parts[0]);
  const last = parts.pop();
  const first = parts.shift();
  if (!text.startsWith(first)) return false;
  let at = first.length;
  for (const part of parts) {
    const found = text.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return text.length - last.length >= at && text.endsWith(last);
}

/** The mime type of a picture that chats show, by its first bytes, or null. */
function pictureType(head) {
  const start = head.toString("latin1", 0, 12);
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (/^GIF8[79]a/.test(start)) return "image/gif";
  return /^RIFF[^]{4}WEBP/.test(start) ? "image/webp" : null;
}

// ── the tools ──

const FAILED = { ENOENT: ["NOT_FOUND", "It isn't there."], EACCES: ["NO_ACCESS", "Windows doesn't let this program open it."], EPERM: ["NO_ACCESS", "Windows doesn't let this program open or replace it. It may be read-only, or open in another program."], EBUSY: ["NO_ACCESS", "Another program holds it open."], ENOSPC: ["DISK_FULL", "The PC's disk is full."] };

/**
 * `folders` is the gate, `log(entry)` writes one line of the files log or throws, and
 * `backups` is the folder for the old text of changed files. `beforeSwap` and `swap` are for tests.
 */
export function createFiles({ folders, settings, log: write, backups, now = Date.now, beforeSwap = async () => {}, swap = rename }) {
  const log = (entry) => {
    try { write(entry); } catch (e) {
      throw new Refusal("LOG_FAILED", `The PC's log of file access can't be written (${e.code ?? "error"}), so nothing was done.`);
    }
  };
  const board = createBoard({ folders, log, now });
  const warned = new Set(); // claims that a session was told of: `${session} ${claim id} ${path}`
  let running = 0;
  const queue = []; // calls that wait for a place among the running
  let closed = false;
  let last = Promise.resolve();
  let cleanedAt = 0;
  const stopping = () => new Refusal("FILES_CLOSED", "The companion is stopping. Nothing was done.");
  /** Whether nobody waits for a call any more: one that hasn't begun then doesn't. */
  const wanted = (dropped) => { if (dropped()) throw new Refusal("CANCELLED", "This call was cancelled before it began. Nothing was done."); };
  /** One at a time: two writes must not both find the file as it was. */
  function alone(job, dropped) {
    const mine = last.then(() => {
      if (closed) throw stopping();
      wanted(dropped);
      return job();
    });
    last = mine.catch(() => {});
    return mine;
  }

  /** Run `use(handle, stat)` on the file at `path`, which the gate gave, once it is sure to be that file. */
  async function withFile(path, use) {
    if ((await stat(path)).isDirectory()) throw new Refusal("NOT_A_FILE", "This path is a folder, not a file.");
    const handle = await open(path, "r");
    try {
      const [mine, there, real] = await Promise.all([handle.stat({ bigint: true }), stat(path, { bigint: true }), realpath(path)]);
      if (!mine.isFile()) throw new Refusal("NOT_A_FILE", "This path is no ordinary file.");
      // Not `dev`: some Node versions give the two calls a different one on Windows.
      if (real !== path || mine.ino !== there.ino) throw new Refusal("CHANGED", "This file was replaced just now. Try again.");
      // A second name of the file may lie anywhere on the disk, and nothing tells where.
      if (mine.nlink > 1n) throw new Refusal("OFF_LIMITS", "This file has a second name elsewhere on the disk (a hard link), so it is off limits.");
      return await use(handle, { size: Number(mine.size), mode: Number(mine.mode) });
    } finally {
      await handle.close();
    }
  }

  const readWhole = (path, max) => withFile(path, async (handle, { size, mode }) => {
    if (size > max) throw new Refusal("TOO_BIG", `This file is ${kb(size)}; ${kb(max)} is the most for this. fetch gives its bytes.`);
    const bytes = await handle.readFile();
    if (bytes.length > max) throw new Refusal("CHANGED", "This file is growing. Try again.");
    return { bytes, mode };
  });

  async function there(asked, options) {
    const found = await folders.enter(asked, options);
    if (!found.exists) throw new Refusal("NOT_FOUND", "Nothing is at `path` on the PC.");
    return found;
  }

  // ── looking ──

  async function list({ path }, caller) {
    if (path === undefined) {
      const allowed = folders.list();
      if (allowed.length === 0) await folders.enter("/"); // says how to allow one
      return { folders: allowed.map((f) => ({ path: f.path, left_out: f.except })) };
    }
    const at = await there(path);
    log({ event: "list", ...caller, path: at.path });
    const entries = await readdir(at.path, { withFileTypes: true }).catch((e) => {
      throw e.code === "ENOTDIR" ? new Refusal("NOT_A_FOLDER", "This path is a file. read or fetch opens it.") : e;
    });
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || (a.name < b.name ? -1 : 1));
    const shown = await Promise.all(entries.slice(0, FILE_LIMITS.listed).map(async (entry) => {
      const full = join(at.path, entry.name);
      const type = entry.isDirectory() ? "folder" : entry.isFile() ? "file" : "link";
      if (at.refused(full, !entry.isDirectory())) return { name: entry.name, type, off_limits: true };
      const facts = type === "file" ? await stat(full).catch(() => null) : null;
      return { name: entry.name, type, ...(facts && { bytes: facts.size, changed: facts.mtime.toISOString() }) };
    }));
    return { path: at.path, entries: shown, ...(entries.length > shown.length && { not_listed: entries.length - shown.length }) };
  }

  async function read({ path, from_line: from = 1, lines: count }, caller) {
    if (!Number.isSafeInteger(from) || from < 1) throw bad("`from_line` is a line number, from 1.");
    if (count !== undefined && (!Number.isSafeInteger(count) || count < 1)) throw bad("`lines` is a number of lines, from 1.");
    const at = await there(path);
    log({ event: "read", ...caller, path: at.path });
    const { bytes } = await readWhole(at.path, FILE_LIMITS.textBytes);
    const file = decode(bytes);
    if (!file) throw notText();
    const all = file.text.split("\n");
    if (from > all.length) throw bad(`This file has ${all.length} lines.`);
    const taken = [];
    let room = FILE_LIMITS.answerChars;
    let cut = false;
    for (const line of all.slice(from - 1, count && from - 1 + count)) {
      if (line.length + 1 > room) {
        if (taken.length > 0) break;
        taken.push(line.slice(0, room).toWellFormed());
        cut = true;
        break;
      }
      taken.push(line);
      room -= line.length + 1;
    }
    const next = from + taken.length;
    return {
      path: at.path, hash: sha256(bytes), lines: all.length, from_line: from, line_ends: file.eol, ...(file.bom && { bom: true }),
      text: taken.join("\n"), ...(cut && { cut: `Line ${from} is longer than an answer; only its start is here. fetch gives the whole file.` }),
      ...(next <= all.length && { next_line: next }),
    };
  }

  async function search({ path, text, name }, caller) {
    if (text === undefined && name === undefined) throw bad("search needs `text`, `name` or both.");
    for (const [key, value] of Object.entries({ text, name })) {
      if (value !== undefined && (typeof value !== "string" || value === "" || value.length > FILE_LIMITS.lineChars || /[\r\n]/.test(value))) throw bad(`\`${key}\` is a text of one line, ${FILE_LIMITS.lineChars} characters at most.`);
    }
    const at = await there(path);
    if (!(await stat(at.path)).isDirectory()) throw new Refusal("NOT_A_FOLDER", "search takes a folder as `path`.");
    log({ event: "search", ...caller, path: at.path });
    const wanted = text?.toLowerCase();
    const until = now() + FILE_LIMITS.searchMs;
    const found = [];
    const skipped = { off_limits: 0, not_text_or_too_big: 0, unreadable: 0 };
    let looked = 0;
    let seen = 0;
    let stopped;
    const waiting = [at.path];
    while (waiting.length > 0 && !stopped) {
      const folder = waiting.pop();
      let entries;
      try { entries = await opendir(folder); } catch { skipped.unreadable++; continue; }
      for await (const entry of entries) {
        if (now() > until) stopped = "time";
        if (found.length >= FILE_LIMITS.found) stopped = "enough found";
        if (stopped) break;
        if (++seen % 500 === 0) await there(path); // access may have been closed meanwhile
        const full = join(folder, entry.name);
        const isFolder = entry.isDirectory();
        if (!isFolder && !entry.isFile()) continue; // a link
        if (isFolder && SKIPPED_FOLDERS.has(entry.name.toLowerCase())) continue;
        if (at.refused(full, !isFolder)) { skipped.off_limits++; continue; }
        if (isFolder) { waiting.push(full); continue; }
        if (name !== undefined && !nameFits(name, entry.name)) continue;
        looked++;
        if (wanted === undefined) { found.push({ path: full }); continue; }
        let file = null;
        try { file = decode((await readWhole(full, FILE_LIMITS.searchFileBytes)).bytes); } catch (e) {
          if (!(e instanceof Refusal)) { skipped.unreadable++; continue; }
        }
        if (!file) { skipped.not_text_or_too_big++; continue; }
        if (!file.text.toLowerCase().includes(wanted)) continue;
        file.text.split("\n").some((line, i) => {
          const column = line.toLowerCase().indexOf(wanted);
          if (column < 0) return false;
          const start = Math.max(0, column - FILE_LIMITS.lineChars / 4);
          return found.push({ path: full, line: i + 1, text: line.slice(start, start + FILE_LIMITS.lineChars).trim().toWellFormed() }) >= FILE_LIMITS.found;
        });
      }
    }
    await there(path);
    return { found, files_looked_at: looked, skipped, ...(stopped && { stopped: `${stopped}: there may be more. Search a smaller folder.` }) };
  }

  async function fetch({ path, part = 1, as_file: asFile }, caller) {
    if (!Number.isSafeInteger(part) || part < 1) throw bad("`part` is a whole number, from 1.");
    const at = await there(path);
    log({ event: "fetch", ...caller, path: at.path, part });
    const { partBytes, fetchBytes } = FILE_LIMITS;
    return withFile(at.path, async (handle, { size }) => {
      if (size > fetchBytes) throw new Refusal("TOO_BIG", `This file is ${kb(size)}; ${kb(fetchBytes)} is the most.`);
      const parts = Math.max(1, Math.ceil(size / partBytes));
      if (part > parts) throw bad(`This file has ${parts} part${parts === 1 ? "" : "s"}.`);
      const whole = createHash("sha256");
      const bytes = Buffer.alloc(Math.min(partBytes, size - (part - 1) * partBytes));
      const chunk = Buffer.alloc(1024 * 1024);
      let position = 0;
      for (;;) {
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
        if (bytesRead === 0) break;
        whole.update(chunk.subarray(0, bytesRead));
        const start = (part - 1) * partBytes - position; // of the part, in this chunk
        if (start < bytesRead && start + bytes.length > 0) chunk.copy(bytes, Math.max(0, -start), Math.max(0, start), Math.min(bytesRead, start + bytes.length));
        position += bytesRead;
        if (position > size) break;
      }
      if (position !== size) throw new Refusal("CHANGED", "This file changed while it was read. Try again.");
      await there(path); // access may have been closed meanwhile
      const picture = parts === 1 && asFile !== true ? pictureType(bytes) : null;
      const data = bytes.toString("base64");
      const info = { path: at.path, name: basename(at.path), bytes: size, sha256: whole.digest("hex"), part, parts, ...(parts > 1 && { part_sha256: sha256(bytes) }) };
      const block = picture
        ? { type: "image", data, mimeType: picture }
        : { type: "resource", resource: { uri: pathToFileURL(at.path).href, mimeType: "application/octet-stream", blob: data } };
      return { info, block };
    });
  }

  // ── changing ──

  /** Refuse once per session when another session claimed this file. Whether the board could be read. */
  function heedClaims(at, chat, { session }) {
    const claims = board.claimedBy(at, chat);
    if (claims === null) return false;
    const fresh = claims.filter((c) => !warned.has(`${session} ${c.id} ${at.path}`));
    if (fresh.length === 0) return true;
    if (warned.size > MAX_WARNED) warned.clear(); // told once more
    for (const c of fresh) warned.add(`${session} ${c.id} ${at.path}`);
    throw new Refusal("CLAIMED", "Another session said that it works on this file. Nothing was changed. Ask the user or wait; when it is sure to be safe, the same call again goes through.",
      { claims: fresh.map(({ target, ...claim }) => claim) });
  }

  /** Delete backups of more than FILE_LIMITS.backupDays ago, once a day. */
  async function cleanBackups() {
    if (now() - cleanedAt < DAY_MS) return;
    cleanedAt = now();
    for (const day of await readdir(backups).catch(() => [])) {
      if (/^\d{4}-\d\d-\d\d$/.test(day) && now() - Date.parse(day) > (FILE_LIMITS.backupDays + 1) * DAY_MS) await rm(join(backups, day), { recursive: true, force: true }).catch(() => {});
    }
  }

  /** Keep the old bytes; returns where. */
  async function backUp(path, bytes) {
    const at = new Date(now()).toISOString();
    const file = join(backups, at.slice(0, 10), `${at.slice(11, 19).replaceAll(":", "")}-${randomBytes(3).toString("hex")}-${basename(path).slice(-80).toWellFormed()}`);
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes, { flag: "wx" });
    } catch (e) {
      throw new Refusal("BACKUP_FAILED", `The PC couldn't keep a copy of the old text (${e.code ?? "error"}), so nothing was changed.`);
    }
    return file;
  }

  /** Move the new file over the old one, after `check`. Tried again, with the check, while another program holds the old one: it may be saving. */
  async function moveOver(from, to, check) {
    for (let tries = 1; ; tries++) {
      try {
        await check();
        return await swap(from, to);
      } catch (e) {
        if (tries === RENAME_TRIES || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e; // a virus scanner holds it for a moment
        await sleep(RENAME_WAIT_MS * tries);
      }
    }
  }

  const changed = () => new Refusal("CHANGED", "Someone changed this file since you read it. Nothing was written. Read it again and redo your change on the new text.");

  /** Put `next` in the place of the file at `at.path`, which held `old`. */
  async function replace(asked, at, old, next, caller) {
    const backup = await backUp(at.path, old.bytes);
    const hash = sha256(next);
    log({ event: "write", ...caller, path: at.path, bytes: next.length, old_hash: sha256(old.bytes), hash, backup });
    const temporary = join(dirname(at.path), `.${randomBytes(6).toString("hex")}.gaxia-tmp`);
    try {
      const handle = await open(temporary, "wx", old.mode & 0o777);
      try {
        await handle.writeFile(next);
        await handle.sync();
      } finally { await handle.close(); }
      await beforeSwap();
      await moveOver(temporary, at.path, async () => {
        const again = await folders.enter(asked, { write: true });
        if (again.path !== at.path || !again.exists || !(await readWhole(at.path, FILE_LIMITS.textBytes)).bytes.equals(old.bytes)) throw changed();
      });
    } catch (e) {
      await rm(temporary, { force: true }).catch(() => {});
      throw e;
    }
    return { ok: true, path: at.path, hash, bytes: next.length, backup };
  }

  async function create(asked, at, bytes, caller) {
    const hash = sha256(bytes);
    log({ event: "create", ...caller, path: at.path, bytes: bytes.length, hash });
    await mkdir(dirname(at.path), { recursive: true });
    const again = await folders.enter(asked, { write: true });
    if (again.path !== at.path || again.exists) throw changed();
    const handle = await open(at.path, "wx").catch((e) => { throw e.code === "EEXIST" ? changed() : e; });
    try { await handle.writeFile(bytes); } catch (e) {
      await handle.close();
      await rm(at.path, { force: true }).catch(() => {});
      throw e;
    }
    await handle.close();
    return { ok: true, path: at.path, created: true, hash, bytes: bytes.length };
  }

  /** write and edit: `make(old)` gives the new text from { text, bom, eol }, null for a new file. */
  async function change({ path, expected_hash: expected, chat }, caller, make) {
    if (expected !== undefined && !HASH.test(expected)) throw bad("`expected_hash` is the `hash` from your last read, write or edit of this file.");
    const at = await folders.enter(path, { write: true });
    if (!at.exists) {
      if (expected !== undefined) throw new Refusal("NOT_FOUND", "This file isn't there any more. Nothing was written.");
      const bytes = encode(make(null));
      if (bytes.length > FILE_LIMITS.textBytes) throw new Refusal("TOO_BIG", `The new text is ${kb(bytes.length)}; ${kb(FILE_LIMITS.textBytes)} is the most.`);
      const heeded = heedClaims(at, chat, caller);
      return { ...(await create(path, at, bytes, caller)), ...(!heeded && { board: "not checked" }) };
    }
    const old = await readWhole(at.path, FILE_LIMITS.textBytes);
    if (expected === undefined) throw new Refusal("HASH_NEEDED", "This file is there already. Read it first, then give its `hash` as `expected_hash`. Nothing was written.");
    if (sha256(old.bytes) !== expected) throw changed();
    const file = decode(old.bytes);
    if (!file) throw notText();
    const next = encode(make(file), file);
    if (next.length > FILE_LIMITS.textBytes) throw new Refusal("TOO_BIG", `The new text is ${kb(next.length)}; ${kb(FILE_LIMITS.textBytes)} is the most.`);
    if (next.equals(old.bytes)) return { ok: true, path: at.path, hash: expected, unchanged: true };
    const heeded = heedClaims(at, chat, caller);
    await cleanBackups();
    return { ...(await replace(path, at, old, next, caller)), ...(!heeded && { board: "not checked" }) };
  }

  const ACTIONS = {
    list, read, search, fetch,
    write: (args, caller, dropped) => {
      const content = newText(args.content, "`content`");
      return alone(() => change(args, caller, () => content), dropped);
    },
    edit: (args, caller, dropped) => alone(() => change(args, caller, (old) => {
      if (!old) throw new Refusal("NOT_FOUND", "Nothing is at `path` on the PC. write makes a new file.");
      return applyEdits(old.text, args.edits, old.eol);
    }), dropped),
  };

  /** One tools/call, as an MCP result. Never throws. `dropped()`: nobody waits for it any more. */
  async function call(params, caller, dropped) {
    let pc;
    try { pc = settings.get().device || undefined; } catch {}
    const answer = (body, isError) => ({ content: [{ type: "text", text: JSON.stringify({ ...body, pc }) }], ...(isError && { isError }) });
    let counted = false;
    try {
      const args = params?.arguments ?? {};
      const known = params?.name === "board" ? board.call : params?.name === "files" && Object.hasOwn(ACTIONS, args.action) ? ACTIONS[args.action] : null;
      if (!known) throw new Refusal("ACTION_UNKNOWN", "This is not a known action.");
      if (running < FILE_LIMITS.atOnce) running++;
      else if (queue.length < FILE_LIMITS.waiting) await new Promise((resolve) => queue.push(resolve)); // it gets the place of one that ends
      else throw new Refusal("FILES_BUSY", "Too many file calls wait on this PC. Try again in a moment.");
      counted = true;
      if (closed) throw stopping();
      wanted(dropped);
      const { info, block, ...body } = await known(args, caller, dropped);
      if (!block) return answer(body);
      const said = answer(info);
      return { ...said, content: [...said.content, block] };
    } catch (e) {
      if (e instanceof Refusal) {
        const asked = params?.arguments?.path ?? params?.arguments?.project;
        if (folders.list().length > 0) try { write({ event: "refused", ...caller, code: e.code, path: typeof asked === "string" ? asked.slice(0, 300) : undefined }); } catch {} // it did nothing
        return answer({ error: e.message, code: e.code, ...e.more }, true);
      }
      const [code, message] = FAILED[e?.code] ?? ["FILES_FAILED", "The PC couldn't do this."];
      return answer({ error: `${message}${params?.arguments?.action === "write" || params?.arguments?.action === "edit" ? " The file is as it was." : ""}`, code }, true);
    } finally {
      if (counted) {
        const next = queue.shift();
        if (next) next();
        else running--;
      }
    }
  }

  function answerTo(method, params) {
    if (method === "initialize") {
      const asked = params?.protocolVersion;
      return { result: { protocolVersion: typeof asked === "string" ? asked : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "gaxia-files", version: "1" } } };
    }
    if (method === "ping") return { result: {} };
    if (method === "tools/list") return { result: { tools: FILE_TOOLS } };
    return { error: { code: -32601, message: "Method not found" } };
  }

  return {
    /** Take no more calls; resolves when the write under way is done, so that none is cut in half. */
    async close() {
      closed = true;
      await last;
    },

    /** One channel of the link, in the place of a child process (child.mjs startChild). */
    open({ session, identity, client, onMessage }) {
      let gone = false;
      const waiting = new Map(); // id -> { cancelled }, of the calls without an answer
      const say = (id, body) => { if (!gone) onMessage({ jsonrpc: "2.0", id, ...body }); };
      const caller = { session: (identity ?? session).slice(0, 80), client: typeof client === "string" ? client.slice(0, 80) : undefined };
      return {
        send({ id, method, params }) {
          if (method === "notifications/cancelled") { // a write under way goes on: read tells what became of it
            const known = waiting.get(params?.requestId);
            if (known) known.cancelled = true;
          }
          if (id === undefined || method === undefined) return;
          if (method === "tools/call") {
            const mine = { cancelled: false };
            waiting.set(id, mine);
            return void call(params, caller, () => gone || mine.cancelled).then((result) => {
              waiting.delete(id);
              say(id, { result });
            });
          }
          const body = answerTo(method, params);
          queueMicrotask(() => say(id, body));
        },
        async stop() { gone = true; },
      };
    },
  };
}
