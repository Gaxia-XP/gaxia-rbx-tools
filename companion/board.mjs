/**
 * companion/board.mjs
 * The agent board (hooks/agent-board.mjs) for cloud sessions: their entries go into the
 * same file that the PC's sessions read, so a PC session's hook stops its edit on a cloud
 * claim as on any other. Works for Git projects in the allowed folders (folders.mjs) only:
 * outside Git a board's name is made of its folder's path, and two paths can give one name.
 *
 * A cloud session's id ends with its connection, so a claim belongs to the name that the
 * chat gives (`chat`): whoever gives the same name owns it.
 */
import { randomBytes } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { activeClaims, append, boardFile, claimsOn, findGit, overlapping, readEntries } from "../server/lib/agent-board.mjs";
import { BOARD_LIMITS } from "../server/files-tool.mjs";
import { Refusal } from "./folders.mjs";

const HOUR_MS = 3_600_000;
const CHAT = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]{0,39}$/u;

const texts = (v) => Array.isArray(v) && v.every((p) => typeof p === "string");
const isEntry = (e) => typeof e.who === "string" && Number.isFinite(e.t)
  && (e.kind === "note" ? typeof e.text === "string" : e.kind === "claim" ? texts(e.patterns) && Number.isFinite(e.until) : e.kind === "release" && texts(e.ids));

/** One line of text, so that nothing in it can pass for another entry. */
function line(value, max, what) {
  const text = typeof value === "string" ? value.toWellFormed().replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim() : "";
  if (text === "" || text.length > max) throw new Refusal("BAD_ARGUMENT", `${what} is a text of 1 to ${max} characters.`);
  return text;
}

/** The owner of a chat's claims, as the board has it. */
function owner(chat) {
  const name = typeof chat === "string" ? chat.normalize("NFC").trim() : "";
  if (!CHAT.test(name)) throw new Refusal("BAD_ARGUMENT", "`chat` is a short name for this chat's work, such as \"mad-arrow units\" (letters, digits, space, . _ and -, 40 at most). Give the same one each time.");
  return { sid: `cloud-${name}`, who: `cloud:${name}` };
}

/** A pattern that other sessions can match quickly, in the project or a resource such as git:main. */
function pattern(value) {
  const text = line(value, BOARD_LIMITS.patternChars, "Each of `patterns`");
  const wild = text.match(/\*+|\?/g) ?? [];
  if (wild.length > BOARD_LIMITS.wild || wild.some((g) => g.length > 2)) throw new Refusal("BAD_ARGUMENT", `A pattern has at most ${BOARD_LIMITS.wild} of *, ** and ?.`);
  if (/^[\\/]|^[a-z]:[\\/]|(^|[\\/])\.\.([\\/]|$)/i.test(text)) throw new Refusal("BAD_ARGUMENT", "`patterns` are paths from the project's folder, such as src/server/**, not full paths.");
  return text;
}

