import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { conflictIssue, isForeign } from "../uikit/index.mjs";
import { artGroups, cutAll, sha256 } from "./art.mjs";
import { withBrowser } from "./browser.mjs";
import { BACKDROP, OLD_PLUGIN, drawCompare, studioTiles } from "./compare.mjs";
import { convertPages, screenErrors } from "./convert.mjs";
import { loadFamilies } from "./fonts.mjs";
import { waitForLock } from "./lock.mjs";
import { toNodes } from "./nodes.mjs";
import { nameError, readPage } from "./read.mjs";
import { checkScreens, faultsOf } from "./screens.mjs";
import { styleAll } from "./styles.mjs";

/**
 * `ui convert`: an approved mockup page becomes a ScreenGui. A plan reads the page and writes what it would build into
 * <page folder>/roblox/<Name>/; an apply reads it again, uploads its pictures, builds that in Studio, and shows the page
 * beside it. What is uploaded is in <page folder>/roblox/images.json.
 *
 * @typedef {(command: string, payload: object, timeoutMs: number) => Promise<any>} Send
 * @typedef {{ name: string, png: Buffer, width: number, height: number, sha256: string }} Picture
 * @typedef {import("../assets/image-upload.mjs").Uploader} Uploader
 */

const WAIT = { probe: 30_000, build: 120_000, lint: 60_000 };
/** How long an apply waits for another one's uploads: with the reading of the page, less than the minute that a client waits for an answer. */
const TURN_MS = 25_000;
/** How many entries of a list the answer has; remarks.txt has them all. */
const SHOWN = 10;
/** The same for the lines that the page logged, and how much of each. */
const LOGGED = { lines: 5, letters: 300 };

const shortened = (key, list, most = SHOWN) => ({ [key]: list.slice(0, most), ...(list.length > most && { [`more_${key}`]: list.length - most }) });

/** Why a page can't be read, with what to do; null when it can. */
function fileProblem(param, file) {
  if (/^[a-z][a-z\d+.-]+:/i.test(file)) return `\`${param}\` is an address, not a file on this PC: save the page there and pass its path`;
  if (!isAbsolute(file)) return `\`${param}\` is a relative path: pass the whole path`;
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return `\`${param}\`: there is no file ${file}: check the path`;
  return null;
}

/**
 * The art sheet as a page: every picture on a checkered ground, with its name and its size in px. One that is white to be
 * coloured is in the first colour that it is drawn in, and has them all beside it.
 * @param {string} name the GUI's @param {Picture[]} pictures @param {{ [element: string]: { picture: string, tint: string | null } }} [art]
 * @param {Picture[]} [fresh] those that nobody has uploaded yet
 */
export function sheetHtml(name, pictures, art = {}, fresh = pictures) {
  const cells = pictures.map((one, k) => {
    const { name: its, png, width, height } = one;
    const tints = [...new Set(Object.values(art).filter(({ picture, tint }) => picture === its && tint !== null).map(({ tint }) => tint))];
    const colours = tints.length > 0 ? `<br>white, drawn in ${tints.join(", ")}` : "";
    const filter = tints.length > 0 ? `<svg width="0" height="0"><filter id="tint${k}" color-interpolation-filters="sRGB"><feFlood flood-color="${tints[0]}"/><feComposite in2="SourceAlpha" operator="in"/></filter></svg>` : "";
    return `<figure>${filter}<div><img${filter && ` style="filter:url(#tint${k})"`} src="data:image/png;base64,${png.toString("base64")}"></div><figcaption>${fresh.includes(one) ? "<b>new</b> " : ""}${its}<br>${width}x${height} px${colours}</figcaption></figure>`;
  });
  return `<style>body{margin:16px;font:14px Arial;display:flex;flex-wrap:wrap;align-items:flex-start;align-content:flex-start;gap:16px;background:#fff}h1{width:100%;margin:0;font-size:20px;line-height:24px}figure{margin:0;padding:8px;border:1px solid #ccc}svg{position:absolute}
    div{width:fit-content;padding:8px;background:repeating-conic-gradient(#888 0 25%,#aaa 0 50%) 0 0/16px 16px}img{display:block;max-width:340px}figcaption{max-width:356px}</style><h1>${name}: ${pictures.length} picture${pictures.length > 1 ? "s" : ""}, ${fresh.length} new</h1>${cells.join("\n")}`;
}

