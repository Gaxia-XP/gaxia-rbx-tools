/**
 * server/lib/uikit/compile.mjs
 * A validated spec + theme + what kit_probe found -> the roots kit_build makes.
 * Each Panel is its own ScreenGui; top-level Bars, Buttons and Texts join the
 * place's one HUD (merged with the HUD already built: an item with the same
 * name is replaced in place, a new one is added); each world component goes
 * in the part kit_probe chose. Every value is literal; the plugin only creates.
 *
 * kit_probe's answer for an adornee path:
 *   {path, found: true, class, isPart, attach, pos, rot, size, top, parts?: [names]}
 *   {path, found: false, near: [paths of the closest names beside it]}
 */
import { makeKit } from "./components/kit.mjs";
import { compilePanel, panelWidth, windowStrokePx } from "./components/panel.mjs";
import { REF } from "./scale.mjs";
import { compileHud, itemName } from "./components/hud.mjs";
import { compileNameplate } from "./components/nameplate.mjs";
import { compileMarker } from "./components/marker.mjs";
import { compileSign, studsFor } from "./components/sign.mjs";
import { WORLD as SEEN } from "./world.mjs";

const WORLD = { Nameplate: compileNameplate, Marker: compileMarker, Sign: compileSign };
// Studs between two billboards stacked on one adornee: WORLD.gap px from the farthest sample camera (40 studs), with room
// for one around a neighbour up to WORLD.near studs farther.
export const STACK_GAP = studsFor(SEEN.gap, 40 + SEEN.near);
export const HUD_USES = new Set(["Bar", "Button", "Text"]);

/** Existing HUD items with this build's items merged in: same name replaces in place, new ones go last. */
export function mergeHud(existing, added) {
  const out = [...existing];
  for (const n of added) {
    const i = out.findIndex((o) => itemName(o) === itemName(n));
    if (i >= 0) out[i] = n;
    else out.push(n);
  }
  return out;
}

