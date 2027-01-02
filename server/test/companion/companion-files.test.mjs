// The `files` and `board` tools of cloud sessions (companion/files.mjs, board.mjs) on real
// files, and the switch in install.mjs that opens a folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFiles, nameFits } from "../../../companion/files.mjs";
import { createFolders } from "../../../companion/folders.mjs";
import { allowFolder, folderArgs, removeFolder } from "../../../companion/install.mjs";
import { openSettings } from "../../../companion/settings.mjs";
import { shellLog } from "../../../companion/shell.mjs";
import { BOARD_LIMITS, FILE_LIMITS, FILE_TOOLS } from "../../files-tool.mjs";
import { findGit, globMatch } from "../../lib/agent-board.mjs";
import { encodePng } from "../../lib/studio/png.mjs";

const HOOK = fileURLToPath(new URL("../../../hooks/agent-board.mjs", import.meta.url));
const WIN = process.platform === "win32";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function setup(t, options = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "companion-files-")));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const games = join(dir, "games");
  const game = join(games, "one");
  mkdirSync(join(game, "src"), { recursive: true });
  mkdirSync(join(games, "private"));
  mkdirSync(join(dir, "outside"));
  const settings = openSettings(join(dir, "companion.json"));
  settings.set({ token: "device-token", device: "Home PC" });
  const folders = createFolders({ settings, guarded: [] });
  folders.allow(games, ["private"]);
  const logFile = join(dir, "data", "files.log");
  const backups = join(dir, "data", "file-backups");
  const files = createFiles({ folders, settings, log: shellLog(logFile), backups, ...options });
  const open = (session = "session-one") => {
    const waiting = new Map();
    let ids = 0;
    const channel = files.open({ session, client: "Claude", onMessage: (m) => waiting.get(m.id)(m) });
    const raw = (name, args) => new Promise((resolve) => {
      waiting.set(++ids, ({ result }) => resolve(result));
      channel.send({ jsonrpc: "2.0", id: ids, method: "tools/call", params: { name, arguments: args } });
    });
    const call = (name) => async (action, args) => {
      const result = await raw(name, { action, ...args });
      return { ...(result.isError && { isError: true }), ...JSON.parse(result.content[0].text), ...(result.content[1] && { block: result.content[1] }) };
    };
    return { raw, files: call("files"), board: call("board") };
  };
  const put = (path, content) => { writeFileSync(join(games, path), content); return join(games, path); };
  const logged = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  return { dir, games, game, folders, settings, backups, logged, logFile, open, put, close: files.close, channel: (onMessage) => files.open({ session: "session-x", client: "Claude", onMessage }), ...open() };
}

// ── reading ──

test("list, read and search stay in the folder and log what they touch", async (t) => {
  const { files, put, games, game, dir, logged } = setup(t);
  const main = put("one/src/Main.luau", "print('สวัสดี')\r\nlocal a = 1\r\n");
  put("one/.env", "KEY=needle");
  put("private/x.txt", "needle");
  put("one/src/Shop.server.luau", "-- NEEDLE here\nreturn 1");
  put("one/pic.bin", Buffer.from([0, 1, 2, 255]));
  mkdirSync(join(game, "node_modules"));
  put("one/node_modules/a.js", "needle");
  writeFileSync(join(dir, "outside", "x.txt"), "needle");
  symlinkSync(join(dir, "outside"), join(game, "out"), WIN ? "junction" : "dir");

  assert.deepEqual(await files("list"), { folders: [{ path: games, left_out: [join(games, "private")] }], pc: "Home PC" });
  const root = await files("list", { path: games });
  assert.deepEqual(root.entries.map(({ name, off_limits: off }) => [name, off]), [["one", undefined], ["private", true]]);
  const one = Object.fromEntries((await files("list", { path: game })).entries.map((e) => [e.name, e]));
  assert.deepEqual([one[".env"].off_limits, one[".env"].bytes, one.out.type, one["pic.bin"].bytes], [true, undefined, "link", 4]);

  const read = await files("read", { path: main });
  assert.deepEqual([read.text, read.lines, read.line_ends, read.hash, read.next_line], ["print('สวัสดี')\nlocal a = 1\n", 3, "crlf", sha256(readFileSync(main)), undefined]);
  assert.deepEqual((({ text, next_line: next }) => [text, next])(await files("read", { path: main, from_line: 2, lines: 1 })), ["local a = 1", 3]);
  assert.equal((await files("read", { path: join(game, "pic.bin") })).code, "NOT_TEXT");
  assert.equal((await files("read", { path: join(game, ".env") })).code, "SECRET_NAME");
  assert.equal((await files("read", { path: join(game, "out", "x.txt") })).code, "OUTSIDE");
  assert.equal((await files("read", { path: game })).code, "NOT_A_FILE");
  assert.equal((await files("list", { path: main })).code, "NOT_A_FOLDER");
  assert.equal((await files("read", { path: join(game, "nope.txt") })).code, "NOT_FOUND");

  const found = await files("search", { path: games, text: "needle" });
  assert.deepEqual(found.found, [{ path: join(game, "src", "Shop.server.luau"), line: 1, text: "-- NEEDLE here" }]);
  assert.deepEqual(found.skipped, { off_limits: 2, not_text_or_too_big: 1, unreadable: 0 });
  assert.deepEqual((await files("search", { path: games, name: "*.LUAU" })).found.map((f) => f.path).sort(), [main, join(game, "src", "Shop.server.luau")]);
  assert.equal((await files("search", { path: games })).code, "BAD_ARGUMENT");

  assert.deepEqual([...new Set(logged().map((l) => l.event))], ["list", "read", "refused", "search"]);
  assert.ok(logged().some((l) => l.event === "refused" && l.code === "OUTSIDE" && l.path === join(game, "out", "x.txt")));
  assert.ok(logged().every((l) => l.session === "session-one" && l.path.startsWith(games) && !JSON.stringify(l).includes("สวัสดี")));
});

