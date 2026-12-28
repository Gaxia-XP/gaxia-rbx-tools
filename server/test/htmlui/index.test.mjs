import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import fs, { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createServer } from "node:net";
import os, { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openUploader } from "../../lib/assets/image-upload.mjs";
import { loadFamilies } from "../../lib/htmlui/fonts.mjs";
import { LABEL } from "../../lib/htmlui/compare.mjs";
import { pageId, runConvert, sheetHtml, uploadsIn } from "../../lib/htmlui/index.mjs";
import { sha256 } from "../../lib/htmlui/art.mjs";
import { decodePng } from "../../lib/studio/burst.mjs";
import { fakeRoblox } from "../helpers/fake-roblox.mjs";
import { FakeStudio } from "../uikit/uikit-fake-studio.mjs";
import { fixture, oneLevelOff, pageWith, pixelOf, skip } from "./page.mjs";

const { fetch } = globalThis;
globalThis.fetch = (url, init) => (String(url).startsWith("http://127.0.0.1:") ? fetch(url, init) : assert.fail(`${url} isn't on this PC`));

const families = loadFamilies(fixture("families"));
const run = async (args, send = null, uploader = null, more = {}) => (await runConvert(args, { send, uploader, families, ...more })).answer;
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
/** The folder of a page's converts. */
const own = (page, ...more) => join(dirname(page), "roblox", ...more);

/** The made-up shop, both pages, in a folder of its own. */
function shop() {
  const folder = mkdtempSync(join(tmpdir(), "htmlui-shop-"));
  cpSync(fixture("."), folder, { recursive: true });
  return { page: join(folder, "phone.html"), desktop: join(folder, "desktop.html") };
}
const PLAIN = `<div data-ui="Card" style="left:200px;top:100px;width:300px;height:120px;background:#123456"></div>
  <div data-gui="Panel" style="left:100px;top:80px;width:200px;height:200px;background:#654321"></div>`;
/** Gives a page a title. */
const titled = (page, title) => {
  writeFileSync(page, readFileSync(page, "utf8").replace("<head>", `<head><title>${title}</title>`));
  return page;
};
/** A small page without pictures, planned. */
async function planned(html = PLAIN) {
  const page = pageWith(html);
  const plan = await run({ page, name: "Hud" });
  assert.deepEqual([plan.ok, plan.errors], [true, []]);
  return page;
}
const commands = (studio) => studio.calls.map(({ cmd }) => cmd);
const builds = (studio) => commands(studio).filter((cmd) => cmd === "kit_build").length;

test("a plan writes its files beside the page and asks nothing of Studio", { skip }, async () => {
  const pages = shop();
  const answer = await run(pages, () => assert.fail("a plan sends nothing"));
  assert.deepEqual([answer.ok, answer.name, answer.errors], [true, "shopphone", []]);
  const folder = own(pages.page, "shopphone");
  assert.equal(answer.art_sheet, join(folder, "art-sheet.png"));
  assert.match(answer.next, /apply: true/);
  assert.ok(!("desktop" in answer));

  const plan = read(join(folder, "plan.json"));
  assert.ok(answer.instances > 40 && plan.instances === answer.instances);
  assert.ok(answer.pictures > 3 && plan.pictures.length === answer.pictures);
  assert.deepEqual(readdirSync(join(folder, "art")).sort(), plan.pictures.map(({ name }) => `${name}.png`).sort());
  for (const { name, width, height, sha256: hash } of plan.pictures) {
    const png = readFileSync(join(folder, "art", `${name}.png`));
    const { width: w, height: h } = decodePng(png);
    assert.deepEqual([w, h, sha256(png)], [width, height, hash], name);
  }
  // The answer is short; the plan has all of it.
  for (const list of ["listed", "screens"]) {
    assert.equal(answer[list].length, Math.min(10, plan[list].length));
    assert.equal(answer[`more_${list}`], plan[list].length > 10 ? plan[list].length - 10 : undefined);
  }
  assert.ok(answer.listed.some(({ element }) => element === "Key"), "what only the desktop page has is listed");
  const sheet = decodePng(readFileSync(answer.art_sheet));
  assert.ok(sheet.width === 1200 && new Set(sheet.data).size > 20, "the sheet shows something");
});

test("the sheet names the GUI and every picture, with its size, and says which are new", () => {
  const html = sheetHtml("Hud", [{ name: "Coins_Icon", png: Buffer.from("x"), width: 72, height: 96 }, { name: "Badge", png: Buffer.from("y"), width: 180, height: 72 }]);
  assert.match(html, /<h1>Hud: 2 pictures, 2 new<\/h1>.*<b>new<\/b> Coins_Icon<br>72x96 px.*<b>new<\/b> Badge<br>180x72 px/s);
});

test("the sheet shows a white picture in its first colour on checkered ground, and names each that it is drawn in", { skip }, async () => {
  const tag = (name, x, colour) => `<div data-ui="${name}" style="left:${x}px;top:20px;width:100px;height:50px;background:${colour};clip-path:polygon(0 6px,6px 6px,6px 0,100% 0,100% 100%,0 100%)"></div>`;
  const looks = [["One", "#20222E"], ["Two", "#C02020"], ["Three", "#20222E"], ["Four", "linear-gradient(#f00,#00f)"]];
  const page = pageWith(looks.map(([name, colour], k) => tag(name, 10 + 120 * k, colour)).join(""));
  const answer = await run({ page, name: "Tags" });
  assert.deepEqual([answer.errors, answer.pictures], [[], 2]);
  const { pictures, art } = read(join(own(page, "Tags"), "plan.json"));
  const html = sheetHtml("Tags", pictures.map((one) => ({ ...one, png: Buffer.from("x") })), art);
  assert.match(html, /One<br>300x150 px<br>white, drawn in #20222E, #C02020<\/figcaption>.*Four<br>300x150 px<\/figcaption>/s);
  // At the left of the first picture, and in it.
  const sheet = decodePng(readFileSync(answer.art_sheet));
  const checks = Array.from({ length: 40 }, (_, k) => pixelOf(sheet, 28, 75 + 3 * k).join());
  assert.deepEqual([...new Set(checks)].sort(), ["136,136,136", "170,170,170"]);
  assert.deepEqual(pixelOf(sheet, 180, 145), [0x20, 0x22, 0x2e]);
});

test("a second plan of the same page keeps its pictures, byte for byte", { skip }, async () => {
  const pages = shop();
  const { art_sheet: sheet } = await run({ ...pages, name: "Shop" });
  const pictures = () => read(join(dirname(sheet), "plan.json")).pictures;
  const first = pictures();
  await run({ ...pages, name: "Shop" });
  assert.deepEqual(pictures(), first);
});

test("a phone page alone, with no picture: what isn't proven, and what the page logged", { skip }, async () => {
  const page = titled(pageWith(`${PLAIN}<script>console.log("fine"); setTimeout(() => { throw new Error("boom"); });</script><div data-mock><img src="gone.png"></div>`), "Hud");
  const answer = await run({ page });
  assert.deepEqual([answer.ok, answer.name, answer.pictures, answer.art_sheet], [true, "Hud", 0, null]);
  assert.match(answer.desktop, /no desktop page.*nothing proves/);
  assert.equal(answer.console.length, 2);
  assert.ok(answer.console.some((line) => /gone\.png/.test(line)) && answer.console.some((line) => /^Error: boom$/.test(line)), answer.console.join(" | "));
  assert.deepEqual(readdirSync(own(page, "Hud")), ["plan.json"]);
});

test("the name that a title gives is one that `name` takes", { skip }, async () => {
  const names = [];
  for (const title of ["2048 Shop!", `9${"a".repeat(60)}`]) {
    const page = titled(pageWith(PLAIN), title);
    const { ok, name } = await run({ page });
    assert.equal(ok, true);
    assert.equal((await run({ page, name })).ok, true, name);
    names.push(name);
  }
  assert.deepEqual(names, ["Shop", "a".repeat(50)]);
});

test("a title with no letter for a name, or none: the GUI needs a name of its own", { skip }, async () => {
  for (const title of ["ร้านค้า", "404", ""]) {
    const page = titled(pageWith(PLAIN), title);
    const answer = await run({ page });
    assert.deepEqual([answer.ok, existsSync(own(page))], [false, false]);
    assert.match(answer.error, /give the GUI a name/);
    assert.equal((await run({ page, name: "Shop" })).ok, true);
  }
});

test("a plan that has something in screens says to fix that first", { skip }, async () => {
  const good = await run({ page: pageWith(PLAIN), name: "Hud" });
  const show = "if the user hasn't approved this page yet, show it to them in a browser, and tell them what is listed; once they have, call ui convert again with the same arguments and apply: true";
  assert.deepEqual([good.screens, good.next], [[], show]);
  const bad = await run({ page: pageWith('<div data-ui="Buy" data-button style="left:300px;top:200px;width:20px;height:20px;background:#fff"></div>'), name: "Hud" });
  assert.ok(bad.ok && bad.screens.length > 0);
  assert.equal(bad.next, `fix what \`screens\` says on the page and plan again. When nothing is left there but what the user accepts: ${show}`);
});

test("ten of a long list, and how many more; one fault is one line", { skip }, async () => {
  const buttons = Array.from({ length: 12 }, (_, k) => `<div data-ui="B${k}" data-button style="left:${200 + k * 40}px;top:200px;width:${20 + k}px;height:${20 + k}px;background:#fff;animation:a${k} 1s infinite"></div>`);
  const css = buttons.map((_, k) => `@keyframes a${k}{to{opacity:.5}}`).join("");
  const page = pageWith(buttons.join(""), css);
  const answer = await run({ page, name: "Hud" });
  assert.deepEqual([answer.screens.length, answer.more_screens, answer.listed.length, answer.more_listed], [10, 2, 10, 2]);
  assert.ok(answer.screens[0].screens.length > 1 && answer.screens[0].element === "B0", JSON.stringify(answer.screens[0]));
  const plan = read(own(page, "Hud", "plan.json"));
  assert.deepEqual([plan.screens.length, plan.listed.length], [12, 12]);
  // All of both is in a file, which goes once nothing is left out.
  assert.equal(answer.remarks_file, own(page, "Hud", "remarks.txt"));
  const all = readFileSync(answer.remarks_file, "utf8");
  for (const { element, what, todo } of plan.listed) assert.ok(all.includes(`${element}: ${what}: ${todo}\n`), element);
  for (const { element, what, screens } of plan.screens) assert.ok(all.includes(`${element}: ${what} (${screens.join(", ")})\n`), element);
  writeFileSync(page, readFileSync(pageWith(PLAIN), "utf8"));
  assert.equal((await run({ page, name: "Hud" })).remarks_file, undefined);
  assert.ok(!existsSync(answer.remarks_file));
});

test("a line that names some of its elements has all of them in the file, at an apply and with an error too", { skip }, async () => {
  const pegs = (colour) => Array.from({ length: 5 }, (_, k) => `<div data-ui="Peg${k}" style="left:${200 + k * 40}px;top:200px;width:30px;height:30px;background:${colour}"></div>`).join("");
  const wide = ".stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}";
  const pages = { page: pageWith(pegs("#a00")), desktop: pageWith(pegs("#0a0"), wide), name: "Hud" };
  const file = own(pages.page, "Hud", "remarks.txt");
  const check = (answer) => {
    assert.equal(answer.remarks_file, file);
    assert.deepEqual(answer.listed, [{ element: "Peg0, Peg1, Peg2 and 2 more, 5 in all", what: "looks different on the desktop page (background)", todo: "make both pages alike, or change it there from a script" }]);
    assert.match(readFileSync(file, "utf8"), /5 in all: looks different.*\n +Peg0\n +Peg1\n +Peg2\n +Peg3\n +Peg4\n/);
    rmSync(file);
  };
  check(await run(pages));
  check(await run({ ...pages, apply: true }, new FakeStudio().send));
  writeFileSync(pages.page, readFileSync(pages.page, "utf8").replace('data-ui="Peg0"', 'data-ui="Peg0" data-gui="Hud"'));
  const wrong = await run(pages);
  assert.equal(wrong.errors.length, 1);
  assert.ok(existsSync(file) && wrong.remarks_file === file);
});

test("a name on the page that is a path stops it before a file is written, at a plan and at an apply", { skip }, async () => {
  const page = pageWith('<div data-ui="../../../evil" style="left:200px;top:100px;width:60px;height:60px"><svg width="60" height="60"><rect width="60" height="60" fill="red"/></svg></div>');
  const answer = await run({ page, name: "Hud" });
  assert.equal(answer.ok, false);
  assert.match(answer.errors.join("\n"), /data-ui "\.\.\/\.\.\/\.\.\/evil": use letters/);
  assert.match(answer.next, /plan again/);
  assert.deepEqual(readdirSync(dirname(page)), ["page.html"]);
  // Planned once, and the page went wrong after.
  mkdirSync(own(page, "Hud"), { recursive: true });
  writeFileSync(own(page, "Hud", "plan.json"), JSON.stringify({ page, desktop: null }));
  const studio = new FakeStudio();
  assert.equal((await run({ page, name: "Hud", apply: true }, studio.send)).ok, false);
  assert.deepEqual([studio.calls, readdirSync(own(page, "Hud"))], [[], ["plan.json"]]);
});

test("errors of the conversion: no plan is written, and an apply sends nothing", { skip }, async () => {
  const page = await planned();
  writeFileSync(page, readFileSync(page, "utf8").replace('data-gui="Panel"', 'data-gui="Hud"'));
  const before = readFileSync(own(page, "Hud", "plan.json"), "utf8");
  const plan = await run({ page, name: "Hud" });
  assert.deepEqual([plan.ok, plan.errors.length], [false, 1]);
  assert.match(plan.errors[0], /one name/);
  assert.equal(readFileSync(own(page, "Hud", "plan.json"), "utf8"), before);
  const studio = new FakeStudio();
  assert.deepEqual((await run({ page, name: "Hud", apply: true }, studio.send)).errors, plan.errors);
  assert.deepEqual(studio.calls, []);
});

test("a page with no names and no .safe: both are said at once", { skip }, async () => {
  const page = pageWith('<div class="a" style="left:8px;top:8px;width:90px;height:40px;background:#a00">One</div>');
  writeFileSync(page, readFileSync(page, "utf8").replace('<div class="safe">', "<div>"));
  const { errors } = await run({ page, name: "Hud" });
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^phone page: the page has no data-ui names.*data-mock: div "One"$/);
  assert.equal(errors[1], "the phone page's screen is 844x390, not 750x369: put the UI in .safe");
});