async function drawSheet(page, ...what) {
  await page.goto("about:blank");
  await page.resize(1200, 800);
  await page.eval(`document.documentElement.innerHTML = ${JSON.stringify(sheetHtml(...what))}; Promise.all([...document.images].map((img) => img.decode())).then(() => 1)`);
  const height = await page.eval("document.documentElement.scrollHeight");
  return Buffer.from((await page.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1200, height, scale: 1 }, captureBeyondViewport: true })).data, "base64");
}

/** The plan in a folder, null when there is none that can be read. */
function planIn(folder) {
  try {
    return JSON.parse(readFileSync(join(folder, "plan.json"), "utf8"));
  } catch {
    return null;
  }
}

/** What that plan made of each element that has a picture, for cutAll. */
function earlierArt(folder, plan) {
  const fileOf = (picture) => join(folder, "art", `${picture}.png`);
  const made = Object.entries(plan?.art ?? {}).filter(([, { picture }]) => existsSync(fileOf(picture)));
  return new Map(made.map(([name, { picture, ...about }]) => [name, { ...about, png: readFileSync(fileOf(picture)) }]));
}

/** A hash of all that would be built, with the pictures' names for their ids. */
const treesHash = (trees, pictures) => sha256(JSON.stringify(trees.map((tree) => toNodes(tree, Object.fromEntries(pictures.map(({ name }) => [name, name]))))));

const partsOf = (tree) => [tree, ...tree.children.flatMap(partsOf)];

/**
 * Reads and converts the pages. With `errors` there is nothing to build, and no picture was written.
 * @param {{ page: string, desktop: string | null, name?: string, apply: boolean }} a
 */
async function convert(a, families) {
  return withBrowser(async (browser) => {
    const page = await browser.newPage({ width: 1280, height: 720 });
    // The phone page last: the pictures are cut out of it.
    const desktop = a.desktop && await readPage(page, a.desktop, "desktop");
    const phone = await readPage(page, a.page, "phone");
    const name = a.name ?? (await page.eval("document.title")).replace(/[^A-Za-z0-9]/g, "").replace(/^\d+/, "").slice(0, 50);
    if (!name) throw new Error("the page's title has no letters (A to Z) for a name: give the GUI a name, with `name`");
    const pages = desktop ? [phone, desktop] : [phone];
    const sizes = pages.map(({ kind, screen }) => ({ kind, width: Math.round(screen[2]), height: Math.round(screen[3]) }));
    const read = { name, folder: join(dirname(a.page), "roblox", name), sizes, console: [...new Set(pages.flatMap((one) => one.console))], trees: [], pictures: [], listed: [], fresh: [], refused: [], sheet: null };
    // Before a picture is cut: the pictures' files have the page's names, and one of these can be a path.
    const wrong = pages.flatMap(({ kind, errors }) => errors.map((error) => `${kind} page: ${error}`));
    // On a screen with no size everything has another place, and none of it is worth a remark.
    if (wrong.length > 0 || sizes.some(({ width, height }) => width === 0 || height === 0)) return { ...read, errors: [...wrong, ...screenErrors(pages)] };
    const plan = planIn(read.folder);
    if (a.apply && (plan?.page !== a.page || plan.desktop !== a.desktop)) throw new Error("these pages have no plan: run it without apply first");

    const groups = artGroups(phone, styleAll(phone, families), desktop);
    const cut = await cutAll(page, groups, earlierArt(read.folder, plan));
    const { trees, listed, errors: more } = convertPages({ phone, desktop, families, art: cut.art, name });
    const errors = [...cut.errors, ...more];
    if (errors.length > 0) return { ...read, listed, errors };
    const used = new Set(trees.flatMap(partsOf).map(({ props }) => props.Image?.replace(/^art:/, "")));
    const pictures = cut.pictures.filter((one) => used.has(one.name)).map((one) => ({ ...one, width: one.png.readUInt32BE(16), height: one.png.readUInt32BE(20), sha256: sha256(one.png) }));
    const tree = treesHash(trees, pictures);
    if (a.apply) {
      const isPlanned = (one) => plan.pictures.some(({ name: its, sha256: hash }) => its === one.name && hash === one.sha256);
      if (!pictures.every(isPlanned) || tree !== plan.tree) throw new Error("the page changed since the plan: run it without apply, and if its look changed, show the user the page again before you apply");
    }
    const made = groups.map(({ name: element, root }) => [element, cut.art.get(root)]).filter(([, one]) => one && used.has(one.picture));
    const art = Object.fromEntries(made.map(([element, { picture, outset, tint, slice }]) => [element, { picture, outset, tint, slice }]));
    const done = { ...read, trees, tree, pictures, art, listed, errors };
    if (a.apply || pictures.length === 0) return done;
    const uploads = uploadsIn(join(dirname(read.folder), "images.json"), pictures);
    const fresh = pictures.filter((one) => Object.keys(uploads[one.sha256] ?? {}).length === 0);
    const refused = pictures.filter((one) => Object.values(uploads[one.sha256] ?? {}).some((entry) => entry.refused));
    return { ...done, fresh, refused, sheet: await drawSheet(page, name, pictures, art, fresh) };
  });
}

