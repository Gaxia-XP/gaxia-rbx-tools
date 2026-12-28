import { SCREENS as LINT_SCREENS } from "../uikit/verify.mjs";
import { common } from "./clip.mjs";
import { PHONE_PAGE, predict, turned } from "./fit.mjs";
import { linesHigh } from "./fonts.mjs";

/**
 * The converter's trees laid out on the seven screens of `ui lint`, and what goes wrong there: letters and buttons too
 * small to read and tap, and parts that leave the screen, lie under Roblox's own buttons or come to lie over one another,
 * though they don't on the phone page. Pure.
 *
 * @typedef {import("./read.mjs").Box} Box
 * @typedef {import("./spec.mjs").TreeNode} TreeNode
 * @typedef {{ box: Box, rotation: number }} Laid a box as it is upright, and the degrees it is turned around its own middle,
 *   with what it is in
 * @typedef {{ screen: string, what: string, elements: string[], by: number }} Finding `by`: how many px it is too much or
 *   too little
 * @typedef {{ px: number[], say: (px: number[], where: (k: number) => string) => string, isBeyond: boolean[] }} Step what to do
 *   on the page: how many px of it that takes, one way or another, and in words. `where`: the pages to do the k-th on.
 *   `isBeyond`: the screen is larger than the phone page the way that it goes, so the desktop page has a say there
 */

export const SCREENS = Object.freeze(LINT_SCREENS.map(({ name, w, h }) => ({ name, size: [w, h] })));

/** Roblox draws whole text sizes, so half a pixel less than the 14 is allowed. */
const TEXT = { least: 14, allowed: 13.5 };
const BUTTON = 44;
/** What Roblox's own buttons take of a DeviceSafeInsets GUI. In VR they are on a panel of their own. */
export const TOP_BAR = [0, 0, 164, 58];
const topBarOn = (screen) => (screen === "vr" ? null : TOP_BAR);

const OVERLAP = "overlap by";
/** How many elements, or pairs of them, a line names that is about several places. */
export const NAMED = 3;
export const namesOf = (all, most) => (all.length <= most ? all.join(", ") : `${all.slice(0, most).join(", ")} and ${all.length - most} more, ${all.length} in all`);

const round1 = (n) => Math.round(n * 10) / 10 + 0;
/** The size on the phone page that is `least` px where a part is smallest. */
const needed = (least, share) => Math.ceil(round1(least / share));
const isObject = ({ class: name }) => !name.startsWith("UI");
const helper = (node, name) => node.children.find((kid) => kid.class === name)?.props;
/** The element that a part of the tree belongs to: the converter's own parts have its name and a / in their key. */
const elementOf = ({ key }) => key.split("/", 1)[0];

/** The Fit that a part was built from, in a parent of `w` x `h`. @returns {import("./fit.mjs").Fit} */
function fitOf(node, [w, h]) {
  const { Size, Position, AnchorPoint, SizeConstraint } = node.props;
  const { MinSize, MaxSize } = helper(node, "UISizeConstraint") ?? {};
  // Both sides can be shares of one side of the parent.
  const of = { "Enum.SizeConstraint.RelativeXX": w, "Enum.SizeConstraint.RelativeYY": h }[SizeConstraint?.enum];
  const [sx, ox, sy, oy] = Size.udim2;
  return {
    Size: of === undefined ? Size.udim2 : [0, sx * of + ox, 0, sy * of + oy], Position: Position?.udim2 ?? [0, 0, 0, 0], AnchorPoint: AnchorPoint?.v2 ?? [0, 0],
    aspect: helper(node, "UIAspectRatioConstraint")?.AspectRatio ?? null, min: MinSize?.v2 ?? null, max: MaxSize?.v2 ?? null,
  };
}

/**
 * Where a UIListLayout puts what is in a box of `w`: [x, width] by key, side by side in their order. One with a UIFlexItem
 * takes the room that the others leave.
 */
