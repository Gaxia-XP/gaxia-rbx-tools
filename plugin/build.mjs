// Builds plugin/GaxiaRbxTools.lua, the one file Studio loads, from the parts in plugin/src, and embeds the
// pathfinder core (plugin/pathfinder/*.luau) and the follower (plugin/follower/*.luau) as strings. The plugin turns
// each of those into a ModuleScript and requires it (the core under CoreGui for handlers.route_plan; both in a package
// in ReplicatedStorage for a followed run), so both libraries stay plain files that the CLI tests run directly.
// The parts are joined as text: they are one Luau chunk and share its locals, so their order matters.
//   node plugin/build.mjs                write plugin/GaxiaRbxTools.lua
//   node plugin/build.mjs --check        write nothing; exit 1 when it is not what the parts build
//   node plugin/build.mjs --where 23405  the source file and line behind a line of the built file
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = dirname(fileURLToPath(import.meta.url));
const BUILT = "GaxiaRbxTools.lua";
const STRICT = "--!strict\n"; // Luau reads it from the first line, so the note goes under it
const NOTE = "-- Built from plugin/src by plugin/build.mjs; do not edit. `node plugin/build.mjs --where <line>` finds the source.\n";

// `script` opens a do block that `sync` closes, and `mesh-kit` one that `mesh-tools` closes.
export const PARTS = [
  "core", "explore", "pathfinder", "instance", "checkpoints", "build", "terrain", "environment",
  "script", "gaxia", "sync", "ui", "uikit", "animation", "vfx", "audio", "asset", "mesh-kit", "mesh-tools",
  "view", "picture", "input-marks", "virtual-input", "client-relay", "playtest", "play-control", "run-in-play", "connection", "panel",
];

// A part's line `--@embed <key>` becomes that folder's sources. A require in them is exactly require("./Name") with
// Name.luau beside the file; the follower may also require("../pathfinder/Name"). The plugin rewrites both to
// script.Parent paths.
const EMBEDS = {
  pathfinder: { table: "PATHFINDER_SOURCES", marker: "PATHFINDER SOURCES", core: null },
  follower: { table: "FOLLOWER_SOURCES", marker: "FOLLOWER SOURCES", core: "pathfinder" },
};

const read = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const lineOf = (src, index) => src.slice(0, index).split("\n").length;

