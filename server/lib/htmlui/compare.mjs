import { requestFrames } from "../studio/viewport-capture.mjs";
import { inPage } from "./pseudos.mjs";
import { MOCK, loadPage } from "./read.mjs";

/**
 * The page beside Studio: the built GUIs, taken in Studio's own view at the page's size, and the page over them, in one
 * picture for whoever has to say whether they match.
 *
 * @typedef {import("./index.mjs").Send} Send
 * @typedef {{ x: number, y: number, width: number, height: number, png: Buffer }} Tile
 *   In page px. `width` and `height` are what its picture covers: up to a picture px more than was asked for.
 */

/** Behind the UI in both halves. */
export const BACKDROP = "#5B8C5A";
/** The height of the bar with a half's name, over each. */
export const LABEL = 28;
/** For one tile: Studio waits up to 15 s for the pictures in it. */
const TILE_MS = 60_000;
/** A tile that is too big at this many px is no matter of size. */
const SMALLEST = 100;
/** How many pictures that didn't load are named. */
const NAMED = 5;

export const OLD_PLUGIN = "the Studio plugin is older than this server: update it (gaxia-rbx-tools:setup) and reload it";

/** Why there is no picture of Studio, with what to do. */
function problemOf({ error, code, message, hint, failed = [] }) {
  const again = "then call ui convert again with the same arguments";
  if (/^unknown command/i.test(error)) return `${OLD_PLUGIN}, ${again}`;
  if (code === "CAPTURE_IN_PLAY") return `a play test is running, and Studio gives no picture then: stop it, ${again}`;
  if (code === "VIEW_NOT_READY") return `${error}: ask the user to bring the Studio window to the front, with the display on, ${again}`;
  if (code === "VIEW_CHANGED") return `Studio's view changed size while the picture was taken: leave its window as it is, ${again}`;
  if (code === "IMAGES_NOT_LOADED") {
    const names = failed.slice(0, NAMED).map(({ path, image }) => `${path} (${image})`).join(", ");
    return `Studio couldn't load ${names}${failed.length > NAMED ? ` and ${failed.length - NAMED} more` : ""}. Roblox can still be checking new pictures: wait a few minutes, ${again}. If it says the same again, tell the user`;
  }
  return `${[message ?? error, hint].filter(Boolean).join(". ")}: put that right, ${again}`;
}

/**
 * Takes a page's size of these ScreenGuis in Studio, in as many tiles as its view needs.
 * @param {Send} send
 * @param {{ paths: string[], width: number, height: number, backdrop: string }} what in page px
 * @returns {Promise<{ tiles: Tile[] } | { problem: string }>}
 */
export async function studioTiles(send, { paths, width, height, backdrop }) {
  const tiles = [];
  const most = [width, height];
  // What is left to take. The view can change between two tiles, so each says itself how much it has.
  const left = [{ x: 0, y: 0, width, height }];
  while (left.length > 0) {
    const area = left.pop();
    const { x, y } = area;
    const payload = { paths, width, height, backdrop, x, y, max_width: Math.min(area.width, most[0]), max_height: Math.min(area.height, most[1]) };
    const shot = await requestFrames(send, payload, { command: "ui_picture", timeoutMs: TILE_MS });
    if (shot.code === "TILE_TOO_BIG" && Math.max(shot.width, shot.height) > SMALLEST) {
      const longer = shot.width >= shot.height ? 0 : 1;
      most[longer] = Math.ceil([shot.width, shot.height][longer] / 2);
      left.push(area);
      continue;
    }
    if (shot.error) return { problem: problemOf(shot) };
    const [frame] = shot.frames;
    tiles.push({ x, y, width: frame.width / shot.scale, height: frame.height / shot.scale, png: Buffer.from(frame.data, "base64") });
    // The one on the right is next, then what is below: each covers the px that the tiles before it have too much.
    if (shot.height < area.height) left.push({ x, y: y + shot.height, width: area.width, height: area.height - shot.height });
    if (shot.width < area.width) left.push({ x: x + shot.width, y, width: area.width - shot.width, height: shot.height });
  }
  return { tiles };
}