test("apply before a plan, or with other pages than the plan's, is refused", { skip }, async () => {
  const studio = new FakeStudio();
  const page = pageWith(PLAIN);
  const refused = /these pages have no plan: run it without apply first$/;
  assert.match((await run({ page, name: "Hud", apply: true }, studio.send)).error, refused);
  await run({ page, name: "Hud" });
  assert.match((await run({ page, desktop: fixture("desktop.html"), name: "Hud", apply: true }, studio.send)).error, refused);
  assert.deepEqual(studio.calls, []);
});

test("apply builds every ScreenGui in one kit_build and keeps the place's theme", { skip }, async () => {
  const page = await planned();
  for (const theme of ["after-hours", null]) {
    const studio = new FakeStudio({ theme });
    const answer = await run({ page, name: "Hud", apply: true }, studio.send);
    assert.deepEqual([answer.ok, answer.made], [true, ["StarterGui.Hud", "StarterGui.Panel"]]);
    assert.deepEqual(commands(studio), ["kit_probe", "kit_build", "ui_lint", "ui_lint", "ui_picture"]);
    const { p } = studio.calls[1];
    assert.equal(p.theme, theme);
    assert.deepEqual(p.roots.map(({ container, name, replace }) => [container, name, replace]), [["StarterGui", "Hud", "if-unedited"], ["StarterGui", "Panel", "if-unedited"]]);
    assert.ok(p.roots.every(({ name, nodes }) => nodes[0].id === name && nodes[0].class === "ScreenGui" && nodes[0].attrs.GaxiaKit === "html/ScreenGui"));
    assert.equal(p.roots.reduce((sum, { nodes }) => sum + nodes.length, 0), answer.instances);
  }
});

test("apply: another parent, and replace: true", { skip }, async () => {
  const page = await planned();
  const studio = new FakeStudio({ existing: { "ReplicatedStorage.Guis.Hud": [{ path: "ReplicatedStorage.Guis.Hud.Root.Card", prop: "(removed)" }] } });
  const answer = await run({ page, name: "Hud", parent: "ReplicatedStorage.Guis", apply: true, replace: true }, studio.send);
  assert.deepEqual(answer.made, ["ReplicatedStorage.Guis.Hud", "ReplicatedStorage.Guis.Panel"]);
  assert.ok(studio.calls[1].p.roots.every(({ replace }) => replace === true));
});

test("a GUI that somebody edited is refused, with every edit as a sentence", { skip }, async () => {
  const page = await planned();
  const at = "StarterGui.Hud.Root";
  const studio = new FakeStudio({ existing: { "StarterGui.Hud": [
    { path: `${at}.Card`, prop: "BackgroundColor3", kit: "#123456", now: "#FF0000" },
    { path: `${at}.Card`, prop: "Size", kit: [0.699999988079071, 0, 1, 0], now: [0.03999999910593033, 0, 1, 0] },
    { path: `${at}.Card2`, prop: "(added)", now: "Frame" },
    { path: `${at}.Old`, prop: "(removed)" },
    { path: `${at}.Card`, prop: "Image", kit: "", now: "rbxassetid://5" },
    { path: `${at}.Card`, prop: "(attribute Price)", now: 50 },
    { path: "StarterGui.Hud", prop: "(tag Lobby)" },
  ] } });
  const answer = await run({ page, name: "Hud", apply: true }, studio.send);
  assert.equal(answer.ok, false);
  assert.match(answer.error, /StarterGui\.Hud already exists, and a rebuild would lose 7 edits made by hand/);
  assert.match(answer.next, /ask the user/);
  assert.deepEqual(answer.edits, [
    `${at}.Card.BackgroundColor3 is "#FF0000", and was built as "#123456"`,
    `${at}.Card.Size is [0.04,0,1,0], and was built as [0.7,0,1,0]`,
    `${at}.Card2 was added, or is a copy`,
    `${at}.Old was deleted, renamed or moved`,
    `${at}.Card.Image is "rbxassetid://5", and was built as ""`,
    `${at}.Card has the attribute Price (50), which the converter didn't give it`,
    "StarterGui.Hud has the tag Lobby, which the converter didn't give it",
  ]);
  assert.equal(studio.built.size, 0);
  assert.deepEqual([answer.edits_file, readFileSync(answer.edits_file, "utf8")], [own(page, "Hud", "edits.txt"), `${answer.edits.join("\n")}\n`]);
});

test("a page is known by its place in its repository, or else by its name and a hash of where it is", () => {
  const at = mkdtempSync(join(tmpdir(), "htmlui-id-"));
  const file = (...path) => {
    mkdirSync(join(at, ...path.slice(0, -1)), { recursive: true });
    writeFileSync(join(at, ...path), "");
    return join(at, ...path);
  };
  // The same in every checkout: a worktree has a file there. No folder of the user's is in it.
  mkdirSync(join(at, "game", ".git"), { recursive: true });
  file("game-2", ".git");
  assert.equal(pageId(file("game", "ui", "lobby", "index.html")), "ui/lobby/index.html");
  assert.equal(pageId(file("game-2", "ui", "lobby", "index.html")), "ui/lobby/index.html");
  assert.equal(pageId(file("game", "ui", "shop", "index.html")), "ui/shop/index.html");
  // In no repository.
  const [lobby, shop] = [pageId(file("lobby", "ui", "index.html")), pageId(file("shop", "ui", "index.html"))];
  for (const id of [lobby, shop]) assert.match(id, /^index\.html \([\da-f]{8}\)$/);
  assert.notEqual(lobby, shop);
  assert.equal(pageId(join(at, "shop", "..", "lobby", "ui", "index.html")), lobby);
});