/** Writes the plan's files. Returns the art sheet's path, null for a page without pictures. */
function savePlan({ page, desktop }, { name, folder, tree, pictures, art, sheet }, found) {
  mkdirSync(pictures.length > 0 ? join(folder, "art") : folder, { recursive: true });
  for (const one of pictures) writeFileSync(join(folder, "art", `${one.name}.png`), one.png);
  const file = join(folder, "art-sheet.png");
  if (sheet) writeFileSync(file, sheet);
  else rmSync(file, { force: true });
  const plan = { page, desktop, name, tree, ...found, pictures: pictures.map(({ png, ...one }) => one), art };
  writeFileSync(join(folder, "plan.json"), `${JSON.stringify(plan, null, 1)}\n`);
  return sheet && file;
}

/**
 * What the answer says of the lists, and all of them in a file where that leaves something out.
 * @param {string} folder the page's own @param {{ listed: object[], screens?: object[] }} lists
 */
function remarksOf(folder, lists) {
  const file = join(folder, "remarks.txt");
  const short = Object.entries(lists).map(([key, list]) => shortened(key, list.map(({ elements, ...one }) => one)));
  const isCut = Object.values(lists).some((list) => list.length > SHOWN || list.some(({ elements }) => elements));
  if (!isCut) rmSync(file, { force: true });
  else {
    const lineOf = ({ element, elements = [], what, todo, screens }) => [`${element}: ${what}${screens ? ` (${screens.join(", ")})` : `: ${todo}`}`, ...elements.map((one) => `    ${one}`)].join("\n");
    mkdirSync(folder, { recursive: true });
    replaceFile(file, Object.entries(lists).filter(([, list]) => list.length > 0).map(([key, list]) => `${key}\n\n${list.map(lineOf).join("\n")}\n`).join("\n"));
  }
  return { ...Object.assign({}, ...short), ...(isCut && { remarks_file: file }) };
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value) => typeof value === "string" && /^\d+$/.test(value);
/** What the fields of an upload hold. */
const FIELDS = new Map([["sent", (value) => value === true], ["operation", (value) => typeof value === "string" && value !== ""], ["decal", isId], ["image", isId], ["refused", (value) => value === true]]);
/** An owner as images.json has it. `uploadAsset` sends every type but "Group" as a user, and the setting can be in small letters. */
const keyOf = ({ type, id }) => `${type === "Group" ? "Group" : "User"}:${id}`;
const isOwner = (key) => /^(User|Group):\d+$/i.test(key);
const isUpload = (entry) => isObject(entry) && Object.keys(entry).length > 0 && Object.entries(entry).every(([field, value]) => FIELDS.get(field)?.(value));
const isEntry = ([hash, owners]) => /^[\da-f]{64}$/.test(hash) && isObject(owners) && Object.entries(owners).every(([owner, entry]) => isOwner(owner) && isUpload(entry));

/**
 * What images.json says: by a picture's sha256 and by who owns it in Roblox, how far its upload is. `sent`: it was on its
 * way, and nothing says yet whether it came through. `operation`: Roblox has it. `refused`: it said no to that
 * one, and only the user can send it again. `decal`, `image`: its ids there. Users write lines of it by hand, and one in a wrong form
 * would read as not uploaded: it is an error.
 * @param {string} file @param {{ name: string, sha256: string }[]} [pictures] the page's, for their names in that error
 */
