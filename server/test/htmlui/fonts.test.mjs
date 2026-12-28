import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { faceFor, familiesOf, isMeasured, letterSize, loadFamilies, shiftFor } from "../../lib/htmlui/fonts.mjs";
import { fixture } from "./page.mjs";

const F = loadFamilies(fixture("families"));
const fredoka = { family: "rbxasset://fonts/families/FredokaOne.json", weight: "Regular", style: "Normal" };

test("faceFor: the exact face, the nearest weight with a note, an unknown family with the closest name", () => {
  assert.deepEqual(faceFor(F, "Montserrat", 900, true), { face: { family: "rbxasset://fonts/families/Montserrat.json", weight: "Heavy", style: "Italic" } });
  assert.deepEqual(faceFor(F, '"fredoka one"', 400, false), { face: fredoka });
  assert.deepEqual(faceFor(F, "Fredoka One", 700, false).face, fredoka);
  assert.match(faceFor(F, "Fredoka One", 700, false).note, /has no weight 700.*font-weight: 400/);
  assert.match(faceFor(F, "Fredoka One", 400, true).note, /^Fredoka One has no italic$/);
  assert.equal(faceFor(F, "Fredoka", 700, false).error, 'Roblox has no font "Fredoka". The closest name is "Fredoka One"');
});

test("a font Roblox lacks: the name that starts the same, else one a few letters off, else one that suits the text", () => {
  const instead = (name, thai) => /"([^"]*)"$/.exec(faceFor(F, name, 400, false, { thai }).error)[1];
  assert.deepEqual(["Fredoka", "Noto Sans Thai", "Rubik Mono One", "Mullish", "Segoe UI"].map((name) => instead(name)), ["Fredoka One", "Noto Sans", "Rubik", "Mulish", "Builder Sans"]);
  assert.deepEqual(["Noto Sans Thai", "Segoe UI", "Fredoka", "Promt"].map((name) => instead(name, true)), ["Kanit", "Kanit", "Kanit", "Prompt"]);
  assert.equal(faceFor(F, "Segoe UI", 400, false).error, 'Roblox has no font "Segoe UI". Use "Builder Sans"');
});

test("Kanit is Roblox's, by its store id", () => {
  const { face, note } = faceFor(F, "Kanit", 700, false);
  assert.deepEqual([face, note], [{ family: "rbxassetid://12187373592", weight: "Bold", style: "Normal" }, undefined]);
  assert.deepEqual([isMeasured(face), letterSize(face, 100), shiftFor(face)], [true, 146.4, -0.009]);
});

test("Montserrat stays the installed family", () => {
  assert.equal(faceFor(F, "Montserrat", 700, false).face.family, "rbxasset://fonts/families/Montserrat.json");
  assert.equal(F.filter(({ name }) => name === "Montserrat").length, 1);
});

test("the store families are Roblox's 92, each with its faces", () => {
  const store = F.filter(({ id }) => id !== null);
  assert.equal(store.length, 91); // Montserrat is installed in the fixture
  assert.ok(store.every(({ id, file, faces }) => Number.isSafeInteger(id) && file === null && faces.length > 0 && faces.every(({ weight, italic }) => weight % 100 === 0 && typeof italic === "boolean")));
});

test("a CSS stack is split into its families, a comma inside quotes kept", () => {
  assert.deepEqual(familiesOf('"Fredoka One", Kanit, "A, B", sans-serif'), ['"Fredoka One"', "Kanit", '"A, B"', "sans-serif"]);
});

test("the nearest weight is the closest one, the lighter of two as close", () => {
  assert.equal(faceFor(F, "Montserrat", 800, false).face.weight, "Bold");
  assert.equal(faceFor(F, "Montserrat", 200, false).face.weight, "Thin");
});

test("letterSize: 20px of Fredoka One is 23.4, and its shift is measured", () => {
  assert.equal(letterSize(fredoka, 20), 23.4);
  assert.deepEqual([isMeasured(fredoka), shiftFor(fredoka)], [true, 0.002]);
  const other = faceFor(F, "Montserrat", 100, false).face;
  assert.deepEqual([isMeasured(other), shiftFor(other), letterSize(other, 20) > 20], [false, -0.004, true]);
});

test("Studio's Oswald is as large in Regular as in Bold: their files have the same line height", () => {
  const oswald = (weight) => letterSize({ family: "rbxasset://fonts/families/Oswald.json", weight, style: "Normal" }, 100);
  assert.deepEqual([oswald("Regular"), oswald("Bold")], [146.4, 146.3]);
});

test("Studio's Press Start 2P has far smaller letters in its em than Google's file, so its TextSize is far larger", () => {
  const face = { family: "rbxasset://fonts/families/PressStart2P.json", weight: "Regular", style: "Normal" };
  // Studio's: capitals 0.5 em high, line 1.0244 em. Google's: capitals 0.875 em.
  assert.ok(Math.abs(letterSize(face, 100) / 100 - (0.875 / 0.5) * 1.0244) < 0.02);
});

test("a weight that isn't measured is as large as the nearest measured one of its family and slant", () => {
  const size = (family, weight, style = "Normal") => letterSize({ family: `rbxasset://fonts/families/${family}.json`, weight, style }, 100);
  assert.deepEqual(["Light", "Medium", "SemiBold", "ExtraBold", "Heavy"].map((weight) => size("Kanit", weight)), [146.6, 146.6, 146.4, 146.4, 146.4]);
  assert.deepEqual([size("Prompt", "Heavy"), size("Montserrat", "Bold", "Italic")], [148.5, 119.8]);
  const heavy = { family: "rbxasset://fonts/families/Kanit.json", weight: "Heavy", style: "Normal" };
  assert.equal(shiftFor(heavy), -0.009);
  // Checked in Studio: in Kanit and Prompt those numbers are good for the weights near the measured ones.
  const known = (family, style) => ["Thin", "Light", "Medium", "SemiBold", "ExtraBold", "Heavy"].map((weight) => isMeasured({ family: `rbxasset://fonts/families/${family}.json`, weight, style }));
  const near = [false, false, true, true, true, true];
  assert.deepEqual([known("Kanit", "Normal"), known("Prompt", "Normal"), known("Kanit", "Italic").includes(true), known("Nunito", "Normal").includes(true)], [near, near, false, false]);
  // None of its slant, or none at all.
  assert.deepEqual([size("Kanit", "Bold", "Italic"), size("Unknown", "Bold")], [120, 120]);
});

test("a folder with no families says where to look", () => {
  assert.throws(() => loadFamilies(mkdtempSync(join(tmpdir(), "htmlui-"))), /no font families/);
});
