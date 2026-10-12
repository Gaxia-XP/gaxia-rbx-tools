/**
 * server/lib/uikit/validate.mjs
 * Check a spec against the catalog before anything changes in Studio. Safe
 * mistakes are normalised (enum case, numbers written as text); everything
 * else becomes an error that names the spec path, the problem, the fix and a
 * valid example, so a weak model can correct itself in one step.
 */
import { COMPONENTS, ZONES, RESERVED_NAMES, ITEM_STATES, textLimit } from "./catalog.mjs";
import { RARITY } from "./theme.mjs";

const MAX_TOP = 12;
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const ASSET = /^(?:rbxassetid:\/\/)?(\d{1,15})$/;
const ITEM_FIELDS = { name: 20, price: null, currency: 8, icon: null, badge: 8, rarity: null, state: null };
const KEPT = { Screen: "the kit's Screen frame", HUD: "the kit's HUD" };

const chars = (s) => Array.from(s).length;
/** Glyphs as drawn: a joined emoji (a bear, a joiner and a snowflake) is one. */
const glyphs = (s) => [...new Intl.Segmenter().segment(s)].length;
const clone = (v) => (Array.isArray(v) ? [...v] : v);

/** A component's example as it would appear here: inside content, a HUD example loses its zone. */
function exampleOf(use, isTop) {
  const { zone, ...rest } = COMPONENTS[use].example;
  return isTop || zone === undefined ? COMPONENTS[use].example : rest;
}

/**
 * @param {object|object[]} spec  one component or a list
 * @param {object} theme          a loaded theme (text limits come from it)
 * @returns {{nodes: object[], errors: {at, problem, fix, example?}[]}}
 */
