import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { withBrowser } from "../../lib/htmlui/browser.mjs";
import { nameNodes, readPage, STYLE_PROPS } from "../../lib/htmlui/read.mjs";
import { fixture, fontFace, pageWith, skip } from "./page.mjs";

const by = (s, name) => s.nodes.find((n) => n.ui === name);
/** The ::before and ::after of an element, as the elements they became. */
const copies = (s, name) => s.nodes.filter((n) => n.pseudoOf !== null && n.parent === by(s, name).i);
const svgIn = (s, name) => s.nodes.find((n) => n.tag === "svg" && n.parent === by(s, name).i);

let phone, desktop, page, done, closed;
before(async () => {
  if (skip) return;
  await new Promise((ready, failed) => {
    closed = withBrowser(async (browser) => {
      page = await browser.newPage({ width: 844, height: 390 });
      phone = await readPage(page, fixture("phone.html"), "phone");
      desktop = await readPage(page, fixture("desktop.html"), "desktop");
      ready();
      await new Promise((resolve) => (done = resolve));
    });
    closed.catch(failed);
  });
});
after(() => {
  done?.();
  return closed;
});

test("boxes are relative to the screen, phone 750x369 and desktop 1280x720", { skip }, () => {
  assert.deepEqual(phone.screen.slice(2), [750, 369]);
  assert.deepEqual(desktop.screen.slice(2), [1280, 720]);
  assert.deepEqual(by(phone, "Coins").box, [12, 8, 120, 40]);
  assert.deepEqual([phone.errors, phone.outside], [[], []]); // the notch is mock
});

test("a scaled wrapper's elements carry the scale", { skip }, () => {
  assert.equal(by(phone, "Coins").zoom, 1);
  assert.equal(by(desktop, "CoinsText").zoom, 1.55);
  assert.deepEqual(by(desktop, "Coins").box.slice(2), [186, 62]);
});

test("a tilted element and what is in it read upright; only it carries the tilt", { skip }, () => {
  assert.deepEqual([by(phone, "Card").rotation, by(phone, "CardText").rotation], [-4, 0]);
  assert.deepEqual(by(phone, "Card").box, [200, 60, 64, 96]);
  assert.deepEqual(svgIn(phone, "Card").box, [220, 66, 24, 24]);
  assert.ok(by(phone, "Stamp").textBox[3] <= by(phone, "Stamp").box[3]);
  assert.deepEqual([by(desktop, "Card").rotation, by(desktop, "Card").zoom], [-4, 1.55]);
});

test("tilted around a corner, the centre stays where the page drew it", { skip }, async () => {
  const tilts = ["transform: rotate(30deg)", "rotate: 30deg", "transform: translate(0px) rotate(30deg)"];
  for (const tilt of tilts) {
    const file = pageWith(`<div data-ui="A" style="left:100px;top:100px;width:80px;height:40px;transform-origin:0 0;${tilt}"></div>`);
    const { box: [x, y, w, h], rotation } = by(await readPage(page, file, "phone"), "A");
    assert.deepEqual([x + w / 2, y + h / 2, w, h, rotation].map((n) => Math.round(n * 100) / 100), [124.64, 137.32, 80, 40, 30], tilt);
  }
});

test("bg2 and what is in it is mock", { skip }, () => assert.equal(phone.nodes.filter((n) => n.mock).length, 2));

test("data-button and data-live are read", { skip }, () => {
  assert.deepEqual([by(phone, "Play").button, by(phone, "Play").live], [true, false]);
  assert.deepEqual([by(phone, "CoinsText").button, by(phone, "CoinsText").live], [false, true]);
});

test("mask and gradient-text styles are read", { skip }, () => assert.notEqual(by(phone, "Masked").style["mask-image"], "none"));

test("each drawn line of a text is read with its own box", { skip }, async () => {
  assert.deepEqual(by(phone, "Stamp").rows.map((row) => row.text), ["BLUE", "+33"]);
  assert.equal(by(phone, "Stamp").rows[1].box[1] - by(phone, "Stamp").rows[0].box[1], 19);
  const wrapped = await readPage(page, pageWith('<p data-ui="P" style="width:60px;font-size:20px;text-transform:uppercase">hello   there <b>x</b></p>'), "phone");
  assert.deepEqual(by(wrapped, "P").rows.map((row) => row.text), ["HELLO", "THERE"]);
});

test("emoji of several code points, flags, check marks and marks over letters are all in the lines", { skip }, async () => {
  const texts = ["ok \u2714\uFE0F go \u2713", "fam \u{1F468}\u200D\u{1F469}\u200D\u{1F467} x", "flag \u{1F1F9}\u{1F1ED} \u{1F3F3}\uFE0F\u200D\u{1F308} x", "\u{1F44D}\u{1F3FD} 1\uFE0F\u20E3 \u2764\uFE0F", "\u0E19\u0E49\u0E33 \u0E01\u0E35\u0E48 \u0E1B\u0E38\u0E4A", "cafe\u0301 x"];
  const s = await readPage(page, pageWith(texts.map((text, k) => `<div data-ui="T${k}" style="left:9px;top:${k * 40}px;white-space:nowrap">${text}</div>`).join("")), "phone");
  assert.deepEqual(texts.map((_, k) => by(s, `T${k}`).rows.map((row) => row.text)), texts.map((text) => [text]));
});

test("a <br> that isn't shown breaks no line", { skip }, async () => {
  const html = (css) => `<p data-ui="P" style="width:300px;margin:0">Buy it<br style="${css}"> now</p>`;
  const [off, on] = [by(await readPage(page, pageWith(html("display:none")), "phone"), "P"), by(await readPage(page, pageWith(html("")), "phone"), "P")];
  assert.deepEqual([off.text, off.rows.map((row) => row.text), on.text, on.rows.map((row) => row.text)], ["Buy it now", ["Buy it now"], "Buy it\nnow", ["Buy it", "now"]]);
});