function rowOf(row, kids, [w, h]) {
  const isFlex = (kid) => helper(kid, "UIFlexItem") !== undefined;
  const own = kids.map((kid) => (isFlex(kid) ? 0 : predict(fitOf(kid, [w, h]), [w, h])[2]));
  const free = w - own.reduce((sum, width) => sum + width, 0);
  const widths = kids.map((kid, k) => (isFlex(kid) ? Math.max(0, free) : own[k]));
  let x = row.HorizontalAlignment.enum.endsWith("Right") ? w - widths.reduce((sum, width) => sum + width, 0) : 0;
  return new Map(kids.map((kid, k) => {
    x += widths[k];
    return [kid.key, [x - widths[k], widths[k]]];
  }));
}

/**
 * Where Studio draws every part of a ScreenGui on a screen of `size`, by its key, less any cutting. What is in a
 * ScrollingFrame is laid out in its canvas, whose Scale is of the frame's parent; an axis at 0 is as long as the frame.
 * @param {TreeNode} tree @param {[number, number]} size
 * @returns {Map<string, Laid>}
 */
export function layout(tree, size) {
  const laid = new Map();
  /** `room`: the box that Scale is of, upright; it is turned with `holder`. `inRow`: its place in that, by a list. */
  const walk = (node, room, holder, inRow = null) => {
    const [ownX, y, ownW, h] = predict(fitOf(node, room.slice(2)), room.slice(2));
    const [x, w] = inRow ?? [ownX, ownW];
    const [middleX, middleY] = turned([room[0] + x + w / 2, room[1] + y + h / 2, 0, 0], holder.box, holder.rotation);
    const own = { box: [middleX - w / 2, middleY - h / 2, w, h], rotation: holder.rotation + (node.props.Rotation ?? 0) };
    laid.set(node.key, own);
    const [sx, ox, sy, oy] = node.props.CanvasSize?.udim2 ?? [0, 0, 0, 0];
    const inside = [own.box[0], own.box[1], sx * room[2] + ox || w, sy * room[3] + oy || h];
    const row = helper(node, "UIListLayout");
    const places = row && rowOf(row, node.children.filter(isObject), inside.slice(2));
    for (const kid of node.children.filter(isObject)) walk(kid, inside, own, places?.get(kid.key));
  };
  const screen = [0, 0, ...size];
  for (const kid of tree.children.filter(isObject)) walk(kid, screen, { box: screen, rotation: 0 });
  return laid;
}

/** The box around a tilted one, or around `seen`, what shows in it. */
const coverOf = ({ box, rotation }, seen = box) => (rotation === 0 ? seen : turned(seen, box, rotation));

/**
 * How large TextScaled draws a label's letters, as a share of the size that its height is for: smaller where it is too
 * narrow for its words. One that wraps has them in as many lines as makes them largest: its own line breaks stay, and it
 * breaks at a space alone.
 */
export function shareOf({ props: { Text, LineHeight }, letters: { width, lines } }, [, , w, h]) {
  const fits = w / (width * h);
  if (lines === undefined || fits <= 0) return Math.min(1, fits);
  const least = Text.split("\n").length;
  const most = /[^\S\n]/.test(Text) ? Infinity : least;
  const byHeight = (n) => linesHigh(lines, LineHeight) / linesHigh(n, LineHeight);
  let largest = 0;
  for (let n = least; n <= most && byHeight(n) > largest; n += 1) largest = Math.max(largest, Math.min(byHeight(n), (fits * n) / lines));
  return largest;
}

/** Where the letters of a label are: it has room beside them, and TextScaled sizes them by its height, unless it is too narrow. */
function lettersIn({ props, letters }, [x, y, w, h]) {
  const width = Math.min(w, letters.width * h);
  const before = { Left: 0, Center: (w - width) / 2, Right: w - width }[props.TextXAlignment?.enum.split(".").at(-1) ?? "Center"];
  return [x + before, y + letters.top * h, width, letters.height * h];
}

/**
 * What a player sees of a GUI, each before what is in it: its texts, buttons and live parts, and what draws something. A
 * text's shadow is none of them.
 * @returns {{ node: TreeNode, isText: boolean, isButton: boolean, holds: boolean, above: object[], path: TreeNode[], cutters: TreeNode[] }[]}
 *   `holds`: a text, a button or a live part is in it, or it is one. `above`: those it is in. `path`: all that it is in and
 *   the part itself, the outermost first. `cutters`: the parts that can cut it, the outermost first
 */