export function validate(spec, theme) {
  const errors = [];
  // Returns nothing, so a slot that fails holds nothing.
  const err = (at, problem, fix, example) => {
    errors.push(example ? { at, problem, fix, example } : { at, problem, fix });
  };
  const list = Array.isArray(spec);
  const top = list ? spec : [spec];
  if (top.length === 0) err("spec", "the spec is an empty list", 'give one component or a list, e.g. {"use": "Panel", ...}', exampleOf("Panel", true));
  if (top.length > MAX_TOP) err("spec", `the spec has ${top.length} top-level components; the most is ${MAX_TOP}`, "split it into several builds");

  const nodes = [];
  top.forEach((raw, i) => {
    const n = node(raw, list ? `spec[${i}]` : "spec", true);
    if (n) nodes.push(n);
  });
  // Two windows sit side by side; a third has no room beside them.
  for (const p of nodes.filter((n) => n.use === "Panel").slice(2)) {
    err(p.at, "a third Panel: at most two windows in one build (they sit side by side)", "put its content in one of the first two Panels");
  }
  // One shop window per screen: a catalogue split over stacked Panels hides the lower one (round 2).
  const shops = nodes.filter((n) => n.use === "Panel" && n.content?.some((c) => c.use === "ItemGrid"));
  for (const s of shops.slice(1)) {
    err(s.at, `a second shop window: ${shops[0].at} already holds an ItemGrid`, `one shop window per screen: put every item in the first Panel's ItemGrid (it scrolls, up to ${COMPONENTS.ItemGrid.slots.items.keep})`);
  }
  return { nodes, errors };

  function text(v, here, limit, ex) {
    if (typeof v === "number") v = String(v);
    if (typeof v !== "string") return err(here, "is not text", "write it as a string", ex);
    const n = chars(v);
    if (n > limit) return err(here, `is ${n} characters; the limit is ${limit}`, `shorten it to ${limit} characters or fewer`, ex);
    return v;
  }

  function action(v, here, ex) {
    if (!v || typeof v !== "object" || Array.isArray(v)) return err(here, "action is not an object", 'write {"label": "Claim", "style": "primary"}', ex);
    for (const k of Object.keys(v)) if (k !== "label" && k !== "style") err(`${here}.${k}`, `an action has no key "${k}"`, "action keys are label, style", ex);
    const label = v.label === undefined || v.label === "" ? err(here, "an action needs label", 'add "label"', ex) : text(v.label, `${here}.label`, textLimit({ role: "button" }, theme), ex);
    const style = v.style === undefined ? "secondary" : choice(v.style, `${here}.style`, "style", COMPONENTS.Button.slots.style.values, ex);
    return label === undefined || style === undefined ? undefined : { label, style };
  }

  function choice(v, here, key, values, ex) {
    const hit = values.find((x) => x === String(v).toLowerCase());
    return hit ?? err(here, `${key} ${JSON.stringify(v)} is not one of ${values.join(", ")}`, `use one of ${values.join(", ")}`, ex);
  }

  function icon(v, here, ex) {
    const m = ASSET.exec(String(v));
    if (m) return `rbxassetid://${m[1]}`;
    if (typeof v === "string" && glyphs(v) >= 1 && glyphs(v) <= 2) return v;
    return err(here, `icon ${JSON.stringify(v)} is neither a 1-2 character glyph nor an asset id`, 'use a glyph like "!" or an id like "rbxassetid://123"', ex);
  }

  function number(v, here, key, slot, ex) {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    if (!Number.isFinite(n)) return err(here, `${key} ${JSON.stringify(v)} is not a number`, "write a plain number", ex);
    if ((slot.min !== undefined && n < slot.min) || (slot.max !== undefined && n > slot.max)) {
      return err(here, `${key} ${n} is outside ${slot.min} to ${slot.max}`, `use a number from ${slot.min} to ${slot.max}`, ex);
    }
    return n;
  }

  function items(v, here, slot, ex) {
    if (!Array.isArray(v)) return err(here, "is not a list", "write items as [{name, price, currency}]", ex);
    if (v.length > slot.max) return err(here, `has ${v.length} items; the most is ${slot.max}`, `give at most ${slot.max}`, ex);
    return v.map((it, i) => {
      const at = `${here}[${i}]`;
      if (!it || typeof it !== "object" || Array.isArray(it)) return err(at, "is not an item object", 'write {"name": "Iron Sword", "price": 120}', ex);
      const out = {};
      for (const k of Object.keys(it)) if (!(k in ITEM_FIELDS)) err(`${at}.${k}`, `an item has no key "${k}"`, `item keys are ${Object.keys(ITEM_FIELDS).join(", ")}`, ex);
      if (it.name === undefined || it.name === "") err(at, "an item needs name", 'add "name"', ex);
      else out.name = text(it.name, `${at}.name`, ITEM_FIELDS.name, ex);
      if (it.price !== undefined) out.price = number(it.price, `${at}.price`, "price", { min: 0 }, ex);
      if (it.currency !== undefined) out.currency = text(it.currency, `${at}.currency`, ITEM_FIELDS.currency, ex);
      if (it.icon !== undefined) out.icon = icon(it.icon, `${at}.icon`, ex);
      if (it.badge !== undefined) out.badge = text(it.badge, `${at}.badge`, ITEM_FIELDS.badge, ex);
      if (it.rarity !== undefined) out.rarity = choice(it.rarity, `${at}.rarity`, "rarity", RARITY, ex);
      if (it.state !== undefined) out.state = choice(it.state, `${at}.state`, "state", ITEM_STATES, ex);
      return out;
    });
  }

  function node(raw, at, isTop) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      err(at, "is not a component object", 'write {"use": "<Component>", ...}');
      return null;
    }
    const use = raw.use;
    const def = COMPONENTS[use];
    if (!def) {
      err(`${at}.use`, `unknown component ${JSON.stringify(use)}`, `use one of ${Object.keys(COMPONENTS).join(", ")} (uikit catalog lists them)`);
      return null;
    }
    if (isTop && def.where === "inside") {
      err(`${at}.use`, `${use} can't be at the top level`, "put it in a Panel's content", exampleOf(use, true));
      return null;
    }
    if (!isTop && (def.where === "top" || def.where === "world")) {
      err(`${at}.use`, `${use} can't be inside content`, "put it at the top level of the spec", exampleOf(use, true));
      return null;
    }
    const ex = exampleOf(use, isTop);
    const out = { use, at };
    for (const key of Object.keys(raw)) {
      if (key !== "use" && !def.slots[key]) err(`${at}.${key}`, `${use} has no key "${key}"`, `its keys are ${Object.keys(def.slots).join(", ")}`, ex);
    }
    const later = [];
    for (const [key, slot] of Object.entries(def.slots)) {
      const v = raw[key];
      const here = `${at}.${key}`;
      if (slot.type === "zone" && !isTop) {
        if (v !== undefined) err(here, "zone works only at the top level", "remove zone from components inside content", ex);
        continue;
      }
      if (v === undefined || v === null || v === "") {
        if (slot.required) err(at, `${use} needs ${key}`, `add ${key}`, ex);
        else if (slot.default !== undefined) out[key] = clone(slot.default);
        continue;
      }
      switch (slot.type) {
        case "text":
          if (slot.roleFrom) later.push(() => (out[key] = text(v, here, textLimit(slot, theme, out[slot.roleFrom]), ex)));
          else out[key] = text(v, here, textLimit(slot, theme), ex);
          break;
        case "name":
          if (typeof v !== "string" || !NAME.test(v)) err(here, `name ${JSON.stringify(v)} isn't a safe instance name`, "use a letter, then letters, digits or _ (40 at most)", ex);
          else if (RESERVED_NAMES.includes(v)) err(here, `"${v}" is kept for ${KEPT[v] ?? "a property name, so scripts can't index a child with it"}`, "pick another name", ex);
          else out[key] = v;
          break;
        case "bool":
          if (v === true || v === "true") out[key] = true;
          else if (v === false || v === "false") out[key] = false;
          else err(here, `${key} ${JSON.stringify(v)} is not true or false`, "write true or false", ex);
          break;
        case "enum":
        case "zone": {
          const values = slot.type === "zone" ? ZONES : slot.values;
          const hit = values.find((x) => x.toLowerCase() === String(v).toLowerCase());
          if (hit) out[key] = hit;
          else err(here, `${key} ${JSON.stringify(v)} is not one of ${values.join(", ")}`, `use one of ${values.join(", ")}`, ex);
          break;
        }
        case "number":
          out[key] = number(v, here, key, slot, ex);
          break;
        case "path":
          if (typeof v !== "string" || v.trim() === "") err(here, `${key} must be an instance path`, 'write a path like "Workspace.Guard"', ex);
          else out[key] = v.trim();
          break;
        case "icon":
          out[key] = icon(v, here, ex);
          break;
        case "nodes":
          if (!Array.isArray(v)) err(here, `${key} is not a list`, "write content as a list of components", ex);
          else if (v.length > slot.max) err(here, `${key} has ${v.length} entries; the most is ${slot.max}`, `give at most ${slot.max}`, ex);
          else out[key] = v.map((c, i) => node(c, `${here}[${i}]`, false)).filter(Boolean);
          break;
        case "items":
          out[key] = items(v, here, slot, ex);
          break;
        case "action":
          out[key] = action(v, here, ex);
          break;
        case "labels":
          if (!Array.isArray(v)) err(here, `${key} is not a list`, `write ${key} as a list of labels`, ex);
          else if (v.length < slot.min || v.length > slot.max) {
            err(here, `${key} has ${v.length} ${v.length === 1 ? "entry" : "entries"}; the ${v.length < slot.min ? `least is ${slot.min}` : `most is ${slot.max}`}`, `give ${slot.min} to ${slot.max} ${key}`, ex);
          } else out[key] = v.map((s, i) => text(s, `${here}[${i}]`, slot.limit, ex));
          break;
        case "tab":
          out[key] = v;
          break;
        case "lines":
          if (!Array.isArray(v)) err(here, `${key} is not a list`, "write lines as a list of strings", ex);
          else if (v.length > slot.max) err(here, `${key} has ${v.length} entries; the most is ${slot.max}`, `give at most ${slot.max} lines`, ex);
          else out[key] = v.map((s, i) => text(s, `${here}[${i}]`, theme.text[slot.role].limit, ex));
          break;
      }
    }
    later.forEach((f) => f());
    if (use === "Marker" && out.label === undefined && out.icon === undefined) err(at, "Marker needs label or icon", "add label (8 characters at most) or icon", ex);
    else if (use === "Marker" && out.label === undefined && theme.layout?.icons === false) err(`${at}.icon`, `${theme.title} markers need a label (icons are left out)`, "give the Marker a label (8 characters at most)", ex);
    if (use === "Group" && Array.isArray(out.content) && out.content.some((c) => ["ItemGrid", "Group", "ListRow", "Tabs"].includes(c.use))) {
      err(`${at}.content`, "a Group holds Buttons, Bars and Texts only", "put the ItemGrid, Group, ListRow or Tabs in the Panel's content instead", ex);
    }
    if (use === "Panel" && Array.isArray(out.content)) {
      out.content.forEach((c, i) => i > 0 && c.use === "Tabs" && err(c.at, "Tabs go first in a Panel's content", "move the Tabs to the start of content", ex));
    }
    if (use === "ItemGrid" && Array.isArray(out.items)) {
      const len = Math.min(out.items.length, def.slots.items.keep);
      if (!(Number.isInteger(out.selected) && out.selected >= 1 && out.selected <= len)) {
        err(`${at}.selected`, `selected ${JSON.stringify(out.selected)} is not one of the ${len} items`, `use a whole number from 1 to ${len} (1 is the first item)`, ex);
      }
    }
    if (use === "Tabs" && Array.isArray(out.tabs)) {
      const len = out.tabs.length;
      if (!(Number.isInteger(out.selected) && out.selected >= 1 && out.selected <= len)) {
        err(`${at}.selected`, `selected ${JSON.stringify(out.selected)} is not one of the ${len} tabs`, `use a whole number from 1 to ${len} (1 is the first tab)`, ex);
      }
    }
    return out;
  }
}