test("the picture that Chrome chose for an <img> is the one that is read", { skip }, async () => {
  const svg = (color) => `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><path d='M0 0H9V9z' fill='${color}'/></svg>`;
  const s = await readPage(page, pageWith(`<picture data-ui="A"><source srcset="${svg("green").replaceAll(" ", "%20")}"><img src="${svg("red")}"></picture>`), "phone");
  assert.match(s.nodes.find((node) => node.tag === "img").src, /green/);
});

test("the page keeps a data-node on every element, so it can be found again", { skip }, async () => {
  const shop = await readPage(page, fixture("phone.html"), "phone");
  const card = by(shop, "Card");
  assert.equal(await page.eval(`document.querySelector('[data-node="${card.i}"]').dataset.ui`), "Card");
  assert.equal(await page.eval(`document.querySelector('[data-node="${card.i}"]').getBoundingClientRect().width`), 64);
});

test("a data-ui name that can't be an instance or file name is refused", { skip }, async () => {
  const named = async (...names) => (await readPage(page, pageWith(names.map((name) => `<div data-ui="${name}">x</div>`).join("")), "phone")).errors;
  const rule = "use letters, digits and _, starting with a letter";
  assert.deepEqual(await named("../x", "HP/Max", "a.b", "", "2x"), ["../x", "HP/Max", "a.b", "", "2x"].map((name) => `data-ui "${name}": ${rule}`));
  assert.deepEqual(await named("HP_Max2", "a".repeat(50)), []);
  assert.deepEqual(await named("a".repeat(51)), [`data-ui "${"a".repeat(51)}": ${rule}, at most 50 in all`]);
});

test("data-gui is read, and its name is held to the same rule", { skip }, async () => {
  const s = await readPage(page, pageWith('<div data-ui="A" data-gui="Shop">x</div><div data-ui="B" data-gui="My Shop">x</div>'), "phone");
  assert.deepEqual([by(s, "A").gui, by(phone, "Coins").gui], ["Shop", null]);
  assert.deepEqual(s.errors, ['data-gui "My Shop": use letters, digits and _, starting with a letter']);
});

/** nameNodes for elements given as [parent, data-ui or null, class or null, tag]. */
const named = (...elements) => nameNodes(elements.map(([parent, ui, name, tag = "div"]) => ({ parent, ui, classes: name === null ? [] : [name], tag })));

test("a name made from a class or tag holds only letters, digits and _, and starts with a letter", () => {
  assert.deepEqual(named([-1, "A", null], [0, null, "/x"], [0, null, "ic-coin"], [0, null, "ปุ่ม"], [0, null, null, "my-tag"]), ["A", "A__x", "A_Ic_coin", "A_____", "A_My_tag"]);
  assert.deepEqual(named([-1, null, "/x"], [-1, null, "2x"], [-1, null, "buy"]), ["Div__x", "Div_2x", "Buy"]);
});

test("names that differ only in case are numbered as equal ones are", () => {
  assert.deepEqual(named([-1, "A", null], [0, null, "coin"], [0, null, "cOIN"], [0, null, "coin"], [-1, "a_top", null], [0, null, "top"]), ["A", "A_Coin", "A_COIN_2", "A_Coin_3", "a_top", "A_Top_2"]);
});

test("a text that a row's overflow hides, or that is past the window, isn't cut by a clip-path", { skip }, async () => {
  const notch = "clip-path:polygon(0 0,80% 0,100% 20%,100% 100%,0 100%)";
  const cards = (overflow) => [0, 1, 2, 3, 4].map((k) => `<div data-ui="${overflow}${k}" style="flex:none;width:90px;height:80px;background:#345;${notch}"><span data-ui="${overflow}${k}T" style="position:absolute;left:40px;top:30px">8</span></div>`).join("").replaceAll("flex:none", "flex:none;position:relative");
  const html = ["hidden", "auto", "visible"].map((overflow, k) => `<div style="left:0;top:${k * 100}px;width:250px;height:80px;display:flex;overflow:${overflow}">${cards(overflow)}</div>`).join("")
    + `<div data-ui="Past" style="left:740px;top:300px;width:200px;height:40px;background:#345;${notch}"><span data-ui="PastT" style="position:absolute;left:100px;top:10px">8</span></div>`
    + `<div data-ui="Box" style="left:400px;top:0;width:100px;height:40px;background:#345;clip-path:inset(0 50% 0 0)"><span data-ui="Cut" style="position:absolute;left:40px;top:10px;white-space:nowrap">CUT HERE</span></div>`
    + `<div data-ui="Own" style="left:400px;top:60px;width:100px;height:40px;clip-path:inset(0 50% 0 0);white-space:nowrap">CUT BY ITS OWN SHAPE</div>`;
  const s = await readPage(page, pageWith(html), "phone");
  assert.deepEqual(s.nodes.filter((node) => node.cut).map((node) => node.ui), ["Cut", "Own"]);
  assert.equal(await page.eval('document.querySelector("[data-ui=Own]").style.clipPath'), "inset(0px 50% 0px 0px)");
});

test("which elements are only as wide as what is in them, and which margins and sides are auto", { skip }, async () => {
  const html = `<div data-ui="Row" style="right:20px;top:0;display:flex"><i data-ui="Icon" style="width:20px;height:20px"></i><span data-ui="In" style="flex:1">250</span></div>
    <div data-ui="Wide" style="left:0;top:40px;width:200px;display:flex"><i style="flex:1"></i><span data-ui="Last" style="margin-left:auto">250</span></div>
    <div data-ui="Least" style="left:0;top:80px;min-width:90px">250</div><div data-ui="Lines" style="left:0;top:120px;width:60px">one two three four</div>`;
  const s = await readPage(page, pageWith(html), "phone");
  assert.deepEqual(["Row", "In", "Wide", "Last", "Least", "Lines"].map((name) => by(s, name).hugs), [true, true, false, true, false, false]);
  const { style } = by(s, "Row");
  assert.deepEqual([style.left, style.right, by(s, "Last").style["margin-left"], by(s, "In").style["margin-left"]], ["auto", "20px", "auto", "0px"]);
  assert.equal(await page.eval('document.querySelector("[data-ui=Row]").getAttribute("style")'), "right:20px;top:0;display:flex");
});

