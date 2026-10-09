/**
 * server/lib/uikit/fix.mjs
 * Turn failing findings on kit-made nodes into repairs (spec 10.2): a changed
 * compile option for the next round, or, when no repair is left, an issue
 * whose `next` names one exact change. Findings on nodes the kit didn't make
 * are never repaired; they keep report.mjs's `next`.
 *
 * Repairs, tried in order:
 *   text_overflow             an ItemGrid one column fewer; else "shorten <spec path> to N characters"
 *   crowded, near_edge, lopsided   one more spacing step for the root (at most 2); else kit_bug
 *   world_overlap             raise the later-built GUI by its height and a gap; else shorten the
 *                             MaxDistance of the lower-priority GUI (Marker over Nameplate over Sign)
 *   world_footprint, world_text_small   "shorten" (the compile already stepped the text down)
 */
import { nextFor, KIT_ONLY } from "./report.mjs";
import { WORLD, raiseFor } from "./world.mjs";

export const MAX_SPACING = 2;
export const MAX_RAISE = 3; // a billboard lifted more than 3 of its heights floats away from its target
const PRIORITY = { Marker: 3, Nameplate: 2, Sign: 1 };

/** Which compiled root holds instance `path`, and the node id inside it. */
function locate(roots, path) {
  for (const r of roots) {
    if (path === r.path || path.startsWith(`${r.path}.`)) return { root: r, id: r.name + path.slice(r.path.length) };
  }
  return null;
}

/** The nearest node at or above `id` that `map` knows. */
function climb(map, id) {
  for (let cur = id; cur; cur = cur.includes(".") ? cur.slice(0, cur.lastIndexOf(".")) : null) {
    if (map.has(cur)) return { id: cur, value: map.get(cur) };
  }
  return null;
}

/**
 * @param {object[]} findings  failing findings ({code, path, screens?, detail, other?, distance?})
 * @param {object[]} roots     the compiled roots they were found on
 * @param {object} kit         that compile's kit (origins, grids)
 * @param {object} opts        the options that compile used
 * @param {{last?: boolean, world?: object[]}} [when]  last: no round is left, so nothing is repaired and every
 *   finding is an issue; world: every world GUI as Studio measured it (kit_check), for neighbours this build didn't make
 * @returns {{opts, fixed: string[], needs: object[], changed: boolean}}
 */
export function repair(findings, roots, kit, opts, { last = false, world = [] } = {}) {
  const next = { cols: { ...opts.cols }, raise: { ...opts.raise }, range: { ...opts.range }, spacing: { ...opts.spacing } };
  const fixed = [], needs = [];
  const stepped = new Set(), moved = new Set();
  let changed = false;
  for (const f of findings) {
    const loc = locate(roots, f.path);
    // An overlap names two GUIs, and either one may be this build's. A kit-only finding has no repair: it keeps its advice.
    if ((!loc && f.code !== "world_overlap") || KIT_ONLY.includes(f.code)) {
      needs.push({ ...f, next: nextFor({ ...f, say: f.detail }) });
      continue;
    }
    switch (f.code) {
      case "text_overflow": {
        const grid = climb(kit.grids, loc.id);
        const cols = grid ? next.cols[grid.value.at] ?? grid.value.cols : 1;
        if (grid && cols > 1 && !last) {
          if (!stepped.has(grid.value.at)) {
            next.cols[grid.value.at] = cols - 1;
            fixed.push(`${grid.id.split(".").pop()}: ${cols - 1} column${cols > 2 ? "s" : ""} so every card's text fits`);
            stepped.add(grid.value.at);
            changed = true;
          }
          break;
        }
        const at = kit.origin.get(loc.id);
        const text = kit.said.get(loc.id) ?? loc.root.nodes.find((n) => n.id === loc.id)?.props.Text;
        // Studio's font ran wider than the kit's estimate: ask for a fifth fewer characters.
        const keep = text ? Math.max(1, Math.floor(Array.from(text).length * 0.8)) : null;
        needs.push({ code: f.code, path: f.path, screens: f.screens, say: f.detail, next: at && keep ? `shorten ${at} ("${text}") to at most ${keep} characters` : nextFor({ ...f, say: f.detail }) });
        break;
      }
      case "crowded":
      case "near_edge":
      case "lopsided": {
        const name = loc.root.kind === "screen" ? loc.root.name : null;
        const steps = name ? next.spacing[name] ?? 0 : MAX_SPACING;
        if (name && steps < MAX_SPACING && !last) {
          if (!stepped.has(name)) {
            next.spacing[name] = steps + 1;
            fixed.push(`${name}: one spacing step more (${f.code} at ${f.path})`);
            stepped.add(name);
            changed = true;
          }
          break;
        }
        needs.push({ code: "kit_bug", path: f.path, screens: f.screens, say: `the kit broke its own ${f.code} rule: ${f.detail}`, next: "nothing to change in the spec; tell the user the kit has a layout bug here and report it to its developers" });
        break;
      }
      case "world_overlap": {
        const a = roots.find((r) => r.path === f.path && r.world), b = roots.find((r) => r.path === f.other && r.world);
        const ours = [a, b].filter(Boolean);
        if (!ours.length) {
          needs.push({ ...f, next: nextFor({ ...f, say: f.detail }) });
          break;
        }
        // The later-built of the two goes up by its height and a gap, once; after that the lower-priority one gives way.
        const later = ours.reduce((x, y) => (roots.indexOf(y) > roots.indexOf(x) ? y : x));
        const besideLater = later === a ? f.other : f.path;
        // The neighbour as drawn: this build's, or as Studio measured it when the build didn't make it.
        const other = (later === a ? b : a)?.world ?? world.find((g) => g.path === besideLater);
        // Cameras around both, and around the GUI whose cameras saw the overlap (a third one nearby).
        const around = other && [other.anchor, later.world.anchor, ...(f.around ? [f.around] : [])];
        const lift = other && later.world.class === "BillboardGui" ? raiseFor(other, later.world, { around }) + 0.02 : Infinity;
        if (!last && lift <= MAX_RAISE && !(next.raise[later.at] > 0) && !moved.has(later.at)) {
          next.raise[later.at] = lift;
          fixed.push(`${later.path}: raised above ${besideLater} so they don't cover each other`);
          moved.add(later.at);
          changed = true;
          break;
        }
        const low = ours.reduce((x, y) => (PRIORITY[y.use] < PRIORITY[x.use] ? y : x));
        const besideLow = low === a ? f.other : f.path;
        const limit = Math.max(10, Math.floor(f.distance) - 5);
        if (!last && !moved.has(low.at) && !(next.range[low.at] <= limit)) {
          next.range[low.at] = limit;
          fixed.push(`${low.path}: shows out to ${limit} studs, since it covered ${besideLow} from ${Math.floor(f.distance)} studs`);
          moved.add(low.at);
          changed = true;
          break;
        }
        if (!moved.has(low.at)) needs.push({ code: f.code, path: low.path, say: f.detail, next: `move ${low.path} at least ${WORLD.near} studs away from ${besideLow}, or remove one of them` });
        break;
      }
      default: {
        const at = kit.origin.get(loc.id) ?? climb(kit.origin, loc.id)?.value;
        needs.push({ code: f.code, path: f.path, screens: f.screens, say: f.detail, next: at ? `shorten ${at}` : nextFor({ ...f, say: f.detail }) });
      }
    }
  }
  return { opts: next, fixed, needs, changed };
}