test("a long file is read in answers of a set size, a long line is cut", async (t) => {
  const { files, put } = setup(t);
  const lines = Array.from({ length: 3_000 }, (_, i) => `line ${i + 1} ${"x".repeat(20)}`);
  const path = put("one/long.txt", lines.join("\n"));
  const got = [];
  for (let from = 1; from;) {
    const part = await files("read", { path, from_line: from });
    assert.ok(part.text.length <= FILE_LIMITS.answerChars);
    got.push(part.text);
    from = part.next_line;
  }
  assert.equal(got.join("\n"), lines.join("\n"));
  const cut = await files("read", { path: put("one/one-line.txt", "y".repeat(FILE_LIMITS.answerChars * 2)) });
  assert.match(cut.cut, /^Line 1 is longer/);
  assert.equal((await files("read", { path: put("one/big.txt", "z".repeat(FILE_LIMITS.textBytes + 1)) })).code, "TOO_BIG");
});

test("a file with a second name on the disk is off limits", async (t) => {
  const { files, dir, game } = setup(t);
  writeFileSync(join(dir, "outside", "x.txt"), "elsewhere");
  linkSync(join(dir, "outside", "x.txt"), join(game, "x.txt"));
  for (const action of ["read", "fetch"]) assert.equal((await files(action, { path: join(game, "x.txt") })).code, "OFF_LIMITS");
  assert.equal((await files("write", { path: join(game, "x.txt"), content: "a", expected_hash: sha256("elsewhere") })).code, "OFF_LIMITS");
  assert.equal(readFileSync(join(dir, "outside", "x.txt"), "utf8"), "elsewhere");
});

test("fetch gives a picture to look at, and any file byte for byte in parts", async (t) => {
  const { files, put } = setup(t);
  const png = encodePng(2, 2, Buffer.alloc(16, 200));
  const picture = await files("fetch", { path: put("one/a.png", png) });
  assert.deepEqual([picture.block.type, picture.block.mimeType, picture.sha256, picture.parts], ["image", "image/png", sha256(png), 1]);
  assert.ok(Buffer.from(picture.block.data, "base64").equals(png));
  assert.equal((await files("fetch", { path: join(put("one/a.png", png)), as_file: true })).block.type, "resource");

  for (const size of [0, 1, FILE_LIMITS.partBytes, FILE_LIMITS.partBytes * 2 + 12_345]) {
    const bytes = randomBytes(size);
    const path = put("one/place.rbxl", bytes);
    const parts = [];
    for (let part = 1, all = 1; part <= all; part++) {
      const answer = await files("fetch", { path, part });
      all = answer.parts;
      assert.equal(answer.sha256, sha256(bytes));
      assert.equal(answer.block.resource.mimeType, "application/octet-stream");
      parts.push(Buffer.from(answer.block.resource.blob, "base64"));
      if (all > 1) assert.equal(answer.part_sha256, sha256(parts.at(-1)));
    }
    assert.ok(Buffer.concat(parts).equals(bytes), `${size} bytes`);
    assert.equal((await files("fetch", { path, part: parts.length + 1 })).code, "BAD_ARGUMENT");
  }
});

test("a full answer fits in one message of the link", () => {
  assert.ok(Math.ceil(FILE_LIMITS.partBytes / 3) * 4 < 5 * 1024 * 1024);
});

// ── changing ──