test("a made name has at most 50 letters, its number included: the class part is cut", () => {
  const long = "A".repeat(45);
  assert.deepEqual(named([-1, long, null], [0, null, "badge"], [0, null, "badges"], [0, null, "badge-large"]), [long, `${long}_Badg`.slice(0, 50), `${long}_Ba_2`, `${long}_Ba_3`]);
  const whole = "B".repeat(50);
  assert.deepEqual(named([-1, whole, null], [0, null, "icon"]), [whole, `${"B".repeat(48)}_2`]);
});

test("something drawn outside the screen is named, a missing picture is an error", { skip }, async () => {
  assert.deepEqual((await readPage(page, fixture("no-names.html"), "phone")).outside, ["at badge"]);
  const broken = await readPage(page, pageWith('<img data-ui="Pic" src="nowhere.png">'), "phone");
  assert.match(broken.errors.join("\n"), /nowhere\.png/);
});

test("a web address is refused before Chrome starts", async () => {
  await assert.rejects(readPage(null, "https://example.com/a.html", "phone"), /local file/);
  await assert.rejects(readPage(null, "C:/no/such/page.html", "phone"), /no such file/);
});

test("a page with no data-ui says so and lists its top elements; one with no stage says that", { skip }, async () => {
  assert.match((await readPage(page, fixture("no-names.html"), "phone")).errors[0], /no data-ui.*at\.coins at \d+,\d+ \d+x\d+, at\.play "PLAY"$/s);
  assert.match((await readPage(page, fixture("shop.css"), "phone")).errors[0], /no \.safe or \.stage/);
});

test("a page with no data-ui tells elements of one class apart: by their first words, else by place and size", { skip }, async () => {
  const at = (x, inside, more = "") => `<div class="a" style="left:${x}px;top:8px;width:90px;height:40px;background:#a00" ${more}>${inside}</div>`;
  const said = async (html) => (await readPage(page, pageWith(html), "phone")).errors;
  const one = "<b>Collect every gold<br>coin on the map</b>";
  assert.deepEqual(await said(at(8, "One") + at(108, "") + at(208, one) + at(308, "Two") + at(408, "Two") + at(508, "Three", "data-mock")), [
    'the page has no data-ui names. Name each part of the UI with data-ui="...", and mark what isn\'t part of it data-mock: a "One", a at 108,8 90x40, a "Collect every gold coin...", a "Two" at 308,8 90x40, a "Two" at 408,8 90x40',
  ]);
});

test("the browser is closed after an error too", { skip }, async () => {
  let pid;
  await assert.rejects(withBrowser(async (browser) => {
    pid = browser.pid;
    throw new Error("stop");
  }), /stop/);
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
});

test("a hover transition and an entrance animation don't change what is read", { skip }, async () => {
  const at = "left:100px;top:100px;width:120px;height:40px;background:#f00;";
  const tilted = await readPage(page, pageWith(`<div data-ui="A" style="${at}transform:rotate(30deg);transition:all .2s"><span data-ui="T">hey</span></div>`), "phone");
  assert.deepEqual([by(tilted, "A").box, by(tilted, "T").rows.map((row) => row.text)], [[100, 100, 120, 40], ["hey"]]);
  const css = "@keyframes pop{from{opacity:0;transform:scale(.5)}to{opacity:1;transform:none}}@keyframes sway{from{transform:rotate(-10deg)}to{transform:rotate(10deg)}}";
  const moving = await readPage(page, pageWith(`<div data-ui="Pop" style="${at}animation:pop .5s both"></div><div data-ui="Sway" style="${at}animation:sway 1s infinite alternate"></div>`, css), "phone");
  const pop = by(moving, "Pop");
  assert.deepEqual([pop.box, pop.style.opacity, pop.style["animation-name"]], [[100, 100, 120, 40], "1", "pop"]);
  // One at its end still sets what it moves; an endless one is off.
  assert.deepEqual([pop.animated, by(moving, "Sway").animated], [["transform", "opacity"], []]);
  assert.deepEqual([by(moving, "Sway").box, by(moving, "Sway").rotation], [[100, 100, 120, 40], 0]);
});

test("hidden is what an element does in a parent that shows, and reading that leaves the page as it was", { skip }, async () => {
  const css = ".deep .own{visibility:hidden}";
  const s = await readPage(page, pageWith('<div data-ui="Shut" class="deep" style="visibility:hidden"><i data-ui="Heir"></i><i data-ui="Own" class="own"></i><i data-ui="Seen" style="visibility:visible"></i><i data-ui="None" style="display:none"></i></div><div data-ui="Open"><i data-ui="Off" style="visibility:collapse"></i></div>', css), "phone");
  assert.deepEqual(["Shut", "Heir", "Own", "Seen", "None", "Open", "Off"].map((name) => [name, by(s, name).hidden, by(s, name).shown]), [
    ["Shut", true, false], ["Heir", false, false], ["Own", true, false], ["Seen", false, true], ["None", true, false], ["Open", false, true], ["Off", true, false],
  ]);
  assert.deepEqual(await page.eval('["Shut", "Open"].map((name) => document.querySelector(`[data-ui="${name}"]`).getAttribute("style"))'), ["visibility:hidden", ""]);
});

