// The 2D cut-out rig (skills/animation-2d): the kit's example, its picture and the scripts that make them must agree,
// or an agent that starts from the template finds a missing part in Play.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

test("the docs name files that exist, and the template no folder of the machine it was made on", () => {
  for (const doc of ["SKILL.md", "playbook.md", "guide.md", "pitfalls.md"]) {
    for (const link of all(read(doc), /\]\((?!http)([^)#]+)/g)) assert.ok(existsSync(join(skill, link)), `${doc}: ${link}`);
  }
  for (const file of ["make.py", "pack.py", "rig.py", "character.py", "place/open.ps1", "place/default.project.json", "place/src/Demo.client.luau"]) assert.doesNotMatch(read("source", file), /C:[\\/](dev|Users)/i, file);
});