test("write makes a new file, and replaces one only with the hash of what is there", async (t) => {
  const { files, put, game, backups, logged } = setup(t);
  const path = join(game, "src", "new", "Hello.luau");
  const made = await files("write", { path, content: "return 'ไทย'\n" });
  assert.deepEqual([made.created, made.hash, readFileSync(path, "utf8")], [true, sha256("return 'ไทย'\n"), "return 'ไทย'\n"]);
  assert.equal((await files("write", { path, content: "x" })).code, "HASH_NEEDED");
  assert.equal((await files("write", { path, content: "x", expected_hash: sha256("other") })).code, "CHANGED");
  assert.equal((await files("write", { path, content: "x", expected_hash: "abc" })).code, "BAD_ARGUMENT");
  assert.equal((await files("write", { path: join(game, "gone.txt"), content: "x", expected_hash: sha256("x") })).code, "NOT_FOUND");
  assert.equal(readFileSync(path, "utf8"), "return 'ไทย'\n");
  assert.ok(!existsSync(backups));

  const again = await files("write", { path, content: "return 2", expected_hash: made.hash });
  assert.deepEqual([readFileSync(path, "utf8"), readFileSync(again.backup, "utf8"), again.hash], ["return 2", "return 'ไทย'\n", sha256("return 2")]);
  assert.equal((await files("write", { path, content: "return 2", expected_hash: again.hash })).unchanged, true);
  assert.deepEqual(readdirSync(join(game, "src", "new")), ["Hello.luau"], "nothing is left beside it");
  const line = logged().at(-1);
  assert.deepEqual([line.event, line.path, line.old_hash, line.hash, line.backup], ["write", path, made.hash, again.hash, again.backup]);

  // The mark and line ends of the old file stay.
  const crlf = put("one/crlf.txt", "\uFEFFa\r\nb\r\n");
  await files("write", { path: crlf, content: "a\nc\n", expected_hash: sha256(readFileSync(crlf)) });
  assert.equal(readFileSync(crlf, "utf8"), "\uFEFFa\r\nc\r\n");
  const binary = put("one/a.bin", Buffer.from([0xff, 0, 1]));
  assert.equal((await files("write", { path: binary, content: "x", expected_hash: sha256(readFileSync(binary)) })).code, "NOT_TEXT");
  for (const content of [undefined, 7, "a\0b", "\ud800"]) assert.equal((await files("write", { path: join(game, "bad.txt"), content })).code, "BAD_ARGUMENT");
  assert.equal((await files("write", { path: join(game, "bad.txt"), content: "ก".repeat(FILE_LIMITS.textBytes / 2) })).code, "TOO_BIG");
  assert.ok(!existsSync(join(game, "bad.txt")));
});

test("edit changes what it finds once, and nothing when one part doesn't fit", async (t) => {
  const { files, put } = setup(t);
  const path = put("one/src/A.luau", "local a = 1\r\nlocal b = 1\r\nprint('เก่า')\r\n");
  const hash = sha256(readFileSync(path));
  const edit = (edits, expected = hash) => files("edit", { path, edits, expected_hash: expected });
  assert.equal((await edit([{ find: "= 1", replace: "= 2" }])).code, "NO_MATCH");
  assert.equal((await edit([{ find: "local a = 1", replace: "x" }, { find: "nope", replace: "" }])).code, "NO_MATCH");
  assert.equal((await edit([{ find: "", replace: "x" }])).code, "BAD_ARGUMENT");
  assert.equal((await edit([])).code, "BAD_ARGUMENT");
  assert.equal((await files("edit", { path, edits: [{ find: "a", replace: "b" }] })).code, "HASH_NEEDED");
  assert.equal(sha256(readFileSync(path)), hash);
  const done = await edit([{ find: "a = 1\nlocal b", replace: "a = 1\nlocal c" }, { find: "= 1", replace: "= $& $1", all: true }, { find: "เก่า", replace: "ใหม่" }]);
  assert.equal(readFileSync(path, "utf8"), "local a = $& $1\r\nlocal c = $& $1\r\nprint('ใหม่')\r\n");
  assert.equal((await edit([{ find: "local", replace: "x", all: true }])).code, "CHANGED", "the first hash no longer holds");
  assert.equal(done.hash, sha256(readFileSync(path)));
  const mixed = put("one/mixed.txt", "a\r\nb\nc");
  await files("edit", { path: mixed, edits: [{ find: "b", replace: "B" }], expected_hash: sha256("a\r\nb\nc") });
  assert.equal(readFileSync(mixed, "utf8"), "a\r\nB\nc");
});

test("a change by someone else while a write is under way is kept", async (t) => {
  let meanwhile = () => {};
  const { files, put, game, dir } = setup(t, { beforeSwap: async () => meanwhile() });
  const path = put("one/a.txt", "old");
  meanwhile = () => writeFileSync(path, "theirs");
  assert.equal((await files("write", { path, content: "mine", expected_hash: sha256("old") })).code, "CHANGED");
  assert.equal(readFileSync(path, "utf8"), "theirs");

  meanwhile = () => rmSync(path);
  assert.equal((await files("write", { path, content: "mine", expected_hash: sha256("theirs") })).code, "CHANGED");
  assert.ok(!existsSync(path));

  // Its folder becomes a link to elsewhere.
  mkdirSync(join(game, "deep"));
  put("one/deep/b.txt", "old");
  writeFileSync(join(dir, "outside", "b.txt"), "old");
  meanwhile = () => {
    rmSync(join(game, "deep"), { recursive: true });
    symlinkSync(join(dir, "outside"), join(game, "deep"), WIN ? "junction" : "dir");
  };
  assert.equal((await files("write", { path: join(game, "deep", "b.txt"), content: "mine", expected_hash: sha256("old") })).code, "OUTSIDE");
  assert.equal(readFileSync(join(dir, "outside", "b.txt"), "utf8"), "old");
  assert.ok(!readdirSync(game).some((name) => name.endsWith(".gaxia-tmp")));
});