test("a colour of any kind is read as rgb", { skip }, async () => {
  const mixed = "color-mix(in srgb, #f00 50%, #00f)";
  const { style } = by(await readPage(page, pageWith(`<div data-ui="A" style="background:${mixed};color:oklch(0.6 0.2 30);border:2px solid ${mixed};box-shadow:0 6px 0 ${mixed}">HI</div>`), "phone"), "A");
  assert.deepEqual([style["background-color"], style["border-top-color"], style["box-shadow"]], ["rgb(128, 0, 128)", "rgb(128, 0, 128)", "rgb(128, 0, 128) 0px 6px 0px 0px"]);
  assert.match(style.color, /^rgb\(/);
  const { style: faint } = by(await readPage(page, pageWith('<div data-ui="A" style="background:color(srgb 1 0 0 / 0.5)"></div>'), "phone"), "A");
  assert.match(faint["background-color"], /^rgba\(25[45], 0, 0, 0\.50\d*\)$/);
});

test("a lean is carried to what is inside, and gone where it is undone", { skip }, async () => {
  const s = await readPage(page, pageWith('<div data-ui="Bar" style="width:120px;height:40px;transform:skewX(-20deg)"><i data-ui="Fill"></i><b data-ui="Up" style="display:inline-block;transform:skewX(20deg)">GO</b></div><div data-ui="Turned" style="transform:rotate(20deg) scale(1.5)"></div>'), "phone");
  assert.deepEqual(["Bar", "Fill", "Up", "Turned"].map((name) => by(s, name).skewed), [true, true, false, false]);
});

test("letters filled by a parent's gradient carry that gradient", { skip }, async () => {
  const gold = "background:linear-gradient(#ff0,#f80);-webkit-background-clip:text;background-clip:text;color:transparent";
  const s = await readPage(page, pageWith(`<div data-ui="A" style="${gold}">WIN <b data-ui="B">BIG</b><b data-ui="C" style="color:#fff">NOW</b></div>`), "phone");
  assert.deepEqual(["A", "B", "C"].map((name) => by(s, name).style["background-clip"]), ["text", "text", "border-box"]);
  assert.match(by(s, "B").style["background-image"], /^linear-gradient/);
});

test("something in the body beside the stage is named, and what the screen draws itself", { skip }, async () => {
  const file = pageWith("LOOSE", '.safe::before{content:"";position:absolute;inset:0;border:4px solid gold}');
  const html = readFileSync(file, "utf8").replace("</body>", '<div class="toast" style="position:fixed;left:300px;top:100px;width:200px;height:50px;background:#f00">Saved</div></body>');
  writeFileSync(file, html);
  const s = await readPage(page, file, "phone");
  assert.deepEqual([s.outside, s.loose], [["toast"], ["::before", "text LOOSE"]]);
});

test("an empty ::before, as a clearfix is, isn't something drawn", { skip }, async () => {
  const s = await readPage(page, pageWith(["a", "b", "c", "d", "e"].map((name) => `<div data-ui="${name.toUpperCase()}" class="${name}">x</div>`).join(""),
    '.a::after{content:"";display:table;clear:both}.b::after{content:"!"}.c::after{content:"";width:4px;height:4px;background:red}.d::after{content:" ";display:table}.e::after{content:"!";display:none}'), "phone");
  assert.deepEqual(["A", "B", "C", "D", "E"].map((name) => copies(s, name).map((node) => node.pseudoOf)), [[], ["after"], ["after"], [], []]);
  assert.deepEqual(s.nodes.flatMap((node) => node.pseudo), []);
});

test("a part that a clip-path cuts is marked", { skip }, async () => {
  const s = await readPage(page, pageWith('<div data-ui="A" style="width:120px;height:100px;background:red;clip-path:polygon(50% 0,100% 100%,0 100%)"><i data-ui="Top" style="background:#00f;position:absolute;left:0;top:5px;width:120px;height:20px"></i><i data-ui="Low" style="background:#00f;position:absolute;left:40px;top:70px;width:40px;height:20px"></i></div>'), "phone");
  assert.deepEqual(["A", "Top", "Low"].map((name) => by(s, name).cut), [false, true, false]);
  // Its corners are where the shape around it cuts, but it draws nothing there itself.
  const notch = "clip-path:polygon(10px 0,100% 0,100% 100%,0 100%,0 10px)";
  const nested = await readPage(page, pageWith(`<div data-ui="A" style="width:120px;height:40px;background:red;${notch}"><i data-ui="Fill" style="position:absolute;inset:2px;background:#00f;${notch}"></i><i data-ui="Round" style="position:absolute;left:0;top:0;width:40px;height:40px;border-radius:50%;background:#00f"></i></div>`), "phone");
  assert.deepEqual(["Fill", "Round"].map((name) => by(nested, name).cut), [false, false]);
});

test("a lazy image that isn't on the screen doesn't stop the reading", { skip, timeout: 8000 }, async () => {
  const src = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='7' height='7'/>`;
  const s = await readPage(page, pageWith(`<div data-ui="A" style="display:none"><img loading="lazy" width="40" height="40" src="${src}"></div>`), "phone");
  assert.deepEqual(s.errors, []);
});

const THAI = "\u0e23\u0e49\u0e32\u0e19";
const textIn = (family, text, name = "A") => `<b data-ui="${name}" style="font-family:${family}">${text}</b>`;

test("a first font that isn't on this PC is missing, once, and an @font-face that doesn't load is too", { skip }, async () => {
  const missing = async (html, css) => (await readPage(page, pageWith(html, css), "phone")).missing;
  assert.deepEqual(await missing(textIn("'Lilita One',Arial", "GO") + textIn("'Lilita One'", "NOW", "B") + textIn("Nowhere", "x", "C")), ["Lilita One", "Nowhere"]);
  assert.deepEqual(await missing(textIn("'Lilita One'", "GO"), fontFace("Lilita One")), []);
  assert.deepEqual(await missing(textIn("Broken", "GO"), '@font-face{font-family:Broken;src:url("nowhere.woff2")}'), ["Broken"]);
  // A later font of the stack, the kinds of font that CSS always has, text that isn't converted, and text not drawn.
  assert.deepEqual(await missing(textIn("Arial,'Lilita One'", "GO") + textIn("sans-serif", "GO", "B") + textIn("monospace", "GO", "C")), []);
  assert.deepEqual(await missing(`<div class="bg2">${textIn("Nowhere", "GO")}</div><i data-ui="B" style="display:none;font-family:Nowhere">x</i>`), []);
});

/** One weight of a web font: `src` is HERE, a font of this machine, or something that doesn't load. */
const weightOf = (weight, src) => `@font-face{font-family:"Web Face";font-weight:${weight};src:${src}}`;
const HERE = /src:(.*)}/.exec(fontFace("x"))[1];
const inWeight = (weight, name) => `<i data-ui="${name}" style="font-family:'Web Face';font-weight:${weight}">GO</i>`;

test("a weight of a web font that no text uses isn't loaded, so a missing file for it is no error", { skip }, async () => {
  const s = await readPage(page, pageWith(inWeight(700, "A"), weightOf(400, 'url("nowhere.woff2")') + weightOf(700, HERE)), "phone");
  assert.deepEqual([s.missing, s.errors], [[], []]);
});

test("a web font is missing when a weight in use can't load, whatever its other weights do", { skip }, async () => {
  const missing = async (html) => (await readPage(page, pageWith(html, weightOf(400, HERE) + weightOf(700, 'local("No Such Font")')), "phone")).missing;
  assert.deepEqual(await missing(inWeight(700, "A")), ["Web Face"]);
  assert.deepEqual(await missing(inWeight(400, "A") + inWeight(700, "B")), ["Web Face"]);
  assert.deepEqual(await missing(inWeight(400, "A") + `<div class="bg2">${inWeight(700, "B")}</div>`), []);
});

/** A made-up font, each letter a box, Thai ones too. Unlike `local()`, a file isn't there until a letter needs it; each `n` is one of its own. */
const boxes = (n) => `url("${pathToFileURL(fixture("boxes.woff2"))}?${n}")`;
/** A weight of the web font in several files, as Google serves them, each for its own range of letters. */
const splitOf = (weight, ...ranges) => ranges.map((range, n) => weightOf(weight, boxes(n)).replace("}", `;unicode-range:${range}}`)).join("");
const LATIN = "U+0-FF";
const THAI_ONLY = "U+E00-E7F";

test("a web font's file that the drawn letters don't need isn't missed", { skip }, async () => {
  const missing = async (html, css) => (await readPage(page, pageWith(html, css), "phone")).missing;
  const split = splitOf(700, LATIN, THAI_ONLY);
  const bold = (html) => `<b data-ui="A" style="font-family:'Web Face';font-weight:700">${html}</b>`;
  // A line break and a child element are a break and a space in the text, which are Latin; no letter drawn is.
  assert.deepEqual(await missing(bold(`${THAI}<br>${THAI}`), split), []);
  assert.deepEqual(await missing(bold(`${THAI}<i></i>${THAI}`), split), []);
  // Both files have these letters, and one draws them.
  assert.deepEqual(await missing(bold("GO"), splitOf(700, LATIN, "U+41-5A")), []);
  assert.deepEqual(await missing(bold("GO"), splitOf(700, "U+41-5A", LATIN)), []);
  assert.deepEqual(await missing(bold("GO"), weightOf(700, boxes(1)) + weightOf(700, boxes(2))), []);
  // Another weight did fail: that one is only in the mockup's furniture.
  const furniture = `<div class="bg2">${inWeight(400, "B")}</div>`;
  const broken = weightOf(400, 'local("No Such Font")');
  assert.deepEqual(await missing(bold(`${THAI}<br>${THAI}`) + furniture, split + broken), []);
  assert.deepEqual(await missing(bold(`${THAI}<i></i>${THAI}`) + furniture, split + broken), []);
});

test("a label of only \u2605, or only Thai, in a font that is there is no error", { skip }, async () => {
  const s = await readPage(page, pageWith(textIn("'Fredoka One'", "\u2605") + textIn("'Fredoka One'", THAI, "B")), "phone");
  assert.deepEqual([s.missing, s.errors], [[], []]);
  // A web font that has no Latin letters at all.
  const thaiOnly = fontFace("Only Thai").replace("}", ";unicode-range:U+E00-E7F}");
  assert.deepEqual((await readPage(page, pageWith(textIn("'Only Thai'", THAI), thaiOnly), "phone")).missing, []);
});

test("the fonts that drew an element's own text are read, most letters first, without its children's", { skip }, async () => {
  const s = await readPage(page, pageWith(`<div data-ui="A" style="font-family:'Fredoka One'">ab<b data-ui="B" style="font-family:monospace">inside</b>cde</div><i data-ui="C" style="display:none">x</i><i data-ui="D"></i>`), "phone");
  const [a, b, c, d] = ["A", "B", "C", "D"].map((name) => by(s, name).fonts);
  assert.deepEqual([a.length, a[0].letters, b.length, b[0].letters, c, d], [1, 5, 1, 6, [], []]);
  assert.notEqual(a[0].family, b[0].family);
  assert.equal(typeof a[0].custom, "boolean");
  const mixed = by(await readPage(page, pageWith(textIn("'Fredoka One',monospace", `abcdefgh ${THAI}`)), "phone"), "A").fonts;
  assert.ok(mixed.every(({ letters }, k) => k === 0 || letters <= mixed[k - 1].letters) && mixed[0].letters >= 8, JSON.stringify(mixed));
});

test("the families that the page has an @font-face for are named", { skip }, async () => {
  const s = await readPage(page, pageWith(textIn("Kanit", "GO"), fontFace("Kanit")), "phone");
  assert.deepEqual([...s.web].sort(), ["Fredoka One", "Kanit"]);
});

test("a script that replaces a text while it is read doesn't stop the reading", { skip }, async () => {
  const moving = Object.create(page, { send: { value: async (method, params) => {
    const answer = await page.send(method, params);
    if (method === "DOM.getDocument") await page.eval('document.querySelector("[data-ui=A]").textContent = "2"');
    return answer;
  } } });
  const s = await readPage(moving, pageWith(textIn("Arial", "1") + textIn("Arial", "GO", "B")), "phone");
  assert.deepEqual([by(s, "A").text, by(s, "A").fonts, by(s, "B").fonts.length], ["1", [], 1]);
});

test("a drop-shadow's colour is read as rgb", { skip }, async () => {
  const s = await readPage(page, pageWith('<div data-ui="A" style="filter:drop-shadow(0 2px 0 oklch(0 0 0))">x</div>'), "phone");
  assert.equal(by(s, "A").style.filter, "drop-shadow(rgb(0, 0, 0) 0px 2px 0px)");
});

const STRIPES = "background:repeating-linear-gradient(90deg,#fff 0 4px,#0000 4px 8px)";

test("a ::before becomes an element in its place", { skip }, async () => {
  const css = `.bar{left:100px;top:50px;width:200px;height:30px;background:#c00}.bar::before{content:"";position:absolute;inset:5px 10px;${STRIPES}}`;
  const s = await readPage(page, pageWith('<div data-ui="Bar" class="bar"><b data-ui="N">7</b></div>', css), "phone");
  const [stripes, ...more] = copies(s, "Bar");
  assert.deepEqual([more.length, stripes.tag, stripes.classes, stripes.pseudoOf, stripes.box, stripes.text], [0, "span", ["before"], "before", [110, 55, 180, 20], null]);
  assert.match(stripes.style["background-image"], /^repeating-linear-gradient/);
  assert.deepEqual([by(s, "Bar").pseudo, by(s, "Bar").pseudoOf, nameNodes(s.nodes)], [[], null, ["Bar", "Bar_Before", "N"]]);
});

/** The page as it is written, before the reader: each named element's box from the screen's corner, and its styles. */
const asWritten = async (file) => {
  await page.resize(844, 390);
  await page.goto(pathToFileURL(file).href);
  return page.eval(`(() => {
    const corner = document.querySelector(".safe").getBoundingClientRect();
    return Object.fromEntries([...document.querySelectorAll("[data-ui]")].map((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return [el.dataset.ui, { box: [left - corner.left, top - corner.top, width, height].map((n) => Math.round(n * 1000) / 1000), style: ${JSON.stringify(STYLE_PROPS)}.map((prop) => style.getPropertyValue(prop)) }];
    }));
  })()`);
};
const asRead = (s) => Object.fromEntries(s.nodes.filter((n) => n.ui !== null).map(({ ui, box, style }) => [ui, { box, style: STYLE_PROPS.map((prop) => style[prop]) }]));

test("it changes nothing else on the page", { skip }, async () => {
  const css = `.row{width:300px;height:40px;display:flex;gap:6px;align-items:center;background:#123}.row b{flex:1;color:#fff}.row::before{content:"HP " attr(data-n);color:#ff0;font-size:20px}
    .row::after{content:"";width:12px;height:12px;border-radius:50%;background:#0f0}.tag{top:80px;background:#eee}.tag::before{content:"\\201c two words ";font-weight:700}.tag::after{content:"";position:absolute;right:-6px;top:-6px;width:12px;height:12px;background:red}`;
  const file = pageWith('<div data-ui="Row" class="row" data-n="9"><b data-ui="One">1</b><b data-ui="Two">2</b></div><div data-ui="Tag" class="tag">said</div>', css);
  const before = await asWritten(file);
  const s = await readPage(page, file, "phone");
  assert.deepEqual(asRead(s), before);
  assert.deepEqual([copies(s, "Row").length, copies(s, "Tag").length, copies(s, "Row")[0].text], [2, 2, "HP 9"]);
});

test("where an element more would change its neighbours, the ::before stays as it was", { skip }, async () => {
  const css = `.row{width:300px;height:40px;display:flex;gap:6px}.row b{color:#fff}.row b:first-child{color:#f00;padding-left:9px}.row::before,.bar::before{content:"";width:12px;height:12px;background:#0f0}
    .bar{top:80px;width:90px;height:20px;background:#00f}.bar::before{position:absolute}`;
  const file = pageWith('<div data-ui="Row" class="row"><b data-ui="One">1</b><b data-ui="Two">2</b></div><div data-ui="Bar" class="bar"></div>', css);
  const before = await asWritten(file);
  const s = await readPage(page, file, "phone");
  assert.deepEqual(asRead(s), before);
  assert.deepEqual([by(s, "Row").pseudo, copies(s, "Row").length, by(s, "Bar").pseudo, copies(s, "Bar").length], [["before"], 0, [], 1]);
  assert.equal(await page.eval('getComputedStyle(document.querySelector(".row"), "::before").content'), '""');
});

test("a ::before that stays as it was is still at rest", { skip }, async () => {
  const css = `@keyframes in{from{opacity:0}}@keyframes run{to{opacity:.1}}.row b:first-child{color:#f00}.row b:last-child{color:#00f}
    .row::before{content:"a";animation:in 9s both}.row::after{content:"b";animation:run 9s infinite}`;
  const s = await readPage(page, pageWith('<div data-ui="Row" class="row"><b>1</b><b>2</b></div>', css), "phone");
  assert.deepEqual(by(s, "Row").pseudo, ["before", "after"]);
  assert.deepEqual(await page.eval('["::before", "::after"].map((which) => getComputedStyle(document.querySelector(".row"), which).opacity)'), ["1", "1"]);
});

test("a page's own rules for spans, !important or not, don't reach the element a ::before becomes", { skip }, async () => {
  const css = `span{color:#00f!important;margin-left:40px!important;opacity:.2!important}.a span::before,span::after{content:"no"!important}.a::before{content:"GO";color:#0f0;font-size:20px}`;
  const s = await readPage(page, pageWith('<div data-ui="A" class="a">x</div>', css), "phone");
  const [go] = copies(s, "A");
  assert.deepEqual([go.text, go.box[0], go.style.color, go.style.opacity, go.pseudo, by(s, "A").pseudo], ["GO", 0, "rgb(0, 255, 0)", "1", [], []]);
});

test("a moving backdrop doesn't keep a ::before from becoming an element", { skip }, async () => {
  const css = '.bg2{inset:0;background:#000}.a{width:40px;height:20px}.a::before{content:"";position:absolute;inset:4px;background:#0f0}';
  const s = await readPage(page, pageWith('<div class="bg2"></div><div data-ui="A" class="a"></div><script>let n = 0; setInterval(() => { document.querySelector(".bg2").style.background = `hsl(${(n += 40)} 80% 50%)`; }, 5)</script>', css), "phone");
  assert.equal(copies(s, "A").length, 1);
});

test("text in ::after is text", { skip }, async () => {
  const s = await readPage(page, pageWith('<div data-ui="A" class="a">SALE</div>', `.a{font-family:"Fredoka One"}.a::after{content:"50% \\"off\\"" / "sale / half";position:absolute;left:60px;top:4px;white-space:nowrap;text-transform:uppercase}`), "phone");
  const [off] = copies(s, "A");
  assert.deepEqual([off.text, off.rows.map((row) => row.text), off.fonts[0]?.letters, by(s, "A").text], ['50% "OFF"', ['50% "OFF"'], 9, "SALE"]);
});

test("a picture in a ::before is an <img> in the element it becomes", { skip }, async () => {
  const src = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='10'><path d='M0 0H14V10H0z' fill='red'/></svg>`;
  const s = await readPage(page, pageWith('<div data-ui="A" class="a">x</div>', `img{width:99px!important}.a::before{content:url("${src}") "hi"}`), "phone");
  const [copy] = copies(s, "A");
  const [img, ...more] = s.nodes.filter((n) => n.parent === copy.i);
  assert.deepEqual([copy.text, more.length, img.tag, img.pseudoOf, img.box.slice(2), img.src.slice(0, 18)], ["hi", 0, "img", null, [14, 10], "data:image/svg+xml"]);
});

test("a live fill that leans in an upright bar has the box that a script sizes; another shape, and one in a bar that leans, all of it", { skip }, async () => {
  const bar = (name, more, live) => `<div data-ui="${name}" style="left:0;top:0;width:200px;height:30px;${more}"><i data-ui="${name}Fill" ${live} style="position:absolute;left:20px;top:0;width:100px;height:30px;transform:skewX(-9deg)"></i></div>`;
  const { nodes } = await readPage(page, pageWith(bar("A", "", "data-live") + bar("B", "", "") + bar("C", "transform:skewX(-9deg)", "data-live")), "phone");
  const [a, b, c] = ["AFill", "BFill", "CFill"].map((ui) => nodes.find((node) => node.ui === ui).box);
  const lean = 30 * Math.tan((9 * Math.PI) / 180);
  [a[0] - 20, a[2] - 100, a[3] - 30, b[0] - 20 + lean / 2, b[2] - 100 - lean, c[2] - 100 - 2 * lean].forEach((n) => assert.ok(Math.abs(n) < 0.01, `${a} ${b} ${c}`));
});

test("a ::before that isn't text, a picture or a box is left as it is", { skip }, async () => {
  const s = await readPage(page, pageWith('<div data-ui="A" class="a">x</div>', '.a{counter-reset:n 3}.a::before{content:counter(n) ". "}'), "phone");
  assert.deepEqual([by(s, "A").pseudo, copies(s, "A").length], [["before"], 0]);
});

test("a missing background, border or mask picture of a block is its error, its pseudo-elements' too", { skip }, async () => {
  const errors = async (html, css) => (await readPage(page, pageWith(html, css), "phone")).errors;
  const box = (name, look) => `<div data-ui="${name}" class="${name.toLowerCase()}" style="width:40px;height:40px;${look}"></div>`;
  const gone = (name, file) => `${name}: the picture ${file} doesn't load`;
  assert.deepEqual(await errors(box("A", "background:linear-gradient(red,red),url(a.png)") + box("B", "border:4px solid;border-image:url('b (1).png') 4") + '<img data-ui="C" src="c.png">'),
    [gone("A", "a.png"), gone("B", "b (1).png"), gone("C", "c.png")]);
  assert.deepEqual(await errors(box("A", ""), '.a::before{content:"";position:absolute;inset:0;background:url(d.png)}.a::after{content:counter(n) url(e.png)}'), [gone("A", "e.png"), gone("A_Before", "d.png")]);
  // Chrome takes no mask from a file for a page that is a file, there or not.
  assert.deepEqual(await errors(box("A", "background:red;mask-image:url(m.png)")), [`${gone("A", "m.png")}: a page on this PC can take a mask only from a data: URL`]);
  assert.deepEqual(await errors('<svg data-ui="A" width="20" height="20"><image href="f.png" width="9" height="9"/></svg>'), [gone("A", "f.png")]);
  const good = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='4' height='4'/>";
  assert.deepEqual(await errors(box("A", `background:url(&quot;${good}&quot;);mask-image:url(&quot;${good}&quot;)`) + box("B", "background:red;clip-path:url(#c);mask-image:url(#m)")), []);
});

test("a backdrop that doesn't load is no error, and what the console said can be read", { skip }, async () => {
  const backdrop = '<div class="bg2"><img src="sky.png"></div><div data-mock style="width:9px;height:9px;background:url(tree.png)"></div>';
  const s = await readPage(page, pageWith(`${backdrop}<div data-ui="A" style="width:9px;height:9px;background:red"></div><script>console.error("odd"); throw new Error("oops")</script>`), "phone");
  assert.deepEqual(s.errors, []);
  assert.match(s.console.join("\n"), /oops/);
  assert.match(s.console.join("\n"), /tree\.png/);
  const block = await readPage(page, pageWith('<div data-ui="A"><img src="coin.png"></div>'), "phone");
  assert.deepEqual(block.errors, ["A_Img: the picture coin.png doesn't load"]);
});

test("the ::before of a part that is off the page, or far larger than it, is read too", { skip }, async () => {
  const css = '.a{left:-500px;width:200px;height:40px}.b{left:-10000px;width:9px;height:9px}.c{width:20px;height:20px}.a::before,.b::before{content:"";display:block;width:9px;height:9px;background:red}.c::before{content:"";position:absolute;left:0;top:0;width:90000px;height:90000px;background:red}';
  const s = await readPage(page, pageWith('<div data-ui="A" class="a"></div><div data-ui="B" class="b"></div><div data-ui="C" class="c"></div>', css), "phone");
  assert.deepEqual(["A", "B", "C"].map((name) => copies(s, name).length), [1, 1, 1]);
});

test("an odd file name is named as it is written", { skip }, async () => {
  const s = await readPage(page, pageWith('<img data-ui="A" src="100%.png"><svg data-ui="B" width="9" height="9"><image width="9" height="9"/></svg>'), "phone");
  assert.deepEqual(s.errors, ["A: the picture 100%.png doesn't load"]);
});

test("a neighbour that changes is seen in a hidden part too", { skip }, async () => {
  const css = '.row{width:300px;height:40px;visibility:hidden}.row b:first-child{padding-left:9px}.row::before{content:"";display:block;width:12px;height:12px;background:#0f0}';
  const s = await readPage(page, pageWith('<div data-ui="Row" class="row"><b data-ui="One">1</b></div>', css), "phone");
  assert.deepEqual([by(s, "Row").pseudo, by(s, "One").style["padding-left"]], [["before"], "9px"]);
});

test("a ribbon that hangs from the right keeps its place when its ::before becomes an element", { skip }, async () => {
  // Chrome prints a width of 50.890625px as 50.8906px, and reads that as 50.875px.
  const sizes = Array.from({ length: 24 }, (_, k) => 11 + k / 4);
  const css = `.r{width:300px;height:14px}.r::before{content:"NEW ITEM";position:absolute;right:-6px;top:0;padding:2px 7px;background:#c00;color:#fff;font-family:Fredoka One}${sizes.map((size, k) => `.r${k}{top:${k * 15}px}.r${k}::before{font-size:${size}px}`).join("")}`;
  const s = await readPage(page, pageWith(sizes.map((_, k) => `<div data-ui="R${k}" class="r r${k}"></div>`).join(""), css), "phone");
  assert.deepEqual(sizes.filter((_, k) => copies(s, `R${k}`).length !== 1), []);
});

test("an <svg>'s symbol in another file is an error", { skip }, async () => {
  const icon = (name, href) => `<svg data-ui="${name}" width="20" height="20"><use href="${href}"/></svg>`;
  const s = await readPage(page, pageWith(`<svg width="0" height="0"><symbol id="coin"><path d="M0 0H9V9H0z"/></symbol></svg>${icon("A", "icons/all.svg#coin")}${icon("B", "#coin")}${icon("C", "icons/all.svg#coin")}<div class="bg2">${icon("D", "sky.svg#x")}</div>`), "phone");
  assert.deepEqual(s.errors, ["A, C: its symbol icons/all.svg#coin isn't drawn: a page on this PC can't take a symbol from another file, put the symbol in the page"]);
});

test("a stylesheet of the page that doesn't load is an error", { skip }, async () => {
  const read = async (head, more = {}) => {
    const file = pageWith('<div data-ui="A">HI</div>');
    writeFileSync(file, readFileSync(file, "utf8").replace("<style>", `${head}<style>`));
    for (const [name, css] of Object.entries(more)) writeFileSync(join(dirname(file), name), css);
    return readPage(page, file, "phone");
  };
  const gone = (file) => `the stylesheet ${file} doesn't load, so the page isn't drawn as designed`;
  assert.deepEqual((await read('<link rel="stylesheet" href="my%20shop.css"><link rel="stylesheet" href="here.css">', { "here.css": '@import "tokens.css";' })).errors, [gone("my%20shop.css"), gone("tokens.css")]);
  assert.deepEqual((await read('<link rel="stylesheet" href="http://127.0.0.1:1/x.css">')).errors, [gone("http://127.0.0.1:1/x.css")]);
  assert.deepEqual((await read('<link rel="stylesheet" href="here.css"><link rel="stylesheet" href="paper.css" media="print"><link rel="alternate stylesheet" title="x" href="other.css">', { "here.css": "b{color:red}" })).errors, []);
  // The font it brings is what is missing, and that is said once, where a text uses it. The next page starts afresh.
  const { stylesheetErrors } = await import("../../lib/htmlui/read.mjs");
  const from = (url) => stylesheetErrors([{ url, href: url }], "file:///C:/x/");
  for (const url of ["https://fonts.googleapis.com/css2?family=Kanit", "https://fonts.googleapis.com/css?family=Kanit", "https://fonts.bunny.net/css?family=kanit", "https://use.typekit.net/abc1def.css"]) assert.deepEqual(from(url), [], url);
  // An icon font's classes are in its stylesheet, so without it the icons are gone, and no text misses its font.
  for (const url of ["https://use.fontawesome.com/releases/v5.15.4/css/all.css", "https://kit.fontawesome.com/abc.css"]) assert.equal(from(url).length, 1, url);
  assert.deepEqual(from("https://fonts.googleapis.com/icon?family=Material+Icons").length, 1);
  assert.deepEqual((await readPage(page, pageWith('<div data-ui="A">HI</div>'), "phone")).errors, []);
});
