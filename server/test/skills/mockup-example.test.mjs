// The example of skills/mocking-up-game-ui is a page pair that `ui convert` builds, and converting.md says what it lists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withBrowser } from "../../lib/htmlui/browser.mjs";
import { loadFamilies } from "../../lib/htmlui/fonts.mjs";
import { runConvert } from "../../lib/htmlui/index.mjs";
import { readPage } from "../../lib/htmlui/read.mjs";
import { fixture, fontFace, skip } from "../htmlui/page.mjs";

const SKILL = fileURLToPath(new URL("../../../skills/mocking-up-game-ui/", import.meta.url));

/** The example in a folder of its own, with a font of this machine in place of Google's: no network. */
function example() {
  const folder = mkdtempSync(join(tmpdir(), "mockup-example-"));
  cpSync(join(SKILL, "example"), folder, { recursive: true });
  return ["lobby-phone.html", "lobby.html"].map((name) => {
    const file = join(folder, name);
    const html = readFileSync(file, "utf8");
    const own = html.replace(/<link [^>]*fonts\.googleapis\.com[^>]*>/, `<style>${fontFace("Montserrat")}</style>`);
    assert.notEqual(own, html, `${name} loads its font with a Google Fonts link`);
    writeFileSync(file, own);
    return file;
  });
}

test("the skill's example converts", { skip }, async () => {
  const [page, desktop] = example();
  const { answer } = await runConvert({ page, desktop, name: "Lobby" }, { families: loadFamilies(fixture("families")) });
  assert.deepEqual([answer.ok, answer.errors], [true, []]);

  const plan = JSON.parse(readFileSync(join(page, "..", "roblox", "Lobby", "plan.json"), "utf8"));
  assert.deepEqual(plan.screens, []);
  const listed = plan.listed.map(({ element, what, todo }) => `${element}: ${what}: ${todo}`);
  assert.deepEqual(listed.filter((line) => /not measured/.test(line)), []);
  const told = /<!-- the example's list -->\s*```text\n([\s\S]*?)\n```/.exec(readFileSync(join(SKILL, "converting.md"), "utf8"));
  assert.ok(told, "converting.md has the list");
  assert.deepEqual(listed, told[1].split("\n"));
});

test("the example's phone page has letters of 17 px and buttons of 52 px or more", { skip }, async () => {
  const [page] = example();
  const { nodes } = await withBrowser(async (browser) => readPage(await browser.newPage({ width: 844, height: 390 }), page, "phone"));
  const drawn = nodes.filter((node) => !node.mock);
  const texts = drawn.filter((node) => node.textBox);
  const buttons = drawn.filter((node) => node.button);
  assert.ok(texts.length > 15 && buttons.length > 5, `${texts.length} texts, ${buttons.length} buttons`);
  assert.deepEqual(texts.filter((node) => Number.parseFloat(node.style["font-size"]) * node.zoom < 17).map((node) => node.text), []);
  assert.deepEqual(buttons.filter((node) => Math.min(node.box[2], node.box[3]) < 52).map((node) => node.ui), []);
});

test("the example has room for two digits in both counts, and its window is clear of the run bar", { skip }, async () => {
  const files = example();
  for (const [k, file] of files.entries()) {
    const html = readFileSync(file, "utf8");
    const full = html.replace(/(data-ui="(?:Humans|Bots)Left"[^>]*>)\d</g, (_, start) => `${start}12<`);
    assert.notEqual(full, html);
    writeFileSync(file, full);
    const [width, height, kind] = [[844, 390, "phone"], [1280, 720, "desktop"]][k];
    const { nodes } = await withBrowser(async (browser) => readPage(await browser.newPage({ width, height }), file, kind));
    const boxOf = (ui) => nodes.find((node) => node.ui === ui).box;
    const [left, , wide] = boxOf("NextRun");
    const [humans, bots] = ["HumansLeft", "BotsLeft"].map(boxOf);
    // the bar in the middle is drawn over both: 4 px of outline, and 9 px of shadow on its right
    const px = kind === "phone" ? 1 : 1.4;
    assert.ok(humans[0] + humans[2] <= left - 4 * px, `${kind}: HumansLeft ends at ${humans[0] + humans[2]}, NextRun starts at ${left}`);
    assert.ok(bots[0] >= left + wide + 9 * px, `${kind}: BotsLeft starts at ${bots[0]}, NextRun ends at ${left + wide}`);
    for (const box of [humans, bots]) assert.ok(box[2] >= 34 * px, `${kind}: a count is ${box[2]} px wide`);
    const bottom = Math.max(...["Humans", "Bots"].map(boxOf).map(([, y, , h]) => y + h));
    assert.ok(boxOf("CloseQuests")[1] >= bottom + 4 * px, `${kind}: CloseQuests starts at ${boxOf("CloseQuests")[1]}, the run bar ends at ${bottom}`);
  }
});

/** The ScreenGui that a node of the page is built in: the nearest `data-gui` around it, or the page's own. */
function guiOf(nodes, node) {
  for (let one = node; one; one = nodes.find(({ i }) => i === one.parent)) if (one.gui) return one.gui;
  return "Lobby";
}

test("the script in converting.md asks each ScreenGui of the example for parts that are in it", { skip }, async () => {
  const [page] = example();
  const { nodes } = await withBrowser(async (browser) => readPage(await browser.newPage({ width: 844, height: 390 }), page, "phone"));
  const [, script] = /```luau\n([\s\S]*?)\n```/.exec(readFileSync(join(SKILL, "converting.md"), "utf8"));
  const guis = Object.fromEntries([...script.matchAll(/(\w+) = playerGui:WaitForChild\("(\w+)"\)/g)].map(([, variable, gui]) => [variable, gui]));
  const asked = [...script.matchAll(/part\((\w+), "(\w+)"\)/g)].map(([, variable, ui]) => `${guis[variable]}: ${ui}`);
  assert.ok(new Set(asked.map((one) => one.split(":")[0])).size > 1, `parts of the HUD and of the window: ${asked}`);
  const there = nodes.filter((node) => node.ui).map((node) => `${guiOf(nodes, node)}: ${node.ui}`);
  assert.deepEqual(asked.filter((one) => !there.includes(one)), []);
});