test("a repository of the user's whole home folder isn't a page's: its folders are the user's", (t) => {
  const home = mkdtempSync(join(tmpdir(), "htmlui-home-"));
  mkdirSync(join(home, ".git"));
  mkdirSync(join(home, "Documents"));
  writeFileSync(join(home, "Documents", "shop.html"), "");
  const { homedir } = os;
  t.after(() => {
    os.homedir = homedir;
    syncBuiltinESMExports();
  });
  os.homedir = () => home;
  syncBuiltinESMExports();
  assert.match(pageId(join(home, "Documents", "shop.html")), /^shop\.html \([\da-f]{8}\)$/);
  // A user without one.
  os.homedir = () => join(home, "gone");
  syncBuiltinESMExports();
  assert.equal(pageId(join(home, "Documents", "shop.html")), "Documents/shop.html");
});

test("a GUI that was made from another page is refused, and both pages are named", { skip }, async () => {
  const page = await planned();
  const other = { path: "StarterGui.Hud", prop: "(other page)", kit: "shop.html", now: "page.html" };
  const studio = new FakeStudio({ existing: { "StarterGui.Hud": [other] } });
  const answer = await run({ page, name: "Hud", apply: true }, studio.send);
  assert.equal(answer.ok, false);
  assert.match(answer.error, /^StarterGui\.Hud already exists and was made from another page: from shop\.html, and this one is page\.html$/);
  assert.match(answer.next, /another name.*ask the user.*replace: true/);
  assert.deepEqual([answer.edits, studio.built.size], [undefined, 0]);
  // Every GUI of the page says where it is from.
  const { roots } = studio.calls.find(({ cmd }) => cmd === "kit_build").p;
  assert.deepEqual(roots.map(({ nodes }) => nodes.filter(({ attrs }) => "GaxiaKit_Page" in attrs).map(({ id, attrs }) => [id, attrs.GaxiaKit_Page])), [[["Hud", pageId(page)]], [["Panel", pageId(page)]]]);
  // It was edited too.
  const both = new FakeStudio({ existing: { "StarterGui.Hud": [other, { path: "StarterGui.Hud.Root", prop: "(added)" }] } });
  const edited = await run({ page, name: "Hud", apply: true }, both.send);
  assert.match(edited.error, /this one is page\.html, and a rebuild would lose 1 edit made by hand/);
  assert.deepEqual(edited.edits, ["StarterGui.Hud.Root was added, or is a copy"]);
});

test("the edits of an earlier refusal go when a build has none: it was built, or refused for another reason", { skip }, async () => {
  const page = await planned();
  const file = own(page, "Hud", "edits.txt");
  for (const existing of [{}, { "StarterGui.Hud": [{ path: "StarterGui.Hud", prop: "(added)" }] }]) {
    writeFileSync(file, "StarterGui.Hud.Root.Card was deleted, renamed or moved\n");
    const answer = await run({ page, name: "Hud", apply: true }, new FakeStudio({ existing }).send);
    assert.deepEqual([answer.ok, existsSync(file)], [Object.keys(existing).length === 0, false]);
  }
});

test("of many edits made by hand the answer has ten, and a file all of them", { skip }, async () => {
  const page = await planned();
  const added = (gui, n) => Array.from({ length: n }, (_, k) => ({ path: `StarterGui.${gui}.Root.New${k}`, prop: "(added)" }));
  // A part can be called as the refusal of another maker's GUI is worded.
  const named = { path: "StarterGui.Hud.Root.This wasn't made by me", prop: "(added)" };
  const studio = new FakeStudio({ existing: { "StarterGui.Hud": [named, ...added("Hud", 7)], "StarterGui.Panel": added("Panel", 9) } });
  const answer = await run({ page, name: "Hud", apply: true }, studio.send);
  assert.deepEqual([answer.edits.length, answer.more_edits], [10, 7]);
  const all = readFileSync(answer.edits_file, "utf8").trimEnd().split("\n");
  assert.deepEqual([all.length, all.slice(0, 10)], [17, answer.edits]);
  assert.ok(all.includes("StarterGui.Panel.Root.New8 was added, or is a copy"));
});