/** Runs in the page: leaves the UI alone on the backdrop, and returns where the screen's corner is. */
function onlyScreen(mockClasses, backdrop) {
  const safe = document.querySelector(".safe");
  const screen = safe ?? document.querySelector(".stage");
  screen.dataset.screen = "";
  // An id a page can't have makes these count for more than the page's own rules.
  const strong = ":not(#\\0#\\0#\\0)";
  const mock = `[data-screen] :is([data-mock], ${mockClasses.map((name) => `.${name}`).join(", ")})`;
  const rest = `body, body :not([data-screen], [data-screen] *), ${mock}, ${mock} *`;
  const sheet = document.createElement("style");
  sheet.textContent = `:is(${rest})${strong}, :is(${rest})${strong}::before, :is(${rest})${strong}::after { visibility: hidden !important; }
    [data-screen]${strong} { visibility: visible !important; } html${strong} { background: ${backdrop} !important; } body${strong} { background: none !important; }`;
  // A .stage is the backdrop too.
  if (!safe) sheet.textContent += `[data-screen]${strong} { background: none !important; border-color: transparent !important; box-shadow: none !important; } [data-screen]${strong}::before, [data-screen]${strong}::after { visibility: hidden !important; }`;
  document.head.append(sheet);
  const { left, top } = screen.getBoundingClientRect();
  return { x: left + scrollX, y: top + scrollY };
}

/** In an empty page: draws both halves, each under its name. */
async function drawHalves({ page, tiles, width, height, label, backdrop, names }) {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, 2 * (label + height)];
  canvas.style.display = "block";
  document.body.style.margin = "0";
  document.body.append(canvas);
  const pen = canvas.getContext("2d");
  const pictureOf = async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  };
  pen.font = "bold 16px Arial";
  pen.textBaseline = "middle";
  for (const [k, name] of names.entries()) {
    const top = k * (label + height);
    pen.fillStyle = "#111";
    pen.fillRect(0, top, width, label);
    pen.fillStyle = "#fff";
    pen.fillText(name, 10, top + label / 2);
    pen.fillStyle = backdrop;
    pen.fillRect(0, top + label, width, height);
  }
  pen.drawImage(await pictureOf(page), 0, label);
  pen.beginPath();
  pen.rect(0, 2 * label + height, width, height);
  pen.clip();
  pen.imageSmoothingQuality = "high";
  for (const { x, y, src, width: w, height: h } of tiles) pen.drawImage(await pictureOf(src), x, 2 * label + height + y, w, h);
}

const dataUrl = (png) => `data:image/png;base64,${png.toString("base64")}`;

/**
 * One picture of the page as it was designed, tilts and all, with Studio's below it.
 * @param {object} page A page from withBrowser
 * @param {{ file: string, kind: "phone" | "desktop", tiles: Tile[], width: number, height: number, backdrop: string }} what
 * @returns {Promise<Buffer>} a PNG
 */
export async function drawCompare(page, { file, kind, tiles, width, height, backdrop }) {
  const shoot = async (clip) => Buffer.from((await page.send("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 }, captureBeyondViewport: true })).data, "base64");
  await loadPage(page, file, kind);
  const corner = await inPage(page, onlyScreen, MOCK, backdrop);
  const above = await shoot({ ...corner, width, height });
  await page.goto("about:blank");
  await page.resize(width, 2 * (LABEL + height));
  const what = { page: dataUrl(above), tiles: tiles.map(({ png, ...tile }) => ({ ...tile, src: dataUrl(png) })), width, height, label: LABEL, backdrop, names: [`The ${kind} page`, "Studio"] };
  await inPage(page, drawHalves, what);
  return shoot({ x: 0, y: 0, width, height: 2 * (LABEL + height) });
}