test("a file that another program holds is looked at again before each try", async (t) => {
  let tries = 0;
  const path = []; // its place, known only later
  const { files, put } = setup(t, {
    swap: async (from, to) => {
      if (++tries === 1) {
        writeFileSync(path[0], "saved by the person"); // the program that held the file was saving
        throw Object.assign(new Error("held"), { code: "EBUSY" });
      }
      renameSync(from, to);
    },
  });
  path.push(put("one/a.txt", "old"));
  assert.equal((await files("write", { path: path[0], content: "mine", expected_hash: sha256("old") })).code, "CHANGED");
  assert.equal(readFileSync(path[0], "utf8"), "saved by the person");
});

test("edits that would grow a text without end are refused before the text is made", async (t) => {
  const { files, put } = setup(t);
  const path = put("one/a.txt", "a");
  const grow = { find: "a", replace: "a".repeat(10), all: true };
  assert.equal((await files("edit", { path, expected_hash: sha256("a"), edits: Array(12).fill(grow) })).code, "TOO_BIG");
  assert.equal(readFileSync(path, "utf8"), "a");
});

test("a long text to find is found or missed at once", async (t) => {
  const { files, put } = setup(t);
  const text = "a".repeat(400_000);
  const path = put("one/a.txt", text);
  const at = Date.now();
  const find = `${"a".repeat(2_000)}b${"a".repeat(150_000)}`;
  assert.equal((await files("edit", { path, expected_hash: sha256(text), edits: [{ find, replace: "x" }] })).code, "NO_MATCH");
  assert.ok(Date.now() - at < 2_000, "indexOf takes many seconds here");
  const small = put("one/b.txt", "aabaabaaab aaaa");
  await files("edit", { path: small, expected_hash: sha256("aabaabaaab aaaa"), edits: [{ find: "aab", replace: "-", all: true }, { find: "aa", replace: "+", all: true }] });
  assert.equal(readFileSync(small, "utf8"), "aabaabaaab aaaa".split("aab").join("-").split("aa").join("+"));
});

test("a write that nobody waits for any more doesn't begin", async (t) => {
  let go;
  const { put, files, channel } = setup(t, { beforeSwap: () => new Promise((resolve) => { go = resolve; }) });
  const names = ["a", "b", "c"].map((n) => put(`one/${n}.txt`, "old"));
  const first = files("write", { path: names[0], content: "new", expected_hash: sha256("old") });
  const write = (id, path) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "files", arguments: { action: "write", path, content: "new", expected_hash: sha256("old") } } });
  const said = [];
  const other = channel((m) => said.push(m));
  other.send(write(7, names[1]));
  other.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7 } });
  const ended = channel((m) => said.push(m));
  ended.send(write(8, names[2]));
  await ended.stop();
  while (!go) await new Promise((resolve) => setTimeout(resolve, 5));
  go();
  assert.equal((await first).ok, true);
  while (said.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  await files("read", { path: names[0] });
  assert.deepEqual(names.map((n) => readFileSync(n, "utf8")), ["new", "old", "old"]);
  assert.deepEqual(said.map((m) => m.id), [7]);
});

test("odd line ends, long names and access closed during a search", async (t) => {
  const { files, put, folders, game } = setup(t);
  const path = put("one/odd.txt", "one\r\r\ntwo\r\n");
  await files("edit", { path, expected_hash: sha256("one\r\r\ntwo\r\n"), edits: [{ find: "two", replace: "2" }] });
  assert.equal(readFileSync(path, "utf8"), "one\r\r\n2\r\n");
  const long = put(`one/${"n".repeat(240)}.txt`, "old");
  assert.equal((await files("write", { path: long, content: "x", expected_hash: sha256("old") })).ok, true);
  for (let i = 0; i < 600; i++) put(`one/src/f${i}.txt`, "x");
  const searching = files("search", { path: game, text: "nowhere" });
  folders.off();
  assert.equal((await searching).code, "NO_FOLDER");
});

test("calls wait for a place, and a stop waits for the write under way", async (t) => {
  let go;
  const { files, put, close } = setup(t, { beforeSwap: () => new Promise((resolve) => { go = resolve; }) });
  const path = put("one/a.txt", "old");
  const writing = files("write", { path, content: "new", expected_hash: sha256("old") });
  const next = files("write", { path, content: "later", expected_hash: sha256("old") });
  while (!go) await new Promise((resolve) => setTimeout(resolve, 5));
  let stopped = false;
  const stop = close().then(() => { stopped = true; });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(stopped, false);
  go();
  await stop;
  assert.deepEqual([(await writing).ok, (await next).code, readFileSync(path, "utf8"), (await files("read", { path })).code], [true, "FILES_CLOSED", "new", "FILES_CLOSED"]);

  const many = setup(t);
  const file = many.put("one/a.txt", "x");
  const answers = await Promise.all(Array.from({ length: FILE_LIMITS.atOnce + FILE_LIMITS.waiting + 1 }, () => many.files("read", { path: file })));
  assert.deepEqual([answers.filter((a) => a.text === "x").length, answers.at(-1).code], [FILE_LIMITS.atOnce + FILE_LIMITS.waiting, "FILES_BUSY"]);
});

