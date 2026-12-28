/**
 * The converter's tree as the plugin's kit_build reads it: a flat list, parents first. Each value is also an attribute,
 * GaxiaKit_<Prop>, so the next convert sees what somebody changed by hand. Pure.
 *
 * @typedef {import("./spec.mjs").TreeNode} TreeNode
 * @typedef {{ id: string, parent: string | null, class: string, name: string, props: Record<string, any>, attrs: Record<string, any> }} BuildNode
 */

/** The type of a tagged value, as an attribute names it. */
const TYPES = { udim: "UDim", udim2: "UDim2", v2: "Vector2", colorseq: "ColorSequence", numseq: "NumberSequence", font: "Font" };
/** Written on every GuiObject: a border is 1 px unless told otherwise, and of the others a change by hand must show. */
const DEFAULTS = { BorderSizePixel: 0, Visible: true, Rotation: 0, ZIndex: 1 };

const isHelper = ({ class: name }) => name.startsWith("UI");

/** A value as the property takes it, and as the attribute that remembers it. */
function valueOf(prop, given) {
  if (typeof given !== "object") return [given, typeof given === "string" && /Color3?$/.test(prop) ? { type: "Color3", value: given } : given];
  const [[tag, value]] = Object.entries(given);
  if (tag !== "enum") return [value, { type: TYPES[tag], value }];
  const item = value.split(".").at(-1);
  return [item, item];
}

/** The names of some siblings, each used once. A helper gives way: scripts find the page's own parts by their names. */
function namesOf(siblings) {
  const taken = new Set(siblings.filter((one) => !isHelper(one)).map(({ name }) => name));
  return siblings.map((one) => {
    if (!isHelper(one)) return one.name;
    let name = one.name;
    for (let k = 2; taken.has(name); k += 1) name = `${one.name}${k}`;
    taken.add(name);
    return name;
  });
}

/**
 * The nodes of one ScreenGui. No name has a dot (nameNodes), so an id is the path that the plugin writes for the part.
 * @param {TreeNode} tree
 * @param {Record<string, string>} images a picture's name to its rbxassetid://
 * @param {string} [page] which page it is (pageId), which the ScreenGui remembers: another page's isn't replaced unasked
 * @returns {BuildNode[]}
 */
export function toNodes(tree, images, page) {
  const nodes = [];
  (function walk(node, name, parent) {
    const id = parent === null ? name : `${parent}.${name}`;
    const props = {};
    const attrs = { GaxiaKit: `html/${node.class}` };
    const isObject = !isHelper(node) && node.class !== "ScreenGui";
    for (const [prop, given] of Object.entries({ ...(isObject && DEFAULTS), ...node.props })) {
      const picture = prop === "Image" && given.replace(/^art:/, "");
      if (picture && !images[picture]) throw new Error(`no image for ${picture}`);
      [props[prop], attrs[`GaxiaKit_${prop}`]] = valueOf(prop, picture ? images[picture] : given);
    }
    nodes.push({ id, parent, class: node.class, name, props, attrs });
    const names = namesOf(node.children);
    node.children.forEach((kid, k) => walk(kid, names[k], id));
  })(tree, tree.name, null);
  nodes[0].attrs.GaxiaKit_Nodes = nodes.slice(1).map(({ id }) => id.slice(tree.name.length + 1)).join("\n");
  if (page) nodes[0].attrs.GaxiaKit_Page = page;
  return nodes;
}
