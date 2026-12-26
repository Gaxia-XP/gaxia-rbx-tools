// The ice dragon template (skills/roblox-creatures): what its kit names must ship beside it, or an agent
// that installs the kit finds out in Play that a picture, a sound, a bone or a clip is missing.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const skill = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "skills", "roblox-creatures");
const read = (...path) => readFileSync(join(skill, ...path), "utf8");
const cues = read("kit", "IceDragon", "Cues.luau");
const names = (text, pattern) => new Set([...text.matchAll(pattern)].map((m) => m[1]));

test("every picture and home-made sound the cues name is a file in assets/", () => {
  const pictures = names(cues, /texture = "(\w+)"/g);
  pictures.add("Sweep"); // trails
  pictures.add("Frost"); // ground patches
  assert.equal(pictures.size, 9);
  for (const name of pictures) assert.ok(existsSync(join(skill, "ice-dragon", "assets", "textures", `${name}.png`)), `textures/${name}.png`);
  const sounds = names(cues, /rbxasset:\/\/sounds\/icedragon\/(\w+)\.ogg/g);
  assert.equal(sounds.size, 3);
  for (const name of sounds) assert.ok(existsSync(join(skill, "ice-dragon", "assets", "sounds", `${name}.ogg`)), `sounds/${name}.ogg`);
  const playbook = read("ice-dragon", "playbook.md");
  for (const name of [...pictures, ...sounds]) assert.ok(playbook.includes(name), `the playbook's upload list names ${name}`);
});

test("every marker in the clips has a handler in the controller, and the loop table matches the clips", () => {
  const anim = read("ice-dragon", "source", "anim.py");
  const controller = read("kit", "IceDragon", "init.luau");
  const start = controller.indexOf("const handlers");
  const handlers = controller.slice(start, controller.indexOf("\n}", start));
  const table = anim.slice(anim.indexOf("CLIPS = {"), anim.indexOf("PRI = {"));
  const clips = [...table.matchAll(/"(\w+)": \([\d.]+, (True|False), \w+, \{([^}]*)\}/g)];
  assert.equal(clips.length, 16);
  for (const [, clip, loops, markers] of clips) {
    assert.equal(new RegExp(`\\b${clip} = true`).test(controller.match(/const LOOPS[^\n]*/)[0]), loops === "True", `${clip}: LOOPS`);
    for (const marker of names(markers, /"(\w+)":/g)) assert.match(handlers, new RegExp(`\\n\\t${marker} = `), `${clip}: a handler for ${marker}`);
  }
});

test("every bone the effects hang on is a bone of the rig", () => {
  const shape = read("ice-dragon", "source", "shape.py");
  const body = shape.slice(shape.indexOf("def bones"), shape.indexOf("return b\n"));
  const tails = body.match(/enumerate\(\(([^)]+)\)\)/)[1].split(",").length;
  const fingers = shape.slice(shape.indexOf("FINGERS = "), shape.indexOf("KNEE_TRAIL")).match(/\[W_,/g).length;
  // three ways to write a name there: ("Head", | f"F{k+1}a{n}", | "Arm" + n,
  const rig = [...body.matchAll(/\((f?)"([\w{}+]+)"( \+ n)?, /g)].map(([, , name, side]) => new RegExp(`^${name.replace("{i+1}", `[1-${tails}]`).replace("{k+1}", `[1-${fingers}]`).replace("{n}", "[LR]")}${side ? "[LR]" : ""}$`));
  assert.ok(rig.length > 20);
  const used = names(cues, /bone = "(\w+)"/g);
  assert.ok(used.size > 5);
  for (const bone of used) assert.ok(rig.some((name) => name.test(bone)), bone);
});

test("the models and clips the playbook tells the user to import are there", () => {
  for (const file of ["IceDragon.fbx", "IceDragonCrystal.fbx", "IceDragonClips.rbxm", "IceDragonPreview.rbxm", "Dragon_Color.png"]) {
    assert.ok(existsSync(join(skill, "ice-dragon", "assets", file)), file);
    assert.ok(read("ice-dragon", "playbook.md").includes(file), `the playbook names ${file}`);
  }
});

test("the template names no folder of the machine it was made on", () => {
  for (const file of ["make.py", "export.py", "fbx.py", "place/open.ps1", "place/default.project.json"]) assert.doesNotMatch(read("ice-dragon", "source", file), /C:[\\/](dev|Users)/i, file);
});