test("of two writes at once on one text, one is refused", async (t) => {
  const { files, put, open } = setup(t);
  const path = put("one/a.txt", "old");
  const other = open("session-two");
  const answers = await Promise.all([files("write", { path, content: "1", expected_hash: sha256("old") }), other.files("write", { path, content: "2", expected_hash: sha256("old") })]);
  assert.deepEqual(answers.map((a) => a.code ?? "ok"), ["ok", "CHANGED"]);
  assert.equal(readFileSync(path, "utf8"), "1");
});

test("without a log line or a copy of the old text nothing is touched", async (t) => {
  const { files, put, dir } = setup(t, { log: () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); } });
  const path = put("one/a.txt", "old");
  for (const [action, args] of [["read"], ["fetch"], ["list"], ["search", { text: "o" }], ["write", { content: "x", expected_hash: sha256("old") }]]) {
    const at = ["list", "search"].includes(action) ? join(dir, "games") : path;
    assert.equal((await files(action, { path: at, ...args })).code, "LOG_FAILED", action);
  }
  const second = setup(t, { backups: join(path, "not-a-folder") });
  const kept = second.put("one/a.txt", "old");
  assert.equal((await second.files("write", { path: kept, content: "x", expected_hash: sha256("old") })).code, "BACKUP_FAILED");
  assert.deepEqual([readFileSync(path, "utf8"), readFileSync(kept, "utf8")], ["old", "old"]);
});

test("backups older than 30 days go, nothing else in their folder does", async (t) => {
  const { files, put, backups } = setup(t);
  for (const name of ["2020-01-01", "not-a-day"]) mkdirSync(join(backups, name), { recursive: true });
  const path = put("one/a.txt", "old");
  await files("write", { path, content: "x", expected_hash: sha256("old") });
  assert.deepEqual(readdirSync(backups).filter((n) => /^20\d\d-/.test(n)).length, 1);
  assert.ok(existsSync(join(backups, "not-a-day")) && !existsSync(join(backups, "2020-01-01")));
});

test("unknown tools and actions are refused, and only what the tool list names works", async (t) => {
  const { raw } = setup(t);
  for (const [name, action] of [["files", "delete"], ["files", "constructor"], ["files", undefined], ["shell", "run"], ["__proto__", "read"]]) {
    assert.equal(JSON.parse((await raw(name, { action })).content[0].text).code, "ACTION_UNKNOWN", `${name} ${action}`);
  }
  assert.ok(!FILE_TOOLS[0].inputSchema.properties.action.enum.some((a) => /delete|move|run/.test(a)));
});

test("a name with * fits any letters, without one a part is enough", () => {
  for (const [wanted, name] of [["*.luau", "a.luau"], ["shop", "MyShop.lua"], ["a*b*c", "aXbXc"], ["*", "x"], ["init.*", "init.server.luau"]]) assert.ok(nameFits(wanted, name), `${wanted} ${name}`);
  for (const [wanted, name] of [["*.lua", "a.luau"], ["a*b*c", "acb"], ["ab*ba", "aba"], ["(a+)+$", "aaaa"]]) assert.ok(!nameFits(wanted, name), `${wanted} ${name}`);
});

// ── the board ──

const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: "pipe" });
function repo(game) {
  git(game, "init", "-q", "-b", "main");
  git(game, "commit", "-q", "--allow-empty", "-m", "init");
}
/** The hook or command line as a session on the PC runs it. */
function onPc(dir, sid, cwd, args, input) {
  const env = { ...process.env, HOME: join(dir, "home"), USERPROFILE: join(dir, "home"), CLAUDE_CODE_SESSION_ID: sid };
  const { status, stdout, stderr } = spawnSync(process.execPath, [HOOK, ...args], { cwd, env, encoding: "utf8", input: input ? JSON.stringify(input) : "" });
  return { status, stdout, stderr };
}
const edits = (dir, sid, cwd, file) => onPc(dir, sid, cwd, ["hook", "pretool"], { session_id: sid, cwd, tool_name: "Edit", tool_input: { file_path: file } }).status;

test("findGit and git agree on the board's folder and branch", (t) => {
  const { game, games } = setup(t);
  repo(game);
  const tree = join(games, "tree");
  git(game, "worktree", "add", "-q", "-b", "feat/x", tree);
  mkdirSync(join(tree, "a", "b"), { recursive: true });
  for (const dir of [game, join(game, "src"), tree, join(tree, "a", "b")]) {
    const [common, top, branch] = git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel", "--abbrev-ref", "HEAD").trim().split(/\r?\n/);
    const found = findGit(dir);
    assert.deepEqual([realpathSync.native(found.common), found.top, found.branch], [realpathSync.native(common), realpathSync.native(top), branch], dir);
  }
  assert.equal(findGit(join(game, "src"), { highest: join(game, "src") }), null);
  assert.throws(() => findGit(tree, { may: () => false }));
});

