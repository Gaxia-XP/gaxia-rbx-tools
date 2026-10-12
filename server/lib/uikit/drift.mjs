/**
 * server/lib/uikit/drift.mjs
 * What a rebuild dropped or moved since the last build of the same root (fix round 3: H12's rules cut, H05's items
 * moved out of top-left and H11's lost Sell all reached the user as success). A root is a Panel (by name), a Sign (by
 * adornee, face and name) or the HUD. Compared: ItemGrid items by name, Sign lines by text and Buttons by label (dropped
 * goes to left_out; a Button found in another root of this build moved there), and HUD items' zones (moved goes to fixed).
 * HUD items a build leaves out aren't compared: they stay on the HUD already built.
 * Read from the raw spec: index.mjs keeps each root's last built spec, or the first one asked while none is built.
 */
import { COMPONENTS } from "./catalog.mjs";
import { HUD_USES } from "./compile.mjs";

const strings = (x) => (Array.isArray(x) ? x.filter((s) => typeof s === "string") : []);
const quoted = (xs) => xs.map((s) => `"${s}"`).join(", ");

/** ItemGrid item names and Button labels anywhere in a content list. */
function collect(content, out = { items: [], buttons: [] }) {
  for (const n of Array.isArray(content) ? content : []) {
    if (!n || typeof n !== "object") continue;
    if (n.use === "ItemGrid") out.items.push(...(Array.isArray(n.items) ? n.items : []).map((it) => it?.name).filter((s) => typeof s === "string"));
    if (n.use === "Button" && typeof n.label === "string") out.buttons.push(n.label);
    collect(n.content, out);
  }
  return out;
}

/** @returns {Map<string, {name, items?, buttons?, lines?, zones?}>} a raw spec's roots, by key */
export function contentsOf(spec) {
  const roots = new Map();
  for (const n of Array.isArray(spec) ? spec : [spec]) {
    if (!n || typeof n !== "object") continue;
    if (n.use === "Panel" && typeof n.name === "string") roots.set(`Panel ${n.name}`, { name: n.name, ...collect(n.content) });
    else if (n.use === "Sign" && typeof n.adornee === "string") {
      const face = n.face ?? "Front";
      roots.set(`Sign ${n.adornee} ${face} ${n.name ?? ""}`, { name: `${n.name ?? "Sign"}${face === "Front" ? "" : ` (${face})`} on ${n.adornee}`, lines: strings(n.lines) });
    } else if (HUD_USES.has(n.use)) {
      const hud = roots.get("HUD") ?? roots.set("HUD", { name: "HUD", zones: new Map() }).get("HUD");
      hud.zones.set(`${n.use} "${n.label ?? n.text ?? n.name}"`, n.zone ?? COMPONENTS[n.use].slots.zone.default);
    }
  }
  return roots;
}

/** What changed from `prev` (all roots seen so far) to `now` (this build's): {leftOut, fixed}. */
export function driftOf(prev, now) {
  const leftOut = [], fixed = [];
  const elsewhere = (key, label) => [...now].find(([k, r]) => k !== key && r.buttons?.includes(label))?.[1].name;
  for (const [key, r] of now) {
    const p = prev.get(key);
    if (!p) continue;
    for (const kind of ["items", "lines", "buttons"]) {
      if (!p[kind] || !r[kind]) continue;
      const gone = [];
      for (const s of p[kind].filter((x) => !r[kind].includes(x))) {
        const to = kind === "buttons" ? elsewhere(key, s) : null;
        if (to) fixed.push(`Button "${s}" moved from ${r.name} to ${to} since the last build`);
        else gone.push(s);
      }
      if (gone.length) leftOut.push({ what: `${kind} ${quoted(gone)} from ${r.name}`, why: "dropped since the last build" });
    }
    for (const [id, zone] of r.zones ?? []) {
      const was = p.zones?.get(id);
      if (was && was !== zone) fixed.push(`${id} moved from ${was} to ${zone} since the last build`);
    }
  }
  return { leftOut, fixed };
}
