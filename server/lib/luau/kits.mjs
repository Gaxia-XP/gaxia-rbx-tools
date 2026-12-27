/**
 * server/lib/luau/kits.mjs
 * `script install`: copies a code kit that ships with a skill into the place.
 *
 * A kit is skills/<skill>/kit/: kit.json plus one folder in Rojo's file layout
 * (Name.server.luau = Script, Name.client.luau = LocalScript, Name.luau =
 * ModuleScript, a folder with init.* = a script with children, any other
 * folder = Folder). kit.json: { name, parent, summary, next, gaxia? }
 * (gaxia: true = its scripts require the Gaxia packages).
 *
 * The install uses plugin commands that already exist (inspect,
 * instance_create, script_write), so it needs no plugin change. The sources
 * are this repo's own files; plugin/test/skill-examples.mjs compiles and
 * type-checks every kit, and the script guard's corpus test covers them.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "skills");
const CLASSES = [[".server.luau", "Script"], [".client.luau", "LocalScript"], [".luau", "ModuleScript"]];
const classOf = (file) => CLASSES.find(([ext]) => file.endsWith(ext));

// One script_write call stays well inside the plugin's 25 s write budget.
const BATCH_BYTES = 48_000;
const BATCH_ITEMS = 8;
const WAIT_MS = 60_000;
// The kit's LocalScripts sit in a server folder on purpose: its loader clones them to players.
const PLACEMENT_WARNING = /don't run on the server/;

/**
 * The instance tree of a kit folder: { name, className, file?, children }.
 * `file` is the absolute path of a script's source.
 */
export function kitTree(dir, name) {
  const entries = readdirSync(dir).sort();
  const init = entries.find((e) => e.startsWith("init.") && classOf(e));
  const node = init
    ? { name, className: classOf(init)[1], file: join(dir, init), children: [] }
    : { name, className: "Folder", children: [] };
  for (const entry of entries) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      node.children.push(kitTree(path, entry));
    } else if (entry !== init && classOf(entry)) {
      const [ext, className] = classOf(entry);
      node.children.push({ name: entry.slice(0, -ext.length), className, file: path, children: [] });
    }
  }
  return node;
}

/** Every kit under `skillsDir`: { name, skill, dir, parent, summary, next, gaxia, root } (root = its one folder). */
export function listKits(skillsDir = SKILLS_DIR) {
  const kits = [];
  for (const skill of readdirSync(skillsDir).sort()) {
    const dir = join(skillsDir, skill, "kit");
    const manifest = join(dir, "kit.json");
    if (!existsSync(manifest)) continue;
    const meta = JSON.parse(readFileSync(manifest, "utf8"));
    const roots = readdirSync(dir).filter((e) => statSync(join(dir, e)).isDirectory());
    if (roots.length !== 1) throw new Error(`kit ${skill}: kit/ must hold kit.json and exactly one folder, found ${roots.length}`);
    kits.push({ name: meta.name, skill, dir, parent: meta.parent, summary: meta.summary, next: meta.next, gaxia: meta.gaxia === true, root: roots[0] });
  }
  return kits;
}

/**
 * What an install creates under `parentPath`, parents before children:
 * { folders: [{ path, parent, name }], scripts: [{ path, type, file }] }.
 */
export function planInstall(tree, parentPath) {
  const folders = [];
  const scripts = [];
  const walk = (node, parent) => {
    const path = `${parent}.${node.name}`;
    if (node.className === "Folder") folders.push({ path, parent, name: node.name });
    else scripts.push({ path, type: node.className, file: node.file });
    for (const child of node.children) walk(child, path);
  };
  walk(tree, parentPath);
  return { folders, scripts };
}

const failed = (step, r) => ({ error: `script install: ${step} failed: ${r?.error ?? "Studio didn't answer"}`, hint: "check the connection with studio status, then install again with force: true" });

