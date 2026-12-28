import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { findStudio } from "../luau/headless-test.mjs";

/** The names Enum.FontWeight gives to CSS weights. */
const WEIGHTS = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Heavy" };

/** The font families Roblox has in its store, which every game may use by id (docs/superpowers/notes/2026-12-26-ui-convert-measurements.md). */
const STORE = JSON.parse(readFileSync(new URL("./store-fonts.json", import.meta.url), "utf8")).map(({ name, id, faces }) => ({ name, file: null, id, faces }));
const storeFont = (id) => `rbxassetid://${id}`;
/** The ones with Thai letters. No installed family has them. */
const THAI = ["Kanit", "Prompt"];

/**
 * How Studio draws a face against Chrome, measured in both. `size` is the TextSize that draws the letters of CSS 1px;
 * `center` how far, in em of the CSS size, a centred text must move down to sit where the page has it. The family is its
 * name without spaces, for an installed and a store one alike.
 */
const MEASURED = {
  "FredokaOne|Regular|Normal": { size: 1.17, center: 0.002 },
  "LuckiestGuy|Regular|Normal": { size: 0.989, center: 0.158 },
  "Bangers|Regular|Normal": { size: 1.057, center: -0.003 },
  "BuilderSans|Regular|Normal": { size: 1.258, center: -0.011 },
  "BuilderSans|Medium|Normal": { size: 1.258, center: -0.012 },
  "BuilderSans|Bold|Normal": { size: 1.258, center: -0.014 },
  "BuilderSans|ExtraBold|Normal": { size: 1.258, center: -0.011 },
  "Oswald|Regular|Normal": { size: 1.464, center: -0.01 },
  "Oswald|Bold|Normal": { size: 1.463, center: -0.01 },
  "Nunito|Regular|Normal": { size: 1.364, center: 0.011 },
  "Montserrat|Bold|Normal": { size: 1.204, center: -0.004 },
  "Montserrat|ExtraBold|Normal": { size: 1.198, center: 0 },
  "Montserrat|Heavy|Normal": { size: 1.198, center: -0.001 },
  "Montserrat|ExtraBold|Italic": { size: 1.198, center: 0 },
  "Montserrat|Heavy|Italic": { size: 1.198, center: -0.001 },
  "Kanit|Regular|Normal": { size: 1.466, center: -0.009 },
  "Kanit|Bold|Normal": { size: 1.464, center: -0.009 },
  "Prompt|Regular|Normal": { size: 1.486, center: -0.005 },
  "Prompt|Bold|Normal": { size: 1.485, center: -0.004 },
  "PressStart2P|Regular|Normal": { size: 1.804, center: -0.184 },
  "RobotoMono|Bold|Normal": { size: 1.299, center: -0.005 },
  "TitilliumWeb|Bold|Normal": { size: 1.493, center: -0.009 },
};
/** Families whose other weights were checked too: the numbers of the nearest measured one are good for these. */
const CHECKED = { names: ["Kanit", "Prompt"], weights: ["Medium", "SemiBold", "ExtraBold", "Heavy"] };
/** A guess for a face with no measured weight of its family and slant: the measured ones run from 0.99 to 1.8. */
const UNMEASURED = { size: 1.2, center: 0 };

/**
 * @typedef {{ family: string, weight: string, style: "Normal" | "Italic" }} Face as `ui build` reads a FontFace
 * @typedef {{ name: string, file: string | null, id: number | null, faces: { weight: number, italic: boolean }[] }[]} Families
 *   an installed family has a file, one of the store an id
 */

/**
 * The font families of the newest installed Studio, or of the folder `dir`, and Roblox's store families. An installed one
 * wins over a store one of the same name.
 */
export function loadFamilies(dir = undefined) {
  const studio = dir ? null : findStudio();
  if (!dir && !studio) throw new Error("no Roblox Studio on this machine: its font families say which fonts a page may use");
  const folder = dir ?? join(dirname(studio), "content", "fonts", "families");
  const files = readdirSync(folder).filter((file) => file.endsWith(".json"));
  if (files.length === 0) throw new Error(`no font families in ${folder}`);
  const installed = files.map((file) => {
    const { name, faces } = JSON.parse(readFileSync(join(folder, file), "utf8"));
    return { name, file: basename(file, ".json"), id: null, faces: faces.map(({ weight, style }) => ({ weight, italic: style === "italic" })) };
  });
  const names = new Set(installed.map(({ name }) => plain(name)));
  return [...installed, ...STORE.filter(({ name }) => !names.has(plain(name)))];
}