/** The narrowest width (reference px, to 1 px) at which Panel `n` compiles without an error, or `w` if it errors there too. */
function needWidth(n, kit, w) {
  const ok = (x) => {
    const k = makeKit(kit.theme, kit.opts);
    k.boost = kit.opts.spacing?.[n.name] ?? 0;
    compilePanel(n, k, { x: 0, w: x, other: "" });
    return k.errors.length === 0;
  };
  if (!ok(w)) return w;
  let lo = 0.25 * w, hi = w;
  if (ok(lo)) return lo;
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Two side panels' widths in `room` reference px: each its own width when both fit; else each keeps what its content
 * needs and the rest is shared in proportion to what each would give up; when even the needs don't fit, both shrink alike.
 */
function sideWidths(panels, kit, room) {
  const ws = panels.map((p) => panelWidth(p, kit));
  const total = ws[0] + ws[1];
  if (total <= room) return ws;
  const needs = panels.map((p, i) => needWidth(p, kit, ws[i]));
  const spare = room - needs[0] - needs[1], give = total - needs[0] - needs[1];
  if (spare < 0 || give <= 0) return ws.map((w) => (w * room) / total);
  return ws.map((w, i) => needs[i] + ((w - needs[i]) * spare) / give);
}

/**
 * @param {object[]} nodes  validate()'s nodes (top level)
 * @param {object} theme    a loaded theme
 * @param {{targets?: Map<string, object>, hud?: object[], replace?: boolean, opts?: object}} found
 *   targets: kit_probe's answers by adornee path; hud: the validated items of the HUD already built;
 *   opts: repairs from fix.mjs (makeKit)
 * @returns {{roots: object[], kit: object}} roots: {container, name, path, replace, nodes, kind, world?, at?, use?, spec?, stack?}
 *   stack: the spec path of the bottom billboard of the stack this one sits on (same adornee)
 */
export function compile(nodes, theme, { targets = new Map(), hud = null, replace = false, opts = {} } = {}) {
  const kit = makeKit(theme, opts);
  const spacing = (name) => (kit.boost = opts.spacing?.[name] ?? 0);
  const roots = [];
  const taken = new Map();
  const claim = (path, at) => {
    if (taken.has(path)) kit.error(at, `${path} would be made twice (also by ${taken.get(path)})`, "give one of them another name");
    taken.set(path, at);
  };

  // Two Panels of one build are side panels: left then right, a gap apart, scaled together to fit the reference width.
  const panels = nodes.filter((x) => x.use === "Panel");
  const slots = new Map();
  if (panels.length === 2) {
    spacing(null);
    const margin = kit.gap("s"), between = kit.gap("m", windowStrokePx(kit));
    const [w1, w2] = sideWidths(panels, kit, REF.w - 2 * margin - between);
    const x1 = (REF.w - (w1 + between + w2)) / 2; // the pair is centred; at s < 1 that is the margin
    slots.set(panels[0], { x: x1, w: w1, other: panels[1].at });
    slots.set(panels[1], { x: x1 + w1 + between, w: w2, other: panels[0].at });
  }
  for (const n of panels) {
    spacing(n.name);
    const out = compilePanel(n, kit, slots.get(n));
    claim(`StarterGui.${out.root}`, n.at);
    roots.push({ kind: "screen", container: "StarterGui", name: out.root, path: `StarterGui.${out.root}`, replace, nodes: out.nodes });
  }

  const added = nodes.filter((x) => HUD_USES.has(x.use));
  if (added.length) {
    const seen = new Map();
    for (const n of added) {
      const name = itemName(n);
      if (seen.has(name)) kit.error(n.at, `two HUD items are named ${name} (also ${seen.get(name)})`, "give one of them a different name or text");
      seen.set(name, n.at);
    }
    spacing("HUD");
    const out = compileHud(mergeHud(hud ?? [], added), kit);
    claim("StarterGui.HUD", added[0].at);
    // Adding to the HUD rebuilds it: fine while nobody has edited it, otherwise only with replace.
    roots.push({ kind: "screen", container: "StarterGui", name: "HUD", path: "StarterGui.HUD", replace: replace || "if-unedited", nodes: out.nodes });
  }

  // Billboards on one adornee stack in spec order: each one shares the first one's anchor and sits a gap over the top of
  // the one before it. tops: adornee -> {lift (the shared anchor over the target's top), top (studs over it), stack}.
  const tops = new Map();
  for (const n of nodes.filter((x) => WORLD[x.use])) {
    const target = targets.get(n.adornee);
    if (!target || !target.found) {
      const near = target?.near?.length ? `use one of: ${target.near.slice(0, 5).join(", ")}` : "check the path with explore";
      kit.error(`${n.at}.adornee`, `${n.adornee} doesn't exist`, near);
      continue;
    }
    if (!target.attach && !target.isPart) {
      if (target.class === "Model") kit.error(`${n.at}.adornee`, `${n.adornee} is a Model with no parts`, "add a part to it (a Head for a character), or use another Model or part");
      else kit.error(`${n.at}.adornee`, `${n.adornee} is a ${target.class}; world GUIs go on a Model or a part`, `use a Model or a part inside ${n.adornee}`);
      continue;
    }
    if (n.use === "Sign" && !target.isPart) {
      const parts = target.parts?.length ? `use one of its parts: ${target.parts.slice(0, 5).map((p) => `${n.adornee}.${p}`).join(", ")}` : "use a Part";
      kit.error(`${n.at}.adornee`, `a Sign goes on a part and ${n.adornee} is a ${target.class}`, parts);
      continue;
    }
    spacing(null);
    const under = n.use !== "Sign" ? tops.get(n.adornee) : undefined;
    const out = WORLD[n.use](n, target, kit, under && { lift: under.lift, from: under.top + STACK_GAP });
    const w = out.world;
    if (w.class === "BillboardGui") tops.set(n.adornee, { lift: w.anchor[1] - target.top, top: w.studs[1] * (0.5 + w.sizeOffset[1]), stack: under?.stack ?? n.at });
    const path = `${out.parent}.${out.root}`;
    claim(path, n.at);
    roots.push({ kind: "world", container: out.parent, name: out.root, path, replace, nodes: out.nodes, world: out.world, at: n.at, use: n.use, spec: n, ...(under ? { stack: under.stack } : {}) });
  }
  return { roots, kit };
}

/**
 * What kit_build receives: the roots to make, and the theme to record on StarterGui. Each root
 * also carries its node list (GaxiaKit_Nodes: paths under the root, one per line), so a kit
 * instance deleted, renamed or moved by hand shows up as a hand edit.
 */
export function buildOps(roots, theme) {
  return {
    theme: theme.name,
    roots: roots.map((r) => {
      const list = r.nodes.slice(1).map((n) => n.id.slice(r.name.length + 1)).join("\n");
      return {
        container: r.container, name: r.name, replace: r.replace,
        nodes: r.nodes.map((n, i) => ({ id: n.id, parent: n.parent, class: n.class, name: n.name, props: n.props, attrs: i === 0 ? { ...n.attrs, GaxiaKit_Nodes: list } : n.attrs })),
      };
    }),
  };
}