export function uploadsIn(file, pictures = []) {
  if (!existsSync(file)) return {};
  let uploads;
  try {
    uploads = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} can't be read (${error.message}): it says what is uploaded already, so put it right first`);
  }
  const lineOf = ([hash, said]) => {
    const names = pictures.filter((one) => one.sha256 === hash).map(({ name }) => name);
    return `"${hash}"${names.length > 0 ? ` (${names.join(", ")})` : ""}: ${JSON.stringify(said)}`;
  };
  const wrong = isObject(uploads) ? Object.entries(uploads).filter((entry) => !isEntry(entry)).map(lineOf) : [JSON.stringify(uploads)];
  if (wrong.length > 0) throw new Error(`${file} is in a wrong form: ${wrong.join("; ")}. The right one is "<sha256>": {"User:<id>": {"decal": "<its asset id>"}}, with "Group:<id>" for a group: it says what is uploaded already, so put it right first`);
  // An earlier convert wrote the creator type in the letters of its setting.
  const cased = (owner) => owner[0].toUpperCase() + owner.slice(1).toLowerCase();
  return Object.fromEntries(Object.entries(uploads).map(([hash, owners]) => [hash, Object.fromEntries(Object.entries(owners).map(([owner, entry]) => [cased(owner), entry]))]));
}
/** How often a file is tried, and after how many renames it is written over instead. */
const REPLACE = { tries: 20, renames: 5, waitMs: 50 };
/** Puts a whole new file in the place of another: one that is cut short would lose what is uploaded. */
function replaceFile(file, text) {
  const next = `${file}.tmp`;
  for (let tries = 1; ; tries += 1) {
    try {
      if (tries <= REPLACE.renames) {
        writeFileSync(next, text);
        return renameSync(next, file);
      }
      writeFileSync(file, text);
      break;
    } catch (error) {
      // Windows refuses it while another program, such as a virus scanner, has the file open. Writing over it needs less than a rename.
      if (tries === REPLACE.tries || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, REPLACE.waitMs);
    }
  }
  try {
    rmSync(next, { force: true });
  } catch {} // the next note writes it anew
}
/** Puts how far one is in it, or takes that out. It reads the file anew: another page's convert can have written to it. */
function noteUpload(file, hash, owner, entry) {
  const { [hash]: { [owner]: had, ...others } = {}, ...uploads } = uploadsIn(file);
  if (entry || Object.keys(others).length > 0) uploads[hash] = { ...others, ...(entry && { [owner]: entry }) };
  replaceFile(file, `${JSON.stringify(uploads, null, 1)}\n`);
}

/** What the broker or the plugin says of an error. */
const saidOf = ({ error, message, hint }) => [message ?? error, hint].filter(Boolean).join(". ");

const AGAIN = "call ui convert again with the same arguments: it goes on from here, and uploads nothing twice";

/**
 * The image ids of the pictures, by name, with those uploaded that aren't yet. An `answer` instead when there is one
 * missing. Each step is noted at once, so the next call goes on where this one stops. One apply at a time does this for an
 * images.json: a client that got no answer in time calls again while the first call is still uploading.
 * @param {{ name: string, folder: string, pictures: Picture[] }} read
 * @param {boolean} mayUpload
 * @param {Uploader} uploader
 * @param {number} turnMs how long to wait for another apply's uploads
 * @param {() => void} onUploaded called for each picture that went up
 * @returns {Promise<{ images: Record<string, string> } | { answer: object }>}
 */
async function imagesOf(read, mayUpload, uploader, turnMs, onUploaded) {
  const file = join(dirname(read.folder), "images.json");
  const key = keyOf(uploader.owner);
  if (!isOwner(key)) throw new Error(`nothing was built: ROBLOX_OPEN_CLOUD_CREATOR_ID is "${uploader.owner.id}", and has to be a number: the id of the user or the group`);
  const uploads = uploadsIn(file, read.pictures);
  const lock = `${file}.lock`;
  // With nothing left to do there is no turn to wait for.
  const release = read.pictures.every((one) => uploads[one.sha256]?.[key]?.image) ? () => {} : await waitForLock(lock, turnMs);
  if (!release) {
    return { answer: {
      ok: false, error: "nothing was built: another ui convert is uploading pictures of a page in this folder: an earlier call that gave no answer can still be at it",
      next: `wait a minute, then ${AGAIN}. Only if ${file} hasn't changed for 10 minutes, delete ${lock} first`,
    } };
  }
  try {
    return await bringUp(read, mayUpload, uploader, file, key, onUploaded);
  } finally {
    release();
  }
}

