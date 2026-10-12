/**
 * server/lib/uikit/catalog.mjs
 * The components a model may use, their slots, and one example each. validate.mjs
 * checks specs against this table, and `uikit catalog` shows it, so the model
 * learns the kit from the tool rather than from a long prompt.
 *
 * where: "top" = top level only, "inside" = only in a content list,
 * "both" = either, "world" = top level, attached to a part or model.
 */
import { listThemes, RARITY, BUTTON_COLORS } from "./theme.mjs";

export const ZONES = Object.freeze(["top-left", "top-center", "top-right", "left", "right", "bottom-center"]);
export const ITEM_STATES = Object.freeze(["owned", "equipped", "locked"]);
export const RESERVED_NAMES = Object.freeze(["Screen", "HUD", "Name", "Parent", "Text", "Size", "Position"]);

const name = (about) => ({ type: "name", about });
const text = (o) => ({ type: "text", ...o });

export const COMPONENTS = {
  Panel: {
    where: "top",
    about: "A window: title, optional subtitle line, optional close, and a body for its content. Makes its own ScreenGui. Two Panels in one build sit side by side. After Hours puts buttons in a footer at the bottom right. One shop window per screen.",
    slots: {
      name: { ...name("the ScreenGui's name"), required: true },
      title: text({ role: "display", required: true }),
      subtitle: text({ role: "caption", limit: 32 }),
      close: { type: "bool", default: true },
      size: { type: "enum", values: ["small", "medium", "large", "full"], default: "medium" },
      backdrop: { type: "enum", values: ["none", "dim"], default: "none" },
      content: { type: "nodes", max: 8, default: [] },
    },
    example: {
      use: "Panel", name: "Shop", title: "Armory",
      content: [{ use: "ItemGrid", items: [{ name: "Iron Sword", price: 120, currency: "Coins" }] }],
    },
  },
  Button: {
    where: "both",
    about: "A button. At the top level it goes on the HUD in a zone. Set color only when the user names the button's colour.",
    slots: {
      label: text({ role: "button", required: true }),
      style: { type: "enum", values: ["primary", "secondary", "danger", "premium"], default: "secondary" },
      color: { type: "enum", values: BUTTON_COLORS },
      icon: { type: "icon" },
      zone: { type: "zone", default: "bottom-center" },
      name: name("the button's name"),
    },
    example: { use: "Button", label: "Shop", style: "primary", zone: "right" },
  },
  Bar: {
    where: "both",
    about: "A meter (track, fill, label, percent). At the top level it goes on the HUD in a zone.",
    slots: {
      label: text({ role: "caption", limit: 10, required: true }),
      kind: { type: "enum", values: ["health", "energy", "xp", "custom"], default: "custom" },
      value: { type: "number", min: 0, max: 1, default: 1 },
      zone: { type: "zone", default: "top-left" },
      name: name("the bar's name"),
    },
    example: { use: "Bar", label: "HP", kind: "health", value: 0.8, zone: "top-left" },
  },
  ItemGrid: {
    where: "inside",
    about: "Every item of a shop, in one ItemGrid (it scrolls, up to 48). After Hours: a hairline list, a [ BUY ] tape per row. Candy Night: cards beside a detail pane with one Buy for the selected item (static: selecting needs a script). each: true puts the buy button on every card (an inventory: Sell or Equip on each item). An item's rarity tints its card; its state is owned, equipped or locked.",
    slots: {
      items: { type: "items", max: 100, keep: 48, required: true },
      buy: text({ role: "button", default: "Buy" }),
      each: { type: "bool", default: false },
      selected: { type: "tab", max: 48, default: 1 },
      name: name("the grid's name"),
    },
    example: {
      use: "Panel", name: "Shop", title: "Armory",
      content: [{ use: "ItemGrid", items: [{ name: "Iron Sword", price: 120, currency: "Coins", icon: "🗡️" }, { name: "Shield", price: 80, currency: "Coins", icon: "🛡️" }] }],
    },
  },
  ListRow: {
    where: "inside",
    about: "A row: title over subtitle, a value and an action on the right. Rows in a run sit close together; the theme draws them as cards (with the icon) or as a hairline list.",
    slots: {
      title: text({ role: "body", required: true }),
      subtitle: text({ role: "caption" }),
      icon: { type: "icon" },
      value: text({ role: "number", limit: 10 }),
      action: { type: "action" },
      name: name("the row's name"),
    },
    example: {
      use: "Panel", name: "Quests", title: "Quests",
      content: [
        { use: "ListRow", title: "Daily Quest", subtitle: "Win 3 rounds", icon: "!", value: "2/3", action: { label: "Claim", style: "primary" } },
        { use: "ListRow", title: "Weekly Quest", value: "4/10" },
      ],
    },
  },
  Tabs: {
    where: "inside",
    about: "A tab bar with the selected tab drawn selected. Static: switching tabs needs a script. First in a Panel's content.",
    slots: {
      tabs: { type: "labels", min: 2, max: 5, limit: 12, required: true },
      selected: { type: "tab", max: 5, default: 1 },
      name: name("the tab bar's name"),
    },
    example: {
      use: "Panel", name: "Quests", title: "Quests",
      content: [
        { use: "Tabs", tabs: ["Daily", "Weekly"] },
        { use: "ListRow", title: "Win 3 rounds", value: "2/3" },
      ],
    },
  },
  Group: {
    where: "inside",
    about: "A row or column of Buttons, Bars and Texts. The Buttons that end a window go in one row Group, last. A dialog is a small Panel with a Text and a row Group of one or two Buttons.",
    slots: {
      direction: { type: "enum", values: ["row", "column"], default: "row" },
      gap: { type: "enum", values: ["s", "m", "l"], default: "m" },
      align: { type: "enum", values: ["start", "center", "end"], default: "center" },
      content: { type: "nodes", max: 6, required: true },
      name: name("the group's name"),
    },
    example: {
      use: "Panel", name: "Leave", title: "Leave Match?", size: "small", backdrop: "dim",
      content: [
        { use: "Text", text: "Your progress is saved." },
        { use: "Group", content: [{ use: "Button", label: "Stay", style: "primary" }, { use: "Button", label: "Leave", style: "danger" }] },
      ],
    },
  },
  Text: {
    where: "both",
    about: "A line of text styled by its role; display is the biggest (a wave or night title). At the top level it goes on the HUD in a zone.",
    slots: {
      text: text({ roleFrom: "role", required: true }),
      role: { type: "enum", values: ["display", "title", "body", "caption", "number"], default: "body" },
      zone: { type: "zone", default: "top-center" },
      name: name("the text's name"),
    },
    example: { use: "Text", text: "Wave 3", role: "title", zone: "top-center" },
  },
  Nameplate: {
    where: "world",
    about: "A character's name tag above a model: title, optional subtitle and a HEALTH meter.",
    slots: {
      adornee: { type: "path", required: true },
      title: text({ role: "title", limit: 20, required: true }),
      subtitle: text({ role: "caption", limit: 24 }),
      health: { type: "number", min: 0, max: 1 },
      name: name("the BillboardGui's name"),
    },
    example: { use: "Nameplate", adornee: "Workspace.Guard", title: "Guard", subtitle: "Lv 12", health: 0.75 },
  },
  Marker: {
    where: "world",
    about: "A big symbol or short word floating over an object, seen through walls from far away: !, ?, FREE, EXIT.",
    slots: {
      adornee: { type: "path", required: true },
      label: text({ role: "caption", limit: 8 }),
      icon: { type: "icon" },
      name: name("the BillboardGui's name"),
    },
    example: { use: "Marker", adornee: "Workspace.Shop", label: "SHOP", icon: "!" },
  },
  Sign: {
    where: "world",
    about: "Text on a part's face, legible from read_distance studs. Lines that don't fit are left out and named.",
    slots: {
      adornee: { type: "path", required: true },
      face: { type: "enum", values: ["Front", "Back", "Left", "Right", "Top", "Bottom"], default: "Front" },
      title: text({ role: "title", limit: 24, required: true }),
      subtitle: text({ role: "body", limit: 32 }),
      lines: { type: "lines", role: "body", max: 12, default: [] },
      read_distance: { type: "number", min: 4, max: 64, default: 16 },
      name: name("the SurfaceGui's name"),
    },
    example: { use: "Sign", adornee: "Workspace.Board", title: "Rules", lines: ["No running", "Be kind"] },
  },
};