test("a cloud claim stops a session on the PC once, and is released by the same name only", async (t) => {
  const { board, dir, games, game, open, logged } = setup(t);
  repo(game);
  const tree = join(games, "tree");
  git(game, "worktree", "add", "-q", "-b", "feat", tree);
  const claim = await board("claim", { project: tree, chat: "mad-arrow units", patterns: ["src/**", "git:main"], why: "new\nunits" });
  assert.match(claim.claimed, /^[0-9a-f]{6}$/);
  const file = join(game, "src", "Main.luau");
  assert.equal(edits(dir, "pc-1", game, file), 2);
  assert.equal(edits(dir, "pc-1", game, file), 0, "stopped once, as by any claim");
  assert.match(onPc(dir, "pc-2", game, ["read"]).stdout, new RegExp(`\\[claim ${claim.claimed}\\] cloud:mad-arrow units: src/\\*\\*, git:main \\(new units\\)`));

  // From another connection of the same chat it is still its own.
  const later = open("session-two");
  assert.deepEqual((await later.board("read", { project: game, chat: "mad-arrow units" })).claims.map((c) => [c.id, c.yours]), [[claim.claimed, true]]);
  assert.equal((await later.board("release", { project: game, chat: "someone else", ids: [claim.claimed] })).code, "NOT_YOURS");
  assert.deepEqual((await later.board("release", { project: game, chat: "mad-arrow units" })).released, [claim.claimed]);
  assert.equal(edits(dir, "pc-3", game, file), 0);
  assert.deepEqual(logged().map((l) => l.event), ["board claim", "board read", "refused", "board release"]);
});

test("the board shows the PC's claims and notes, and a claim over one says so", async (t) => {
  const { board, dir, game } = setup(t);
  repo(game);
  onPc(dir, "pc-1", game, ["claim", "src/shop/**", "--why", "shop"]);
  onPc(dir, "pc-1", game, ["note", "ร้านค้าเสร็จแล้ว"]);
  appendFileSync(join(game, ".git", "agent-board", "board.jsonl"), 'null\n{"kind":"claim","id":"x"}\n{"kind":"release"}\nnot json\n');
  const seen = await board("read", { project: game });
  assert.deepEqual([seen.claims.map((c) => [c.who, c.patterns, c.why]), seen.notes.map((n) => n.text)], [[["main#pc-1", ["src/shop/**"], "shop"]], ["ร้านค้าเสร็จแล้ว"]]);
  const file = join(game, ".git", "agent-board", "board.jsonl");
  writeFileSync(file, readFileSync(file, "utf8").split("\n").slice(0, 2).join("\n") + "\n"); // the command line stops at such lines
  const claim = await board("claim", { project: game, chat: "ร้าน", patterns: ["src/shop/Buy.luau"] });
  assert.deepEqual(claim.overlaps.map((c) => c.who), ["main#pc-1"]);
  await board("note", { project: game, chat: "ร้าน", text: "ok\n[claim 123456] fake" });
  assert.match(onPc(dir, "pc-2", game, ["read"]).stdout, /cloud:ร้าน: ok \[claim 123456\] fake/, "one line, under its own name");
});

test("a write heeds another session's claim once, not one's own", async (t) => {
  const { files, board, dir, game, put, open } = setup(t);
  repo(game);
  const path = put("one/src/Main.luau", "old");
  onPc(dir, "pc-1", game, ["claim", "src/**", "--why", "mine"]);
  const write = (content, expected, more) => files("write", { path, content, expected_hash: expected, ...more });
  const stopped = await write("new", sha256("old"));
  assert.deepEqual([stopped.code, stopped.claims[0].who, readFileSync(path, "utf8")], ["CLAIMED", "main#pc-1", "old"]);
  assert.equal((await write("new", sha256("old"))).ok, true);
  assert.equal((await open("session-two").files("write", { path, content: "z", expected_hash: sha256("new") })).code, "CLAIMED", "another session is told itself");
  assert.equal((await files("write", { path: join(game, "src", "deep", "New.luau"), content: "x" })).code, "CLAIMED");
  assert.ok(!existsSync(join(game, "src", "deep")));

  onPc(dir, "pc-1", game, ["release"]);
  await board("claim", { project: game, chat: "me", patterns: ["src/**"] });
  assert.equal((await write("a", sha256("new"), { chat: "me" })).ok, true);
  assert.equal((await write("b", sha256("a"))).code, "CLAIMED");
});

