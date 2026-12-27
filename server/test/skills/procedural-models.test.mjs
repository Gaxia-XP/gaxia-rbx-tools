// The procedural-models kit: what a generator puts together must be made by its pieces module and be
// in the .glb the playbook uploads, or an agent finds out from a red box in Studio.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const skill = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "skills", "procedural-models");
const read = (...path) => readFileSync(join(skill, ...path), "utf8");
const quoted = (text) => new Set([...text.matchAll(/"([A-Z]\w+)"/g)].map((m) => m[1]));

/** The JSON part of a binary glTF file. */
function glbHeader(...path) {
  const file = readFileSync(join(skill, ...path));
  assert.equal(file.toString("latin1", 0, 4), "glTF");
  assert.equal(file.readUInt32LE(8), file.length, "the file is whole");
  return JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
}

const OBJECTS = [
  { name: "Stall", asset: "market-stall-pieces.glb", pieces: 27, triangles: 11838 },
  { name: "Bridge", asset: "bridge-pieces.glb", pieces: 25, triangles: 9272 },
];

for (const object of OBJECTS) {
  test(`${object.name}: the generator only uses pieces its module makes, and the .glb holds them all`, () => {
    const glb = glbHeader("assets", object.asset);
    const names = new Set(glb.nodes.map((n) => n.name));
    assert.equal(names.size, object.pieces);
    const triangles = glb.meshes.reduce((n, m) => n + glb.accessors[m.primitives[0].indices].count / 3, 0);
    assert.equal(triangles, object.triangles);

    const maker = read("kit", "ProceduralKit", `${object.name}Pieces.luau`);
    const made = quoted(maker);
    made.add("Ground"); // maker.ground's own name
    for (const name of names) assert.ok(made.has(name), `${object.name}Pieces makes ${name}`);
    assert.ok(maker.includes(`(${object.triangles.toLocaleString("en-US")} triangles)`), "the header's count is the asset's");

    const generator = read("kit", "ProceduralKit", `${object.name}Generator.luau`);
    const used = [...generator.matchAll(/\b(?:put|beam|run)\("(\w+)"/g)].map((m) => m[1]);
    assert.ok(used.length > 5);
    for (const name of used) assert.ok(names.has(name), `${object.name}Generator puts ${name}`);
    assert.ok(!generator.includes(`${object.name}Pieces)`), "the pieces module isn't in a finished game");
  });
}

// The kit's files are type-checked as one project; a block in a page can't be, because its requires lead nowhere.
test("the playbook's fence is the kit's fence, word for word", () => {
  const blocks = [...read("playbook.md").matchAll(/```luau\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const name of ["FencePieces", "FenceGenerator"]) {
    const code = read("kit", "ProceduralKit", `${name}.luau`).split(/^-- =+\n/m).at(-1);
    assert.ok(code.includes(`return table.freeze(${name})`) || code.includes(`return ${name}`), `${name} is a whole module`);
    assert.ok(blocks.includes(code), `playbook.md shows ${name}.luau as it is`);
  }
});

test("generators stay repeatable: no math.random, and pieces modules avoid Random (Lune has none)", () => {
  for (const file of readdirSync(join(skill, "kit", "ProceduralKit"))) {
    const code = read("kit", "ProceduralKit", file).replace(/--.*$/gm, "").replace(/"[^"]*"/g, '""');
    assert.doesNotMatch(code, /math\.random/, file);
    if (file.endsWith("Pieces.luau")) assert.doesNotMatch(code, /Random\.new/, file);
  }
});

test("every file and heading the texts link to exists", () => {
  const anchor = (heading) => heading.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s/g, "-");
  for (const page of ["SKILL.md", "playbook.md", "guide.md", "pitfalls.md"]) {
    const text = read(page);
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const [path, hash] = target.split("#");
      const file = path ? join(skill, path) : join(skill, page);
      assert.ok(existsSync(file), `${page} → ${target}`);
      if (hash) {
        const headings = [...readFileSync(file, "utf8").matchAll(/^#+ (.+)$/gm)].map((m) => anchor(m[1]));
        assert.ok(headings.includes(hash), `${page} → ${target}: headings ${headings.join(", ")}`);
      }
    }
    for (const [, path] of text.matchAll(/`((?:assets|review|scripts|kit)\/[\w./-]+)`/g)) {
      assert.ok(existsSync(join(skill, path)), `${page} names ${path}`);
    }
  }
});