/** Where a component may go, as a sentence fragment. */
export function placeOf(use) {
  return { top: "top level only", inside: "inside a content list only", both: "top level or inside content", world: "top level, on a part or model" }[COMPONENTS[use].where];
}

/** The text limit a text slot has in a theme (a fixed limit can only be tighter than the role's). */
export function textLimit(slot, theme, role) {
  const r = theme.text[role ?? slot.role];
  return Math.min(r.limit, slot.limit ?? Infinity);
}

function slotLine(slot, theme) {
  const parts = [];
  switch (slot.type) {
    case "text": parts.push(slot.roleFrom ? "text, limit set by role" : `text, at most ${textLimit(slot, theme)} characters`); break;
    case "enum": parts.push(slot.values.join(" | ")); break;
    case "number": parts.push(`number ${slot.min} to ${slot.max}`); break;
    case "bool": parts.push("true or false"); break;
    case "name": parts.push("letters, digits, _"); break;
    case "path": parts.push("instance path, e.g. Workspace.Guard"); break;
    case "icon": parts.push("emoji like 🔥, glyph or asset id"); break;
    case "zone": parts.push(`${ZONES.join(" | ")} (top level only)`); break;
    case "nodes": parts.push(`list of components (at most ${slot.max})`); break;
    case "items": parts.push(`list of {name, price, currency, icon, badge, rarity: ${RARITY.join(" | ")}, state: ${ITEM_STATES.join(" | ")}}; past ${slot.keep} are left out`); break;
    case "lines": parts.push(`list of text lines (at most ${slot.max})`); break;
    case "labels": parts.push(`list of ${slot.min} to ${slot.max} labels, each at most ${slot.limit} characters`); break;
    case "tab": parts.push(`number 1 to ${slot.max}`); break;
    case "action": parts.push(`{label, style: ${COMPONENTS.Button.slots.style.values.join(" | ")}}`); break;
  }
  if (slot.required) parts.push("required");
  else if (slot.default !== undefined && !Array.isArray(slot.default)) parts.push(`default ${slot.default}`);
  return parts.join(", ");
}

/** What `uikit catalog` returns: every component, where it goes, its slots and its example. */
export function describeCatalog(theme) {
  return {
    components: Object.entries(COMPONENTS).map(([use, def]) => ({
      use,
      where: def.where,
      about: def.about,
      slots: Object.fromEntries(Object.entries(def.slots).map(([k, s]) => [k, slotLine(s, theme)])),
      example: def.example,
    })),
    zones: ZONES,
    themes: listThemes(),
  };
}