function partsOf(tree) {
  const parts = [];
  const walk = (node, above, outside, cutters) => {
    if (node.shadowOf) return;
    // The converter's own Root is as large as the screen.
    const path = elementOf(node) === "" ? outside : [...outside, node];
    const isText = node.class === "TextLabel" && node.props.Text.trim() !== "";
    const isButton = node.class === "ImageButton";
    // Its picture and the bars of its border are parts of its own.
    const draws = node.props.BackgroundTransparency < 1 || node.children.some((kid) => ["UIStroke", "UIShadow"].includes(kid.class) || /\/(Art|Border_\w+)$/.test(kid.key));
    const part = { node, isText, isButton, holds: isText || isButton || node.live === true, above, path, cutters };
    if (part.holds) for (const one of above) one.holds = true;
    const isPart = part.holds || draws;
    if (isPart) parts.push(part);
    const cuts = node.props.ClipsDescendants || ["ScrollingFrame", "CanvasGroup"].includes(node.class);
    for (const kid of node.children.filter(isObject)) walk(kid, isPart ? [...above, part] : above, path, cuts ? [...cutters, node] : cutters);
  };
  for (const kid of tree.children.filter(isObject)) walk(kid, [], [], []);
  return parts;
}

/**
 * The box that is left of a part, of a text its letters', when the last of its cutters, from `from` on, have cut it; null for none.
 * @param {boolean} scrolled it can be anywhere along the way that it scrolls
 */
function leftOf({ node, isText, cutters }, laid, from = 0, scrolled = false) {
  const own = laid.get(node.key);
  let box = coverOf(own, isText ? lettersIn(node, own.box) : own.box);
  for (const cutter of cutters.slice(from).reverse()) {
    const by = laid.get(cutter.key);
    // Studio cuts nothing off by a tilted Frame.
    if (box === null || (by.rotation !== 0 && !["ScrollingFrame", "CanvasGroup"].includes(cutter.class))) continue;
    const hole = coverOf(by);
    if (scrolled && cutter.class === "ScrollingFrame") {
      // An offset can be below 0: the content grows faster than its list.
      const [sx, ox, sy, oy] = cutter.props.CanvasSize.udim2;
      const [across, down] = [sx !== 0 || ox !== 0 ? hole : box, sy !== 0 || oy !== 0 ? hole : box];
      box = [across[0], down[1], across[2], down[3]];
    }
    box = common(box, hole);
  }
  return box;
}

/**
 * What a part is checked as: a live text as its letters are now, and as wide as its label, for a longer value. Each is
 * compared with itself on the phone page, where the label can be over a part that the letters only meet on a small screen.
 */
const extentsOf = (part) => (part.node.letters?.live ? [part, { ...part, node: { ...part.node, letters: { ...part.node.letters, width: Infinity } } }] : [part]);

/** How far two boxes lie over one another, the way that is less; 0 when they don't. */
const depth = (a, b) => {
  const both = a && b && common(a, b);
  return both ? Math.min(both[2], both[3]) : 0;
};

const SIDES = ["at the left", "at the top", "at the right", "at the bottom"];
/** How far a box reaches past each side of the screen. */
const pastOf = (box, [w, h]) => (box === null ? [0, 0, 0, 0] : [-box[0], -box[1], box[0] + box[2] - w, box[1] + box[3] - h].map((n) => Math.max(0, n)));

/** A step's px on the phone page: those on a screen, by how large a part of the page is there. What grows can keep its margins. */
const stepOf = (px, growth) => Math.max(1, Math.ceil(round1(px / Math.min(1, growth))));
/** What of it has to move for a part to go away from an edge: the outermost, but what is as wide or as high as the screen stays. */
const moverOf = ({ path }, onPage, axis) => path.find(({ key }) => onPage.get(key).box[axis + 2] < PHONE_PAGE[axis] - 1) ?? path.at(-1);
/** That by its name, "it" when the remark is about it. */
const movedName = (part, mover) => (elementOf(mover) === elementOf(part.node) ? "it" : elementOf(mover));