test("one GUI made by hand and one that was edited: the edits of the second are told", { skip }, async () => {
  const page = await planned();
  const studio = new FakeStudio({ existing: { "StarterGui.Hud": [{ path: "StarterGui.Hud", prop: "(added)" }], "StarterGui.Panel": [{ path: "StarterGui.Panel.Root", prop: "(added)" }] } });
  const answer = await run({ page, name: "Hud", apply: true }, studio.send);
  assert.match(answer.error, /StarterGui\.Hud already exists and wasn't made by ui convert; StarterGui\.Panel already exists, and a rebuild would lose 1 edit made by hand/);
  assert.deepEqual(answer.edits, ["StarterGui.Panel.Root was added, or is a copy"]);
});

test("a GUI made by hand, or by the kit, is refused as not made by ui convert", { skip }, async () => {
  const page = await planned();
  for (const prop of ["(added)", "(other maker)"]) {
    const studio = new FakeStudio({ existing: { "StarterGui.Panel": [{ path: "StarterGui.Panel", prop }] } });
    const answer = await run({ page, name: "Hud", apply: true }, studio.send);
    assert.match(answer.error, /StarterGui\.Panel already exists and wasn't made by ui convert/);
    assert.match(answer.next, /ask the user/);
    assert.deepEqual([answer.edits, answer.edits_file], [undefined, undefined]);
  }
});

test("a plugin that can't tell the makers apart gets nothing to build", { skip }, async () => {
  const page = await planned();
  const studio = new FakeStudio({ makers: false });
  assert.match((await run({ page, name: "Hud", apply: true }, studio.send)).error, /the Studio plugin is older than this server: update it \(gaxia-rbx-tools:setup\) and reload it/);
  assert.deepEqual(commands(studio), ["kit_probe"]);
});

test("what Studio answers instead of a build: nothing was built, or nobody knows", { skip }, async () => {
  const page = await planned();
  const answering = (probe, build) => run({ page, name: "Hud", apply: true }, async (command) => (command === "kit_probe" ? probe : build));
  const ready = { makers: true };
  assert.equal((await answering(ready, { error: "nothing was built: Hud.Root.Size: expected a number" })).error, "nothing was built: Hud.Root.Size: expected a number");
  assert.equal((await answering(ready, { error: "StarterGui.X doesn't exist" })).error, "nothing was built: StarterGui.X doesn't exist");
  assert.equal((await answering({ error: "UNKNOWN_TARGET", code: "UNKNOWN_TARGET", message: "no studio matches 'x'" })).error, "nothing was built: no studio matches 'x'");
  for (const late of [{ error: "timeout after 120000ms", code: "TIMEOUT", delivered: true }, { error: "it broke", code: "BROKER_RESTARTED", delivered: "unknown" }, { error: "command timed out after 120s", code: "TIMEOUT", timed_out: true }]) {
    const { ok, error } = await answering(ready, late);
    assert.equal(ok, false);
    assert.match(error, /^the GUI may or may not be built: .* look with explore/);
  }
});

const DESK = `<div data-ui="Card" style="left:340px;top:200px;width:500px;height:200px;background:#123456"></div>
  <div data-gui="Panel" style="left:170px;top:150px;width:340px;height:340px;background:#654321"></div>`;
const WIDE = ".stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}";
const sized = (file) => (({ width, height }) => [width, height])(decodePng(readFileSync(file)));

test("apply shows the page beside Studio, on the phone and on the desktop", { skip }, async () => {
  const [page, desktop] = [pageWith(PLAIN), pageWith(DESK, WIDE)];
  await run({ page, desktop, name: "Hud" });
  const studio = new FakeStudio();
  const { answer, pictures } = await runConvert({ page, desktop, name: "Hud", apply: true }, { send: studio.send, families });
  const files = ["phone", "desktop"].map((kind) => own(page, "Hud", `compare-${kind}.png`));
  assert.deepEqual([answer.ok, answer.pictures, answer.art, answer.desktop], [true, files, 0, undefined]);
  assert.match(answer.next, /look at both before you call it a match/);
  assert.deepEqual(pictures.map(({ label }) => label), ["compare-phone.png", "compare-desktop.png"]);
  pictures.forEach(({ png }, k) => assert.ok(png.equals(readFileSync(files[k]))));
  assert.deepEqual(files.map(sized), [[750, 2 * (LABEL + 369)], [1280, 2 * (LABEL + 720)]]);
  const asked = studio.calls.filter(({ cmd }) => cmd === "ui_picture").map(({ p }) => p);
  assert.deepEqual(asked.map(({ paths, width, height, backdrop }) => [paths, width, height, backdrop]), [[750, 369], [1280, 720]].map((size) => [["StarterGui.Hud", "StarterGui.Panel"], ...size, "#5B8C5A"]));
  // The page above, and this Studio's empty view below.
  const phone = decodePng(pictures[0].png);
  assert.deepEqual([pixelOf(phone, 450, LABEL + 150), pixelOf(phone, 450, 2 * LABEL + 369 + 150)], [[0x12, 0x34, 0x56], [0x5b, 0x8c, 0x5a]]);
});

test("without a desktop page there is one picture, and the desktop isn't proven", { skip }, async () => {
  const page = await planned();
  writeFileSync(own(page, "Hud", "compare-desktop.png"), "of an earlier apply");
  const { answer, pictures } = await runConvert({ page, name: "Hud", apply: true }, { send: new FakeStudio().send, families });
  assert.deepEqual([answer.pictures, pictures.length, existsSync(own(page, "Hud", "compare-desktop.png"))], [[own(page, "Hud", "compare-phone.png")], 1, false]);
  assert.match(answer.desktop, /desktop not proven/);
});

test("a panel the page hides isn't in the pictures, and the answer names it", { skip }, async () => {
  const page = await planned(`${PLAIN.replace("background:#654321", "background:#654321;visibility:hidden")}
    <div data-ui="Tip" style="left:400px;top:300px;width:80px;height:30px;background:#fff;visibility:hidden"><i data-ui="Dot" style="display:block;width:9px;height:9px;background:#f00"></i></div>`);
  const { answer, pictures } = await runConvert({ page, name: "Hud", apply: true }, { send: new FakeStudio().send, families });
  assert.deepEqual(answer.not_in_pictures, ["Tip", "Panel"].map((name) => `${name}: closed on the page: show it there to check it`));
  assert.deepEqual(pixelOf(decodePng(pictures[0].png), 150, LABEL + 250), [0x5b, 0x8c, 0x5a]);
  assert.ok(!("not_in_pictures" in await run({ page: await planned(), name: "Hud", apply: true }, new FakeStudio().send)));
});

test("no picture: it is built all the same, with why there is none and what to do", { skip }, async () => {
  const page = await planned();
  const file = own(page, "Hud", "compare-phone.png");
  for (const [said, wanted] of [
    [{ error: "a play test runs", code: "CAPTURE_IN_PLAY" }, /play test.*stop it/],
    [{ error: "Studio isn't drawing its view", code: "VIEW_NOT_READY" }, /isn't drawing/],
    [{ error: "1 of 1 images didn't load", code: "IMAGES_NOT_LOADED", failed: [{ path: "StarterGui.Hud.Coin", image: "rbxassetid://7" }] }, /StarterGui\.Hud\.Coin/],
    [{ error: "unknown command: ui_picture" }, /plugin is older/],
    [{ ok: true, format: "png", scale: 1, width: 750, height: 369, frames: [{ width: 750, height: 369, data: "bm8gcG5n" }] }, /ui convert again/],
  ]) {
    writeFileSync(file, "of an earlier apply");
    const { answer, pictures } = await runConvert({ page, name: "Hud", apply: true }, { send: new FakeStudio({ picture: () => said }).send, families });
    assert.deepEqual([answer.ok, answer.made.length, answer.pictures, answer.error, pictures, existsSync(file)], [true, 2, null, undefined, [], false]);
    assert.match(answer.picture_problem, wanted);
    assert.match(answer.next, /don't call it a match/);
  }
});

test("after the build every GUI is linted on all screens, and the answer has the first ten issues", { skip }, async () => {
  const page = await planned();
  const issue = (code, k) => ({ issue: code, path: `StarterGui.Hud.Root.P${k}`, detail: "too small", screens: ["phone_small"] });
  const small = Array.from({ length: 70 }, (_, k) => issue("tap_small", k));
  const panel = [issue("screen_insets", "anel"), issue("overlap", 99)];
  const studio = new FakeStudio({ lint: { "StarterGui.Hud": [issue("screen_insets", "hud"), ...small], "StarterGui.Panel": panel } });
  const answer = await run({ page, name: "Hud", apply: true }, studio.send);
  assert.deepEqual([answer.lint, answer.more_lint], [small.slice(0, 10), 61]);
  assert.deepEqual(studio.calls.filter(({ cmd }) => cmd === "ui_lint").map(({ p }) => p), ["StarterGui.Hud", "StarterGui.Panel"].map((path) => ({ path, screens: ["all"] })));
  const only = await run({ page, name: "Hud", apply: true }, new FakeStudio({ lint: { "StarterGui.Panel": panel } }).send);
  assert.deepEqual([only.lint, only.more_lint], [[panel[1]], undefined]);
});

test("a button that is made without a picture isn't one that lost it", { skip }, async () => {
  const buttons = Array.from({ length: 70 }, (_, k) => `<div data-ui="Buy${k}" data-button style="left:${5 + (k % 10) * 60}px;top:${5 + Math.floor(k / 10) * 50}px;width:50px;height:44px;background:#123456"></div>`).join("");
  const page = await planned(buttons);
  const empty = (name) => ({ issue: "empty_image", path: `StarterGui.Hud.Root.${name}`, screens: ["phone_small"] });
  const all = Array.from({ length: 70 }, (_, k) => empty(`Buy${k}`));
  const other = { issue: "tap_small", path: "StarterGui.Hud.Root.Buy1", detail: "too small", screens: ["phone_small"] };
  const linted = async (...found) => {
    const { lint, more_lint: more } = await run({ page, name: "Hud", apply: true }, new FakeStudio({ lint: { "StarterGui.Hud": found } }).send);
    return [lint, more];
  };
  assert.deepEqual(await linted(other, ...all.slice(0, 3)), [[other], undefined]);
  // Studio lists 60 and counts them all.
  assert.deepEqual(await linted(other, ...all), [[other], undefined]);
  // A picture that isn't there is one.
  assert.deepEqual(await linted(empty("Buy1.Icon"), all[1]), [[empty("Buy1.Icon")], undefined]);
});

test("a page whose screen has no size: only what is wrong with it", { skip }, async () => {
  const flat = "<style>.safe{height:auto!important}</style>";
  const wrong = (kind, size, want) => `the ${kind} page's screen is ${size}, not ${want}: put the UI in .safe`;
  // It would be listed on a page that has a size, as only the phone page has it.
  const box = '<div data-ui="Card" style="left:200px;top:100px;width:300px;height:120px;background:#123456"></div>';
  const phone = await run({ page: pageWith(flat + box), name: "Hud" });
  assert.deepEqual([phone.ok, phone.errors, phone.listed], [false, [wrong("phone", "750x0", "750x369")], []]);
  const page = pageWith(box);
  const both = await run({ page, desktop: pageWith(flat, ".stage{width:1280px;height:720px}.safe{left:0;width:1280px}"), name: "Hud" });
  assert.deepEqual([both.ok, both.errors, both.listed], [false, [wrong("desktop", "1280x0", "1280x720")], []]);
  assert.equal(existsSync(own(page, "Hud", "art")), false);
});

test("a lint that fails takes nothing from the answer but the lint", { skip }, async () => {
  const page = await planned();
  const studio = new FakeStudio();
  const answer = await run({ page, name: "Hud", apply: true }, async (command, payload) => (command === "ui_lint" ? { error: "virtual screens failed: x" } : studio.send(command, payload)));
  assert.deepEqual([answer.ok, answer.lint, answer.pictures.length], [true, null, 1]);
  assert.match(answer.lint_problem, /StarterGui\.Hud.*virtual screens failed: x/);
});

test("a lint that fails for one of two GUIs leaves what it found in the other", { skip }, async () => {
  const page = await planned();
  const found = { issue: "tap_small", path: "StarterGui.Panel.P", detail: "too small", screens: ["phone_small"] };
  for (const [broken, whole] of [["StarterGui.Hud", "StarterGui.Panel"], ["StarterGui.Panel", "StarterGui.Hud"]]) {
    const studio = new FakeStudio({ lint: { [whole]: [found] } });
    const answer = await run({ page, name: "Hud", apply: true }, async (command, payload) => (command === "ui_lint" && payload.path === broken ? { error: "virtual screens failed: x" } : studio.send(command, payload)));
    assert.deepEqual([answer.lint, answer.lint_problem], [[found], `${broken} wasn't linted: virtual screens failed: x`]);
  }
});

/** Three pictures: A in one colour, B in two, and C. */
const icon = (name, x, inside) => `<svg data-ui="${name}" width="24" height="24" style="left:${x}px;top:40px">${inside}</svg>`;
const ICONS = icon("A", 200, '<circle cx="12" cy="12" r="11" fill="#2E7DD7"/>') + icon("B", 240, '<path d="M0 0H24V24z" fill="#F2B632"/><path d="M0 0V24H9z" fill="#111"/>') + icon("C", 280, '<path d="M12 0L24 24H0z" fill="#fff"/>');
const NAMES = ["A", "B", "C"];
/** A planned page with pictures, a Studio, and a Roblox to upload them to. `place` is the open one, `imageOf` gives a decal's image, and `turnMs` is how long an apply waits for another one's uploads. */
async function withPictures(t, answers, html = ICONS) {
  const page = await planned(html);
  const roblox = await fakeRoblox(t, answers);
  const studio = new FakeStudio();
  const world = { page, roblox, studio, place: { creator_type: "Enum.CreatorType.Group", creator_id: 55 }, imageOf: (decal) => ({ image_id: decal + 1000 }), asked: [], opened: 0 };
  const send = async (command, payload) => {
    if (command === "plugin_info") return world.place;
    if (command !== "resolve_image_id") return studio.send(command, payload);
    world.asked.push(payload.decal_id);
    return world.imageOf(payload.decal_id);
  };
  const uploader = () => {
    world.opened += 1;
    return openUploader({ configured: roblox.creds, send });
  };
  world.apply = (more) => run({ page, name: "Hud", apply: true, ...more }, send, uploader, { turnMs: world.turnMs });
  world.saved = () => read(own(page, "images.json"));
  world.hashes = () => Object.fromEntries(read(own(page, "Hud", "plan.json")).pictures.map(({ name, sha256: hash }) => [name, hash]));
  world.uploaded = () => roblox.uploads.map(({ name }) => name);
  return world;
}
const imagesIn = (studio) => Object.fromEntries(studio.calls.findLast(({ cmd }) => cmd === "kit_build").p.roots.flatMap(({ nodes }) => nodes).filter(({ props }) => props.Image).map(({ id, props }) => [id.split(".").at(-2), props.Image]));

test("the user's yes to the page is the yes to its pictures: the plan says so before, and nothing asks again", { skip }, async (t) => {
  const world = await withPictures(t);
  const { next } = await run({ page: world.page, name: "Hud" });
  assert.match(next, /show it to them in a browser, and tell them what is listed and that 3 new pictures go up; once they have, .* apply: true and upload: true, with no other question$/);
  await world.apply({ upload: true });
  // They are this owner's. The plan doesn't know whose place it will be.
  assert.match((await run({ page: world.page, name: "Hud" })).next, /tell them what is listed and that no new picture goes up \(all of them do if this place has another owner than they have\); once/);
});

test("pictures that aren't uploaded stop an apply: which, how many, and whose they would be", { skip }, async (t) => {
  const world = await withPictures(t);
  const answer = await world.apply();
  assert.deepEqual([answer.ok, answer.next], [false, "if the user approved this page, pass upload: true: their yes covers its pictures. If not, show them the page first"]);
  assert.match(answer.error, /3 pictures.*Group 55.*: A, B, C$/);
  assert.deepEqual([world.roblox.uploads, builds(world.studio), existsSync(own(world.page, "images.json"))], [[], 0, false]);
});

test("a plugin that is too old stops an apply before a picture is uploaded", { skip }, async (t) => {
  const world = await withPictures(t);
  world.studio.makers = false;
  assert.match((await world.apply({ upload: true })).error, /the Studio plugin is older than this server/);
  assert.deepEqual([world.uploaded(), commands(world.studio), existsSync(own(world.page, "images.json"))], [[], ["kit_probe"], false]);
});

test("what kit_build would refuse is said before a picture goes up, in the same words", { skip }, async (t) => {
  const world = await withPictures(t);
  // Without pictures nothing is asked before kit_build.
  const plain = await planned();
  const at = "StarterGui.Hud";
  const edits = [{ path: `${at}.Root.A`, prop: "Visible", kit: true, now: false }, { path: `${at}.Root.New`, prop: "(added)" }];
  const page = { path: at, prop: "(other page)", kit: "shop.html", now: "page.html" };
  for (const [there, wanted] of [
    [{ existing: { [at]: edits } }, /would lose 2 edits made by hand/],
    [{ existing: { [at]: [page] } }, /was made from another page/],
    [{ existing: { [at]: [page, ...edits] } }, /another page.*would lose 2 edits/],
    [{ existing: { [at]: [{ path: at, prop: "(other maker)" }] } }, /wasn't made by ui convert/],
    [{ existing: { [at]: [{ path: at, prop: "(added)" }] } }, /wasn't made by ui convert/],
    [{ problem: "there are 2 instances named StarterGui.Hud: rename or delete the ones you don't want, then build again" }, /^nothing was built: there are 2 instances/],
    [{ problem: "StarterGui.Menus doesn't exist" }, /^nothing was built: StarterGui\.Menus doesn't exist$/],
  ]) {
    const late = new FakeStudio(there);
    const { edits_file: lateFile, ...told } = await run({ page: plain, name: "Hud", apply: true }, late.send);
    assert.deepEqual([told.ok, commands(late)], [false, ["kit_probe", "kit_build"]]);
    assert.match(told.error, wanted);

    Object.assign(world.studio, { existing: {}, problem: null, ...there, calls: [] });
    const { edits_file: file, ...answer } = await world.apply({ upload: true });
    assert.deepEqual(answer, told);
    assert.deepEqual([world.uploaded(), world.opened, commands(world.studio), existsSync(own(world.page, "images.json"))], [[], 0, ["kit_probe"], false]);
    // The file has them too, and goes with a refusal that has none.
    const list = own(world.page, "Hud", "edits.txt");
    assert.deepEqual([file, existsSync(list)], lateFile ? [list, true] : [undefined, false]);
    if (file) assert.equal(readFileSync(file, "utf8"), readFileSync(lateFile, "utf8"));
  }
});

test("before the uploads Studio is asked about each GUI, by its first node alone; with replace: true an edited one is no hindrance", { skip }, async (t) => {
  const world = await withPictures(t, {}, `${ICONS}<div data-gui="Panel" style="left:100px;top:80px;width:200px;height:200px;background:#654321"></div>`);
  world.studio.existing = { "ReplicatedStorage.Guis.Hud": [{ path: "ReplicatedStorage.Guis.Hud.Root", prop: "(added)" }] };
  const parent = "ReplicatedStorage.Guis";
  assert.equal((await world.apply({ upload: true, parent })).ok, false);
  const answer = await world.apply({ upload: true, parent, replace: true });
  assert.deepEqual([answer.ok, answer.uploaded, commands(world.studio).slice(0, 4)], [true, 3, ["kit_probe", "kit_probe", "kit_probe", "kit_build"]]);
  const [first, second, , built] = world.studio.calls.map(({ p }) => p.roots);
  for (const [roots, replace] of [[first, "if-unedited"], [second, true]]) {
    assert.deepEqual(roots.map(({ nodes, ...root }) => root), ["Hud", "Panel"].map((name) => ({ container: parent, name, replace })));
    assert.deepEqual(roots.map(({ nodes }) => nodes.map(({ id, attrs }) => [id, attrs.GaxiaKit, attrs.GaxiaKit_Page])), ["Hud", "Panel"].map((name) => [[name, "html/ScreenGui", pageId(world.page)]]));
  }
  assert.ok(built[0].nodes.length > 1);
});

test("a GUI that is edited while the pictures go up is refused by kit_build, and the answer says how many went up", { skip }, async (t) => {
  const world = await withPictures(t, { upload: () => void (world.studio.existing = { "StarterGui.Hud": [{ path: "StarterGui.Hud.Root.New", prop: "(added)" }] }) });
  const answer = await world.apply({ upload: true });
  assert.deepEqual([answer.ok, answer.uploaded, answer.edits, answer.edits_file], [false, 3, ["StarterGui.Hud.Root.New was added, or is a copy"], own(world.page, "Hud", "edits.txt")]);
  assert.match(answer.error, /would lose 1 edit made by hand/);
  assert.equal(builds(world.studio), 1);
});

test("a plugin that doesn't say what stands in the way is too old for an upload", { skip }, async (t) => {
  const world = await withPictures(t);
  world.studio.inTheWay = () => ({});
  assert.match((await world.apply({ upload: true })).error, /the Studio plugin is older than this server/);
  assert.deepEqual([world.uploaded(), world.opened], [[], 0]);
});

test("a theme that is set while the pictures go up is the one that the build keeps", { skip }, async (t) => {
  const world = await withPictures(t, { upload: () => void (world.studio.theme = "after-hours") });
  assert.equal((await world.apply({ upload: true })).ok, true);
  assert.equal(world.studio.calls.find(({ cmd }) => cmd === "kit_build").p.theme, "after-hours");
});

test("upload: true uploads each picture once for its owner", { skip }, async (t) => {
  const world = await withPictures(t);
  // What is saved when the image of a decal is asked for: its operation and the decal.
  const seen = [];
  const { imageOf } = world;
  world.imageOf = (decal) => {
    seen.push(Object.values(world.saved()).at(-1)["Group:55"]);
    return imageOf(decal);
  };
  const first = await world.apply({ upload: true });
  assert.deepEqual([first.ok, first.uploaded, first.art], [true, 3, 3]);
  assert.deepEqual(world.roblox.uploads, NAMES.map((name) => ({ name: `Hud ${name}`, creator: { groupId: "55" } })));
  assert.deepEqual(seen, [1, 2, 3].map((n) => ({ operation: `op${n}`, decal: `90${n}` })));
  const hashes = world.hashes();
  assert.deepEqual(world.saved(), Object.fromEntries(NAMES.map((name, k) => [hashes[name], { "Group:55": { operation: `op${k + 1}`, decal: `90${k + 1}`, image: `${1901 + k}` } }])));
  assert.deepEqual(imagesIn(world.studio), { A: "rbxassetid://1901", B: "rbxassetid://1902", C: "rbxassetid://1903" });

  // Again, after another plan too, and asked to upload or not: nothing goes up, and nothing is asked for.
  await run({ page: world.page, name: "Hud" });
  for (const more of [{}, { upload: true }]) {
    const again = await world.apply(more);
    assert.deepEqual([again.ok, again.uploaded], [true, undefined]);
  }
  assert.deepEqual([world.roblox.uploads.length, world.roblox.polls.length, world.asked.length], [3, 3, 3]);

  // Another owner has none of them.
  world.place = { creator_type: "Enum.CreatorType.User", creator_id: 8 };
  assert.match((await world.apply()).error, /3 pictures.*User 7/);
  assert.equal((await world.apply({ upload: true })).ok, true);
  assert.deepEqual(world.roblox.uploads.slice(3).map(({ creator }) => creator), Array(3).fill({ userId: "7" }));
  assert.deepEqual(Object.keys(world.saved()[hashes.A]), ["Group:55", "User:7"]);
});

test("a plan says how many of its pictures nobody has uploaded, and marks them on the sheet", { skip }, async (t) => {
  const world = await withPictures(t);
  const plan = () => run({ page: world.page, name: "Hud" });
  const first = await plan();
  assert.deepEqual([first.pictures, first.new_pictures], [3, 3]);
  const { A, B, C } = world.hashes();
  const file = own(world.page, "images.json");
  const sheet = readFileSync(first.art_sheet);
  writeFileSync(file, JSON.stringify({ [A]: { "User:9": { image: "5" } }, [B]: { "Group:55": { operation: "op2" } }, [C]: {} }));
  const second = await plan();
  assert.deepEqual([second.pictures, second.new_pictures, readFileSync(second.art_sheet).equals(sheet)], [3, 1, false]);
  const { pictures } = read(own(world.page, "Hud", "plan.json"));
  const drawn = pictures.map((one) => ({ ...one, png: Buffer.from("x") }));
  const html = sheetHtml("Hud", drawn, {}, drawn.filter(({ name }) => name === "C"));
  assert.match(html, /<h1>Hud: 3 pictures, 1 new<\/h1>.*<figcaption>A<br>.*<figcaption>B<br>.*<figcaption><b>new<\/b> C<br>/s);
});

test("while Roblox has no image id nothing is built, and the next call asks for it again", { skip }, async (t) => {
  const world = await withPictures(t);
  const { imageOf } = world;
  world.imageOf = (decal) => (decal === 903 ? imageOf(decal) : { error: "not there yet" });
  const early = await world.apply({ upload: true });
  assert.equal(early.ok, false);
  assert.match(early.error, /^nothing was built: .*no image id.*: A \(not there yet\), B \(not there yet\)$/);
  assert.match(early.next, /same arguments.*same reason again.*tell the user/);
  assert.deepEqual([world.uploaded().length, builds(world.studio)], [3, 0]);
  world.imageOf = imageOf;
  assert.equal((await world.apply()).ok, true);
  assert.deepEqual([world.uploaded().length, world.asked], [3, [901, 902, 903, 901, 902]]);
});

test("no image id because Studio is gone: the answer has the broker's words", { skip }, async (t) => {
  const world = await withPictures(t, {}, icon("A", 200, '<circle cx="12" cy="12" r="11" fill="#2E7DD7"/>'));
  world.imageOf = () => ({ error: "command timed out", code: "STUDIO_GONE", message: "the Studio of this session is closed", hint: "open it again" });
  assert.match((await world.apply({ upload: true })).error, /: A \(the Studio of this session is closed\. open it again\)$/);
});

test("two applies at once upload each picture once", { skip }, async (t) => {
  const world = await withPictures(t);
  // Roblox takes the first picture only after both have come as far as their uploads.
  let both;
  const met = new Promise((resolve) => (both = resolve));
  let opened = 0;
  const { place } = world;
  Object.defineProperty(world, "place", { get: () => {
    opened += 1;
    if (opened === 2) both();
    return place;
  } });
  world.roblox.answers.upload = async () => {
    await met;
    await sleep(100);
  };
  const answers = await Promise.all([world.apply({ upload: true }), world.apply({ upload: true })]);
  assert.deepEqual(answers.map(({ ok }) => ok), [true, true]);
  assert.deepEqual(world.uploaded(), ["Hud A", "Hud B", "Hud C"]);
  assert.deepEqual(answers.map(({ uploaded }) => uploaded).sort(), [3, undefined]);
  assert.deepEqual(readdirSync(own(world.page)).sort(), ["Hud", "images.json"]);
});

test("another apply is still uploading: the answer says so; a page whose pictures are all there doesn't wait", { skip }, async (t) => {
  const world = await withPictures(t);
  const lock = own(world.page, "images.json.lock");
  world.turnMs = 20;
  writeFileSync(lock, String(process.pid));
  const waiting = await world.apply({ upload: true });
  assert.equal(waiting.ok, false);
  assert.match(waiting.error, /^nothing was built: another ui convert is uploading/);
  assert.match(waiting.next, /same arguments/);
  assert.ok(waiting.next.includes(lock));
  assert.deepEqual([world.uploaded(), builds(world.studio)], [[], 0]);
  rmSync(lock);
  assert.equal((await world.apply({ upload: true })).uploaded, 3);
  writeFileSync(lock, String(process.pid));
  assert.equal((await world.apply()).ok, true);
});

test("an upload that Roblox puts off (HTTP 429): the first stays, and the next call uploads the other two", { skip }, async (t) => {
  const world = await withPictures(t, { upload: (n) => (n === 2 ? 429 : undefined) });
  const stopped = await world.apply({ upload: true });
  assert.deepEqual([stopped.ok, stopped.left, stopped.uploaded], [false, ["B", "C"], 1]);
  assert.match(stopped.error, /^nothing was built: B: upload failed: HTTP 429/);
  assert.match(stopped.next, /same arguments/);
  assert.deepEqual([Object.keys(world.saved()), builds(world.studio)], [[world.hashes().A], 0]);
  assert.match((await world.apply()).error, /2 pictures.*: B, C$/);
  assert.equal((await world.apply({ upload: true })).uploaded, 2);
  assert.deepEqual(world.uploaded(), ["Hud A", "Hud B", "Hud B", "Hud C"]);
});

test("an upload whose answer doesn't come in time: the next call asks for that one, and uploads only the third", { skip }, async (t) => {
  const world = await withPictures(t, { poll: (operation) => (operation === "op2" ? "waiting" : undefined) });
  const stopped = await world.apply({ upload: true });
  assert.deepEqual([stopped.ok, stopped.left], [false, ["B", "C"]]);
  assert.match(stopped.error, /B: operation op2 not done/);
  assert.deepEqual(world.saved()[world.hashes().B], { "Group:55": { operation: "op2" } });
  world.roblox.answers.poll = undefined;
  assert.equal((await world.apply({ upload: true })).ok, true);
  assert.deepEqual(world.uploaded(), ["Hud A", "Hud B", "Hud C"]);
  assert.equal(imagesIn(world.studio).B, "rbxassetid://1902");
});

test("an upload that Roblox doesn't know any more: what to do about it, and the pictures after it go on", { skip }, async (t) => {
  const world = await withPictures(t, { poll: (operation) => (operation === "op1" ? "waiting" : undefined) });
  assert.equal((await world.apply({ upload: true })).ok, false);
  world.roblox.answers.poll = (operation) => (operation === "op1" ? 404 : undefined);
  const { imageOf } = world;
  world.imageOf = (decal) => (decal === 902 ? { error: "not there yet" } : imageOf(decal));
  const file = own(world.page, "images.json");
  const lost = await world.apply({ upload: true });
  assert.equal(lost.ok, false);
  assert.match(lost.error, /^nothing was built: Roblox doesn't know the upload of A any more \(HTTP 404\); .*no image id yet for 1 of the pictures: B \(not there yet\)$/);
  assert.match(lost.next, /^look for A in your creations.*take "Group:55" out of "[\da-f]{64}" in .*images\.json.*uploads it again.*; wait a minute/);
  assert.ok(lost.next.includes(`"${world.hashes().A}"`) && lost.next.includes(file));
  assert.deepEqual([world.uploaded(), builds(world.studio)], [["Hud A", "Hud B", "Hud C"], 0]);
  // It isn't uploaded again by itself; with its entry gone it is.
  world.imageOf = imageOf;
  const only = await world.apply({ upload: true });
  assert.ok(/ A any more \(HTTP 404\)$/.test(only.error) && !/wait a minute/.test(only.next), JSON.stringify(only));
  assert.equal(world.uploaded().length, 3);
  const saved = world.saved();
  assert.deepEqual(saved[world.hashes().A], { "Group:55": { operation: "op1" } });
  delete saved[world.hashes().A]["Group:55"];
  writeFileSync(file, JSON.stringify(saved));
  assert.equal((await world.apply({ upload: true })).uploaded, 1);
  assert.deepEqual(world.uploaded().slice(3), ["Hud A"]);
});

test("what stops an apply early leaves the lost pictures and those without an image in the answer", { skip }, async (t) => {
  const waits = { op1: "waiting" };
  const world = await withPictures(t, { poll: (operation) => waits[operation] });
  assert.equal((await world.apply({ upload: true })).ok, false);
  // Now A is lost, B has no image, and C stops it: refused in a second call, put off in a first one.
  waits.op1 = 404;
  const { imageOf } = world;
  world.imageOf = (decal) => (decal === 902 ? { error: "not there yet" } : imageOf(decal));
  const has = (answer, first) => {
    assert.equal(answer.ok, false);
    assert.match(answer.error, first);
    assert.match(answer.error, /; Roblox doesn't know the upload of A any more \(HTTP 404\); .*no image id yet for 1 of the pictures: B \(not there yet\)$/);
    assert.match(answer.next, /; look for A in your creations.*; wait a minute/);
  };
  world.roblox.answers.upload = (n) => (n === 3 ? 429 : undefined);
  has(await world.apply({ upload: true }), /^nothing was built: C: upload failed: HTTP 429/);
  waits.op4 = "failed";
  has(await world.apply({ upload: true }), /^nothing was built: C: operation failed/);
  agreed(world, "C");
  // One that can't be noted.
  world.roblox.answers.upload = () => writeFileSync(own(world.page, "images.json"), "<<<<<<< HEAD");
  has(await world.apply({ upload: true }), /^nothing was built: C: its upload has started as operation op5/);
});

test("a picture is noted as sent before it goes; an answer that never comes doesn't send it again", { skip }, async (t) => {
  const during = [];
  const world = await withPictures(t, { upload: (n) => {
    during.push(world.saved());
    return n === 2 ? "cut" : undefined;
  } });
  const file = own(world.page, "images.json");
  const { A, B } = world.hashes();
  const cut = await world.apply({ upload: true });
  assert.deepEqual(during.map((saved, k) => saved[[A, B][k]]), Array(2).fill({ "Group:55": { sent: true } }));
  assert.deepEqual([cut.ok, cut.left, cut.uploaded, world.uploaded()], [false, ["B", "C"], 1, ["Hud A", "Hud B"]]);
  assert.match(cut.error, /^nothing was built: B: it was sent, and Roblox didn't say that it has it: it can be there all the same/);
  // Nobody has looked yet: B stays where it is, and the others go on.
  const again = await world.apply({ upload: true });
  assert.deepEqual([again.ok, again.uploaded, world.uploaded(), builds(world.studio)], [false, 1, ["Hud A", "Hud B", "Hud C"], 0]);
  assert.match(again.error, /^nothing was built: B was sent before, and Roblox didn't say that it has it/);
  for (const { next } of [cut, again]) {
    assert.match(next, /^look for "Hud B" in your creations on Roblox first/);
    assert.ok(next.includes(`"Group:55": {"decal":"<its asset id>"} under "${B}" in ${file}`), next);
    assert.match(next, /only if it isn't there, take "Group:55" out/);
  }
  // It is there: noted as the answer says, it doesn't go up again.
  const saved = world.saved();
  writeFileSync(file, JSON.stringify({ ...saved, [B]: { "Group:55": { decal: "902" } } }));
  assert.deepEqual([(await world.apply({ upload: true })).ok, world.uploaded().length, imagesIn(world.studio).B], [true, 3, "rbxassetid://1902"]);
  // It isn't: taken out, it goes up again, and only when the user says so.
  writeFileSync(file, JSON.stringify({ ...saved, [B]: {} }));
  assert.match((await world.apply()).error, /1 picture .*: B$/);
  assert.equal((await world.apply({ upload: true })).uploaded, 1);
  assert.deepEqual(world.uploaded().slice(3), ["Hud B"]);

  const long = await withPictures(t, { upload: () => "cut" }, icon("B".repeat(50), 200, '<circle cx="12" cy="12" r="11" fill="#2E7DD7"/>'));
  assert.ok((await long.apply({ upload: true })).next.startsWith(`look for "${long.uploaded()[0]}" in`));
});

test("Roblox fails on a picture that it was sent (HTTP 5xx), or says yes without an operation: it can be there too", { skip }, async (t) => {
  const world = await withPictures(t, { upload: (n) => (n === 2 ? 503 : undefined) });
  const stopped = await world.apply({ upload: true });
  assert.deepEqual([stopped.ok, stopped.left], [false, ["B", "C"]]);
  assert.match(stopped.error, /^nothing was built: B: it was sent, and Roblox didn't say that it has it: it can be there all the same \(upload failed: HTTP 503/);
  assert.match(stopped.next, /^look for "Hud B" in your creations on Roblox first/);
  world.roblox.answers.upload = () => 200;
  const third = await world.apply({ upload: true });
  assert.match(third.error, /^nothing was built: C: it was sent.*; B was sent before/);
  assert.deepEqual(NAMES.slice(1).map((name) => world.saved()[world.hashes()[name]]), Array(2).fill({ "Group:55": { sent: true } }));
  assert.equal(world.uploaded().length, 3);
});

test("a picture whose owner's line was taken out of images.json isn't uploaded: the user is asked first", { skip }, async (t) => {
  const world = await withPictures(t);
  const { A, B, C } = world.hashes();
  writeFileSync(own(world.page, "images.json"), JSON.stringify({ [A]: {}, [B]: { "User:9": { decal: "5" } }, [C]: { "Group:55": { decal: "903" } } }));
  assert.match((await world.apply()).error, /^2 pictures aren't on Roblox yet.*: A, B$/);
  assert.deepEqual(world.uploaded(), []);
  assert.equal((await world.apply({ upload: true })).uploaded, 2);
});

test("a wrong line in images.json stops a plan and an apply before anything goes up", { skip }, async (t) => {
  const world = await withPictures(t);
  const { A, B } = world.hashes();
  const file = own(world.page, "images.json");
  const text = JSON.stringify({ [A]: { "Group:55": { decal: "901" } }, [B]: "902" });
  writeFileSync(file, text);
  const plan = readFileSync(own(world.page, "Hud", "plan.json"), "utf8");
  writeFileSync(own(world.page, "Hud", "plan.json"), `${plan} `);
  for (const answer of [await run({ page: world.page, name: "Hud" }), await world.apply({ upload: true })]) {
    assert.equal(answer.ok, false);
    for (const part of [file, `"${B}" (B): "902"`, RIGHT]) assert.ok(answer.error.includes(part), answer.error);
    assert.ok(!answer.error.includes(A));
  }
  assert.deepEqual([world.uploaded(), readFileSync(file, "utf8"), readFileSync(own(world.page, "Hud", "plan.json"), "utf8")], [[], text, `${plan} `]);
});

const RIGHT = '"<sha256>": {"User:<id>": {"decal": "<its asset id>"}}';
const HASH = "0a".repeat(32);
/** An images.json with `said` in it. */
function imagesFile(said) {
  const file = join(mkdtempSync(join(tmpdir(), "htmlui-images-")), "images.json");
  writeFileSync(file, JSON.stringify(said));
  return file;
}

test("images.json: each wrong form is refused, by the picture's sha256 and with the right form", () => {
  const owned = (entry) => ({ [HASH]: { "User:7": entry } });
  for (const said of [
    { [HASH]: "902" }, { [HASH]: 902 }, { [HASH]: null }, { [HASH]: [] }, { [HASH]: { decal: "902" } }, { [HASH]: { 7: { decal: "902" } } }, { [HASH]: { "User:": { decal: "902" } } }, { [HASH]: { "User 7": { decal: "902" } } },
    owned({}), owned(null), owned("902"), owned(["902"]), owned({ decal: "" }), owned({ decal: 902 }), owned({ decal: "rbxassetid://902" }), owned({ decal: null }), owned({ image: 1902 }),
    owned({ decals: "902" }), owned({ decal: "902", note: "mine" }), owned({ toString: "902" }), owned({ sent: "true" }), owned({ sent: false }), owned({ operation: "" }), owned({ operation: 5 }),
    { [HASH]: { "User:7": { decal: "902" }, "Group:5": {} } },
  ]) {
    const file = imagesFile({ ["1b".repeat(32)]: {}, ...said });
    assert.throws(() => uploadsIn(file, [{ name: "Coin", sha256: HASH }]), ({ message }) => {
      for (const part of [file, `"${HASH}" (Coin): `, RIGHT]) assert.ok(message.includes(part), `${JSON.stringify(said)}: ${message}`);
      return true;
    }, JSON.stringify(said));
  }
  // Not one of the page's pictures: it has no name. A key that is no sha256, and a file that is something else.
  assert.throws(() => uploadsIn(imagesFile({ [HASH]: "902" })), ({ message }) => message.includes(`"${HASH}": "902"`));
  for (const key of [HASH.slice(1), HASH.toUpperCase(), "Coin"]) assert.throws(() => uploadsIn(imagesFile({ [key]: { "User:7": { decal: "902" } } })), ({ message }) => message.includes(`"${key}": {`) && message.includes(RIGHT), key);
  for (const said of [[], null, "902", 5]) assert.throws(() => uploadsIn(imagesFile(said)), ({ message }) => message.includes(RIGHT), JSON.stringify(said));
});

test("images.json: every state that an upload can have is read, of an older convert too", () => {
  const states = [{ sent: true }, { operation: "op-1/a" }, { operation: "op1", decal: "901" }, { operation: "op1", decal: "901", image: "1901" }, { decal: "901" }, { decal: "901", image: "1901" }, { image: "1901" }, { sent: true, operation: "op1" }, { operation: "op1", refused: true }];
  const said = Object.fromEntries(states.map((state, k) => [String(k).repeat(64), { "User:7": state, "Group:55": state }]));
  assert.deepEqual(uploadsIn(imagesFile({ ...said, [HASH]: {} })), { ...said, [HASH]: {} });
  assert.deepEqual(uploadsIn(imagesFile({})), {});
  assert.deepEqual(uploadsIn(join(tmpdir(), "no-such-images.json")), {});
  // ROBLOX_OPEN_CLOUD_CREATOR_TYPE can be in small letters.
  assert.deepEqual(uploadsIn(imagesFile({ [HASH]: { "user:7": { decal: "901" } } })), { [HASH]: { "User:7": { decal: "901" } } });
});

test("what an apply writes into images.json is always read again", { skip }, async (t) => {
  const world = await withPictures(t);
  let sent = 0;
  // An owner type in small letters, and an operation that is a number.
  const uploaderOf = (id) => async () => ({
    owner: { type: "user", id },
    upload: async (_, onStarted) => {
      sent += 1;
      onStarted(sent);
      return { assetId: `90${sent}` };
    },
    imageOf: async (decal) => ({ image: `1${decal}` }),
  });
  const apply = (id) => run({ page: world.page, name: "Hud", apply: true, upload: true }, world.studio.send, uploaderOf(id));
  assert.deepEqual([(await apply("7")).uploaded, (await apply("7")).ok, sent], [3, true, 3]);
  assert.deepEqual(world.saved()[world.hashes().A], { "User:7": { operation: "1", decal: "901", image: "1901" } });
  // It would be noted in a form that can't be read, so it doesn't go.
  const wrong = await apply("my-name");
  assert.match(wrong.error, /^nothing was built: ROBLOX_OPEN_CLOUD_CREATOR_ID is "my-name", and has to be a number/);
  assert.equal(sent, 3);
});

test("a build that fails after the uploads: the answer says how many went up", { skip }, async (t) => {
  const world = await withPictures(t);
  const { send } = world.studio;
  world.studio.send = async (command, payload) => (command === "kit_build" ? { error: "leased", message: "StarterGui.Hud is leased by Other #abc123" } : send(command, payload));
  const answer = await world.apply({ upload: true });
  assert.deepEqual(answer, { ok: false, error: "nothing was built: StarterGui.Hud is leased by Other #abc123", uploaded: 3 });
});

test("a picture that never left this PC is uploaded once by the next call", { skip }, async (t) => {
  const world = await withPictures(t);
  const { baseUrl } = world.roblox.creds;
  const closed = createServer().listen(0, "127.0.0.1");
  await once(closed, "listening");
  world.roblox.creds.baseUrl = `http://127.0.0.1:${closed.address().port}`;
  closed.close();
  await once(closed, "close");
  const answer = await world.apply({ upload: true });
  assert.match(answer.error, /^nothing was built: A: /);
  assert.match(answer.next, /uploads nothing twice/);
  assert.deepEqual([answer.uploaded, world.saved()], [undefined, {}]);
  world.roblox.creds.baseUrl = baseUrl;
  assert.equal((await world.apply({ upload: true })).uploaded, 3);
});

test("images.json is replaced by a whole new file, not written over", { skip }, async (t) => {
  const world = await withPictures(t);
  const [file, old] = [own(world.page, "images.json"), own(world.page, "old.json")];
  writeFileSync(file, "{}\n");
  linkSync(file, old);
  assert.equal((await world.apply({ upload: true })).ok, true);
  assert.deepEqual([readFileSync(old, "utf8"), Object.keys(world.saved()).length], ["{}\n", 3]);
  assert.deepEqual(readdirSync(own(world.page)).sort(), ["Hud", "images.json", "old.json"]);
});

/** Windows refuses these writes of images.json, as while another program has it open. Returns what ends that. */
function heldOpen(t, page, names) {
  const target = own(page, "images.json");
  const real = Object.fromEntries(names.map((name) => [name, fs[name]]));
  const free = () => {
    Object.assign(fs, real);
    syncBuiltinESMExports();
  };
  t.after(free);
  for (const name of names) {
    fs[name] = (...args) => {
      if (args[name === "renameSync" ? 1 : 0] === target) throw Object.assign(new Error(`EPERM: operation not permitted, ${name}`), { code: "EPERM" });
      return real[name](...args);
    };
  }
  syncBuiltinESMExports();
  return free;
}

test("images.json can't be replaced while a program has it open: it is written over, and the next call uploads nothing", { skip }, async (t) => {
  const world = await withPictures(t, { poll: (operation) => (operation === "op3" ? "waiting" : undefined) });
  heldOpen(t, world.page, ["renameSync"]);
  const stopped = await world.apply({ upload: true });
  assert.match(stopped.error, /C: operation op3 not done/);
  assert.deepEqual(world.saved()[world.hashes().C], { "Group:55": { operation: "op3" } });
  assert.deepEqual(readdirSync(own(world.page)).sort(), ["Hud", "images.json"]);
  world.roblox.answers.poll = undefined;
  const again = await world.apply({ upload: true });
  assert.deepEqual([again.ok, again.uploaded, world.uploaded()], [true, undefined, ["Hud A", "Hud B", "Hud C"]]);
});

test("an upload that can't be noted: the answer has its operation and what to write, and doesn't promise that nothing goes up twice", { skip }, async (t) => {
  const world = await withPictures(t);
  const file = own(world.page, "images.json");
  const stopsWith = (answer, operation, name, why) => {
    assert.equal(answer.ok, false);
    assert.match(answer.error, new RegExp(`^nothing was built: ${name}: its upload has started as operation ${operation}, .*${why}`));
    assert.ok(answer.next.includes(`"Group:55": {"operation":"${operation}"} under "${world.hashes()[name]}" in ${file}`), answer.next);
    assert.doesNotMatch(answer.next, /nothing twice/);
  };
  // Open in another program from the start: it can't be noted that A goes, so it doesn't.
  let free = heldOpen(t, world.page, ["renameSync", "writeFileSync"]);
  const kept = await world.apply({ upload: true });
  assert.match(kept.error, /^nothing was built: A: EPERM/);
  assert.deepEqual([world.uploaded(), kept.uploaded], [[], undefined]);
  free();
  // Opened while A is on its way.
  world.roblox.answers.upload = () => void (free = heldOpen(t, world.page, ["renameSync", "writeFileSync"]));
  stopsWith(await world.apply({ upload: true }), "op1", "A", "EPERM");
  free();
  assert.deepEqual([world.uploaded(), builds(world.studio)], [["Hud A"], 0]);

  // Done as it says, A isn't uploaded again. Now the file can't even be read once B is there.
  const noted = { [world.hashes().A]: { "Group:55": { operation: "op1" } } };
  writeFileSync(file, JSON.stringify(noted));
  world.roblox.answers.upload = () => writeFileSync(file, "<<<<<<< HEAD");
  stopsWith(await world.apply({ upload: true }), "op2", "B", "can't be read");
  world.roblox.answers.upload = undefined;
  writeFileSync(file, JSON.stringify({ ...noted, [world.hashes().B]: { "Group:55": { operation: "op2" } } }));
  assert.equal((await world.apply({ upload: true })).uploaded, 1);
  assert.deepEqual(world.uploaded(), ["Hud A", "Hud B", "Hud C"]);
});

/** Takes a refusal out of images.json, as `next` says to do once the user agrees. */
function agreed(world, name) {
  const file = own(world.page, "images.json");
  const { [world.hashes()[name]]: refused, ...others } = read(file);
  assert.equal(refused["Group:55"].refused, true);
  writeFileSync(file, JSON.stringify(others));
}

test("an upload that Roblox refused goes up again only when the user says so: no call does it by itself", { skip }, async (t) => {
  const world = await withPictures(t, { poll: (operation) => (operation === "op3" ? "failed" : undefined) });
  const plan = async () => (await run({ page: world.page, name: "Hud" })).next;
  const { C } = world.hashes();
  const refused = await world.apply({ upload: true });
  assert.match(refused.error, /^nothing was built: C: operation failed: .*moderated/);
  const told = `tell the user that Roblox refused C. Change it on the page. Or, only if they agree to send the same one again, take "Group:55" out from under "${C}" in ${own(world.page, "images.json")}, and call ui convert again with the same arguments`;
  assert.equal(refused.next, told);
  // The answer can be lost on its way, and the same call come again.
  for (const more of [{ upload: true }, {}]) {
    const again = await world.apply(more);
    assert.deepEqual([again.ok, again.error, again.next], [false, "nothing was built: Roblox refused C before", told]);
  }
  assert.match(await plan(), /apply: true and upload: true\. Roblox refused C before: tell the user, and change it on the page, or do what that call says$/);
  assert.equal(world.uploaded().length, 3);
  agreed(world, "C");
  assert.match(await plan(), /with no other question$/);
  assert.equal((await world.apply({ upload: true })).uploaded, 1);
  assert.deepEqual([world.uploaded().slice(3), imagesIn(world.studio).C], [["Hud C"], "rbxassetid://1904"]);
});

test("a picture that Roblox refused after a call gave up on it doesn't go up again either", { skip }, async (t) => {
  const world = await withPictures(t, { poll: (operation) => (operation === "op3" ? "waiting" : undefined) });
  await world.apply({ upload: true });
  world.roblox.answers.poll = (operation) => (operation === "op3" ? "failed" : undefined);
  const refused = await world.apply({ upload: true });
  assert.match(refused.error, /^nothing was built: C: operation failed: .*moderated/);
  assert.match(refused.next, /^tell the user that Roblox refused C\./);
  // Roblox forgets an operation after a while.
  world.roblox.answers.poll = (operation) => (operation === "op3" ? 404 : undefined);
  assert.equal((await world.apply({ upload: true })).error, "nothing was built: Roblox refused C before");
  assert.equal(world.uploaded().length, 3);
});

test("an upload that Roblox doesn't take (HTTP 400) is told to the user before the next try", { skip }, async (t) => {
  const world = await withPictures(t, { upload: (n) => (n === 2 ? 400 : undefined) });
  const stopped = await world.apply({ upload: true });
  assert.match(stopped.error, /^nothing was built: B: upload failed: HTTP 400/);
  assert.match(stopped.next, /^tell the user what Roblox said\. Once that is put right, call ui convert again/);
});

test("the page changed after the plan: nothing is uploaded, built or asked", { skip }, async (t) => {
  const world = await withPictures(t, {}, ICONS + PLAIN);
  const html = readFileSync(world.page, "utf8");
  const changed = async (from, to) => {
    assert.ok(html.includes(from));
    writeFileSync(world.page, html.replace(from, to));
    world.place = null;
    return world.apply({ upload: true });
  };
  const refused = { ok: false, error: "the page changed since the plan: run it without apply, and if its look changed, show the user the page again before you apply" };
  assert.deepEqual(await changed("M12 0L24 24H0z", "M12 0L24 12H0z"), refused);
  // Two pictures that changed places are other pictures too.
  assert.deepEqual(await changed(ICONS, ICONS.replace('data-ui="B"', 'data-ui="X"').replace('data-ui="C"', 'data-ui="B"').replace('data-ui="X"', 'data-ui="C"')), refused);
  // What no picture shows: a colour, a tint, a place, a picture that is gone.
  for (const [from, to] of [["#123456", "#123459"], ["#2E7DD7", "#D72E2E"], ["left:240px", "left:250px"], [ICONS, ICONS.slice(0, ICONS.lastIndexOf("<svg"))]]) assert.deepEqual(await changed(from, to), refused, to);
  assert.deepEqual([world.roblox.uploads, world.studio.calls], [[], []]);
});

test("a page that is drawn one level off at the apply is still the one that was planned", { skip }, async (t) => {
  const glow = '<svg data-ui="Glow" width="30" height="30" style="left:330px;top:60px;filter:drop-shadow(0 0 5px #f008)"><circle cx="15" cy="15" r="9" fill="#2E7DD7"/></svg>';
  const bar = '<div data-ui="Bar" style="left:200px;top:200px;width:200px;height:30px;background:#222"><i data-ui="Fill" data-live style="position:absolute;left:0;top:0;width:180px;height:30px;transform:skewX(-9deg);background:linear-gradient(90deg,#1fc46a,#0a9)"></i></div>';
  const world = await withPictures(t, {}, ICONS + glow + bar);
  const plan = readFileSync(own(world.page, "Hud", "plan.json"), "utf8");
  const { WebSocket: Socket } = globalThis;
  let drawn = 0;
  t.after(() => (globalThis.WebSocket = Socket));
  globalThis.WebSocket = class extends Socket {
    addEventListener(type, listener, options) {
      super.addEventListener(type, type !== "message" ? listener : (message) => {
        const said = JSON.parse(message.data);
        if (typeof said.result?.data !== "string") return listener(message);
        drawn += 1;
        said.result.data = oneLevelOff(Buffer.from(said.result.data, "base64")).toString("base64");
        listener({ data: JSON.stringify(said) });
      }, options);
    }
  };
  assert.deepEqual([(await world.apply({ upload: true })).uploaded, drawn > 10], [5, true]);
  await run({ page: world.page, name: "Hud" });
  assert.equal(readFileSync(own(world.page, "Hud", "plan.json"), "utf8"), plan);
});

test("no Open Cloud key: what asset upload says; a page without pictures needs none", { skip }, async (t) => {
  const world = await withPictures(t);
  const studio = new FakeStudio();
  const keyless = (page) => run({ page, name: "Hud", apply: true, upload: true }, studio.send, () => openUploader({ configured: null, send: studio.send }));
  const { ok, error } = await keyless(world.page);
  assert.equal(ok, false);
  assert.match(error, /^Open Cloud isn't configured: set ROBLOX_OPEN_CLOUD_API_KEY/);
  assert.equal(builds(studio), 0);
  assert.equal((await keyless(await planned())).ok, true);
});

test("an images.json that can't be read stops it: what is uploaded isn't known", { skip }, async (t) => {
  const world = await withPictures(t);
  writeFileSync(own(world.page, "images.json"), "<<<<<<< HEAD");
  assert.match((await world.apply({ upload: true })).error, /images\.json can't be read/);
  assert.deepEqual(world.roblox.uploads, []);
});

test("a page that can't be read, and a name that can't be one: each says what to do", async () => {
  const good = fixture("phone.html");
  const cases = [
    [{ page: "https://example.com/shop.html" }, /`page` is an address.*save the page/],
    [{ page: "mockups/shop.html" }, /`page` is a relative path: pass the whole path/],
    [{ page: join(tmpdir(), "no-such-page.html") }, /`page`: there is no file .*no-such-page\.html: check the path/],
    [{ page: dirname(good) }, /`page`: there is no file/],
    [{ page: good, desktop: "desktop.html" }, /`desktop` is a relative path/],
    [{ page: good, name: "../Shop" }, /name "\.\.\/Shop": use letters/],
    [{ page: good, name: "A.B" }, /name "A\.B": use letters/],
  ];
  for (const [args, said] of cases) {
    const answer = await run(args);
    assert.equal(answer.ok, false);
    assert.match(answer.error, said);
  }
  assert.ok(!existsSync(own(good)));
});

test("no browser, and a Node without WebSocket: each says what to install", async (t) => {
  const page = pageWith(PLAIN);
  const { existsSync: exists } = fs;
  const { WebSocket: socket } = globalThis;
  t.after(() => {
    fs.existsSync = exists;
    syncBuiltinESMExports();
    globalThis.WebSocket = socket;
  });
  delete globalThis.WebSocket;
  assert.match((await run({ page })).error, /Node 22/);
  globalThis.WebSocket = socket;
  fs.existsSync = () => false;
  syncBuiltinESMExports();
  assert.match((await run({ page })).error, /no Chrome, Chromium or Edge found: install one/);
});