/** The work of imagesOf, once it is this apply's turn. */
async function bringUp({ name, pictures }, mayUpload, { owner, upload, resume, imageOf }, file, key, onUploaded) {
  const had = (one) => uploadsIn(file, pictures)[one.sha256]?.[key] ?? {};
  const namesOf = (list) => list.map((one) => one.name);
  /** Those that Roblox said no to in an earlier call. `upload: true` isn't the yes to one of these: the answer that told of it can have been lost. */
  const refused = pictures.filter((one) => had(one).refused);
  const missing = (list) => stop({
    error: `${list.length} picture${list.length > 1 ? "s aren't" : " isn't"} on Roblox yet, and would be uploaded as ${owner.type} ${owner.id}'s: ${namesOf(list).join(", ")}`,
    next: "if the user approved this page, pass upload: true: their yes covers its pictures. If not, show them the page first",
  });
  const images = {};
  const without = [];
  /** Those whose upload Roblox doesn't know any more: another one could make a second picture, so that is the user's to say. */
  const lost = [];
  /** The same for those that were sent, with no word of Roblox's. */
  const unsure = [];
  /** What to do about such a one. Roblox has 50 letters of a name. */
  const lookFor = (one) => `look for "${`${name} ${one.name}`.slice(0, 50)}" in your creations on Roblox first. If it is there, put "${key}": {"decal":"<its asset id>"} under "${one.sha256}" in ${file}; only if it isn't there, take "${key}" out from under that. Then call ui convert again with the same arguments`;
  /** What to do about those that Roblox refused. */
  const tellOf = (list) => `tell the user that Roblox refused ${namesOf(list).join(", ")}. Change ${list.length > 1 ? "them" : "it"} on the page. Or, only if they agree to send the same ${list.length > 1 ? "ones" : "one"} again, take "${key}" out from under ${list.map((one) => `"${one.sha256}"`).join(", ")} in ${file}, and call ui convert again with the same arguments`;
  /** What the pictures that were left out so far need. */
  const leftOut = () => [
    ...(refused.length > 0 ? [{ error: `Roblox refused ${namesOf(refused).join(", ")} before`, next: tellOf(refused) }] : []),
    ...(lost.length > 0 ? [{
      error: `Roblox doesn't know the upload of ${namesOf(lost).join(", ")} any more (HTTP 404)`,
      next: `look for ${namesOf(lost).join(", ")} in your creations on Roblox, as ${name} and the picture's name, and only if there is none take "${key}" out of ${lost.map((one) => `"${one.sha256}"`).join(", ")} in ${file}: the next call with upload: true uploads it again`,
    }] : []),
    ...(unsure.length > 0 ? [{
      error: `${namesOf(unsure).join(", ")} ${unsure.length > 1 ? "were" : "was"} sent before, and Roblox didn't say that it has ${unsure.length > 1 ? "them: they" : "it: it"} can be there all the same`,
      next: unsure.map(lookFor).join("; "),
    }] : []),
    ...(without.length > 0 ? [{
      error: `uploaded, but there is no image id yet for ${without.length} of the pictures: ${without.join(", ")}`,
      next: `wait a minute, then ${AGAIN}. If a picture gives the same reason again, tell the user instead of trying on`,
    }] : []),
  ];
  /** The answer when there is no build, with what was left out before. */
  const stop = ({ error, next, ...more }) => ({ answer: { ok: false, error: [error, ...leftOut().map((one) => one.error)].join("; "), ...more, next: [next, ...leftOut().map((one) => one.next)].join("; ") } });
  const unsent = pictures.filter((one) => Object.keys(had(one)).length === 0);
  if (unsent.length > 0 && !mayUpload) return missing(unsent);

  for (const [k, one] of pictures.entries()) {
    const note = (entry) => noteUpload(file, one.sha256, key, entry);
    if (refused.includes(one)) continue;
    let { sent, operation, decal, image } = had(one);
    if (sent && !operation && !decal && !image) {
      unsure.push(one);
      continue;
    }
    /** An upload that Roblox has taken and images.json doesn't have. */
    let unnoted = null;
    try {
      if (operation && !decal && !image) {
        try {
          decal = (await resume(operation)).assetId;
        } catch (error) {
          if (error.status === 404) {
            lost.push(one);
            continue;
          }
          throw error;
        }
      }
      if (!decal && !image) {
        // Before it goes: this process can end while it is on its way.
        note({ sent: true });
        operation = null;
        decal = (await upload({ filePath: `${one.name}.png`, displayName: `${name} ${one.name}`, bytes: one.png }, (id) => {
          unnoted = String(id);
          note({ operation: unnoted });
          [operation, unnoted] = [unnoted, null];
        }).catch((error) => {
          // It never left, or Roblox refused it.
          if (!operation && !unnoted && !error.unanswered) note(null);
          throw error;
        })).assetId;
        onUploaded();
      }
      if (!image) {
        const known = { ...(operation && { operation }), decal };
        note(known);
        const found = await imageOf(decal);
        ({ image } = found);
        if (image) note({ ...known, image });
        else without.push(`${one.name} (${saidOf(found)})`);
      }
    } catch (error) {
      // After any other error the upload can still come through.
      if (error.failed && !unnoted) note({ operation, refused: true });
      if (unnoted) {
        return stop({
          error: `nothing was built: ${one.name}: its upload has started as operation ${unnoted}, and that couldn't be noted: ${error.message}`,
          next: `see that ${file} can be read and written (another program can have it open), and put "${key}": ${JSON.stringify({ operation: unnoted })} under "${one.sha256}" in ${file}. Only then call ui convert again with the same arguments: without that line ${one.name} can go up a second time`,
        });
      }
      const left = namesOf(pictures.slice(k).filter((other) => !had(other).decal && !had(other).image));
      if (error.unanswered) {
        return stop({
          error: `nothing was built: ${one.name}: it was sent, and Roblox didn't say that it has it: it can be there all the same (${error.message})`, left,
          next: lookFor(one),
        });
      }
      return stop({
        error: `nothing was built: ${one.name}: ${error.message}`, left,
        next: error.failed ? tellOf([one]) : `${error.status >= 400 && error.status !== 429 ? "tell the user what Roblox said. Once that is put right, " : ""}${AGAIN}. How far each upload is: ${file}`,
      });
    }
    if (image) images[one.name] = `rbxassetid://${image}`;
  }
  const problems = leftOut();
  if (problems.length > 0) return { answer: { ok: false, error: `nothing was built: ${problems.map(({ error }) => error).join("; ")}`, next: problems.map(({ next }) => next).join("; ") } };
  return { images };
}