/** A text's height, and the shorter side of anything else. */
const extentOf = ({ node, isText }, laid) => (isText ? laid.get(node.key).box[3] : Math.min(...laid.get(node.key).box.slice(2)));

/**
 * One ScreenGui on one screen, for the rules below.
 * @typedef {{ name: string, size: [number, number], laid: Map<string, Laid>, parts: ReturnType<typeof partsOf>,
 *   onPage: Map<string, Laid>, screens: { size: [number, number], laid: Map<string, Laid> }[], growth: (part: object) => number, smallest: (part: object) => number,
 *   report: (what: string, about: object[], by: number, step?: Step) => void }} View `onPage`: the GUI on the phone page. `screens`: it on all of them. `growth`: how
 *   many times as large a part is as there; what is a hair over there is that many hairs here. `smallest`: how large it
 *   gets at least on any screen, as a share of its size there
 */

/** Letters too small to read, and buttons too small to tap. @param {View} view */
function checkSizes({ laid, parts, growth, smallest, report }) {
  for (const part of parts) {
    if (part.isText) {
      const tall = round1(part.node.textSize * growth(part));
      const letters = round1(tall * shareOf(part.node, laid.get(part.node.key).box));
      const write = `write ${needed(TEXT.least, smallest(part))} px on the phone page`;
      const narrow = `its label is too narrow for its words: write the same words on both pages, or give them more width${tall < TEXT.allowed ? `, and ${write}` : ""}`;
      if (letters < TEXT.allowed) report(`letters of ${letters} px, under ${TEXT.least}: ${letters < tall ? narrow : write}`, [part], TEXT.least - letters);
    }
    const side = round1(extentOf(part, laid));
    if (part.isButton && side < BUTTON) report(`${side} px, under the ${BUTTON} of a button: make it ${needed(BUTTON, smallest(part))} px on the phone page`, [part], BUTTON - side);
  }
}

/** Whether a part and all that sticks out of it is longer than some screen, so that no place on it is right. */
function isTooLong(mover, axis, { parts, onPage, screens }) {
  const extents = parts.filter(({ path }) => path.includes(mover)).flatMap(extentsOf).filter((extent) => {
    const there = pastOf(leftOf(extent, onPage, 0, true), PHONE_PAGE);
    return Math.max(there[axis], there[axis + 2]) <= 1;
  });
  return screens.some(({ size, laid }) => {
    const boxes = extents.map((extent) => leftOf(extent, laid)).filter(Boolean);
    return Math.max(...boxes.map((box) => box[axis] + box[axis + 2])) - Math.min(...boxes.map((box) => box[axis])) > size[axis];
  });
}

/** Parts that leave the screen, and don't on the phone page. @param {View} view */
function checkEdges({ size, laid, parts, onPage, screens, growth, report }) {
  const past = new Map();
  for (const part of parts) {
    const outs = extentsOf(part).map((extent) => {
      const there = pastOf(leftOf(extent, onPage, 0, true), PHONE_PAGE);
      const here = pastOf(leftOf(extent, laid), size);
      // What it is in has said so, unless it reaches further.
      const isNew = (n, k) => there[k] <= 1 && n - there[k] * growth(part) > 1 && !part.above.some((one) => past.get(one)?.[k] >= n - 0.5);
      return here.map((n, k) => (isNew(n, k) ? n : 0));
    });
    const out = SIDES.map((_, k) => Math.max(...outs.map((sides) => sides[k])));
    const by = Math.max(...out);
    if (by === 0) continue;
    past.set(part, out);
    const side = out.indexOf(by);
    const outermost = moverOf(part, onPage, side % 2);
    if (isTooLong(outermost, side % 2, { parts, onPage, screens })) {
      // Around its middle an edge comes in by half of it.
      report(`${round1(by)} px off the screen, with no room to move it`, [part], by, {
        px: [stepOf(2 * by, growth(part))], say: ([px], where) => `make ${elementOf(outermost)} ${px} px ${["narrower", "less high"][side % 2]} around its middle, ${where(0, "or larger on the desktop page")}`, isBeyond: [size[side % 2] > PHONE_PAGE[side % 2]],
      });
      continue;
    }
    const mover = movedName(part, outermost);
    report(`${round1(by)} px off the screen, ${SIDES[side]}`, [part], by, {
      px: [stepOf(by, growth(part))], say: ([px], where) => `move ${mover} ${px} px ${["right", "down", "left", "up"][side]} ${where(0)}`, isBeyond: [size[side % 2] > PHONE_PAGE[side % 2]],
    });
  }
}

