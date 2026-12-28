// Pages for the htmlui tests: the made-up shop HUD, and small ones written in the test.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findBrowser } from "../../lib/htmlui/browser.mjs";
import { decodePng } from "../../lib/studio/burst.mjs";
import { encodePng } from "../../lib/studio/png.mjs";

export const fixture = (name) => fileURLToPath(new URL(`../fixtures/htmlui/${name}`, import.meta.url));
/** For a test's options: skips it on a machine with no Chrome. */
export const skip = findBrowser() ? false : "no Chrome on this machine";
/** An @font-face that gives a font of this machine the name `family`, so a page has it with no font file. */
export const fontFace = (family) => `@font-face{font-family:"${family}";src:local("Times New Roman"),local("Liberation Serif"),local("DejaVu Serif")}`;
/** A phone page with `html` in its safe area, as a file in the temp folder. */
export function pageWith(html, css = "") {
  const file = join(mkdtempSync(join(tmpdir(), "htmlui-")), "page.html");
  writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8"><style>${fontFace("Fredoka One")}*{box-sizing:border-box}body{margin:0;font:400 16px/1 Arial}
.stage{position:relative;width:844px;height:390px}.safe{position:absolute;left:47px;top:0;width:750px;height:369px}.safe>*{position:absolute}${css}</style></head>
<body><div class="stage"><div class="safe">${html}</div></div></body></html>`);
  return file;
}
/** The colour of a picture's pixel, 0-255 each. */
export const pixelOf = ({ width, data }, x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];
/** A render of the same thing one level off, as Chrome gives now and then: half-clear pixels are clearer, others have a channel up or down. */
export function oneLevelOff(png) {
  const { width, height, data } = decodePng(png);
  for (let i = 0; i < width * height; i += 1) {
    const chance = (i * 2654435761) >>> 28;
    const k = i * 4 + (chance % 3);
    if (data[i * 4 + 3] === 255) data[k] += data[k] === 0 || (chance > 7 && data[k] < 255) ? 1 : -1;
    else if (data[i * 4 + 3] > 0) data[i * 4 + 3] -= 1;
  }
  return encodePng(width, height, data);
}