/** A value in a sentence: Studio keeps 0.7 as 0.699999988079071. */
const shown = (value) => JSON.stringify(value, (_, one) => (typeof one === "number" ? Number(one.toFixed(4)) : one));
/** An edit of kit_build's, as a sentence. */
const editLine = ({ path, prop, kit, now }) => ({ "(added)": `${path} was added, or is a copy`, "(removed)": `${path} was deleted, renamed or moved` }[prop]
  ?? (prop.startsWith("(") ? `${path} has the ${prop.slice(1, -1)}${now === undefined ? "" : ` (${shown(now)})`}, which the converter didn't give it` : `${path}.${prop} is ${shown(now)}, and was built as ${shown(kit)}`));

const failed = (result) => new Error(`nothing was built: ${saidOf(result).replace(/^nothing was built: /, "")}`);

/**
 * Which page a GUI is from, for the place to keep: two pages can have one file name. It is the path in its repository, so
 * that every checkout gives the same and the place holds no folder of the user's; in none, its name and a hash of its path.
 * @param {string} page
 */
export function pageId(page) {
  const file = realpathSync.native(page);
  const home = existsSync(homedir()) ? realpathSync.native(homedir()) : null;
  const isRepo = (folder) => folder !== home && existsSync(join(folder, ".git"));
  let root = dirname(file);
  while (!isRepo(root) && dirname(root) !== root) root = dirname(root);
  return isRepo(root) ? relative(root, file).replaceAll("\\", "/") : `${basename(file)} (${sha256(file).slice(0, 8)})`;
}

/** The trees as the roots that kit_build makes. @param {Record<string, string>} images */
const rootsOf = ({ page, parent = "StarterGui", replace }, trees, images) => trees.map((tree) => ({ container: parent, name: tree.name, replace: replace ? true : "if-unedited", nodes: toNodes(tree, images, pageId(page)) }));

/** What Studio says before a build. An error when it can't build this. @param {Send} send @param {object[]} [roots] with these: what of the place is in their way */
async function probeOf(send, roots) {
  const probe = await send("kit_probe", roots ? { roots } : {}, WAIT.probe);
  if (probe.error) throw failed(probe);
  if (!probe.makers || (roots && !probe.conflicts)) throw new Error(OLD_PLUGIN);
  return probe;
}

const editsFile = (folder) => join(folder, "edits.txt");

/** The answer when GUIs that are there can't be replaced, with every edit in a file. */
function refusalOf(conflicts, folder) {
  const file = editsFile(folder);
  const issues = conflicts.map((one) => conflictIssue(one, "ui convert"));
  const edits = conflicts.filter((one) => !isForeign(one)).flatMap((one) => one.edits).filter(({ prop }) => prop !== "(other page)").map(editLine);
  if (edits.length > 0) writeFileSync(file, `${edits.join("\n")}\n`);
  return { ok: false, error: issues.map(({ say }) => say).join("; "), next: [...new Set(issues.map(({ next }) => next))].join("; "), ...(edits.length > 0 && { ...shortened("edits", edits), edits_file: file }) };
}

