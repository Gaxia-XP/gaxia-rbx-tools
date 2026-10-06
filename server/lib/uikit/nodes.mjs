/**
 * server/lib/uikit/nodes.mjs
 * Build a kit tree as a flat node list ({id, parent, class, name, props, attrs}).
 * Ids are dotted paths under the root, siblings get unique names, and every
 * tracked property is baked into a GaxiaKit_<Prop> attribute so later tools
 * can tell the kit's values from a person's edits.
 */

export const KIT_VERSION = "1";
export const TRACKED = Object.freeze([
  "BackgroundColor3", "TextColor3", "Font", "Text", "Size", "Position", "Visible", "CornerRadius", "Color", "Thickness", "Image",
  "TextSize", "MaxDistance", "StudsOffsetWorldSpace", "SizeOffset", // world GUIs: what people tune by hand
]);
const TYPED = { BackgroundColor3: "Color3", TextColor3: "Color3", Color: "Color3", Size: "UDim2", Position: "UDim2", CornerRadius: "UDim", StudsOffsetWorldSpace: "Vector3", SizeOffset: "Vector2" };
const MOD_NAMES = {
  UICorner: "Corner", UIStroke: "Stroke", UIGradient: "Gradient", UIPadding: "Pad", UIListLayout: "List", UIGridLayout: "Grid",
  UIAspectRatioConstraint: "Aspect", UISizeConstraint: "Limit", UITextSizeConstraint: "TextLimit", UIFlexItem: "Flex", UIShadow: "Shadow",
};

/** "Iron Sword" -> "IronSword"; a name that starts with a digit gets an N; nothing usable -> fallback. */
export function pascal(s, fallback = "Item") {
  const words = String(s).match(/[A-Za-z0-9]+/g) ?? [];
  const out = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  if (!out) return fallback;
  return /^[0-9]/.test(out) ? `N${out}` : out;
}

function bake(props, cls) {
  const attrs = {};
  for (const p of TRACKED) {
    if (!(p in props)) continue;
    const type = p === "Color" && cls === "UIGradient" ? "ColorSequence" : TYPED[p];
    attrs[`GaxiaKit_${p}`] = type ? { type, value: props[p] } : props[p];
  }
  return attrs;
}

export class Tree {
  /** @param {string} rootClass  @param {string} rootName  @param {string} component  @param {object} props */
  constructor(rootClass, rootName, component, props = {}) {
    this.nodes = [];
    this.byId = new Map();
    this.names = new Map();
    this.push({ id: rootName, parent: null, class: rootClass, name: rootName, props, attrs: { GaxiaKit: `${component}/${rootClass}`, ...bake(props, rootClass) } });
  }

  push(n) {
    this.nodes.push(n);
    this.byId.set(n.id, n);
    return n.id;
  }

  get(id) {
    return this.byId.get(id);
  }

  unique(parent, name) {
    if (!this.names.has(parent)) this.names.set(parent, new Set());
    const used = this.names.get(parent);
    let n = name, k = 2;
    while (used.has(n)) n = `${name}${k++}`;
    used.add(n);
    return n;
  }

  /** A GuiObject (or root) child; `kit` is its GaxiaKit tag "<Component>/<part>". Returns its id. */
  add(parent, cls, name, props = {}, kit) {
    const n = this.unique(parent, name);
    return this.push({ id: `${parent}.${n}`, parent, class: cls, name: n, props, attrs: { GaxiaKit: kit, ...bake(props, cls) } });
  }

  /** A modifier (UIPadding, UICorner, ...) of `parent`, tagged <its component>/<its name>. Returns its id. */
  mod(parent, cls, props = {}) {
    const n = this.unique(parent, MOD_NAMES[cls] ?? cls);
    const component = (this.get(parent).attrs.GaxiaKit ?? "Kit/").split("/")[0];
    return this.push({ id: `${parent}.${n}`, parent, class: cls, name: n, props, attrs: { GaxiaKit: `${component}/${n}`, ...bake(props, cls) } });
  }
}