/** Texts and buttons under Roblox's own buttons. @param {View} view */
function checkTopBar({ name, size, laid, parts, onPage, growth, report }) {
  const bar = topBarOn(name);
  if (bar === null) return;
  const under = new Set();
  for (const part of parts) {
    if (!(part.isText || part.isButton) || part.above.some((one) => under.has(one))) continue;
    const boxes = extentsOf(part).map((extent) => leftOf(extent, laid)).filter((box) => depth(box, bar) >= 1);
    if (boxes.length === 0) continue;
    const by = Math.max(...boxes.map((box) => depth(box, bar)));
    under.add(part);
    const mover = movedName(part, moverOf(part, onPage, 0));
    report(`${round1(by)} px under Roblox's top-bar buttons, which take ${bar[2]}x${bar[3]} px at the top left`, [part], by, {
      px: [0, 1].map((k) => stepOf(Math.max(...boxes.map((box) => bar[k + 2] - box[k])), growth(part))),
      say: ([across, down], where) => `move ${mover} ${across} px right or ${down} px down ${where(0)}`, isBeyond: [size.some((n, k) => n > PHONE_PAGE[k])],
    });
  }
}

const WAYS = ["from side to side", "from top to bottom"];
/** The way to part two parts that takes fewer px: 0 from side to side, 1 from top to bottom. */
const shorterWay = (px) => (px[1] < px[0] ? 1 : 0);
/**
 * How far two parts have to be parted from side to side, and from top to bottom: Infinity the way that they aren't apart on
 * the phone page, where they are apart at all. @param {Box[][]} here the two boxes, for each extent of the parts that is
 * over the other @param {(Box | null)[][]} there the same on the phone page, for each that isn't
 */
function partingOf(here, there) {
  const ways = [0, 1].map((axis) => [[0, 1], [1, 0]].map(([first, last]) => ({
    isApart: there.every((two) => two.includes(null) || two[first][axis] + two[first][axis + 2] <= two[last][axis] + 1),
    px: Math.max(...here.map((two) => two[first][axis] + two[first][axis + 2] - two[last][axis])),
  })));
  const isKnown = ways.flat().some(({ isApart }) => isApart);
  return ways.map((both) => Math.min(...both.filter(({ isApart }) => isApart || !isKnown).map(({ px }) => px)));
}

/** What two parts are in that the other isn't, and the part itself, the outermost first. */
const ownPath = ({ path }, other) => path.filter((node) => !other.path.includes(node));

/**
 * Parts that lie over one another, and don't on the phone page. A plain box can cover a text, a button or a live part, and
 * two plain ones can do as they like. @param {View} view
 */