/**
 * Installs the kit `a.kit` under `a.path` (default: the kit's own parent). Another path must be inside
 * that parent: elsewhere a kit's server scripts never run, or its own docs and requires miss it.
 * An existing copy is left alone unless `a.force`; then its scripts are overwritten and anything
 * the user added stays. send(command, payload, timeoutMs) reaches the pinned Studio.
 */
export async function runInstall(a, { send, skillsDir }) {
  const kits = listKits(skillsDir);
  const kit = kits.find((k) => k.name === a.kit);
  if (!kit) {
    return { error: `script install: no kit called "${a.kit}"`, kits: kits.map((k) => ({ kit: k.name, summary: k.summary })) };
  }
  const parent = (a.path ?? kit.parent).replace(/^game\./i, "");
  if (parent !== kit.parent && !parent.startsWith(`${kit.parent}.`)) {
    return { error: `script install: ${kit.name} belongs under ${kit.parent}, not ${parent}`, hint: `leave path out, or name a folder inside ${kit.parent}` };
  }
  const plan = planInstall(kitTree(join(kit.dir, kit.root), kit.root), parent);
  const target = `${parent}.${kit.root}`;
  const home = `${kit.parent}.${kit.root}`;

  const seen = await send("inspect", { paths: [parent, home, ...plan.folders.map((f) => f.path), ...plan.scripts.map((s) => s.path)], properties: ["Name"] }, WAIT_MS);
  if (!seen || seen.error || !Array.isArray(seen.items)) return failed("inspect", seen);
  const missing = new Set(seen.items.filter((i) => i.exists === false).map((i) => i.path));
  if (missing.has(parent)) return { error: `script install: parent not found: ${parent}` };
  if (target !== home && !missing.has(home)) {
    return { error: "exists", path: home, hint: `this place already has the kit at ${home}, and one place needs only one copy. Move that one in Studio, or install without path` };
  }
  const present = plan.folders.length + plan.scripts.length - [...plan.folders, ...plan.scripts].filter((x) => missing.has(x.path)).length;
  if (present > 0 && a.force !== true) {
    return {
      error: "exists",
      path: target,
      hint: `${target} is already there (${present} of its ${plan.folders.length + plan.scripts.length} parts). Ask the user first: force: true overwrites the kit's own scripts (their edits to those are lost; scripts they added stay).`,
    };
  }

  const newFolders = plan.folders.filter((f) => missing.has(f.path));
  if (newFolders.length) {
    const made = await send("instance_create", { items: newFolders.map((f) => ({ class: "Folder", name: f.name, parent: f.parent })) }, WAIT_MS);
    if (!made || made.error) return failed("creating folders", made);
  }

  const warnings = [];
  let written = 0;
  let batch = [];
  let bytes = 0;
  const flush = async () => {
    if (!batch.length) return null;
    const r = await send("script_write", { items: batch, force: true }, WAIT_MS);
    batch = [];
    bytes = 0;
    if (!r || r.error) return failed("writing scripts", r);
    if (Array.isArray(r.errors) && r.errors.length) return { error: `script install: ${r.errors.length} script(s) were not written`, errors: r.errors, hint: "install again with force: true once the cause is fixed" };
    written += (r.written ?? []).length;
    for (const w of r.warnings ?? []) if (!PLACEMENT_WARNING.test(w)) warnings.push(w);
    return null;
  };
  for (const s of plan.scripts) {
    const source = readFileSync(s.file, "utf8").replace(/\r\n/g, "\n");
    // A script with children is created before them: it never shares a batch with its own children.
    if (bytes + source.length > BATCH_BYTES || batch.length >= BATCH_ITEMS || batch.some((b) => s.path.startsWith(`${b.path}.`))) {
      const problem = await flush();
      if (problem) return problem;
    }
    batch.push({ path: s.path, type: s.type, source });
    bytes += source.length;
  }
  const problem = await flush();
  if (problem) return problem;

  return {
    ok: true,
    kit: kit.name,
    path: target,
    folders: newFolders.length,
    scripts: written,
    ...(warnings.length ? { warnings } : {}),
    next: kit.next ?? `Read skills/${kit.skill}/SKILL.md before changing it.`,
  };
}