/** The families of a CSS font-family list, each as written there. */
export const familiesOf = (stack) => (stack.match(/(?:"[^"]*"|'[^']*'|[^,"'])+/g) ?? []).map((family) => family.trim());
/** A family's name without its quotes. */
export const nameOf = (family) => family.replace(/["']/g, "");
/** The families that are no font of their own. */
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|math|emoji)$/;
const plain = (name) => nameOf(name).replace(/\s/g, "").toLowerCase();
export const hasThai = (text) => /\p{Script=Thai}/u.test(text);
export const drawsThai = (family) => THAI.some((name) => plain(name) === plain(family));

/** How many letters to add, drop or change to turn `a` into `b`. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let k = 1; k <= b.length; k += 1) next.push(Math.min(row[k] + 1, next[k - 1] + 1, row[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

/**
 * Which families of the CSS list each of the fonts that drew an element's letters (Node.fonts) can be. A font's own name
 * can go on where the page's ends: "Segoe UI Black" is "Segoe UI". The file of an @font-face can have any name; it can be
 * each family that the page has an @font-face for and that no other font's name fits.
 * @param {string[]} [web] the families that the page has an @font-face for (Snapshot.web); any may be one without it
 * @returns {string[][]} by font, in their order; none for a stand-in from outside the list
 */
export function familiesThatDrew(stack, fonts, web = undefined) {
  const families = familiesOf(stack);
  const isWeb = (name) => web === undefined || web.some((one) => plain(one) === plain(name));
  const byName = ({ family, custom }) => families.filter((name) => plain(family).startsWith(plain(name)) && (!custom || isWeb(name)))
    .sort((a, b) => plain(b).length - plain(a).length)[0];
  const named = new Set(fonts.map(byName));
  return fonts.map((font) => {
    const name = byName(font);
    if (name !== undefined) return [name];
    return font.custom ? families.filter((other) => isWeb(other) && !named.has(other) && (web !== undefined || !GENERIC.test(other))) : [];
  });
}

/** What to say of a font Roblox lacks: a name that starts the same, else one at most 3 letters off, else a plain font. */
function instead(families, wanted, thai) {
  const near = families.map(({ name }) => ({ name, letters: plain(name), far: distance(wanted, plain(name)) }))
    .filter(({ name }) => !thai || drawsThai(name)).sort((a, b) => a.far - b.far);
  const like = near.find(({ letters }) => letters.startsWith(wanted) || wanted.startsWith(letters)) ?? near.find(({ far }) => far <= 3);
  return like ? `The closest name is "${like.name}"` : `Use "${thai ? "Kanit" : "Builder Sans"}"`;
}

/**
 * The Roblox face for a CSS family, weight and slant. Without that very face: the nearest weight, and a note.
 * @param {Families} families
 * @param {{ thai?: boolean }} [text] `thai`: it has Thai letters, so a font in place of one Roblox lacks has them too
 * @returns {{ face: Face, note?: string } | { error: string }}
 */
export function faceFor(families, cssFamily, weight, italic, { thai = false } = {}) {
  const wanted = plain(cssFamily);
  const family = families.find(({ name, file }) => [name, file].some((known) => known !== null && plain(known) === wanted));
  if (!family) return { error: `Roblox has no font "${nameOf(cssFamily)}". ${instead(families, wanted, thai)}` };
  const sameSlant = family.faces.filter((face) => face.italic === italic);
  const usable = sameSlant.length > 0 ? sameSlant : family.faces;
  const found = [...usable].sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight) || a.weight - b.weight)[0];
  const notes = [];
  if (found.weight !== weight) notes.push(`${family.name} has no weight ${weight}: write font-weight: ${found.weight}, so the page shows the letters the game will have`);
  if (found.italic !== italic) notes.push(`${family.name} has no italic`);
  const face = { family: family.id === null ? `rbxasset://fonts/families/${family.file}.json` : storeFont(family.id), weight: WEIGHTS[found.weight], style: found.italic ? "Italic" : "Normal" };
  return notes.length > 0 ? { face, note: notes.join("; ") } : { face };
}

const familyOf = ({ family }) => STORE.find(({ id }) => storeFont(id) === family)?.name.replaceAll(" ", "") ?? basename(family, ".json");
const measured = (face) => MEASURED[`${familyOf(face)}|${face.weight}|${face.style}`];
export const isMeasured = (face) => measured(face) !== undefined || (face.style === "Normal" && CHECKED.names.includes(familyOf(face)) && CHECKED.weights.includes(face.weight));
/** A face's numbers: its own, else those of the nearest measured weight of its family and slant, the lighter of two as near. */
function numbersOf(face) {
  const names = Object.values(WEIGHTS);
  const far = (weight) => Math.abs(names.indexOf(weight) - names.indexOf(face.weight));
  const nearest = names.filter((weight) => measured({ ...face, weight })).sort((a, b) => far(a) - far(b))[0];
  return nearest ? measured({ ...face, weight: nearest }) : UNMEASURED;
}
/** The TextSize that draws the letters of `cssPx`, not rounded. */
export const letterSize = (face, cssPx) => Math.round(cssPx * numbersOf(face).size * 1000) / 1000;
/** How high Studio makes `lines` lines, in text sizes: the first is one high, each other one a LineHeight more. Measured. */
export const linesHigh = (lines, lineHeight) => 1 + (lines - 1) * lineHeight;
/** How far a centred text must move down, in em of the CSS size. */
export const shiftFor = (face) => numbersOf(face).center;
