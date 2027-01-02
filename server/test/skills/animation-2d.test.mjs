// The 2D cut-out rig (skills/animation-2d): the kit's example, its picture and the scripts that make them must agree,
// or an agent that starts from the template finds a missing part in Play.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const skill = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "skills", "animation-2d");
const read = (...path) => readFileSync(join(skill, ...path), "utf8");
const all = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1]);
const character = read("source", "character.py");
const dragon = read("kit", "Rig2D", "RedDragon.luau");

test("RedDragon.luau has the bones and clips of character.py", () => {
  const bones = all(character, /^ {4}bone\("(\w+)"/gm);
  assert.equal(bones.length, 21);
  assert.deepEqual(all(dragon, /^\t\t\{ name = "(\w+)"/gm), bones);
  const clips = all(character, /^ {4}"(\w+)": dict\(length=/gm);
  assert.deepEqual(clips, ["Idle", "Walk", "Attack"]);
  assert.deepEqual(all(dragon, /^\t\t(\w+) = \{$/gm), clips);
});

test("RedDragon.luau was packed from the character.py, rig.py and parts that ship", () => {
  const hash = createHash("sha256");
  const parts = readdirSync(join(skill, "source", "parts")).sort().map((f) => join("parts", f));
  for (const file of ["character.py", "rig.py", ...parts]) hash.update(read("source", file).replaceAll("\r\n", "\n"));
  assert.equal(dragon.match(/^-- Made from (\w+), /m)[1], hash.digest("hex").slice(0, 16), "run make.py new + pack, then copy the module and the picture into the kit and assets/");
  const picture = createHash("sha256").update(readFileSync(join(skill, "assets", "RedDragon.png"))).digest("hex");
  assert.equal(dragon.match(/, picture (\w+)\.$/m)[1], picture.slice(0, 16), "the module and the picture come from one pack");
});

test("every part has its drawing, and no drawing is left over", () => {
  const used = new Set();
  for (const [, name, image] of character.matchAll(/^ {4}bone\("(\w+)", "\w+", \([\d, ]+\)(?:, "(\w+)")?/gm)) used.add(image ?? name);
  assert.deepEqual(readdirSync(join(skill, "source", "parts")).sort(), [...used].map((n) => `${n}.svg`).sort());
});

test("every piece lies inside the picture, away from its neighbours", () => {
  const png = readFileSync(join(skill, "assets", "RedDragon.png"));
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  assert.deepEqual([width, height], [1024, 1024]);
  const pieces = new Map([...dragon.matchAll(/image = \{ offset = \{ ([\d., ]+) \}, size = \{ ([\d., ]+) \} \}/g)].map((m) => [m[1], [...m[1].split(","), ...m[2].split(",")].map(Number)]));
  assert.equal(pieces.size, 15);
  const list = [...pieces.values()];
  for (const [i, [x, y, w, h]] of list.entries()) {
    assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height);
    // closer than this, a small character shows specks of the next piece
    for (const [x2, y2, w2, h2] of list.slice(i + 1)) assert.ok(Math.max(x2 - x - w, x - x2 - w2, y2 - y - h, y - y2 - h2) >= 20, `${[x, y]} and ${[x2, y2]}`);
  }
});

test("FoxHero was packed from the generated template that ships, and its bones, parts and clips agree", () => {
  const source = read("source", "generated", "character.py");
  const fox = read("kit", "Rig2D", "FoxHero.luau");
  const bones = [...source.matchAll(/^ {4}bone\("(\w+)", "\w+", (?:\([\d, ]+\)|[A-Z]+)(?:, "(\w+)")?/gm)];
  assert.equal(bones.length, 18);
  assert.deepEqual(all(fox, /^\t\t\{ name = "(\w+)"/gm), bones.map((m) => m[1]));
  assert.deepEqual(all(fox, /^\t\t(\w+) = \{$/gm), ["Idle", "Walk", "Attack"]);
  const parts = readdirSync(join(skill, "source", "generated", "parts")).sort();
  assert.deepEqual(parts, [...new Set(bones.map((m) => `${m[2] ?? m[1]}.png`))].sort());
  const hash = createHash("sha256").update(source.replaceAll("\r\n", "\n")).update(read("source", "rig.py").replaceAll("\r\n", "\n"));
  for (const f of parts) hash.update(readFileSync(join(skill, "source", "generated", "parts", f), "latin1").replaceAll("\r\n", "\n"), "latin1"); // as pack.py does
  assert.equal(fox.match(/^-- Made from (\w+), /m)[1], hash.digest("hex").slice(0, 16), "run make.py new ... generated + pack, then copy the module into the kit and the picture into assets/");
  assert.equal(fox.match(/, picture (\w+)\.$/m)[1], createHash("sha256").update(readFileSync(join(skill, "assets", "FoxHero.png"))).digest("hex").slice(0, 16));
  // every picture that cuts.py asks for has its prompt under the same file name
  const prompts = read("source", "generated", "prompts.md");
  for (const layer of all(read("source", "generated", "cuts.py"), /^(?:whole|limb|difference)\("(\w+)"/gm)) assert.ok(prompts.includes(`\`${layer}\``), layer);
});

const python = ["python", "python3"].find((p) => spawnSync(p, ["-c", "import cv2, numpy, PIL"]).status === 0);
test("the generated template packs; the cutter finds joints, reports moved layers and keeps curled limbs whole", { skip: python ? false : "needs Python with numpy, Pillow and OpenCV", timeout: 120_000 }, (t) => {
  const folder = mkdtempSync(join(tmpdir(), "cutter-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1" };
  const made = spawnSync(python, [join(skill, "source", "make.py"), "new", join(folder, "x"), "Check", "generated"], { env, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  // packing the template as it ships gives the fox of the kit, all but its name and the fingerprints
  const packed = spawnSync(python, ["make.py", "pack"], { cwd: join(folder, "x"), env, encoding: "utf8" });
  assert.equal(packed.status, 0, packed.stdout + packed.stderr);
  const body = (text) => text.split("\n").slice(3).join("\n");
  assert.equal(body(readFileSync(join(folder, "x", "place", "src", "Rig2D", "Check.luau"), "utf8")), body(read("kit", "Rig2D", "FoxHero.luau")));
  const run = spawnSync(python, [join(dirname(fileURLToPath(import.meta.url)), "cutter_check.py")], { cwd: join(folder, "x"), env, encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("the docs name files that exist, and the template no folder of the machine it was made on", () => {
  for (const doc of ["SKILL.md", "playbook.md", "guide.md", "pitfalls.md", "source/generated/prompts.md"]) {
    for (const link of all(read(doc), /\]\((?!http)([^)#]+)/g)) assert.ok(existsSync(join(skill, link)), `${doc}: ${link}`);
    for (const path of all(read(doc), /`((?:assets|review|source)\/[\w./-]+)`/g)) assert.ok(existsSync(join(skill, path)), `${doc}: ${path}`);
  }
  for (const file of ["make.py", "pack.py", "rig.py", "character.py", "place/open.ps1", "place/default.project.json", "place/src/Demo.client.luau", "generated/cutter.py", "generated/cuts.py", "generated/seams.py", "generated/character.py", "generated/prompts.md"]) assert.doesNotMatch(read("source", file), /C:[\\/](dev|Users)/i, file);
});