function checkOverlaps({ size, laid, parts, onPage, growth, report }) {
  const over = new Map(parts.map((part) => [part, new Set()]));
  parts.forEach((one, k) => {
    for (const other of parts.slice(k + 1)) {
      if (!(one.holds || other.holds) || other.above.includes(one)) continue;
      // In one list both come into view, so they are compared as they are in it.
      const shared = one.cutters.findLastIndex((cutter, at) => cutter === other.cutters[at] && cutter.class === "ScrollingFrame") + 1;
      const extents = extentsOf(one).flatMap((a) => extentsOf(other).map((b) => [a, b]));
      const boxesOnPage = (two) => two.map((extent) => leftOf(extent, onPage, shared, true));
      const news = extents.flatMap((two) => {
        const here = two.map((extent) => leftOf(extent, laid, shared));
        const by = depth(...here);
        if (by < 1) return [];
        const there = depth(...boxesOnPage(two));
        return there >= 1 || by - there * Math.max(growth(one), growth(other)) < 1 ? [] : [{ by, here }];
      });
      if (news.length === 0) continue;
      if ([one, ...one.above].some((a) => [other, ...other.above].some((b) => over.get(a).has(b)))) continue;
      over.get(one).add(other);
      const by = Math.max(...news.map((one) => one.by));
      const parting = partingOf(news.map(({ here }) => here), extents.map(boxesOnPage).filter((there) => depth(...there) < 1));
      const own = [ownPath(one, other), ownPath(other, one)];
      const hidden = own.map((path) => path.find(({ props }) => props.Visible === false)).filter(Boolean).map(elementOf);
      const movers = own.map(([mover]) => elementOf(mover));
      const between = movers.every((name, at) => name === elementOf([one, other][at].node)) ? "them" : movers.join(" and ");
      const once = hidden.length === 0 ? "" : `, only if both are shown at once (${hidden.join(" and ")} ${hidden.length === 1 ? "is" : "are"} hidden)`;
      report(`${OVERLAP} ${round1(by)} px, and not on the phone page${once}`, [one, other], by, {
        px: parting.map((px) => stepOf(px, Math.min(growth(one), growth(other)))),
        say: (px, where) => {
          const way = shorterWay(px);
          return `put ${px[way]} px more between ${between} ${WAYS[way]}, ${where(way)}`;
        },
        isBeyond: size.map((n, k) => n > PHONE_PAGE[k]),
      });
    }
  });
}

/** The first number of a remark is what was measured on that screen; the rest is the same on all. */
const MEASURED = /[\d.]+ px/;
const PX = /[\d.]+ px/g;
const BOTH = /on both pages$/;
const OUT_OF_PLACE = /^[\d.]+ px (off the screen|under Roblox)/;
/** Whether a remark is about where something is, not how large it is. */
const isPlaced = (what) => what.startsWith(OVERLAP) || OUT_OF_PLACE.test(what);

const RULES = [checkSizes, checkEdges, checkTopBar, checkOverlaps];

/**
 * What is wrong with the converter's trees on the seven screens, the worst first. A closed GUI and a hidden part are
 * checked as if they were open. An overlap is one inside a GUI: a panel covers the one under it on purpose. Each remark ends
 * with what to do, in px of the phone page, and those are enough for all the screens that have it.
 * @param {TreeNode[]} trees
 * @param {boolean} [hasDesktop] a desktop page says how large and where they are on a larger screen
 * @returns {Finding[]} the elements by their names: two that overlap, else all that have the same remark
 */
export function checkScreens(trees, hasDesktop = false) {
  const remarks = [];
  /** A fault's step on all of its screens, by the remark without its number and the elements; and that of its parts alone. */
  const steps = new Map();
  const raise = (key, step) => {
    const all = steps.get(key) ?? step;
    steps.set(key, { px: all.px.map((n, k) => Math.max(n, step.px[k])), isBeyond: all.isBeyond.map((is, k) => is || step.isBeyond[k]) });
  };
  for (const tree of trees) {
    const parts = partsOf(tree);
    const onPage = layout(tree, PHONE_PAGE);
    const screens = SCREENS.map((screen) => ({ ...screen, laid: layout(tree, screen.size) }));
    const smallest = (part) => Math.min(...screens.map(({ laid }) => extentOf(part, laid))) / extentOf(part, onPage);
    for (const screen of screens) {
      const growth = (part) => extentOf(part, screen.laid) / extentOf(part, onPage);
      const report = (what, about, by, step = null) => {
        const names = about.map(({ node }) => elementOf(node));
        const fault = JSON.stringify([what.replace(MEASURED, ""), names]);
        const ofParts = JSON.stringify([fault, about.map(({ node }) => node.key)]);
        remarks.push({ screen: screen.name, what, names, by, fault, ofParts, step });
        if (step !== null) for (const key of [fault, ofParts]) raise(key, step);
      };
      for (const rule of RULES) rule({ ...screen, parts, onPage, screens, growth, smallest, report });
    }
  }
  // A button can be beside one label of an element and above another: no one way parts it from both, so each has its own.
  for (const remark of remarks) {
    if (remark.step === null || steps.get(remark.fault).px.some(Number.isFinite)) continue;
    const own = steps.get(remark.ofParts);
    remark.fault = JSON.stringify([remark.fault, shorterWay(own.px)]);
    raise(remark.fault, own);
  }
  const found = new Map();
  for (const { screen, what: remark, names, by, fault, step } of remarks) {
    const where = (k, orElse = "on the phone page") => (!hasDesktop ? "on the phone page" : steps.get(fault).isBeyond[k] ? "on both pages" : orElse);
    const what = step === null ? remark : `${remark}: ${step.say(steps.get(fault).px, where)}`;
    const key = JSON.stringify([screen, what, ...(names.length > 1 ? names : [])]);
    const one = found.get(key) ?? { screen, what, elements: [], by: round1(by) };
    one.elements = [...new Set([...one.elements, ...names])];
    found.set(key, one);
  }
  return [...found.values()].sort((a, b) => b.by - a.by);
}

