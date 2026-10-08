import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { compile } from "../lib/uikit/compile.mjs";
import { loadTheme, listThemes } from "../lib/uikit/theme.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { describeCatalog } from "../lib/uikit/catalog.mjs";
import { layout } from "../lib/uikit/layout.mjs";
import { SCREENS } from "../lib/uikit/verify.mjs";

// Golden node lists (M1 spec §12), written at the kit's freeze for the benchmark (P2): every catalog example and
// two full pages, compiled in every theme, with each screen GUI's boxes on the seven screens. Any change to what
// the kit builds shows here. After a deliberate change, write them again with UIKIT_GOLDEN=write and read the diff.
const DIR = new URL("./golden/uikit/", import.meta.url);
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const TARGETS = new Map([
  ["Workspace.Guard", { path: "Workspace.Guard", found: true, class: "Model", isPart: false, attach: "Workspace.Guard.Head", pos: [0, 4.5, 0], rot: I, size: [2, 1, 1], top: 5, parts: ["Head", "Torso"] }],
  ["Workspace.Board", { path: "Workspace.Board", found: true, class: "Part", isPart: true, attach: "Workspace.Board", pos: [20, 2, 0], rot: I, size: [8, 4, 1], top: 4 }],
  ["Workspace.Shop", { path: "Workspace.Shop", found: true, class: "Model", isPart: false, attach: "Workspace.Shop.Counter", pos: [-20, 1, 0], rot: I, size: [6, 2, 2], top: 6, parts: ["Counter"] }],
]);
const items = (n) => Array.from({ length: n }, (_, i) => ({ name: `Item ${i + 1}`, price: (i + 1) * 10, currency: "Coins" }));
const PAGES = {
  "full shop": { use: "Panel", name: "Shop", title: "Armory", size: "full", content: [{ use: "ItemGrid", items: items(24) }] },
  "full rows": { use: "Panel", name: "Quests", title: "Quests", size: "full", content: Array.from({ length: 8 }, (_, i) => ({ use: "ListRow", title: `Quest ${i + 1}`, subtitle: "Win 3 rounds", value: "50", action: { label: "Claim" } })) },
};

const round = (x) => Math.round(x * 100) / 100;
// One value per line, but a list of numbers on one line, so the files stay small and their diffs readable.
const pretty = (v) => JSON.stringify(v, null, 1).replace(/\[[-\d.,\snul]+\]/g, (m) => m.replace(/\s+/g, ""));

/** Each node's box on `screen`, in node order (null for a node layout doesn't place). */
function boxes(nodes, screen) {
  const { rects } = layout(nodes, screen);
  return nodes.map((n) => {
    const b = rects.get(n.id);
    return b ? [round(b.l), round(b.t), round(b.r), round(b.b)] : null;
  });
}

/** One theme's snapshot: per example, each root's nodes and, for screen roots, its boxes on every screen. */
function snapshot(name) {
  const theme = loadTheme(name);
  const specs = Object.fromEntries(describeCatalog(theme).components.map((c) => [c.use, c.example]));
  Object.assign(specs, PAGES);
  const out = {};
  for (const [key, spec] of Object.entries(specs)) {
    const v = validate([spec], theme);
    if (v.errors.length) {
      out[key] = { errors: v.errors };
      continue;
    }
    const { roots } = compile(v.nodes, theme, { targets: TARGETS });
    out[key] = roots.map((r) => ({
      path: r.path,
      nodes: r.nodes.map((n) => ({ id: n.id, class: n.class, name: n.name, parent: n.parent, props: n.props })),
      boxes: r.kind === "screen"
        ? Object.fromEntries(SCREENS.map((s) => [s.name, boxes(r.nodes, s)]))
        : undefined,
    }));
  }
  return JSON.parse(JSON.stringify(out));
}

for (const name of listThemes()) {
  test(`golden: ${name} compiles every example and page as frozen`, () => {
    const file = new URL(`${name}.json`, DIR);
    const now = snapshot(name);
    if (process.env.UIKIT_GOLDEN === "write") {
      mkdirSync(DIR, { recursive: true });
      writeFileSync(file, pretty(now) + "\n");
    }
    assert.ok(existsSync(file), `no golden file for ${name}: run with UIKIT_GOLDEN=write`);
    assert.deepEqual(now, JSON.parse(readFileSync(file, "utf8")));
  });
}
