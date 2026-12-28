/**
 * Which element of the desktop page is which of the phone page. Pure.
 *
 * @typedef {import("./read.mjs").Snapshot} Snapshot
 * @typedef {import("./read.mjs").Node} Node
 */

/** What is in an element, but a data-gui: that is a GUI of its own. */
const kidsOf = (i, { nodes }) => nodes.filter((node) => node.parent === i && !node.mock && node.gui === null);

/**
 * Each element's twin on the desktop page: the one with its data-ui or data-gui name, or, without a name, the one in its place
 * among its parent's twin's unnamed children of the same tag and classes, when both have as many.
 * @param {Snapshot} phone @param {Snapshot | null} desktop
 * @returns {{ twins: Map<number, Node>, onlyDesktop: Node[], namesake: (node: Node) => Node | undefined }} `twins` by the phone page's
 *   index; `onlyDesktop` are the unnamed ones that are nobody's; `namesake` is the desktop page's one of the same name
 */
export function pairTwins(phone, desktop) {
  const [onDesktop, guiOnDesktop] = ["ui", "gui"].map((name) => new Map((desktop?.nodes ?? []).filter((node) => node[name] !== null).map((node) => [node[name], node])));
  const namesake = ({ ui, gui }) => (ui === null ? undefined : onDesktop.get(ui)) ?? (gui === null ? undefined : guiOnDesktop.get(gui));
  const twins = new Map();
  const onlyDesktop = [];
  function pairUp(i, other) {
    const kind = (node) => (node.ui === null ? [node.tag, ...node.classes].join(".") : null);
    const [mine, theirs] = [kidsOf(i, phone), other === null ? [] : kidsOf(other, desktop)];
    const like = (some, node) => some.filter((one) => one.ui === null && kind(one) === kind(node));
    for (const node of theirs) if (node.ui === null && like(theirs, node).indexOf(node) >= like(mine, node).length) onlyDesktop.push(node);
    for (const node of mine) {
      const same = like(mine, node);
      const there = like(theirs, node);
      const twin = node.ui !== null ? namesake(node) : same.length === there.length ? there[same.indexOf(node)] : undefined;
      if (twin) twins.set(node.i, twin);
      pairUp(node.i, twin?.i ?? null);
    }
  }
  if (desktop) {
    pairUp(-1, -1);
    for (const node of phone.nodes.filter((one) => one.gui !== null && !one.mock)) {
      const twin = namesake(node);
      if (twin) twins.set(node.i, twin);
      pairUp(node.i, twin?.i ?? null);
    }
  }
  return { twins, onlyDesktop, namesake };
}