/** `folders` is createFolders' gate, `log(entry)` writes one line of the files log or throws. */
export function createBoard({ folders, log, now = Date.now }) {
  const unreachable = () => new Refusal("NO_BOARD", "This folder is in no Git project that lies whole in the allowed folders, so there is no board for cloud sessions.");

  /** The board of the Git project that holds the folder `dir` (from the gate): { boardDir, top }. */
  function locate(dir, folder) {
    let git;
    try { git = findGit(dir, { highest: folder, may: folders.covers }); } catch { throw unreachable(); }
    if (!git) throw unreachable();
    let common;
    try { common = realpathSync.native(git.common); } catch { throw unreachable(); }
    const boardDir = join(common, "agent-board");
    if (!folders.covers(common)) throw unreachable();
    for (const path of [boardDir, boardFile(boardDir)]) {
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (stat && (stat.isSymbolicLink() || (stat.isFile() && stat.nlink > 1))) throw unreachable();
    }
    return { boardDir, top: git.top };
  }

  const entriesOf = (board) => readEntries(boardFile(board.boardDir), BOARD_LIMITS.boardBytes).entries.filter(isEntry);
  const cloud = (e) => String(e.sid).startsWith("cloud-");

  /** Refuse one more claim or note of a cloud session where there are too many. */
  function needRoom(board, entries, at) {
    const file = boardFile(board.boardDir);
    if ((lstatSync(file, { throwIfNoEntry: false })?.size ?? 0) > BOARD_LIMITS.boardBytes) throw new Refusal("BOARD_FULL", `This board's file is over ${BOARD_LIMITS.boardBytes / 1024 / 1024} MB, so cloud sessions add nothing to it. Tell the user: they can delete board.jsonl in the project's .git/agent-board.`);
    const today = entries.filter((e) => cloud(e) && at - e.t < 24 * HOUR_MS);
    if (today.length >= BOARD_LIMITS.cloudEntries || Buffer.byteLength(JSON.stringify(today)) > BOARD_LIMITS.cloudBytes) throw new Refusal("BOARD_FULL", "Cloud sessions wrote as much on this board today as they may. Tell the user instead.");
  }
  const shown = (c, sid) => ({ id: c.id, who: c.who, patterns: c.patterns, ...(c.why && { why: c.why }), until: new Date(c.until).toISOString(), ...(c.sid === sid && { yours: true }) });

  async function call(args, caller) {
    const { path: dir, folder, exists } = await folders.enter(args.project);
    if (!exists || !lstatSync(dir).isDirectory()) throw new Refusal("NOT_FOUND", "`project` is no folder on the PC.");
    const board = locate(dir, folder);
    const at = now();
    const mine = args.action === "read" && args.chat === undefined ? {} : owner(args.chat);
    const entries = entriesOf(board);
    const claims = activeClaims(entries, at);
    if (args.action === "claim" || args.action === "note") needRoom(board, entries, at);
    const put = (entry) => {
      const said = { t: at, ...entry, ...mine };
      log({ event: `board ${entry.kind}`, ...caller, path: board.top, who: mine.who, ...(entry.id && { id: entry.id }) });
      append({ boardDir: board.boardDir, file: boardFile(board.boardDir) }, said);
    };

    if (args.action === "read") {
      log({ event: "board read", ...caller, path: board.top });
      const recent = entries.filter((e) => e.kind === "note" && at - e.t < BOARD_LIMITS.noteHours * HOUR_MS).slice(-BOARD_LIMITS.notes);
      const newest = claims.slice(-BOARD_LIMITS.shown);
      return { project: board.top, claims: newest.map((c) => shown(c, mine.sid)), ...(claims.length > newest.length && { older_claims_not_shown: claims.length - newest.length }), notes: recent.map((e) => ({ at: new Date(e.t).toISOString(), who: e.who, text: e.text })) };
    }
    if (args.action === "claim") {
      if (!Array.isArray(args.patterns) || args.patterns.length === 0 || args.patterns.length > BOARD_LIMITS.patterns) throw new Refusal("BAD_ARGUMENT", `claim needs 1 to ${BOARD_LIMITS.patterns} \`patterns\`.`);
      const patterns = args.patterns.map(pattern);
      if (patterns.join("").length > BOARD_LIMITS.claimChars) throw new Refusal("BAD_ARGUMENT", `The \`patterns\` of a claim have ${BOARD_LIMITS.claimChars} characters together at most. Use a glob for a folder.`);
      if (claims.filter(cloud).length >= BOARD_LIMITS.cloudClaims) throw new Refusal("BOARD_FULL", `Cloud sessions have ${BOARD_LIMITS.cloudClaims} claims in force here already. Release one first.`);
      const hours = args.hours ?? BOARD_LIMITS.defaultHours;
      if (!(typeof hours === "number" && hours > 0 && hours <= BOARD_LIMITS.maxHours)) throw new Refusal("BAD_ARGUMENT", `\`hours\` is a number up to ${BOARD_LIMITS.maxHours}.`);
      const why = args.why === undefined ? undefined : line(args.why, BOARD_LIMITS.whyChars, "`why`");
      const claim = { kind: "claim", id: randomBytes(3).toString("hex"), patterns, why, until: at + hours * HOUR_MS };
      const others = overlapping(claims.filter((c) => c.sid !== mine.sid), patterns);
      put(claim);
      return {
        ok: true, claimed: claim.id, until: new Date(claim.until).toISOString(),
        ...(others.length > 0 && { overlaps: others.slice(-BOARD_LIMITS.shown).map((c) => shown(c)), note: "Another session claimed some of this before you. Your claim stands beside it: talk to the user before you go on." }),
      };
    }
    if (args.action === "release") {
      const own = claims.filter((c) => c.sid === mine.sid).map((c) => c.id);
      const ids = args.ids ?? own;
      if (!texts(ids) || ids.length > BOARD_LIMITS.ids) throw new Refusal("BAD_ARGUMENT", "`ids` are claim ids from claim or read.");
      const foreign = ids.filter((id) => !own.includes(id));
      if (foreign.length > 0) throw new Refusal("NOT_YOURS", `These are no claims of ${mine.who}, so nothing was released: ${foreign.map((id) => id.slice(0, 20)).join(", ")}.`);
      if (ids.length > 0) put({ kind: "release", ids });
      return { ok: true, released: ids };
    }
    if (args.action === "note") {
      put({ kind: "note", text: line(args.text, BOARD_LIMITS.noteChars, "`text`") });
      return { ok: true };
    }
    throw new Refusal("ACTION_UNKNOWN", "This is not a known action.");
  }

  /**
   * The claims of others on a file from the gate: [{ id, who, ... }], null when its project has no board to look at.
   */
  function claimedBy({ path, folder }, chat) {
    const sid = chat === undefined ? undefined : owner(chat).sid;
    let dir = dirname(path);
    while (dir !== folder && !lstatSync(dir, { throwIfNoEntry: false })) dir = dirname(dir); // of a new file
    let board;
    let entries;
    try {
      board = locate(dir, folder);
      entries = entriesOf(board);
    } catch (e) {
      if (e instanceof Refusal) return null;
      throw e;
    }
    return claimsOn(activeClaims(entries, now()).filter((c) => c.sid !== sid), relative(board.top, path)).slice(-BOARD_LIMITS.shown).map((c) => shown(c));
  }

  return { call, claimedBy };
}