/** Builds the trees in Studio: all of them, or none. @param {Record<string, string>} images @param {Send} send */
async function build(a, { folder, trees }, images, send) {
  const probe = await probeOf(send);
  // The theme is the UI kit's, and kit_build writes it: the place keeps its own.
  const built = await send("kit_build", { theme: probe.theme, roots: rootsOf(a, trees, images) }, WAIT.build);
  if (built.timed_out || built.delivered) throw new Error(`the GUI may or may not be built: ${saidOf(built)}: look with explore before you try again`);
  if (built.error) throw failed(built);
  return built.ok ? { ok: true, made: built.made } : refusalOf(built.conflicts, folder);
}

/** Where in Studio the buttons are that have no picture. */
function barePaths(node, path) {
  const kids = node.children.flatMap((kid) => barePaths(kid, `${path}.${kid.name}`));
  return node.class === "ImageButton" && !node.props.Image ? [path, ...kids] : kids;
}

/** What ui_lint finds in the made GUIs, on all its screens. @param {string[]} made @param {import("./spec.mjs").TreeNode[]} trees what each was made of @param {Send} send */
async function lintOf(made, trees, send) {
  const found = [];
  const problems = [];
  let total = 0;
  // It reads a ScreenInsets that the converter always sets; checkScreens has looked under the top bar itself.
  const counts = (code) => code !== "screen_insets";
  for (const [k, path] of made.entries()) {
    const linted = await send("ui_lint", { path, screens: ["all"] }, WAIT.lint);
    if (linted.error) {
      problems.push(`${path} wasn't linted: ${saidOf(linted)}`);
      continue;
    }
    // A button is an ImageButton, with a picture or without.
    const bare = new Set(barePaths(trees[k], path));
    const kept = linted.issues.filter((one) => counts(one.issue) && !(one.issue === "empty_image" && bare.has(one.path)));
    found.push(...kept);
    // It lists 60 at most, and counts them all.
    for (const [code, n] of Object.entries(linted.counts)) {
      if (counts(code)) total += code === "empty_image" ? Math.max(n - bare.size, kept.filter(({ issue }) => issue === code).length) : n;
    }
  }
  if (problems.length === made.length) return { lint: null, lint_problem: problems.join("; ") };
  return { lint: found.slice(0, SHOWN), ...(total > SHOWN && { more_lint: total - SHOWN }), ...(problems.length > 0 && { lint_problem: problems.join("; ") }) };
}

/**
 * Draws each page beside what was built, into the page's folder: all of them, or none and why.
 * @param {{ page: string, desktop: string | null }} a @param {string[]} made @param {Send} send
 * @returns {Promise<{ shown: { label: string, file: string, png: Buffer }[] } | { problem: string }>}
 */
async function compare(a, { folder, sizes }, made, send) {
  const fileOf = (kind) => join(folder, `compare-${kind}.png`);
  try {
    for (const kind of ["phone", "desktop"]) rmSync(fileOf(kind), { force: true });
    const views = [];
    for (const size of sizes) {
      const { tiles, problem } = await studioTiles(send, { paths: made, width: size.width, height: size.height, backdrop: BACKDROP });
      if (problem) return { problem };
      views.push({ ...size, tiles, backdrop: BACKDROP, file: { phone: a.page, desktop: a.desktop }[size.kind] });
    }
    const drawn = await withBrowser(async (browser) => {
      const page = await browser.newPage({ width: 1280, height: 720 });
      const pngs = [];
      for (const view of views) pngs.push(await drawCompare(page, view));
      return pngs;
    });
    return { shown: views.map(({ kind }, k) => {
      writeFileSync(fileOf(kind), drawn[k]);
      return { label: `compare-${kind}.png`, file: fileOf(kind), png: drawn[k] };
    }) };
  } catch (error) {
    // The GUI is there all the same.
    return { problem: `the pictures couldn't be drawn: ${error.message}: call ui convert again with the same arguments` };
  }
}

/** The parts that the page has closed: no picture shows them. */
const closedIn = (tree) => (tree.props.Enabled === false || tree.props.Visible === false ? [tree.name] : tree.children.flatMap(closedIn));

/**
 * Runs the action.
 * @param {{ page: string, desktop?: string, name?: string, parent?: string, apply?: boolean, upload?: boolean, replace?: boolean }} args
 * @param {{ send?: Send | null, uploader?: (() => Promise<Uploader | { problem: object }>) | null, families?: import("./fonts.mjs").Families, turnMs?: number }} [deps]
 *   `send` reaches the Studio of this call, and `uploader` opens one for its place; a plan needs neither. `families`: the
 *   installed Studio's, unless given. `turnMs`: how long an apply waits for another one's uploads
 * @returns {Promise<{ answer: object, pictures: { label: string, png: Buffer }[] }>}
 */
