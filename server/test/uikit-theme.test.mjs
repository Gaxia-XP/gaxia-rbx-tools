import { test } from "node:test";
import assert from "node:assert/strict";
import { listThemes, loadTheme, checkTheme, faceAt, REQUIRED_ROLES, PAIRS, TEXT_ROLES, CORNER_PARTS, RARITY } from "../lib/uikit/theme.mjs";
import { contrast } from "../lib/uikit/geometry.mjs";
import { FONTS } from "../lib/uikit/metrics.mjs";

test("the kit ships three themes", () => {
  assert.deepEqual(listThemes(), ["after-hours", "candy-night", "gacha-gold"]);
});

test("both themes load clean: every role, font, text role and contrast pair holds", () => {
  for (const name of listThemes()) {
    const t = loadTheme(name);
    assert.equal(t.name, name);
    for (const role of REQUIRED_ROLES) assert.match(t.color[role], /^#[0-9A-F]{6}$/, `${name} ${role}`);
    for (const role of TEXT_ROLES) {
      assert.ok(FONTS.includes(t.font[role]), `${name} font ${role}`);
      const r = t.text[role];
      assert.ok(r.min >= 11 && r.max > r.min && r.limit > 0, `${name} text ${role}`);
    }
    for (const [fg, bg, need] of PAIRS) assert.ok(contrast(t.color[fg], t.color[bg]) >= need || t.textStroke, `${name} ${fg} on ${bg}`);
  }
});

test("a theme names its source (a DESIGN.md, or the study note for Gacha Gold), its licence, and every deviation", () => {
  for (const name of listThemes()) {
    const t = loadTheme(name);
    if (name === "gacha-gold") assert.equal(t.source.design, "Ui-Developement/docs/notes/2026-10-05-ui-ref-study.md");
    else assert.match(t.source.design, /^gaxia-ui\/design\/presets\/[a-z-]+\/DESIGN\.md$/);
    assert.ok(t.source.license.length > 10);
    assert.ok(Array.isArray(t.deviations) && t.deviations.length > 0);
  }
});

test("After Hours keeps its card's seven colours and three fonts", () => {
  const t = loadTheme("after-hours");
  assert.deepEqual(Object.values(t.colors).sort(), ["#050C0A", "#0C1412", "#6D7774", "#939C9A", "#BAC4C1", "#E2EDEA", "#FF2A2A"].sort());
  assert.deepEqual([...new Set(Object.values(t.font))].sort(), ["RobotoMono", "SourceSans", "SourceSansBold"]);
  assert.equal(t.button.brackets, true);
  assert.equal(t.text.button.upper, true);
  assert.equal(t.primaryPerScreen, 1);
});

test("Candy Night uses FredokaOne and BuilderSansBold, corners, a panel rim and outlined titles", () => {
  const t = loadTheme("candy-night");
  assert.deepEqual([...new Set(Object.values(t.font))].sort(), ["BuilderSansBold", "FredokaOne"]);
  assert.equal(t.corner.chip, "pill");
  assert.ok(t.stroke.panel.px > 0);
  assert.deepEqual(t.textStroke.px, { display: 2, title: 2, number: 2 });
  assert.deepEqual(t.face, { kind: "gloss", shade: 0.15 });
});

test("Candy Night opts in: a lip, rarity from its DESIGN.md, gold premium, outlined numbers", () => {
  const t = loadTheme("candy-night");
  assert.deepEqual([t.lip, t.rim, t.frame], [{ px: 3, shade: 0.35 }, null, null]);
  assert.deepEqual(t.rarity, { common: "#9AA3B8", uncommon: "#8BE22B", rare: "#4DA8FF", epic: "#BE93FF", legendary: "#FF9F1C", mythic: "#FF7AB6" });
  assert.deepEqual([t.premium, t.color.premium, t.color.onPremium, t.color.backdrop], [true, "#FFC93C", "#3A2400", "#16123A"]);
  assert.ok(t.deviations.some((d) => /uncommon/.test(d)) && t.deviations.some((d) => /epic/i.test(d)));
  assert.ok(!t.deviations.some((d) => /no darker bottom lip/.test(d)));
});

test("Gacha Gold: near-black panels, gold, every label outlined in black, split faces, a rim, a lip and a frame", () => {
  const t = loadTheme("gacha-gold");
  assert.equal(t.title, "Gacha Gold");
  assert.deepEqual([t.color.surface, t.color.raised, t.color.chip, t.color.outline, t.color.premium], ["#14141F", "#1E1E2E", "#0E0E16", "#000000", "#FFCF00"]);
  assert.deepEqual([...new Set(Object.values(t.font))].sort(), ["BuilderSansBold", "FredokaOne"]);
  assert.deepEqual(t.textStroke, { color: "outline", px: { display: 2, title: 2, body: 1.5, caption: 1.5, number: 2, button: 2 } });
  assert.deepEqual([t.face, t.rim, t.lip, t.frame], [{ kind: "split", shade: 0.15 }, { px: 2, shade: 0.12 }, { px: 3, shade: 0.35 }, [2, 3, 2]]);
  assert.deepEqual(t.rarity, { common: "#9AA3B8", uncommon: "#3BD16F", rare: "#00BEF9", epic: "#B65DFF", legendary: "#FFCF00", mythic: "#FF4D4D" });
  assert.deepEqual(t.corner, { panel: 12, card: 10, button: 10, chip: "pill", bar: "pill", world: 10, sign: 12, icon: 8 });
});

test("checkTheme lists every problem: a missing role, an unknown font, a failing pair, a bad corner, no deviations", () => {
  const raw = structuredClone(loadTheme("after-hours").raw);
  delete raw.roles.track;
  raw.fonts.body = "Comic";
  raw.roles.textDim = "rule"; // rule on panel is 4.04 < 4.5
  raw.corner.card = "round";
  raw.deviations = [];
  const problems = checkTheme(raw);
  assert.ok(problems.includes("role track is missing"), problems.join("\n"));
  assert.ok(problems.some((p) => /font body: Comic/.test(p)));
  assert.ok(problems.some((p) => /textDim on surface: 4\.0\d < 4\.5/.test(p)));
  assert.ok(problems.some((p) => /corner card: round/.test(p)));
  assert.ok(problems.includes("deviations: list every change from the source"));
  assert.equal(CORNER_PARTS.includes("card"), true);
});

test("loadTheme refuses an unknown theme and names the known ones", () => {
  assert.throws(() => loadTheme("neon"), /unknown theme "neon" \(after-hours, candy-night, gacha-gold\)/);
});

// A1 §2.1: text passes on a fill it fails alone when it has a stroke of at least 1.5 px and text and stroke reach 4.5:1.
const afterHours = () => structuredClone(loadTheme("after-hours").raw);
const problemsAbout = (raw, re) => checkTheme(raw).filter((p) => re.test(p));

test("a stroke of 1.5 px or more lets a pair pass by its stroke; under 1.5 px it doesn't count", () => {
  const raw = afterHours();
  raw.roles.onPrimary = "paper"; // paper on hazard is 3.12:1
  assert.deepEqual(problemsAbout(raw, /onPrimary on primary/), ["onPrimary on primary: 3.12 < 4.5"]);
  raw.textStroke = { color: "raised", px: { button: 1.5 } }; // paper on ink is 16.49:1
  assert.deepEqual(problemsAbout(raw, /onPrimary on primary/), []);
  raw.textStroke.px.button = 1.4;
  assert.deepEqual(problemsAbout(raw, /onPrimary on primary/), ["onPrimary on primary: 3.12 < 4.5"]);
});

test("a stroke counts only when every text role that draws the pair has one, and only against a stroke colour that reads", () => {
  const raw = afterHours();
  raw.colors.slate = "#3A4442";
  raw.roles.text = "slate"; // slate on panel fails; title, body and number draw text on surface
  raw.roles.halo = "paper";
  raw.textStroke = { color: "halo", px: { display: 2, title: 2 } };
  assert.ok(problemsAbout(raw, /^text on surface/).length === 1, checkTheme(raw).join(" | "));
  raw.textStroke.px = { display: 2, title: 2, body: 2, number: 2 };
  raw.textStroke.color = "surface"; // slate against a panel-coloured stroke still fails
  assert.ok(problemsAbout(raw, /^text on surface/).length === 1, checkTheme(raw).join(" | "));
  raw.textStroke.color = "halo";
  assert.deepEqual(problemsAbout(raw, /^text on surface/), []);
});

test("a stroke wider than 20% of its role's smallest text size is refused", () => {
  const raw = afterHours();
  raw.textStroke = { color: "raised", px: { caption: 2.2, body: 2.5 } }; // caption min 11 (2.2 px is 20%), body min 12
  assert.deepEqual(problemsAbout(raw, /^textStroke/), ["textStroke body: 2.5 px is over 20% of its smallest size (12 px)"]);
  raw.textStroke = { roles: ["title"], color: "raised", px: 2 };
  assert.deepEqual(problemsAbout(raw, /^textStroke/), ["textStroke: needs {color: <role>, px: {<text role>: px}}"]);
});

test("a button face that darkens tints its text, stroke and fill: pairs are checked where the text sits", () => {
  const raw = structuredClone(loadTheme("candy-night").raw);
  assert.equal(faceAt(raw), 1 - 0.75 * 0.15); // gloss: the text's lowest point is 75% down the face
  raw.face = { kind: "split", shade: 0.3 };
  raw.rim = { px: 2, shade: 0.1 };
  assert.equal(faceAt(raw), (1 - 0.1) * (1 - 0.3));
  assert.deepEqual(problemsAbout(raw, /onDanger on danger/), ["onDanger on danger: 3.63 < 4.5 where the button face darkens to 0.63"]);
  raw.face = { kind: "flat", shade: 0 };
  delete raw.rim;
  assert.equal(faceAt(raw), 1);
  assert.deepEqual(problemsAbout(raw, /onDanger on danger/), []);
});

test("face, rim, lip and frame are checked: kind, shade and px in range, frame colours present", () => {
  const raw = afterHours();
  raw.face = { kind: "shiny", shade: 0.15 };
  raw.rim = { px: 4, shade: 0.1 };
  raw.lip = { px: 3, shade: 0.9 };
  raw.frame = [2, 3, 1];
  assert.deepEqual(checkTheme(raw).filter((p) => /^(face|rim|lip|frame)/.test(p)), [
    "face: kind flat, split or gloss, shade 0 to 0.5",
    "rim: px 1 to 3, shade 0.05 to 0.3",
    "lip: px 1 to 8, shade 0.2 to 0.5",
    "frame: needs the roles outline and panelEdge",
  ]);
  raw.roles.outline = "ink";
  raw.roles.panelEdge = "rule";
  raw.frame = [2, 3, 6];
  assert.deepEqual(problemsAbout(raw, /^frame/), ["frame: [outer, colour, inner] px, each 0 to 6, 5 to 9 in total"]);
});

test("premium and rarity are optional, come whole, and are contrast-checked", () => {
  assert.deepEqual(RARITY, ["common", "uncommon", "rare", "epic", "legendary", "mythic"]);
  const raw = afterHours();
  raw.roles.premium = "paper";
  assert.deepEqual(problemsAbout(raw, /premium/i), ["roles premium and onPremium go together"]);
  raw.roles.onPremium = "aged"; // aged on paper fails
  assert.deepEqual(problemsAbout(raw, /premium/i), ["onPremium on premium: 1.49 < 4.5"]);
  raw.roles.rarityCommon = "dim";
  assert.deepEqual(problemsAbout(raw, /rarity/), ["rarity: give all six roles (rarityCommon, rarityUncommon, rarityRare, rarityEpic, rarityLegendary, rarityMythic) or none"]);
  for (const tier of ["Uncommon", "Rare", "Epic", "Legendary", "Mythic"]) raw.roles[`rarity${tier}`] = "paper";
  raw.roles.rarityMythic = "rule"; // rule on ink, the card, is 4.27:1: enough for the card's inner stroke, a mark
  assert.deepEqual(problemsAbout(raw, /rarity/), []);
  raw.colors.murk = "#3A4440";
  raw.roles.rarityMythic = "murk";
  assert.match(problemsAbout(raw, /rarity/).join(), /^rarityMythic on raised: [0-2]\.\d\d < 3$/);
});

test("a loaded theme lists its rarity colours and premium, or none", () => {
  const t = loadTheme("after-hours");
  assert.equal(t.rarity, null);
  assert.equal(t.premium, false);
  assert.equal(t.lip, null);
  assert.equal(t.rim, null);
  assert.equal(t.frame, null);
});

test("a stroke helps only when text and stroke reach 4.5:1", () => {
  const raw = afterHours();
  raw.roles.onPrimary = "paper"; // paper on hazard is 3.12:1
  raw.textStroke = { color: "primary", px: { button: 2 } }; // and 3.12:1 against a hazard-coloured stroke too
  assert.deepEqual(problemsAbout(raw, /onPrimary on primary/), ["onPrimary on primary: 3.12 < 4.5"]);
});

test("token edges: a face shade up to 0.5, a lip up to 8 px, a frame of 5 to 9 px; the old gradient and an unknown stroke colour are refused", () => {
  const raw = afterHours();
  raw.face = { kind: "split", shade: 0.5 };
  raw.lip = { px: 8, shade: 0.35 };
  raw.roles.outline = "ink";
  raw.roles.panelEdge = "rule";
  raw.frame = [2, 2, 1];
  assert.deepEqual(problemsAbout(raw, /^(face|lip|frame)/), []);
  raw.face.shade = 0.55;
  raw.lip.px = 8.5;
  raw.frame = [1, 2, 1];
  raw.gradient = { button: ["#FFFFFF", "#D9D9D9"] };
  raw.textStroke = { color: "glow", px: { title: 2 } };
  assert.deepEqual(problemsAbout(raw, /^(face|lip|frame|gradient|textStroke)/), [
    "textStroke: color glow is not a role with a colour",
    "gradient: replaced by face {kind, shade}",
    "face: kind flat, split or gloss, shade 0 to 0.5",
    "lip: px 1 to 8, shade 0.2 to 0.5",
    "frame: [outer, colour, inner] px, each 0 to 6, 5 to 9 in total",
  ]);
});

// Round 2, step 1: each theme designs its text at its DESIGN.md sizes and has a display role (Panel titles, big HUD text).
test("every theme has a display role with a font, and every design size lies within its role's min and max", () => {
  assert.ok(TEXT_ROLES.includes("display"));
  for (const name of listThemes()) {
    const t = loadTheme(name);
    assert.ok(FONTS.includes(t.font.display), `${name} font display`);
    for (const role of TEXT_ROLES) {
      const r = t.text[role];
      assert.equal(typeof r.design, "number", `${name} ${role} design`);
      assert.ok(r.design >= r.min && r.design <= r.max, `${name} ${role}: ${r.design} outside ${r.min}..${r.max}`);
    }
    assert.ok(t.layout.windowGrow >= 1.6 && t.layout.windowGrow <= 3, `${name} windowGrow`);
  }
  assert.equal(loadTheme("after-hours").layout.windowGrow, 3);
  assert.deepEqual(["candy-night", "gacha-gold"].map((n) => loadTheme(n).layout.windowGrow), [2.25, 2.25]);
});

test("checkTheme refuses a design size above max and a windowGrow over 3", () => {
  const raw = afterHours();
  raw.text.body.design = raw.text.body.max + 1;
  raw.layout.windowGrow = 3.5;
  assert.deepEqual(problemsAbout(raw, /design|windowGrow/), [
    `text body: design ${raw.text.body.max + 1} is outside ${raw.text.body.min} to ${raw.text.body.max}`,
    "layout.windowGrow: 1.6 to 3",
  ]);
});

// Round 2, step 3: the theme places its panels and buttons.
test("checkTheme refuses a layout it can't place: an unknown anchor, a left panel past the screen, a bad header or footer", () => {
  const raw = afterHours();
  assert.deepEqual(problemsAbout(raw, /^layout/), []);
  raw.layout.panel.width.large = 0.98; // 0.05 + 0.98 runs past the right edge
  raw.layout.header = { align: "right", subtitle: "unit" };
  raw.layout.footer = "yes";
  assert.deepEqual(problemsAbout(raw, /^layout/), [
    "layout.panel: anchor left or center; a left panel's x 0 to 0.5; widths (small, medium, large, shop) 0.2 to what the screen leaves",
    "layout.header: align left or center, subtitle unit or caption",
    "layout.footer: true or false",
  ]);
  raw.layout.panel = { anchor: "top" };
  assert.equal(problemsAbout(raw, /^layout\.panel/).length, 1);
});

// Fix round 3, step 4: a named button colour is drawn with a fill the theme already has, never a new hex (the bench's
// G3 palette is the theme file's hexes plus DESIGN.md's).
test("every colour word a theme maps resolves to a fill whose hexes are already in that theme file", async () => {
  const { BUTTON_COLORS } = await import("../lib/uikit/theme.mjs");
  for (const name of listThemes()) {
    const t = loadTheme(name);
    const map = t.layout.buttons?.colors ?? {};
    assert.ok(Object.keys(map).length > 0, name);
    const hexes = new Set(Object.values(t.raw.colors).map((h) => h.toUpperCase()));
    const cap = (k) => `${k[0].toUpperCase()}${k.slice(1)}`;
    for (const [word, kind] of Object.entries(map)) {
      assert.ok(BUTTON_COLORS.includes(word), `${name} ${word}`);
      for (const role of [kind, `on${cap(kind)}`]) assert.ok(hexes.has(t.color[role]), `${name} ${word} -> ${role} ${t.color[role]}`);
    }
  }
  const raw = afterHours();
  raw.layout.buttons = { ...raw.layout.buttons, colors: { red: "plain", teal: "primary" } };
  assert.equal(problemsAbout(raw, /layout\.buttons\.colors/).length, 1);
});