// The plugin stays ASCII: anything else is one encoding accident away from mojibake in Studio.
function readAscii(root, path) {
  const src = read(join(root, path));
  const bad = /[^\x00-\x7f]/.exec(src);
  if (bad) {
    const code = bad[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
    throw new Error(`plugin/${path}:${lineOf(src, bad.index)}: non-ASCII character U+${code}`);
  }
  return src;
}

// [==[ ... ]==] at the smallest level whose closing bracket the source doesn't contain (nor make with its last
// characters). Luau drops the newline right after the opening bracket, so the string is the source exactly.
function longString(src) {
  let eq = "";
  while ((src + `]${eq}]`).indexOf(`]${eq}]`) < src.length) eq += "=";
  return `[${eq}[\n${src}]${eq}]`;
}

// Pieces of the built file for one embedded folder, its sources sorted by name.
function embed(root, key) {
  const { table, marker, core } = EMBEDS[key];
  const has = (folder, name) => existsSync(join(root, folder, `${name}.luau`));
  const pieces = [{ text: `-- BEGIN ${marker} (copied from plugin/${key} by plugin/build.mjs; do not edit)\nlocal ${table}: { [string]: string } = {\n` }];
  for (const file of readdirSync(join(root, key)).filter((n) => n.endsWith(".luau")).sort()) {
    const path = `${key}/${file}`;
    const src = readAscii(root, path);
    if (!src.endsWith("\n")) throw new Error(`plugin/${path} must end with a newline`);
    for (const m of src.matchAll(/require\s*\(/g)) {
      const rest = src.slice(m.index);
      const own = /^require\("\.\/(\w+)"\)/.exec(rest);
      const other = core ? new RegExp(`^require\\("\\.\\./${core}/(\\w+)"\\)`).exec(rest) : null;
      if ((own && has(key, own[1])) || (other && has(core, other[1]))) continue;
      const also = core ? `, or require("../${core}/Name") with Name.luau in plugin/${core}` : "";
      throw new Error(`plugin/${path}:${lineOf(src, m.index)}: a require must be exactly require("./Name") with Name.luau in plugin/${key}${also}`);
    }
    const quoted = longString(src);
    const open = quoted.indexOf("\n") + 1;
    pieces.push({ text: `    ["${file.slice(0, -".luau".length)}"] = ${quoted.slice(0, open)}` });
    pieces.push({ text: src, path, line: 1 });
    pieces.push({ text: `${quoted.slice(open + src.length)},\n` });
  }
  pieces.push({ text: `}\n-- END ${marker}\n` });
  return pieces;
}

/** The built file as pieces of text; a piece copied from a file has its path under plugin/ and first line. */
export function buildPieces(root = PLUGIN) {
  const extra = readdirSync(join(root, "src")).find((n) => !PARTS.some((p) => n === `${p}.lua`));
  if (extra) throw new Error(`plugin/src/${extra} is not in PARTS (plugin/build.mjs), so it would be left out`);
  const pieces = [];
  const embedded = [];
  for (const [i, name] of PARTS.entries()) {
    const path = `src/${name}.lua`;
    const src = readAscii(root, path);
    if (!src.endsWith("\n")) throw new Error(`plugin/${path} must end with a newline`);
    if (i > 0) pieces.push({ text: "\n" });
    let line = 1;
    let body = src;
    if (i === 0) {
      if (!src.startsWith(STRICT)) throw new Error(`plugin/${path} must start with --!strict`);
      pieces.push({ text: STRICT, path, line }, { text: NOTE });
      body = src.slice(STRICT.length);
      line = 2;
    }
    for (const chunk of body.split(/^(--@embed \w+\n)/m)) {
      const key = /^--@embed (\w+)\n$/.exec(chunk)?.[1];
      if (key && !EMBEDS[key]) throw new Error(`plugin/${path}:${line}: nothing to embed is called "${key}"`);
      if (key) {
        pieces.push(...embed(root, key));
        embedded.push(key);
      } else if (chunk) pieces.push({ text: chunk, path, line });
      line += chunk.split("\n").length - 1;
    }
  }
  if (embedded.sort().join() !== Object.keys(EMBEDS).sort().join()) throw new Error(`plugin/src must embed each of ${Object.keys(EMBEDS).join(", ")} once`);
  return pieces;
}

export const buildText = (root = PLUGIN) => buildPieces(root).map((p) => p.text).join("");

/** Where a line of the built file comes from, as `plugin/<path>:<line>`; null when build.mjs wrote it itself. */
export function whereIs(line, root = PLUGIN) {
  let start = 1;
  for (const p of buildPieces(root)) {
    const next = start + p.text.split("\n").length - 1;
    if (line < next) return p.path ? `plugin/${p.path}:${p.line + line - start}` : null;
    start = next;
  }
  return null;
}

/** Why the built file isn't what the parts build, naming the first line that differs; null when it is. */
export function staleness(root = PLUGIN) {
  const want = buildText(root);
  const file = join(root, BUILT);
  const have = existsSync(file) ? read(file) : "";
  if (have === want) return null;
  const a = have.split("\n"), b = want.split("\n");
  let i = 0;
  while (a[i] === b[i]) i++;
  const from = whereIs(i + 1, root);
  return `plugin/${BUILT} is not what plugin/src builds: line ${i + 1} differs${from ? ` (${from})` : ""}. Run node plugin/build.mjs. It replaces the whole file, so first move a change that is only there (an edit by hand, or one from a branch older than plugin/src) into its part`;
}

/** Writes the built file when it changed, in the line endings it already has. Returns whether it wrote. */
export function build(root = PLUGIN) {
  if (!staleness(root)) return false;
  const file = join(root, BUILT);
  const crlf = existsSync(file) && readFileSync(file, "utf8").includes("\r\n");
  const text = buildText(root);
  writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text);
  return true;
}

// `playtest run virtual_pointer` sends the input marks to the game itself, and an installed companion has server/
// without plugin/. So the part is copied there, as it is.
const MARKS = ["src/input-marks.lua", "../server/lib/studio/input-marks.luau"];

/** Copies the input marks to the server, where there is one. Returns whether the copy was out of date. */
export function copyMarks(root = PLUGIN, write = true) {
  const [from, to] = MARKS.map((path) => join(root, path));
  if (!existsSync(dirname(to))) return false;
  const src = read(from);
  if (existsSync(to) && read(to) === src) return false;
  if (write) writeFileSync(to, src);
  return true;
}

// Real paths: Node resolves a link or junction in import.meta.url but not in argv[1].
if (process.argv[1] && realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--where");
  try {
    if (at >= 0) {
      const line = Number(args[at + 1]);
      if (!Number.isInteger(line) || line < 1) throw new Error("usage: node plugin/build.mjs --where <line of the built file>");
      if (staleness()) console.error(`plugin/${BUILT} is older than its parts, so this line may be off; build first`);
      console.log(whereIs(line) ?? `line ${line} is not from a source file`);
    } else if (args.includes("--check")) {
      const why = staleness();
      if (why) throw new Error(why);
      if (copyMarks(PLUGIN, false)) throw new Error("server/lib/studio/input-marks.luau is not plugin/src/input-marks.lua. Run node plugin/build.mjs");
      console.log(`plugin/${BUILT}: up to date`);
    } else if (args.length) {
      throw new Error("usage: node plugin/build.mjs [--check | --where <line>]");
    } else {
      if (copyMarks()) console.log("server/lib/studio/input-marks.luau: copied from plugin/src");
      console.log(`plugin/${BUILT}: ${build() ? "written from plugin/src; anything that was only in the built file is replaced" : "up to date"}`);
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