/**
 * What checkScreens found, a line a fault: with the screens that have it, the worst first, and as large as it is there. Parts
 * that are in the wrong place and have the same to do are one line, with the most px of any.
 * @param {Finding[]} found
 * @returns {{ element: string, elements?: string[], what: string, screens: string[] }[]} `element`: all that have it, or the
 *   two that overlap. `elements`: every one of them, where `element` only counts some, or each with its own px and screens
 */
export function faultsOf(found) {
  const faults = new Map();
  for (const { screen, what, elements } of found) {
    for (const about of what.startsWith(OVERLAP) ? [elements] : elements.map((one) => [one])) {
      const key = JSON.stringify([what.replace(MEASURED, ""), about]);
      const fault = faults.get(key) ?? { what, about, screens: [] };
      fault.screens.push(screen);
      faults.set(key, fault);
    }
  }
  const lines = new Map();
  for (const { what, about, screens } of faults.values()) {
    // A size's px are what to write, so each has its own line.
    // The names in one can have a number of their own: Card1, Card2.
    const key = JSON.stringify(isPlaced(what) ? what.replace(/[\d.]+/g, "").replace(BOTH, "on the phone page") : [what, screens]);
    const line = lines.get(key) ?? { all: [], whats: [], on: [], screens: [] };
    line.all.push(about);
    line.whats.push(what);
    line.on.push(screens.join(", "));
    line.screens = [...new Set([...line.screens, ...screens])];
    lines.set(key, line);
  }
  // What is in the wrong place is seen first.
  const inTurn = [...lines.values()].sort((a, b) => isPlaced(b.whats[0]) - isPlaced(a.whats[0]));
  return inTurn.map(({ all, whats, on, screens }) => {
    // A step on both pages is enough for those too that need it on one.
    const what = whats.find((one) => BOTH.test(one)) ?? whats[0];
    if (all.length === 1) return { element: all[0].join(", "), what, screens };
    const names = all.map((about) => about.join(" with "));
    if (!isPlaced(what)) return { element: names.join(", "), what, screens };
    const most = whats.map((one) => one.match(PX).map(Number.parseFloat)).reduce((a, b) => a.map((n, k) => Math.max(n, b[k])));
    const isOne = (sayings) => new Set(sayings).size === 1;
    let k = 0;
    const worst = what.replace(PX, () => `${k === 0 && !isOne(whats.map((one) => one.match(MEASURED)[0])) ? "up to " : ""}${most[k++]} px`);
    const others = isOne(whats.map((one) => one.replace(PX, "").replace(BOTH, "on the phone page"))) ? "" : ", and so for the others";
    const isAlike = isOne(whats) && isOne(on);
    return { element: namesOf(names, NAMED), ...((names.length > NAMED || !isAlike) && { elements: isAlike ? names : names.map((name, n) => `${name}: ${whats[n]} (${on[n]})`) }), what: `${worst}${others}`, screens };
  });
}