test("only a Git project that lies whole in the allowed folders has a board", async (t) => {
  const { board, files, dir, game, games, folders } = setup(t);
  const claim = (project) => board("claim", { project, chat: "me", patterns: ["src/**"] });
  assert.equal((await claim(game)).code, "NO_BOARD", "outside Git");
  assert.ok(!existsSync(join(dir, "home")));
  assert.equal((await files("write", { path: join(game, "a.luau"), content: "x" })).board, "not checked");
  // The repository starts above the allowed folder: its board isn't there, and that is said.
  repo(games);
  folders.remove(games);
  folders.allow(game);
  onPc(dir, "pc-1", games, ["claim", "one/**"]);
  assert.equal((await claim(game)).code, "NO_BOARD");
  assert.equal((await files("write", { path: join(game, "b.luau"), content: "x" })).board, "not checked");
});

test("a new repository without a commit has one board for all", async (t) => {
  const { board, dir, game } = setup(t);
  git(game, "init", "-q", "-b", "main");
  await board("claim", { project: game, chat: "me", patterns: ["src/**"] });
  assert.equal(edits(dir, "pc-1", game, join(game, "src", "a.luau")), 2);
});

test("cloud sessions can't fill a board, and the PC can release their claims", async (t) => {
  const { board, files, dir, game } = setup(t);
  repo(game);
  const claim = (i) => board("claim", { project: game, chat: `chat ${i}`, patterns: [`src/${i}`] });
  for (let i = 0; i < BOARD_LIMITS.cloudClaims; i++) assert.equal((await claim(i)).ok, true);
  assert.equal((await claim("more")).code, "BOARD_FULL");
  onPc(dir, "pc-1", game, ["claim", "mine/**"]);
  assert.match(onPc(dir, "pc-2", game, ["release", "--cloud"]).stdout, /^released ([0-9a-f]{6}(, )?){20}$/m);
  assert.deepEqual((await board("read", { project: game })).claims.map((c) => c.who), ["main#pc-1"]);
  for (let i = BOARD_LIMITS.cloudClaims; i < BOARD_LIMITS.cloudEntries; i++) await board("note", { project: game, chat: "me", text: "x" });
  for (const [action, args] of [["note", { text: "x" }], ["claim", { patterns: ["a"] }]]) assert.equal((await board(action, { project: game, chat: "other", ...args })).code, "BOARD_FULL");
  const file = join(game, ".git", "agent-board", "board.jsonl");
  // A file that grew too large takes nothing more from the cloud, but the claims at its end still count.
  writeFileSync(file, `${JSON.stringify({ t: Date.now(), kind: "note", sid: "pc-1", who: "a", text: "x".repeat(BOARD_LIMITS.boardBytes) })}\n`);
  onPc(dir, "pc-1", game, ["claim", "src/**"]);
  assert.equal((await board("note", { project: game, chat: "me", text: "x" })).code, "BOARD_FULL");
  assert.deepEqual((await board("read", { project: game })).claims.map((c) => c.patterns), [["src/**"]]);
  assert.equal((await files("write", { path: join(game, "src", "a.luau"), content: "x" })).code, "CLAIMED");
  assert.equal((await board("release", { project: game, chat: "me" })).ok, true);
});

test("long patterns fill a board by size too", async (t) => {
  const { board, game } = setup(t);
  repo(game);
  const text = "ก".repeat(BOARD_LIMITS.noteChars);
  let last;
  let notes = 0;
  while ((last = await board("note", { project: game, chat: "me", text })).ok) notes++;
  assert.equal(last.code, "BOARD_FULL");
  assert.ok(notes < BOARD_LIMITS.cloudEntries / 2, String(notes));
});

test("patterns match as they did, and none takes long", () => {
  const old = (p, r) => new RegExp(`^${p.replace(/[.+^${}()|[\]]/g, "\\$&").replace(/\*\*\/?/g, "\0").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\0/g, ".*")}$`).test(r);
  const pick = (from, n) => Array.from({ length: n }, () => from[Math.floor(Math.random() * from.length)]).join("");
  let hits = 0;
  for (let i = 0; i < 20_000; i++) {
    const pattern = `${pick(["a", "b", "/", "*", "**", "**/", "?", "."], 1 + (i % 6))}*`;
    const rel = pick(["a", "b", "/", "."], i % 7);
    if (rel.endsWith("/") || pattern.startsWith("./") || rel.startsWith("./")) continue; // both are cut before
    const expected = old(pattern, rel);
    hits += expected;
    assert.equal(globMatch(pattern, rel), expected, `${pattern} on ${rel}`);
  }
  assert.ok(hits > 500);
  const at = Date.now();
  for (let i = 0; i < 100; i++) assert.equal(globMatch("**a**a**a**a**a**b", "a".repeat(600)), false);
  assert.ok(Date.now() - at < 2_000);
});