export async function runConvert(args, { send = null, uploader = null, families, turnMs = TURN_MS } = {}) {
  /** Said in every answer: they are on somebody's account now, also when nothing was built. */
  let uploaded = 0;
  const say = (answer, shown = []) => ({ answer: { ...answer, ...(uploaded > 0 && { uploaded }) }, pictures: shown });
  const refused = (error) => say({ ok: false, error });
  const problem = fileProblem("page", args.page) ?? (args.desktop ? fileProblem("desktop", args.desktop) : null) ?? (args.name === undefined ? null : nameError("name", args.name));
  if (problem) return refused(problem);
  const a = { ...args, page: resolve(args.page), desktop: args.desktop ? resolve(args.desktop) : null };
  try {
    const read = await convert(a, families ?? loadFamilies());
    const { name, errors, trees, pictures } = read;
    const logged = read.console.map((line) => line.split("\n", 1)[0].slice(0, LOGGED.letters));
    const console = logged.length > 0 && shortened("console", logged, LOGGED.lines);
    if (errors.length > 0) {
      return say({ ok: false, name, errors, ...remarksOf(read.folder, { listed: read.listed }), ...console, next: "fix these on the page, show the user the page again if its look changed, then plan again" });
    }
    const found = { instances: trees.flatMap(partsOf).length, listed: read.listed, screens: faultsOf(checkScreens(trees, a.desktop !== null)) };
    const about = {
      name, instances: found.instances, ...remarksOf(read.folder, { listed: found.listed, screens: found.screens }), errors, ...console,
      ...(a.desktop === null && { desktop: "desktop not proven: there is no desktop page, so nothing proves how this looks on a desktop" }),
    };
    if (!a.apply) {
      const sheet = savePlan(a, read, found);
      const [fresh, refused] = [read.fresh.length, read.refused.map((one) => one.name)];
      const others = pictures.length > fresh ? ` (${fresh > 0 ? "the others do too" : "all of them do"} if this place has another owner than they have)` : "";
      const goesUp = pictures.length > 0 ? ` and that ${fresh > 1 ? `${fresh} new pictures go` : `${fresh || "no"} new picture goes`} up${others}` : "";
      const again = refused.length > 0 ? `. Roblox refused ${refused.join(", ")} before: tell the user, and change ${refused.length > 1 ? "them" : "it"} on the page, or do what that call says` : ", with no other question";
      const show = `if the user hasn't approved this page yet, show it to them in a browser, and tell them what is listed${goesUp}; once they have, call ui convert again with the same arguments${pictures.length > 0 ? `, apply: true and upload: true${again}` : " and apply: true"}`;
      return say({
        ok: true, ...about, pictures: pictures.length, new_pictures: read.fresh.length, art_sheet: sheet,
        next: found.screens.length > 0 ? `fix what \`screens\` says on the page and plan again. When nothing is left there but what the user accepts: ${show}` : show,
      });
    }
    // Of an earlier refusal; now, as a file that can't be removed must not hide that it was built.
    rmSync(editsFile(read.folder), { force: true });
    let images = {};
    if (pictures.length > 0) {
      // Before anything goes up, as that can't be taken back. kit_build looks again: the place can change meanwhile.
      const { conflicts } = await probeOf(send, rootsOf(a, trees.map((tree) => ({ ...tree, children: [] })), {}));
      if (conflicts.length > 0) return say(refusalOf(conflicts, read.folder));
      const opened = await uploader();
      if (opened.problem) return say({ ...opened.problem, ok: false });
      const found = await imagesOf(read, a.upload === true, opened, turnMs, () => (uploaded += 1));
      if (found.answer) return say(found.answer);
      ({ images } = found);
    }
    const built = await build(a, read, images, send);
    if (!built.ok) return say(built);
    const lint = await lintOf(built.made, trees, send);
    const { shown = [], problem } = await compare(a, read, built.made, send);
    const closed = trees.flatMap(closedIn).map((part) => `${part}: closed on the page: show it there to check it`);
    return say({
      ...built, ...about, art: pictures.length, ...lint,
      ...(problem ? { pictures: null, picture_problem: problem, next: "there is no picture of Studio beside the page: don't call it a match" } : {
        pictures: shown.map(({ file }) => file), ...(closed.length > 0 && shortened("not_in_pictures", closed)),
        next: "each picture has the page above and Studio below: look at both before you call it a match",
      }),
    }, shown.map(({ label, png }) => ({ label, png })));
  } catch (error) {
    return refused(error.message);
  }
}
