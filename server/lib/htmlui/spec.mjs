/**
 * The converter's tree and its check. Pure.
 *
 * @typedef {{ key: string, name: string, class: string, props: Record<string, any>, children: TreeNode[],
 *   live?: true, shadowOf?: string, textSize?: number, letters?: { live?: true, width: number, top: number, height: number } }} TreeNode
 *   `key` is unique in all the trees of a page. A prop is a plain value or a tagged one (styles.mjs); an Image is "art:<picture>".
 *   `live`: a script fills or sizes it. `shadowOf` is on a label that is another one's shadow, and on the CanvasGroup around it: that label's key.
 *   `textSize` is on a label: the size of its letters on the phone page, in CSS px. `letters` is on it too:
 *   how wide and high they are and how far below its top they start, as shares of the label's height. `live`: a script
 *   can write a longer text, up to all of the label.
 */

const OBJECTS = ["ScreenGui", "Frame", "CanvasGroup", "ScrollingFrame", "TextLabel", "ImageLabel", "ImageButton"];
const HELPERS = ["UICorner", "UIStroke", "UIShadow", "UIGradient", "UIAspectRatioConstraint", "UISizeConstraint", "UITextSizeConstraint", "UIListLayout", "UIFlexItem"];

const isNumbers = (count) => (list) => Array.isArray(list) && list.length === count && list.every(Number.isFinite);
/** [t, x] pairs, t rising from 0 to 1, at most the 20 that Roblox keeps. */
const isSequence = (isX) => (pairs) =>
  Array.isArray(pairs) && pairs.length >= 2 && pairs.length <= 20 && pairs.every(([t, x], k) => isX(x) && (k === 0 ? t === 0 : t > pairs[k - 1][0])) && pairs.at(-1)[0] === 1;
const VALUES = {
  udim: isNumbers(2),
  udim2: isNumbers(4),
  v2: isNumbers(2),
  enum: (value) => /^Enum\.\w+\.\w+$/.test(value),
  colorseq: isSequence((x) => /^#[0-9A-F]{6}$/.test(x)),
  numseq: isSequence(Number.isFinite),
  font: (face) => ["family", "weight", "style"].every((part) => typeof face?.[part] === "string"),
};

const isValue = (value) => {
  if (typeof value !== "object" || value === null) return typeof value === "number" ? Number.isFinite(value) : ["string", "boolean"].includes(typeof value);
  const [tag, ...more] = Object.keys(value);
  return more.length === 0 && Object.hasOwn(VALUES, tag) && VALUES[tag](value[tag]);
};

/** Everything wrong with a tree, a line each. @param {TreeNode} tree */
export function checkTree(tree) {
  const problems = [];
  const keys = new Set();
  (function walk(node) {
    const { key, name, class: className, props, children } = node;
    if (keys.has(key)) problems.push(`${key}: the key is used twice`);
    keys.add(key);
    if (!name) problems.push(`${key}: no name`);
    if (![...OBJECTS, ...HELPERS].includes(className)) problems.push(`${key}: unknown class ${className}`);
    // A stroke's own gradient keeps its label's off it.
    const holds = className === "UIStroke" ? children.every((kid) => kid.class === "UIGradient") : children.length === 0;
    if (HELPERS.includes(className) && !holds) problems.push(`${key}: a ${className} holds nothing`);
    for (const [prop, value] of Object.entries(props)) if (!isValue(value)) problems.push(`${key}.${prop}: ${JSON.stringify(value)} is no value`);
    // The page's names are each used once, so one of two is a part the converter made.
    for (const { name: own } of children.filter((kid, k) => !HELPERS.includes(kid.class) && children.findIndex((one) => one.name === kid.name) !== k)) {
      problems.push(`${key}: two parts in it are named ${own}, and one is the converter's own: give data-ui "${own}" another name`);
    }
    children.forEach(walk);
  })(tree);
  return problems;
}