test("the board of a project whose Git folder is elsewhere is out of reach, and nothing there is opened", async (t) => {
  const { board, files, dir, game } = setup(t);
  mkdirSync(join(dir, "outside", "agent-board"));
  writeFileSync(join(dir, "outside", "HEAD"), "ref: refs/heads/main\n");
  for (const to of [join(dir, "outside"), "../../outside", "//server/share", "\\\\server\\share"]) {
    if (to.startsWith("\\") && !WIN) continue; // a plain name there
    writeFileSync(join(game, ".git"), `gitdir: ${to}\n`);
    assert.equal((await board("claim", { project: game, chat: "me", patterns: ["a"] })).code, "NO_BOARD", to);
  }
  assert.equal((await files("write", { path: join(game, "a.txt"), content: "x" })).board, "not checked");
  rmSync(join(game, ".git"));
  repo(game);
  symlinkSync(join(dir, "outside", "agent-board"), join(game, ".git", "agent-board"), WIN ? "junction" : "dir");
  assert.equal((await board("note", { project: game, chat: "me", text: "x" })).code, "NO_BOARD");
  assert.deepEqual(readdirSync(join(dir, "outside", "agent-board")), []);
  assert.equal((await board("read", { project: join(dir, "outside") })).code, "OUTSIDE");
  assert.equal((await board("read", { project: join(game, "nope") })).code, "NOT_FOUND");
});

test("what goes on the board is short, on one line, and quick to match", async (t) => {
  const { board, game } = setup(t);
  repo(game);
  const code = async (action, args) => (await board(action, { project: game, chat: "me", ...args })).code;
  for (const patterns of [undefined, [], "src/**", [7], [""], ["/etc/**"], ["C:\\x"], ["../x"], ["a/../../b"], ["***"], ["*a*a*a*a*b"], ["?????"], Array(6).fill("x".repeat(BOARD_LIMITS.patternChars)), ["x".repeat(BOARD_LIMITS.patternChars + 1)], Array(21).fill("a")]) assert.equal(await code("claim", { patterns }), "BAD_ARGUMENT", JSON.stringify(patterns));
  for (const hours of [0, -1, 25, "2", NaN]) assert.equal(await code("claim", { patterns: ["a"], hours }), "BAD_ARGUMENT", String(hours));
  for (const chat of [undefined, "", "a\nb", "../x", "x".repeat(41), "a:b", 7]) assert.equal(await code("claim", { patterns: ["a"], chat }), "BAD_ARGUMENT", String(chat));
  for (const text of [undefined, "", "  \n", "x".repeat(BOARD_LIMITS.noteChars + 1)]) assert.equal(await code("note", { text }), "BAD_ARGUMENT");
  assert.equal(await code("erase"), "ACTION_UNKNOWN");
});

// ── the switch on the PC ──

test("allow-folder shows what it opens and asks a person; remove-folder closes it", async () => {
  assert.deepEqual(folderArgs(["C:\\dev", "--except", "a", "--except", "b"]), { folder: "C:\\dev", except: ["a", "b"] });
  for (const args of [[], ["a", "b"], ["a", "--except"], ["--force", "a"]]) assert.throws(() => folderArgs(args));
  const said = [];
  const asked = [];
  const would = { path: "C:\\dev\\Roblox", except: ["C:\\dev\\Roblox\\private"] };
  const ask = async (line) => {
    asked.push(line);
    if (line === "status") return JSON.stringify({ folders: [] });
    if (line.startsWith("remove-folder")) return JSON.stringify({ folders: [] });
    return JSON.stringify(line.includes('"check":true') ? { would } : { folders: [would] });
  };
  const run = (typed, more) => allowFolder(["C:\\dev\\Roblox", "--except", "private"], { ask, log: (l) => said.push(l), person: async () => typed, ...more });
  await assert.rejects(run(null), /needs a person/);
  await run("no");
  assert.ok(asked.every((line) => line === "status" || line.includes('"check":true')), "nothing is changed before a yes");
  assert.match(said[0], /C:\\dev\\Roblox\nbut not in\n {2}C:\\dev\\Roblox\\private/);
  await run("YES");
  assert.deepEqual(JSON.parse(asked.at(-1).slice("allow-folder ".length)), { folder: "C:\\dev\\Roblox", except: ["private"] });
  assert.match(said.at(-1), /may use: C:\\dev\\Roblox \(not C:\\dev\\Roblox\\private\)/);
  await assert.rejects(run("yes", { ask: async () => JSON.stringify({ shell: "on" }) }), /too old/);
  await assert.rejects(run("yes", { ask: async () => null }), /isn't running/);
  await assert.rejects(run("yes", { ask: async (line) => JSON.stringify(line === "status" ? { folders: [] } : { error: "A whole drive can't be allowed." }) }), /whole drive/);
  await removeFolder(["C:\\dev\\Roblox"], { ask, log: (l) => said.push(l) });
  assert.match(said.at(-1), /no folder/);
});

test("remove-folder works without a running companion", async (t) => {
  const { settings, games, folders } = setup(t);
  await removeFolder([games], { ask: async () => null, settings, log: () => {} });
  assert.deepEqual(folders.list(), []);
  await assert.rejects(removeFolder([games], { ask: async () => null, settings, log: () => {} }), /isn't on the list/);
});
