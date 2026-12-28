import { isSizedByFile, patternGrowth } from "./background.mjs";
import { bordersOf, common, cornerOf, cutCorners, cuts as cutsInside, holdsAbsolute, insideOf, reachesCorner } from "./clip.mjs";
import { fullIn, growsWith, isSized, startOf } from "./fills.mjs";
import { LARGEST, PHONE_PAGE, SAME_SHAPE, SMALLEST, around, builtIn, drawnBox, fitBlock, fitInside, fitLines, fitPhone, isTooSteep, line, moved, turned } from "./fit.mjs";
import { familiesOf, letterSize, linesHigh, nameOf, shiftFor } from "./fonts.mjs";
import { cssZ, drawOrder, isContext, paintOrder, sortSiblings, wrongWay } from "./order.mjs";
import { LARGEST_PICTURE } from "./pixels.mjs";
import { findable, nameNodes } from "./read.mjs";
import { NAMED, SCREENS, TOP_BAR, layout, namesOf, shareOf } from "./screens.mjs";
import { checkTree } from "./spec.mjs";
import { ONE_EACH, contentBox, drawsBox, hasBorder, inkOf, isRow, letterBoxes, letterGradient, lostOf, mergeCopies, overLines, parseColor, shadowOff, styleAll, thickerLines, unlike } from "./styles.mjs";
import { pairTwins } from "./twins.mjs";

/**
 * A phone page and its desktop page, if it has one, as a GUI, and one more for each data-gui. The phone page says what
 * there is and how it looks; the desktop page says how each block grows. Pure.
 *
 * @typedef {import("./read.mjs").Snapshot} Snapshot
 * @typedef {import("./read.mjs").Node} Node
 * @typedef {import("./spec.mjs").TreeNode} TreeNode
 * @typedef {{ element: string, elements?: string[], what: string, todo: string }} ListedPart `elements`: every one of them,
 *   where `element` only counts some, each with its own `what` where these differ
 */

const enumOf = (type, item) => ({ enum: `Enum.${type}.${item}` });
const round = (n, digits = 6) => Math.round(n * 10 ** digits) / 10 ** digits + 0;
/** A fade put on top of a transparency. */
const fadeBy = (transparency, opacity) => round(1 - (1 - transparency) * opacity, 3);
const area = ([, , w, h]) => w > 0 && h > 0;
const allIn = (tree) => [tree, ...tree.children.flatMap(allIn)];

/** Studio rounds each letter's width up, so small text is wider than the page's: room a letter, and room at the end. */
const ROOM = { letter: 0.6, end: 2 };
/** TextScaled rounds a size down; half a pixel more makes that ordinary rounding. */
const ROUNDING = 0.5;
/**
 * How wide the bar of a list that scrolls is, in px. Studio keeps that much of the list's side free for it while there is
 * something to scroll, whatever the ScrollBarInset, so no row reaches the edge. The page is drawn without bars too.
 */
const SCROLL_BAR = 0;
/** A CanvasGroup cuts at its box: room around the outline in it. */
const MARGIN = 2;
/** How far apart a label can have its lines, in its text size (LineHeight). A measured text size can be 2 % over the font's line. */
const LINES_APART = { least: 1, most: 3, slack: 0.02 };
/** The narrowest and the widest screen there is. */
const WIDTHS = [Math.min, Math.max].map((end) => end(...SCREENS.map(({ size: [width] }) => width)));
/** From this share of the screen's width or height on, an element goes from edge to edge. */
const EDGE_TO_EDGE = 0.9;
/** The same for one that draws something: a panel can be nearly as large as a phone's screen. */
const FULL = 0.97;
const KEEP_SHAPE = "keep its shape on both pages, or draw it with plain CSS";
/** The DisplayOrder of the lowest data-gui; the GUI under them has 0. */
const PANEL = 10;

/** From how many px on a part is seen to have another size, or to be in another place; how many times as large a pattern is; and which share of a part its border is. */
const SEEN = { size: 1.5, place: 3, pattern: 1.1, border: 0.1 };
/** How much larger Studio draws a rotated Frame, in px on every side: measured at -4, 3 and 10 degrees, on both pages. */
const TILTED = 0.5;
/** The widest gap that this narrows by enough to see. */
const NARROW = 2.5;

/** A box as it is in another. */
const relative = ([x, y, w, h], [X, Y]) => [x - X, y - Y, w, h];
const placed = ({ Size, Position, AnchorPoint }) => ({ Size: { udim2: Size }, Position: { udim2: Position }, AnchorPoint: { v2: AnchorPoint } });

/** What nobody sees at once: what draws nothing, a detail, and what only a script or another screen size brings out. */
const NOTE = /has no size|^its scrollbar|^scrolls, and shows no bar|^letter-spacing|stretches|squeezed|keeps the phone page's|looks soft|not measured|^\d+ layers of its background repeat, so it is a picture, not a tile$|^(has|is as (wide|high) as|if a script|its lines (are one|break where)|its shadow is a label|its \d+ lines are labels) /;
/** What is missing in Roblox, or is there and not on the page, and what is drawn in another shape: all that one sees at once. */
const MISSING = /^only on the|isn't built|^hidden |^its pattern is (drawn|stretched)|its picture is stretched|^looks different to the player/;
/** What looks different on the desktop page. */
const UNLIKE = /^(looks different|its text (is|has other lines)|its lines break in) /;
/** What to do about a part that the phone page doesn't have. */
const ON_BOTH = "draw it on the phone page too, with visibility: hidden, and show it from a script";
/** Where a line stands in the list, of which the answer shows only the first: what the player sees first comes first. */
const turnOf = ({ what }) => (NOTE.test(what) ? 4 : MISSING.test(what) ? 0 : UNLIKE.test(what) ? 1 : what.startsWith("is built ") ? 2 : 3);
/** The lines on looks whose kinds are all in others, shorter ones first: they can wait. @param {{ kinds: string[] }[]} lines */
function saidAlready(lines) {
  const said = new Set();
  return new Set(lines.filter(({ kinds }) => kinds.length > 0).sort((a, b) => a.kinds.length - b.kinds.length).filter(({ kinds }) => {
    const isNew = kinds.some((kind) => !said.has(kind));
    for (const kind of kinds) said.add(kind);
    return !isNew;
  }));
}
/** What is said of all patterns that are drawn larger, smaller or stretched, and what to do about them. */
const PATTERNS = { alike: "its pattern is drawn in another size or shape than on the desktop page, by up to {x}", common: "draw each pattern the same share of its element on both pages", worst: Math.max };

const DESKTOP_PAGE = [1280, 720];
/** What is wrong with the size of each page's screen. One without a .safe or a .stage has none, and says so itself. */
export const screenErrors = (pages) => pages.filter(({ screen, nodes }) => nodes.length > 0 || screen.some((n) => n !== 0)).flatMap(({ kind, screen }) => {
  const [size, want] = [screen.slice(2), kind === "phone" ? PHONE_PAGE : DESKTOP_PAGE];
  // A desktop page can have another size, but not none.
  const isWrong = size.some((n, k) => (kind === "phone" ? Math.abs(n - want[k]) > 1 : n === 0));
  return isWrong ? [`the ${kind} page's screen is ${size.map(Math.round).join("x")}, not ${want.join("x")}: put the UI in .safe`] : [];
});

/**
 * @param {{ phone: Snapshot, desktop: Snapshot | null, families: import("./fonts.mjs").Families, name: string,
 *   art: Map<number, import("./art.mjs").Art> }} pages `art`: the phone page's (cutAll)
 * @returns {{ trees: TreeNode[], listed: ListedPart[], errors: string[] }} `trees`: the ScreenGui `name`, then one for each
 *   data-gui, the lowest first. `listed` is what they don't show as the page does. With `errors` they are not to be built.
 */
export function convertPages({ phone, desktop, families, art: cuts, name }) {
  const { nodes } = phone;
  // A tile is a part of what Roblox draws of an element itself; any other picture stands for that.
  const [art, tiles] = [false, true].map((isTile) => new Map([...cuts].filter(([, { tile }]) => (tile !== null) === isTile)));
  const names = nameNodes(nodes);
  const styled = styleAll(phone, families);
  const styledWide = desktop && styleAll(desktop, families);
  const pages = desktop ? [phone, desktop] : [phone];
  const errors = pages.flatMap((page) => page.errors.map((error) => `${page.kind} page: ${error}`));
  errors.push(...screenErrors(pages));
  const listed = [];
  /**
   * `alike`: the remark for all whose own differ only in what isn't in it, with {px} for the `worst` of their `px`, or {x} when that is how many times.
   * `common`: what to do about all of them, when each has a `todo` of its own. `kinds`: what looks different, for the order.
   */
  const list = (element, what, own, { alike = what, px = 0, worst = Math.min, common = own, kinds = [] } = {}) => {
    const same = listed.find((entry) => entry.alike === alike && entry.todo === common);
    if (same) same.all.push({ element, what, own, px });
    else listed.push({ all: [{ element, what, own, px }], alike, todo: common, worst, kinds });
  };
  const lineOf = ({ all, alike, todo, worst }) => {
    const elements = [...new Set(all.map(({ element }) => element))];
    const isOne = all.every(({ what, own }) => what === all[0].what && own === all[0].own);
    const isCommon = all.every(({ own }) => own === todo);
    return {
      element: namesOf(elements, NAMED), ...((elements.length > NAMED || !isOne) && { elements: isOne ? elements : all.map(({ element, what, own }) => `${element}: ${what}${isCommon ? "" : `: ${own}`}`) }),
      what: isOne ? all[0].what : alike.replace(/\{(px|x)\}/, (_, unit) => `${round(worst(...all.map(({ px }) => px)), 1)}${unit === "px" ? " px" : "x"}`), todo: isOne ? all[0].own : todo,
    };
  };
  /** One message a font, however many elements have it: it names the first. */
  const said = new Set();
  const fontError = (where, error) => {
    if (!said.has(error)) errors.push(`${where}: ${error}`);
    said.add(error);
  };
  /** Whether this PC lacks the font of its text. That spoils a picture too, while Roblox needs no font for one. */
  const isMissing = (page, { text, style }) => text !== null && page.missing.includes(nameOf(familiesOf(style["font-family"])[0]));
  /** The phone page's elements that are one label with another of the same text, each with that one's index. */
  const merged = new Map();
  /** What is in an element, but a data-gui: that is a GUI of its own. */
  const kidsOf = (i, page = phone) => page.nodes.filter((node) => node.parent === i && !node.mock && node.gui === null && !(page === phone && merged.has(node.i)));
  /** The element whose label has an element's text. */
  const labelOf = (i) => (merged.has(i) ? labelOf(merged.get(i)) : i);
  const guisOf = (page) => page.nodes.filter((node) => node.gui !== null && !node.mock);
  const guis = guisOf(phone);
  /** An element that the page gives a name. */
  const isNamed = (node) => node.ui !== null || node.gui !== null;
  const wideNodes = desktop?.nodes ?? [];
  const { twins, onlyDesktop, namesake } = pairTwins(phone, desktop);

  /** Whether the element or anything in it shows something. */
  const draws = (page, node) => {
    if (node.mock) return false;
    const { style } = node;
    const own = node.shown && area(node.box) && (node.src !== null || node.tag === "svg" || !/^rgba\(.*, 0\)$/.test(style["background-color"]) ||
      style["background-image"] !== "none" || hasBorder(node) || style["outline-style"] !== "none");
    return own || (node.shown && (node.text !== null || node.pseudo.length > 0 || style["box-shadow"] !== "none")) || kidsOf(node.i, page).some((kid) => draws(page, kid));
  };

  for (const page of pages) {
    const seen = new Set();
    for (const { ui } of page.nodes) {
      if (ui !== null && seen.has(ui.toLowerCase())) errors.push(`${page.kind} page: data-ui "${ui}" is used twice: give each its own name`);
      seen.add(ui?.toLowerCase());
    }
    const nameless = page.nodes.filter((node) => node.parent === -1 && !isNamed(node) && draws(page, node));
    for (const which of findable(nameless, page.nodes)) errors.push(`${page.kind} page: ${which} is drawn in the screen and has no data-ui: name it, or mark it data-mock if it isn't part of the UI`);
    // They all stand side by side in StarterGui, or in the GUI itself.
    const beside = [[name, `the GUI's own name "${name}"`], ...kidsOf(-1, page).filter(({ ui }) => ui !== null).map(({ ui }) => [ui, `data-ui "${ui}"`])];
    for (const { gui } of guisOf(page)) {
      const same = beside.find(([taken]) => taken.toLowerCase() === gui.toLowerCase());
      if (same) errors.push(`${page.kind} page: data-gui "${gui}" and ${same[1]} are one name: give each its own`);
      beside.push([gui, `data-gui "${gui}"`]);
    }
    for (const element of page.outside) list(element, `drawn outside the screen on the ${page.kind} page`, "move it into .safe, or mark it data-mock");
    for (const what of page.loose) list("the screen", `its ${what} on the ${page.kind} page`, "write it as an element, with a data-ui name");
  }

  const [mine, theirs] = [nodes, wideNodes].map((all) => all.filter((node) => isNamed(node) && !node.mock));
  if (mine.length > 0 && theirs.length > 0 && !mine.some(namesake)) errors.push("the two pages share no data-ui name");
  for (const [i, twin] of twins) {
    if (twin.gui !== nodes[i].gui) list(names[i], `its data-gui is ${nodes[i].gui ?? "missing"} on the phone page and ${twin.gui ?? "missing"} on the desktop page`, "the phone page's counts: write the same on both");
  }

  /** What a length on the screen, `here` on the phone page and `wide` on the desktop page, is on a screen `width` px wide. */
  const lengthOn = (width, here, wide) => {
    const [P, D] = [phone, desktop].map(({ screen }) => screen[2]);
    return P === D ? (here * width) / P : here + ((wide - here) * (width - P)) / (D - P);
  };
  const labelWidth = (w, letters) => w + letters * ROOM.letter + ROOM.end;
  /**
   * The box of each line's label, on one of the pages.
   * @param {Node | null} [twin] the element on the desktop page, when it is as here but larger: then a live text has no
   *   more room than that one has, in its own size
   */
  function lineBoxes(page, node, text, twin = null) {
    const high = (letterSize(text.face, text.size) + ROUNDING) * (text.wrap ? linesHigh(text.wrap.lines, text.wrap.apart) : 1);
    return text.rows.map((row) => {
      const [x, y, w, h] = row.box;
      const width = labelWidth(w, text.wrap?.letters ?? row.text.length);
      let left = { Left: x, Center: x + (w - width) / 2, Right: x + w - width }[text.align];
      let right = left + width;
      if (node.live) {
        // What wraps on the page wraps there as wide.
        const [cx, , cw] = contentBox(node);
        let [from, to] = text.wrap && !node.hugs ? [cx, cx + cw] : freeRoom(page, node, row.box).room;
        // A line as wide as the box it was made for is no block of its own.
        if (text.isPlaced && !node.hugs) [from, to] = [Math.max(from, cx), Math.min(to, cx + cw)];
        if (twin?.rows.length === 1 && !text.wrap) {
          const [there, larger] = [twin.rows[0].box, styledWide.get(twin.i).text.size / text.size];
          const { room, onScreen } = freeRoom(desktop, twin, there);
          // The room between two blocks of the screen doesn't grow as the text does: it is least on one of these pages or screens.
          const least = (here, wide) => Math.min(here, wide / larger, ...(onScreen ? WIDTHS : []).map((width) => lengthOn(width, here, wide) / Math.max(SMALLEST, lengthOn(width, 1, larger))));
          [from, to] = [x - least(x - from, there[0] - room[0]), x + w + least(to - x - w, room[1] - there[0] - there[2])];
        }
        if (text.align === "Left") right = Math.max(right, to);
        else if (text.align === "Right") left = Math.min(left, from);
        else {
          const half = Math.max(width / 2, Math.min(x + w / 2 - from, to - x - w / 2));
          [left, right] = [x + w / 2 - half, x + w / 2 + half];
        }
      }
      const middle = y + h / 2 + shiftFor(text.face) * text.size;
      return [left, middle - high / 2, right - left, high];
    });
  }

  /** An element's text with a line break wherever a line of the page ends at no space: TextScaled never breaks a word. */
  function brokenAsHere({ text, rows }) {
    let rest = text;
    return rows.map((row, k) => {
      let end = 0;
      for (let left = row.text.replace(/\s/g, "").length; left > 0; end += 1) if (/\S/.test(rest[end])) left -= 1;
      const line = rest.slice(0, end);
      const [space] = /^\s*/.exec(rest.slice(end));
      rest = rest.slice(end + space.length);
      return line + (space || k === rows.length - 1 ? space : "\n");
    }).join("");
  }

  const lettersOf = ({ text }) => text?.replace(/\s+/g, "") ?? "";
  /** After how many letters a line of the page ends, but for the last one; and those where the text has no space. */
  const endsOf = ({ rows }) => rows.slice(0, -1).map((_, k) => rows.slice(0, k + 1).map(lettersOf).join("").length);
  const forcedOf = (node) => endsOf(node).filter((count) => !new RegExp(`^(?:\\s*\\S){${count}}\\s`).test(node.text));
  /** Whether the desktop page has the same text and breaks it in other places, where there is no space: the phone page's breaks are built. */
  const breaksElsewhere = (node, twin) => lettersOf(node) === lettersOf(twin) && [[node, twin], [twin, node]].some(([one, other]) => forcedOf(one).some((count) => !endsOf(other).includes(count)));

  /** A text of several lines as one row, for one label that wraps. */
  const asOne = (text, { text: words, rows }, apart) => ({ ...text, rows: [{ text: words, box: text.box }], wrap: { lines: rows.length, apart, letters: Math.max(...rows.map((row) => row.text.length)) } });

  /**
   * The phone page's lines as the desktop page would have them, where its own text has another number of lines: in that
   * text's size and line height, at its side, no wider than its box. A box that is higher than its text keeps it at the
   * same height in it.
   * @param {Node} node the desktop page's, @param {object} text its text, @param {object} here the phone page's
   */
  function linesOn(node, text, here) {
    const [, top, wide, tall] = contentBox(node);
    const [left, , textWide] = text.box;
    const [, first, , h] = text.rows[0].box;
    const apart = text.lineHeight;
    const above = Math.max(0, first - (apart - h) / 2 - top);
    const free = tall - text.rows.length * apart;
    const up = free > 1 ? Math.min(1, above / free) * (here.rows.length - text.rows.length) * apart : 0;
    return here.rows.map(({ text: words, box }, k) => {
      const w = Math.min((box[2] * text.size) / here.size, Math.max(wide, textWide));
      return { text: words, box: [left + { Left: 0, Center: 0.5, Right: 1 }[here.align] * (textWide - w), first - up + k * apart, w, h] };
    });
  }

  /**
   * A live text of several lines as one label's, so a script can set another text; as it is, and listed, when no one label
   * can have those lines.
   * @param {number} linesThere how many it has on the desktop page, when its shape changes between the pages; 0 without a text there
   */
  function wrapped(node, text, linesThere) {
    const { rows } = node;
    if (!node.live || rows.length < 2) return text;
    const size = letterSize(text.face, text.size);
    const apart = (rows.at(-1).box[1] - rows[0].box[1]) / (rows.length - 1) / size;
    const { least, most, slack } = LINES_APART;
    const holds = nodes.some((kid) => kid.parent === node.i && !/absolute|fixed/.test(kid.style.position)) ? "elements" : node.text.includes("\n\n") ? "empty line" : null;
    // TextScaled fills a label's height: made for more lines or for fewer, its letters have another size.
    const isAlike = linesThere === 0 || linesThere === rows.length;
    if (!holds && isAlike && apart >= least - slack && apart <= most) {
      const words = brokenAsHere(node);
      if (words !== node.text) list(names[node.i], "its lines break where there is no space, which Roblox never does: the label has a line break there", "put line breaks into a new text from the script too, where it has to break");
      list(names[node.i], "its lines are one label: a text of fewer lines is drawn larger, one of more smaller", "keep its texts as long, or set the MaxTextSize of its UITextSizeConstraint from the script");
      return asOne(text, { text: words, rows }, Math.max(least, apart));
    }
    const [from, to] = [Math.ceil((least * size * 100) / text.size) / 100, Math.floor((most * size * 100) / text.size) / 100];
    const todo = holds ? `write it with no ${holds} in it` : !isAlike ? `have it in ${rows.length} lines on the desktop page too` : `give it a line-height from ${from} to ${to}`;
    list(names[node.i], `its ${rows.length} lines are labels of their own, Text_1 to Text_${rows.length}`, `${todo}, so one label can hold them, or break the text in the script`);
    return text;
  }

  /**
   * Lists a live text whose label, or the box around it, has no room for a longer one.
   * @param {[object, number[]][]} sides the text and its label's box, on the phone page and, when it has one there, on the desktop page
   */
  function listRoom(node, sides) {
    const { tightBox } = freeRoom(phone, node, node.rows[0].box);
    if (tightBox) {
      const px = round(tightBox.box[2], 1);
      const wide = `${px} px, and doesn't follow it`;
      list(names[tightBox.i], tightBox === node ? `is as wide as its text now, ${wide}` : `is as wide as ${names[node.i]} in it makes it, ${wide}`, "set its width from the script, or give it a width on the page that its longest text fits in", { alike: "is as wide as its text makes it, {px} or more, and doesn't follow it", px });
      return;
    }
    const isTight = ([{ rows: [{ text, box: [, , w] }] }, label]) => label[2] < labelWidth((w * (text.length + 1)) / text.length, text.length + 1);
    const tight = sides.find(isTight);
    if (!tight) return;
    const [text] = sides[0];
    const twin = twins.get(node.i);
    const there = twin?.rows.length === 1 && styledWide.get(twin.i).text;
    const wide = there && !isTight([text, lineBoxes(phone, node, text)[0]]) ? [there, lineBoxes(desktop, twin, { ...there, align: text.align })[0]] : null;
    const isThere = wide !== null && isTight(wide);
    const px = round((isThere ? wide : tight)[1][2], 1);
    const say = (width) => `has ${width} for its text${isThere ? " on the desktop page" : ""}, and a longer one shrinks`;
    list(names[node.i], say(`${px} px`), "make room beside it on the page, or give it a width that its longest text fits in", { alike: say("{px} or more"), px });
  }

  /**
   * The labels of an element's own text, one a line, in its box, each with its shadows. A shadow that has the outline's
   * shape is a second label under it: a UIShadow has the letters' shape alone, and a child is drawn over its label.
   * @param {{ node: Node, box: number[] } | null} wide its twin and that one's box, when its shape changes between the pages
   * @param {boolean} follows it is as large as the screen, by the phone page alone: then its text is a block in it
   */
  function labels(node, box, wide, follows) {
    const { text: written } = styled.get(node.i);
    if (!written) return [];
    const text = wrapped(node, written, wide?.node.rows.length ?? 0);
    const other = twins.get(node.i);
    const boxes = lineBoxes(phone, node, text, !wide && other?.shown && styledWide.get(other.i).text ? other : null);
    if (follows && boxes.length > 0) {
      const all = around(boxes);
      const fit = fitPhone(relative(all, box), box.slice(2), pinOf(all));
      return [frame(names[node.i], "Words", all, box, placed(fit), [...keepShape(`${names[node.i]}/Words`, fit), ...labels(node, all, null, false)])];
    }
    if (boxes.length > 0 && (letterSize(text.face, text.size) + ROUNDING) * (desktop ? desktop.screen[2] / phone.screen[2] : LARGEST) > 100) list(names[node.i], "its letters pass Roblox's largest text size, 100, on a large screen", "make it a picture, or accept it smaller there");
    const writtenThere = wide && styledWide.get(wide.node.i).text;
    const there = writtenThere && { ...(text.wrap && writtenThere.rows.length > 0 ? asOne(writtenThere, wide.node, text.wrap.apart) : writtenThere), align: text.align };
    const isOther = wide && there?.rows.length !== boxes.length;
    // Shares of a box that is as high as its lines would get smaller where that has fewer.
    if (isOther && there?.rows.length > 0) Object.assign(there, { rows: linesOn(wide.node, writtenThere, text), isPlaced: true });
    const wideBoxes = there?.rows.length === boxes.length ? lineBoxes(desktop, wide.node, there) : null;
    if (node.live && node.rows.length === 1) listRoom(node, [[text, boxes[0]], ...(wideBoxes ? [[there, wideBoxes[0]]] : [])]);
    if (isOther && !breaksElsewhere(node, wide.node)) list(names[node.i], `its text has other lines on the desktop page, ${wideBoxes ? "and the phone page's are built" : "so it stretches with its box"}`, "write the same text on both pages, in as many lines");
    const stroke = (key, color, transparency) => helper(key, "UIStroke", {
      ApplyStrokeMode: enumOf("ApplyStrokeMode", "Contextual"), StrokeSizingMode: enumOf("StrokeSizingMode", "ScaledSize"),
      Thickness: round(text.stroke.thickness / letterSize(text.face, text.size)), Color: color, Transparency: transparency,
    });
    const covered = (text.wrap ? [around(letterBoxes(node))] : letterBoxes(text)).map(([, y, w, h], k) => ({ ...(node.live && { live: true }), ...(text.wrap && { lines: text.wrap.lines }), width: round(w / boxes[k][3]), top: round((y - boxes[k][1]) / boxes[k][3]), height: round(h / boxes[k][3]) }));
    const letters = (key, own, k, fit, color, transparency, children) => ({
      key, name: own, class: "TextLabel", textSize: text.size, letters: covered[k], children: [helper(key, "UITextSizeConstraint", { MaxTextSize: 100 }), ...keepShape(key, fit), ...children], props: {
        ...placed(fit), BackgroundTransparency: 1, Text: text.rows[k].text, TextScaled: true, ...(text.wrap && { TextWrapped: true, LineHeight: round(text.wrap.apart, 3) }),
        FontFace: { font: text.face }, TextColor3: color, TextTransparency: transparency,
        TextXAlignment: enumOf("TextXAlignment", text.align), TextYAlignment: enumOf("TextYAlignment", "Center"),
      },
    });
    const outlined = text.shadows.filter((shadow) => shadow.outlined);
    const plain = text.shadows.filter((shadow) => !shadow.outlined);
    const wideOutlined = there?.shadows.filter((shadow) => shadow.outlined) ?? [];
    const copies = [];
    const all = text.rows.flatMap((_, k) => {
      /** The place of the line's label, or of its shadow `n`, `grow` times as large around the same middle. */
      const fitOf = (n = -1, grow = [1, 1]) => {
        const by = (from, { x, y } = { x: 0, y: 0 }) => moved(from, x, y, (from[2] * (grow[0] - 1)) / 2, (from[3] * (grow[1] - 1)) / 2);
        const here = by(boxes[k], outlined[n]);
        return wideBoxes
          ? shrinks(node, fitLines({ box: relative(here, box), parent: box.slice(2) }, { box: relative(by(wideBoxes[k], wideOutlined[n] ?? outlined[n]), wide.box), parent: wide.box.slice(2) }))
          : fitInside(here, box);
      };
      /**
       * A CanvasGroup around shadow `n`, with room for the outline on both pages, and its label's place in it. The group
       * is the label's size times one number a side, its offset a whole px, so the label in it has that size everywhere.
       */
      const groupOf = (n) => {
        const { Size } = fitOf(n);
        const grow = [2, 3].map((side) => {
          const pages = wideBoxes ? [boxes[k], wideBoxes[k]] : [boxes[k]];
          const need = 1 + 2 * Math.max(...pages.map((one) => ((text.stroke.thickness * one[3]) / boxes[k][3] + MARGIN) / one[side]));
          const offset = Math.abs(Size[2 * side - 3]);
          return offset === 0 ? need : Math.ceil(offset * need) / offset;
        });
        const larger = Size.map((value, part) => round(value * grow[part >> 1], part % 2 === 0 ? 6 : 0));
        const inside = { Size: [round(1 / grow[0]), 0, round(1 / grow[1]), 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], aspect: null, min: null };
        return { group: { ...fitOf(n, grow), Size: larger }, inside };
      };
      const label = text.rows.length > 1 ? `Text_${k + 1}` : "Text";
      const key = `${names[node.i]}/${label}`;
      const [, , w, h] = boxes[k];
      const children = [];
      if (text.gradient) children.push(helper(key, "UIGradient", letterGradient(text.gradient, boxes[k])));
      if (text.stroke) {
        const outline = stroke(key, text.stroke.color, text.stroke.transparency);
        // The label's gradient would colour its stroke too.
        if (text.gradient) outline.children.push(helper(outline.key, "UIGradient", { Color: { colorseq: [[0, "#FFFFFF"], [1, "#FFFFFF"]] } }));
        children.push(outline);
      }
      plain.forEach(({ x, y, blur, color, transparency }, n) => children.push({
        ...helper(key, "UIShadow", {
          Mode: enumOf("ApplyShadowMode", "Text"), Color: color, Transparency: transparency, Offset: { udim2: [round(x / w), 0, round(y / h), 0] },
          BlurRadius: { udim: [round(blur / Math.min(w, h)), 0] }, ZIndex: plain.length - n,
        }), key: `${key}/UIShadow_${n + 1}`,
      }));
      const shadows = outlined.map(({ color, transparency, letters: clear }, n) => {
        const own = `${label}_Shadow${n === 0 ? "" : `_${n + 1}`}`;
        const at = `${names[node.i]}/${own}`;
        const copy = (place, inner, fit) => ({ ...letters(place, inner, k, fit, color, clear, [stroke(place, color, text.stroke.transparency)]), shadowOf: key });
        copies.push(own);
        // As clear as the label's, its letters and its outline overlap as on the page. A half-clear shadow fades both as
        // one, which takes a group.
        const { group, inside } = groupOf(n);
        const one = transparency === 0 ? copy(at, own, fitOf(n)) : {
          key: at, name: own, class: "CanvasGroup", shadowOf: key, props: { ...placed(group), BackgroundTransparency: 1, GroupTransparency: transparency },
          children: [...keepShape(at, group), copy(`${at}/Text`, "Text", inside)],
        };
        return { ...one, props: { ...one.props, ZIndex: -n } };
      });
      return [letters(key, label, k, fitOf(), text.color.hex, text.color.transparency, children), ...shadows];
    });
    if (node.live && copies.length > 0) list(names[node.i], `its shadow is a label of its own, ${copies.join(", ")}`, "set the text of both");
    return all;
  }

  /** Whether something in an element is drawn all over it, as a ::before that is its face. */
  const hasFace = (node, page) => {
    const [, , w, h] = insideOf(node, node.box);
    return kidsOf(node.i, page).some((kid) => kid.shown && kid.box[2] >= w - 1 && kid.box[3] >= h - 1 && drawsBox(kid));
  };
  /**
   * How far a live text can grow, `room`: up to what stands beside it on its line, in the nearest box around it that is
   * drawn, has a width of its own, or cuts, fades or tilts what is in it, or else on the screen, `onScreen`. What only
   * holds it gives way. `tightBox` is that box when it is drawn and only as wide as this text makes it.
   */
  function freeRoom(page, node, [x, y, w, h]) {
    let [from, to] = [-Infinity, Infinity];
    let isWidest = true;
    const isOnLine = ({ shown, box }) => shown && area(box) && box[1] < y + h && box[1] + box[3] > y;
    const isBeside = (other) => isOnLine(other) && (other.box[0] >= x + w || other.box[0] + other.box[2] <= x);
    const endAt = ({ box: [ox, , ow] }) => {
      if (ox >= x + w) to = Math.min(to, ox);
      else from = Math.max(from, ox + ow);
    };
    const endAtWords = ({ shown, rows }) => rows.map(({ box }) => ({ shown, box })).filter(isBeside).forEach(endAt);
    /** The same for a block of the screen; one that the text lies on ends its room as a box around it, and by what is in it. */
    const endAtBlock = (block) => {
      const [bx, , bw] = block.box;
      if (isBeside(block)) endAt(block);
      else {
        endAtWords(block);
        if (isOnLine(block) && bx <= x && bx + bw >= x + w && (drawsBox(block) || hasFace(block, page))) [from, to] = [Math.max(from, bx), Math.min(to, bx + bw)];
        kidsOf(block.i, page).forEach(endAtBlock);
      }
    };
    for (let at = node, inner = null; ; inner = at, at = page.nodes[at.parent]) {
      kidsOf(at.i, page).filter((other) => other !== inner && isBeside(other)).forEach(endAt);
      if (inner && !isRow(at) && !inner.style.display.startsWith("inline")) isWidest &&= inner.box[2] >= contentBox(at)[2] - 1;
      const isTight = at.hugs || (at === node && at.box[2] <= w + ROOM.end);
      const isBox = drawsBox(at) || hasFace(at, page);
      if (isTight && !isBox && !cutsInside(at) && at.rotation === 0 && Number(at.style.opacity) === 1) {
        if (at.parent !== -1 && at.gui === null) continue;
        // A GUI of its own covers the blocks of the one under it on purpose.
        if (at.gui === null) kidsOf(-1, page).filter((other) => other !== at).forEach(endAtBlock);
        // Roblox's own buttons are as large on a small phone, where the block is smaller.
        const [, , barWidth, barHeight] = TOP_BAR.map((n) => n / SMALLEST);
        if (y < barHeight) from = Math.max(from, Math.min(x, barWidth));
        // The block's size is off by up to a px on other screens, for its whole offsets, and its label's by as many times
        // that as it is wider.
        const share = Math.max(0, 1 - (desktop ? 1 : 0.1) / w);
        return { room: [x - (x - Math.max(from, 0)) * share, x + w + (Math.min(to, page.screen[2]) - x - w) * share], tightBox: null, onScreen: true };
      }
      const [left, , wide] = insideOf(at, at.box);
      return { room: [Math.max(from, left), Math.min(to, left + wide)], tightBox: at.hugs && isBox && isWidest ? at : null, onScreen: false };
    }
  }

  const helper = (key, className, props) => ({ key: `${key}/${className}`, name: className, class: className, props, children: [] });

  /** What holds a frame to its fit's shape and sizes. */
  const keepShape = (key, { aspect, min, max }) => [
    ...(aspect === null ? [] : [helper(key, "UIAspectRatioConstraint", { AspectRatio: aspect })]),
    ...(min === null ? [] : [helper(key, "UISizeConstraint", { MinSize: { v2: min }, ...(max && { MaxSize: { v2: max } }) })]),
  ];

  /** A part of a fill has no smallest size but a block's: it would stick out of the fill as a script makes that short. */
  const shrinks = (node, fit) => {
    let at = node;
    while (at && !isSized(at, nodes)) at = holderOf(at);
    return at && !fit.block ? { ...fit, min: null } : fit;
  };

  const frame = (key, own, box, parent, props, children, className = "Frame") => ({
    key: `${key}/${own}`, name: own, class: className, props: { ...placed(fitInside(box, parent)), BackgroundTransparency: 1, ...props }, children,
  });

  const zOf = (node) => cssZ(node, nodes);
  /** What an element is in, in its own GUI. */
  const holderOf = (node) => (node.gui === null ? nodes[node.parent] : undefined);
  /** The sides of the screen, or of another box, that a box is near, as an AnchorPoint. */
  const pinOf = (box, of = [0, 0, ...phone.screen.slice(2)]) => fitPhone(relative(box, of), of.slice(2)).AnchorPoint;
  const edgeToEdge = ([, , w, h], share = EDGE_TO_EDGE) => [w >= share * phone.screen[2], h >= share * phone.screen[3]];
  /**
   * Whether an element is as large as the screen, so it follows that and what is in it is placed on the screen: one with
   * no size as wide or as high as it only holds that.
   */
  const fillsScreen = (node) => (area(node.box) ? edgeToEdge(node.box, drawsItself(node) ? FULL : EDGE_TO_EDGE).every(Boolean) : edgeToEdge(node.box).some(Boolean));
  /** Siblings with no ZIndex below 1: the element's picture has 0. */
  const settle = (siblings) => {
    const lowest = Math.min(1, ...siblings.map(({ props }) => props.ZIndex ?? 1));
    return lowest === 1 ? siblings : siblings.map((one) => ({ ...one, props: { ...one.props, ZIndex: (one.props.ZIndex ?? 1) + 1 - lowest } }));
  };

  /** What is drawn on one of the pages. The desktop page has no pictures: what the phone page has as one counts as its own shape. */
  const onPhone = { page: phone, styled, art };
  const onWide = desktop && { page: desktop, styled: styledWide, art: new Map([...styledWide].filter(([, look]) => ![null, "skew"].includes(look.art)).map(([i]) => [i, { outset: [0, 0, 0, 0], whole: false }])) };
  /** What is in an element beside its picture: none of it when that is all of it, else all but its ::before and ::after. */
  const besideArt = ({ i }, { page, art } = onPhone) => (art.has(i) ? kidsOf(i, page).filter((kid) => !art.get(i).whole && kid.pseudoOf === null) : kidsOf(i, page));
  /** What the text and its shadows cover, as boxes. */
  const textBoxes = (node, { styled } = onPhone) => letterBoxes(node).flatMap(([x, y, w, h]) => [[x, y, w, h], ...(styled.get(node.i).text?.shadows ?? []).map(({ x: dx, y: dy, blur, outlined }) => {
    const room = blur + (outlined ? styled.get(node.i).text.stroke.thickness : 0);
    return [x + dx - room, y + dy - room, w + 2 * room, h + 2 * room];
  })]);
  /** The same with the parts in an element. */
  const contentOf = (node, side = onPhone) => [
    ...textBoxes(node, side),
    ...besideArt(node, side).flatMap((kid) => (kid.shown ? [coverOf(kid, side)] : contentOf({ ...kid, rows: [] }, side)).map((box) => turned(box, drawnBox(kid, side.page.nodes), kid.rotation))).filter(area),
  ];
  /** The box around what an element draws itself, before its own tilt: its picture, outer strokes and shadows. */
  function shapeOf(node, { page, styled, art } = onPhone) {
    const { helpers } = styled.get(node.i);
    const box = drawnBox(node, page.nodes);
    const [x, y, w, h] = box;
    const short = Math.min(w, h);
    const [left, top, right, bottom] = art.get(node.i)?.outset ?? [0, 0, 0, 0];
    const boxes = [box, [x - left, y - top, w + left + right, h + top + bottom]];
    for (const { class: kind, props: own } of helpers) {
      if (kind === "UIShadow" && !own.Inset) {
        const [[dx, , dy], blur, [gx, , gy]] = [own.Offset.udim2, own.BlurRadius.udim[0] * short, own.Spread.udim2];
        const [gw, gh] = [blur + (gx * w) / 2, blur + (gy * h) / 2];
        boxes.push([x + dx * w - gw, y + dy * h - gh, w + 2 * gw, h + 2 * gh]);
      } else if (kind === "UIStroke" && own.BorderStrokePosition.enum.endsWith("Outer")) {
        const wide = (own.Thickness + (own.BorderOffset?.udim[0] ?? 0)) * short;
        boxes.push([x - wide, y - wide, w + 2 * wide, h + 2 * wide]);
      }
    }
    return around(boxes);
  }
  /** The same with what is in it. */
  const coverOf = (node, side = onPhone) => around([shapeOf(node, side), ...(side.styled.get(node.i).props.ClipsDescendants ? [] : contentOf(node, side))]);
  const sticksOut = (boxes, [x, y, w, h]) => boxes.some(([bx, by, bw, bh]) => bx < x - 0.5 || by < y - 0.5 || bx + bw > x + w + 0.5 || by + bh > y + h + 0.5);
  /** What an element draws itself, its text aside. */
  const drawsItself = ({ i }, { styled, art } = onPhone) => {
    const { props, helpers, sides, tile } = styled.get(i);
    return art.has(i) || tile !== null || props.BackgroundTransparency < 1 || sides.length > 0 || helpers.some(({ class: kind }) => kind === "UIStroke" || kind === "UIShadow");
  };
  /**
   * The shapes that are drawn in an element, hidden ones too, as a script may show them: each a box with its corners'
   * `radius`, and the turns that bring it to where it is in the element, the innermost first.
   */
  const shapesIn = (node, side = onPhone) => [
    ...textBoxes(node, side).map((box) => ({ box, radius: 0, turns: [] })),
    ...besideArt(node, side).filter((kid) => area(drawnBox(kid, side.page.nodes))).flatMap((kid) => {
      const box = drawnBox(kid, side.page.nodes);
      const radius = cornerOf(kid) ?? 0;
      const own = drawsItself(kid, side) || ![null, "skew"].includes(side.styled.get(kid.i).art) ? [{ box: shapeOf(kid, side), radius, turns: [] }] : [];
      const inside = shapesIn(kid, side);
      const held = !side.styled.get(kid.i).props.ClipsDescendants ? inside : inside.length > 0 ? [{ box, radius, turns: [] }] : [];
      return [...own, ...held, ...startEnd(kid, side, box, radius)].map((shape) => ({ ...shape, turns: [...shape.turns, { about: box, degrees: kid.rotation }] }));
    }),
  ];
  /** The end that a live fill starts at, with no round corners: a script makes the fill short, and those smaller. */
  function startEnd(node, { page }, [x, y, w, h], radius) {
    const start = startOf(node, page.nodes);
    if (!start || radius === 0) return [];
    const [upright, far] = [start[0] === 0.5, start.includes(1)];
    const box = upright ? [x, far ? y + h - radius : y, w, radius] : [far ? x + w - radius : x, y, radius, h];
    return [{ box, radius: 0, turns: [] }];
  }
  /** The outermost element whose own box CSS paints over this one, for its z-index below 0. Roblox draws it over that box. */
  function buriedUnder(node) {
    const [x, y, w, h] = turned(coverOf(node), drawnBox(node, nodes), node.rotation);
    let over = null;
    for (let at = holderOf(node); at && !isContext(at, nodes); at = holderOf(at)) {
      if (!drawsItself(at)) continue;
      const [ax, ay, aw, ah] = shapeOf(at);
      if (Math.min(x + w, ax + aw) - Math.max(x, ax) > 0.5 && Math.min(y + h, ay + ah) - Math.max(y, ay) > 0.5) over = at;
    }
    return over;
  }
  /** Whether an element is in the tree: a hidden one is with a name, or in a hidden one that has one. */
  const isBuilt = (node) => {
    if (node.shown || node.gui !== null) return true;
    const holder = nodes[node.parent];
    return !holder || holder.shown ? node.ui !== null : isBuilt(holder) && (node.ui !== null || !node.hidden);
  };
  const eachBox = (parts, change) => parts.map(({ solid, all, ...part }) => ({ ...part, solid: solid.map(change).filter(Boolean), all: all.map(change).filter(Boolean) }))
    .filter(({ all }) => all.length > 0);
  /** The box of an element's picture. */
  const pictureBox = ({ i }, [x, y, w, h]) => {
    const [left, top, right, bottom] = art.get(i).outset;
    return [x - left, y - top, w + left + right, h + top + bottom];
  };
  /** What an element's picture holds of the parts in it, as drawnIn gives them, before the element's own tilt. */
  const heldBy = (node) => {
    const picture = pictureBox(node, drawnBox(node, nodes));
    return eachBox(kidsOf(node.i).filter((kid) => art.get(node.i).whole || kid.pseudoOf !== null).flatMap((kid) => drawnIn(kid, true)), (one) => common(one, picture));
  };
  /** An element's letters, as a part that drawnIn gives. */
  const inkOfLetters = (node) => ({ i: node.i, letters: true, solid: letterBoxes(node), all: textBoxes(node) });
  /**
   * What is drawn in an element, each part as the boxes it covers, less what the elements it is in cut off.
   * @param {boolean} inPicture it is part of the picture of what it is in
   */
  function drawnIn(node, inPicture = false) {
    const box = drawnBox(node, nodes);
    const { props, art: reason } = styled.get(node.i);
    const held = !inPicture && art.has(node.i) ? heldBy(node) : [];
    let ink = { solid: [], all: [] };
    if (inPicture && area(box)) ink = inkOf(node, box);
    else if (area(box) && (drawsItself(node) || ![null, "skew"].includes(reason))) {
      // The picture reaches as far as the parts in it, and those may be over what the element itself is under. The shadow
      // of a filter falls from them all.
      const isWider = node.style.filter === "none" && held.some(({ all }) => sticksOut(all, box));
      ink = { solid: [box], all: isWider ? [box, ...inkOf(node, box).all.map((one) => common(one, pictureBox(node, box))).filter(Boolean)] : [shapeOf(node)] };
    }
    const own = (inPicture ? node.shown : isBuilt(node)) ? [{ i: node.i, ...ink }, inkOfLetters(node)] : [];
    const hole = props.ClipsDescendants && area(box) ? insideOf(node, box) : null;
    const inside = besideArt(node).flatMap((kid) => drawnIn(kid, inPicture));
    return eachBox([...own, ...held, ...(hole ? eachBox(inside, (one) => common(one, hole)) : inside)], (one) => (node.rotation === 0 ? one : turned(one, box, node.rotation)));
  }
  const paint = paintOrder(nodes);
  /** The outermost of some elements that lie wrong: what is in one goes with it. */
  const outermost = (wrong) => {
    const all = new Set(wrong.map(({ over }) => over));
    const isIn = (node) => Boolean(node) && (all.has(node.i) || isIn(nodes[node.parent]));
    return wrong.filter(({ over }) => !isIn(nodes[nodes[over].parent]));
  };
  const lies = (shade, letters) => `${shade ? "where a shadow or an outline of theirs lies, " : ""}${letters ? "its letters are" : shade ? "it is" : "is"}`;
  /** The ZIndex of what is in an element, by its index; what no ZIndex puts right is listed. */
  const zIndexes = new Map();
  /** @param {Node[]} kids @param {Node} [holder] what they are in, when that isn't the screen */
  function orderKids(kids, holder) {
    const siblings = kids.map((kid) => ({ z: drawOrder(kid, nodes), parts: drawnIn(kid) }));
    const { z, order } = sortSiblings(siblings, paint);
    kids.forEach((kid, k) => zIndexes.set(kid.i, z[k]));
    order.forEach((low, at) => order.slice(at + 1).forEach((high) => {
      for (const { over, letters, under, shade } of outermost(wrongWay(siblings[low].parts, siblings[high].parts, paint))) {
        const beside = (block) => `write it as an element beside ${names[block.i]}, not in it, with a data-ui name and a z-index`;
        if (over !== kids[low].i) list(names[over], `${lies(shade)} over ${names[under]} on the page, and under it in Roblox`, beside(kids[low]));
        else if (under !== kids[high].i) list(names[under], `${lies(shade)} under ${names[over]} on the page, and over it in Roblox`, beside(kids[high]));
        else if (letters) list(names[over], `${lies(shade, true)} over ${names[under]} on the page, and under it in Roblox`, "move them apart, or write the text as an element beside it, with a data-ui name and a z-index");
        else list(names[over], `${lies(shade)} over ${names[under]} on the page, and under it in Roblox`, "move them apart, or make the shadow smaller");
      }
    }));
    if (!holder) return;
    // Its label is under all that is built in the element, but what has a z-index below 0. Its picture is under that too.
    const apart = `write it as an element in ${names[holder.i]}, with a data-ui name and a z-index`;
    const label = inkOfLetters(holder);
    const above = siblings.flatMap((one) => (one.z < 1 ? [] : one.parts));
    for (const { under, shade } of wrongWay([label], above, paint)) {
      list(names[holder.i], `${lies(shade, true)} over ${names[under]} on the page, and under it in Roblox`, `write the text as an element in ${names[holder.i]}, with a data-ui name and a z-index`);
    }
    if (!art.has(holder.i)) return;
    const held = heldBy(holder);
    for (const { over, under, shade } of outermost(wrongWay(held, siblings.flatMap(({ parts }) => parts), paint))) list(names[over], `${lies(shade)} over ${names[under]} on the page, and under it in Roblox`, apart);
    for (const { over } of outermost(wrongWay(held, [{ ...label, all: [] }], paint))) list(names[over], `is over the letters of ${names[holder.i]} on the page, and under them in Roblox`, apart);
  }
  const namedIn = (node) => kidsOf(node.i).flatMap((kid) => [...(kid.ui === null ? [] : [kid.ui]), ...namedIn(kid)]);
  /** The bar that is an element's border on one side: the upright ones are between the others. */
  function barOf(node, side, [x, y, w, h]) {
    const [top, right, bottom, left] = bordersOf(node).map(({ width }) => width * node.zoom);
    return { Top: [x, y, w, top], Right: [x + w - right, y + top, right, h - top - bottom], Bottom: [x, y + h - bottom, w, bottom], Left: [x, y + top, left, h - top - bottom] }[side];
  }
  /** What is in an element that CSS places in something around it, so that it neither cuts nor scrolls that; the outermost ones. */
  const placedOutside = (node, side = onPhone) => (holdsAbsolute(node) ? [] : besideArt(node, side).flatMap((kid) => (kid.style.position === "absolute" ? [kid] : placedOutside(kid, side))));
  /** Whether it is drawn past a box, with what is in it. */
  const passes = (node, hole, side = onPhone) => sticksOut([turned(coverOf(node, side), drawnBox(node, side.page.nodes), node.rotation)], hole);
  /** All that is in an element's picture and drawn there. */
  const partsIn = (node, whole) => kidsOf(node.i).filter((kid) => kid.shown && (whole || kid.pseudoOf !== null)).flatMap((kid) => [kid, ...partsIn(kid, true)]);
  const isIcon = ({ tag }) => ["svg", "img", "canvas"].includes(tag);
  const isTilted = (node) => Boolean(node) && (node.rotation !== 0 || isTilted(holderOf(node)));

  /** Whether a box can be a px smaller: it has only a background, so nothing in it or on it has its size. */
  const givesWay = (node) => {
    const { helpers, sides, text, art: reason, tile } = styled.get(node.i);
    return drawnBox(node, nodes).slice(2).every((side) => side > 4 * TILTED) && !isSized(node, nodes) && !art.has(node.i) && !reason && !tile && !text && sides.length === 0 && helpers.every(({ class: kind }) => kind === "UIGradient") && kidsOf(node.i).length === 0;
  };
  /** Whether Studio draws its box: of a picture the edge isn't known. */
  const hasEdge = (node) => !art.has(node.i) && drawsItself(node);
  /** The narrow gaps between a box in a tilted element and those beside it: on which axis, and whether `other` comes after it. */
  function gapsBeside(node) {
    if (node.rotation !== 0 || !isTilted(holderOf(node)) || !hasEdge(node)) return [];
    const box = drawnBox(node, nodes);
    return kidsOf(node.parent).filter((other) => other !== node && other.rotation === 0 && isBuilt(other) && hasEdge(other)).flatMap((other) => {
      const beside = drawnBox(other, nodes);
      return [0, 1].flatMap((k) => {
        const [between, along] = [k, 1 - k].map((axis) => Math.max(box[axis], beside[axis]) - Math.min(box[axis] + box[axis + 2], beside[axis] + beside[axis + 2]));
        return along < -0.5 && between > 0.2 && between < NARROW ? [{ other, axis: k, after: beside[k] > box[k], gap: between }] : [];
      });
    });
  }
  /**
   * A fit made smaller where Studio draws it larger: by `before` and `after` px on an axis, on both pages. An offset is whole
   * px, so half a one is a share where only the phone page places it.
   * @param {[number[], number[]][]} pages its box in its parent, and the parent's size, on each page that places it
   */
  function narrowed(fit, axis, [before, after], pages) {
    const [Size, Position] = [[...fit.Size], [...fit.Position]];
    const both = before + after;
    if (both === 0) return fit;
    const room = pages[0][1][axis];
    if (pages.length === 2) {
      const [[here, P], [there, D]] = pages.map(([at, of]) => [[at[axis] + before + fit.AnchorPoint[axis] * (at[axis + 2] - both), at[axis + 2] - both], of[axis]]);
      const through = (k) => line(here[k], there[k], P, D, false, 0);
      Position.splice(2 * axis, 2, ...through(0));
      Size.splice(2 * axis, 2, ...through(1));
      return { ...fit, Size, Position };
    }
    if (Number.isInteger(both)) Size[2 * axis + 1] -= both;
    else Size[2 * axis] = round(Size[2 * axis] - both / room, 6);
    Position[2 * axis] = round(Position[2 * axis] + (before - fit.AnchorPoint[axis] * both) / room, 6);
    return { ...fit, Size, Position };
  }

  /** A label with a picture of cutAll's, or with a part of it. */
  const imageOf = (key, own, { picture, tint }, props, children = []) => ({
    key: `${key}/${own}`, name: own, class: "ImageLabel", props: { ...props, BackgroundTransparency: 1, Image: `art:${picture}`, ...(tint !== null && tint !== "#FFFFFF" && { ImageColor3: tint }) }, children,
  });
  /** What cuts a picture at its own box. A Frame doesn't, or cuts another part, when it is tilted. */
  const cutterOf = (node, key, fit, children, isRound = false) => {
    const isGroup = isRound || isTilted(node);
    return { key: `${key}/Art`, name: "Art", class: isGroup ? "CanvasGroup" : "Frame", props: { ...placed(fit), BackgroundTransparency: 1, ZIndex: 0, ...(isGroup ? {} : { ClipsDescendants: true }) }, children };
  };
  /** Fades a picture's labels, and what is in it. */
  const fadeImages = ({ class: kind, props, children }, opacity) => {
    if (kind === "ImageLabel") props.ImageTransparency = fadeBy(0, opacity);
    for (const kid of children) fadeImages(kid, opacity);
  };

  /** Whether a script changes an element, or what it is in. */
  const isLive = (node) => Boolean(node) && (node.live || isLive(nodes[node.parent]));

  /** The pictures that are as large as their elements, for listStretched. */
  const pictures = [];
  /**
   * An element's picture, over its own box. One with a middle is three labels side by side, and only the middle one
   * stretches; ScaleType Slice would keep the height of the ends too.
   */
  function pictureParts(node, cut, { box, built, fitIn, follows }) {
    const key = names[node.i];
    const at = pictureBox(node, box);
    const grows = growsWith(node, nodes);
    const { art: reason, listed: said } = styled.get(node.i);
    const layers = said.find(({ todo }) => todo === ONE_EACH)?.what;
    const toShape = reason === "image" && isSizedByFile(node) ? "write both sides of its background-size in px, so that it is a tile" : null;
    const isSmaller = [2, 3].some((k) => at[k] < box[k] * (1 - SAME_SHAPE));
    if (!grows && isSmaller && isIcon(node) && isLive(node)) list(key, "its picture is cut to this drawing, so another one stretches in it", "set ScaleType and Size when you swap it");
    if (cut.slice) {
      if (layers) list(key, layers, ONE_EACH);
      const { slice: { left, right }, size: [wide, high] } = cut;
      const isFar = grows?.start[0] === 1;
      const parts = [["Left", 0, left], ["Middle", left, wide - left - right], ["Right", wide - right, right]].filter(([, , w]) => w > 0).map(([own, x, w], k) => imageOf(`${key}/Art`, own, cut, {
        Size: { udim2: own === "Middle" ? [0, 0, 1, 0] : [round(w / high), 0, 1, 0] }, ...(own !== "Middle" && { SizeConstraint: enumOf("SizeConstraint", "RelativeYY") }), LayoutOrder: k + 1,
        ScaleType: enumOf("ScaleType", "Stretch"), ImageRectOffset: { v2: [x, 0] }, ImageRectSize: { v2: [w, high] },
      }, own === "Middle" ? [helper(`${key}/Art/Middle`, "UIFlexItem", { FlexMode: enumOf("UIFlexMode", "Fill") })] : []));
      const row = helper(`${key}/Art`, "UIListLayout", {
        FillDirection: enumOf("FillDirection", "Horizontal"), HorizontalAlignment: enumOf("HorizontalAlignment", isFar ? "Right" : "Left"), SortOrder: enumOf("SortOrder", "LayoutOrder"),
      });
      if (grows) {
        const share = ((left + right) * at[3]) / high / (at[2] * grows.share);
        // An end with no width is upright already.
        if ((isFar ? left : right) > 0) list(key, `below ${Math.ceil(share * 100)} % its ${isFar ? "left" : "right"} end is cut off upright`, "give the fill upright ends, or accept it");
        return cutterOf(node, key, fitInside(at, box), [row, ...parts]);
      }
      // What it draws outside its box is as much larger there as it is higher.
      const by = built && built[3] / box[3];
      const [l, t, r, b] = cut.outset.map((n) => n * by);
      return cutterOf(node, key, fitIn(at, built && [built[0] - l, built[1] - t, built[2] + l + r, built[3] + t + b]), [row, ...parts]);
    }
    const shape = [];
    // An element's own shape goes with its box, and an icon in it doesn't. The page stretches an <img> as well.
    const isDrawing = (node.tag === "img" ? node.style["object-fit"] !== "fill" : isIcon(node)) || partsIn(node, cut.whole).some(isIcon);
    // How much larger it is there is known when all is placed.
    if (desktop && !follows && !grows && !(built && isDrawing)) pictures.push({ node, cut, layers, toShape });
    else if (layers) list(key, layers, ONE_EACH);
    if (follows) list(key, "its picture is stretched: it is as large as the screen", "draw it with plain CSS, or accept that");
    else if (grows) list(key, "its picture is squeezed as the fill gets shorter: it has no middle that can be stretched", "draw the fill with plain CSS, or give it a middle that is alike all along");
    else if (built && isDrawing) {
      list(key, "its picture keeps the phone page's shape: it has no middle that can be stretched", toShape ?? KEEP_SHAPE);
      shape.push(helper(`${key}/Art`, "UIAspectRatioConstraint", { AspectRatio: round(at[2] / at[3], 4) }));
    }
    return imageOf(key, "Art", cut, { ...placed(fitInside(at, box)), ScaleType: enumOf("ScaleType", "Stretch"), ZIndex: 0 }, shape);
  }

  const times = (n) => round(n, n < 0.95 || (n > 1 && n < 1.05) ? 2 : 1);
  /** What to say of a pattern that is `across` and `down` times as large as the desktop page has it; null when none sees that. */
  function patternSaid([across, down], more = "") {
    const off = Math.max(...[across, down].map((n) => Math.max(n, 1 / n)));
    if (off < SEEN.pattern) return null;
    if (Math.max(across / down, down / across) >= SEEN.pattern) {
      return { what: `its pattern is stretched, ${times(across)}x as wide and ${times(down)}x as high as on the desktop page${more}`, px: off };
    }
    const way = across * down > 1 ? "larger" : "smaller";
    return { what: `its pattern is drawn ${times(off)}x ${way} than on the desktop page${more}`, px: off };
  }
  /** Lists the pictures that have another shape on the desktop page, or a pattern of another size: a picture grows with its element. */
  function listStretched(trees) {
    const [small, large] = [phone, desktop].map(({ screen }) => new Map(trees.flatMap((tree) => [...layout(tree, screen.slice(2))])));
    for (const { node, cut, layers, toShape } of pictures) {
      const key = names[node.i];
      const twin = twins.get(node.i);
      const grown = [2, 3].map((side) => large.get(`${key}/Art`).box[side] / small.get(`${key}/Art`).box[side]);
      const patterns = !twin?.shown ? [] : [node, ...partsIn(node, cut.whole)].filter(({ i }) => twins.has(i)).flatMap((one) => patternGrowth(one, twins.get(one.i)));
      const said = patterns.map((there) => patternSaid(grown.map((n, k) => n / there[k]), layers && `: ${layers}`)).filter(Boolean).sort((a, b) => b.px - a.px)[0];
      const share = "draw the pattern the same share of the element on both pages";
      if (said) list(key, said.what, layers ? `${ONE_EACH}: then each is a tile and keeps its size. Or ${share}` : toShape ?? `${share}, or in an element of its own with nothing else to cut`, { ...PATTERNS, px: said.px });
      else if (Math.max(grown[0] / grown[1], grown[1] / grown[0]) > 1 + SAME_SHAPE) {
        const [wide, by] = [grown[0] > grown[1], Math.max(grown[0] / grown[1], grown[1] / grown[0])];
        const say = (n) => `${layers ? `${layers}, and ` : ""}its picture is stretched, ${n} as ${wide ? "wide" : "high"} as it should be for its ${wide ? "height" : "width"}: its shape changes between the pages`;
        list(key, say(`${times(by)}x`), layers ? ONE_EACH : toShape ?? KEEP_SHAPE, layers ? { ...PATTERNS, px: by } : { alike: say("up to {x}"), px: by, worst: Math.max });
      } else if (layers) list(key, layers, ONE_EACH);
    }
  }

  /** The labels with tiles, by key, for fitTiles: the element of each, and a tile's size on the phone page. */
  const tileLabels = new Map();
  /**
   * The tiles of an element's background, inside its border. In a fill they lie in a label as long as the full one, which
   * the fill cuts: so they stay where they are while a script sizes it. An aspect ratio would shrink that label; a
   * SizeConstraint keeps it.
   * @param {{ hole: number[], wideHole: number[] | null, twin: Node | null, fitIn: Function, follows: boolean, isCut: boolean }} at `isCut`:
   *   the element cuts it round itself
   */
  function tileParts(node, tile, { hole, wideHole, twin, fitIn, follows, isCut }) {
    const key = names[node.i];
    const radius = isCut ? 0 : cutCorners(node)[0];
    const corner = (of) => (radius > 0.5 ? [helper(of, "UICorner", { CornerRadius: { udim: [round(Math.min(0.5, radius / Math.min(hole[2], hole[3]))), 0] } })] : []);
    const there = twin && styledWide.get(twin.i).tile?.size;
    /** The size of a tile, in a label that is as large as this on the pages. */
    const tiled = (label, wide) => {
      const fit = fitIn([0, 0, ...tile.tile], wide && [0, 0, ...(there ?? tile.tile)], [0, 0, ...label], wide && [0, 0, ...wide]).Size;
      // A pattern in what follows the screen has the page's px; one that is as long as its label has that length.
      const isPx = (k) => follows && Math.abs(tile.tile[k] - label[k]) > 0.5;
      return { ScaleType: enumOf("ScaleType", "Tile"), TileSize: { udim2: [0, 1].flatMap((k) => (isPx(k) ? [0, round(tile.tile[k], 3)] : fit.slice(2 * k, 2 * k + 2))) } };
    };
    const grows = growsWith(node, nodes);
    tileLabels.set(grows ? `${key}/Art/Tile` : `${key}/Art`, { node, size: tile.tile });
    if (!grows) return imageOf(key, "Art", tile, { ...placed(fitIn(hole, wideHole)), ...tiled(hole.slice(2), wideHole?.slice(2)), ZIndex: 0 }, corner(`${key}/Art`));
    const upright = Number(grows.start[0] === 0.5);
    const [along, side] = [2 + upright, 3 - upright];
    // Longer than the track is no harm: the fill cuts it. So it is long enough on both pages, and past them.
    const full = (hole[along] + grows.room) / hole[side];
    const long = wideHole ? LARGEST * Math.max(full, (wideHole[along] + (growsWith(twin, wideNodes)?.room ?? 0)) / wideHole[side]) : full;
    const label = (of) => (upright ? [of[2], long * of[2]] : [long * of[3], of[3]]);
    const all = {
      Size: { udim2: upright ? [1, 0, round(long), 0] : [round(long), 0, 1, 0] }, SizeConstraint: enumOf("SizeConstraint", upright ? "RelativeXX" : "RelativeYY"),
      Position: { udim2: [grows.start[0], 0, grows.start[1], 0] }, AnchorPoint: { v2: grows.start },
    };
    return cutterOf(node, key, fitIn(hole, wideHole), [...corner(`${key}/Art`), imageOf(`${key}/Art`, "Tile", tile, { ...all, ...tiled(label(hole), wideHole && label(wideHole)) })], radius > 0.5);
  }

  /**
   * With a desktop page: sizes the tiles by both pages, when all is placed. In a block a label's size on a desktop is
   * known only then, and a Scale alone would make the tiles grow with it.
   */
  function fitTiles(tree) {
    const labels = allIn(tree).filter(({ key }) => tileLabels.has(key));
    if (labels.length === 0) return;
    const [small, large, ...others] = [phone.screen.slice(2), desktop.screen.slice(2), ...SCREENS.map(({ size }) => size)].map((size) => layout(tree, size));
    for (const { key, props } of labels) {
      const { node, size: here } = tileLabels.get(key);
      const twin = twins.get(node.i);
      // Hidden there, or missing, it is listed as that.
      if (!twin?.shown) continue;
      const there = styledWide.get(twin.i).tile?.size;
      if (!there) {
        list(names[node.i], "its pattern isn't on the desktop page, so the phone page alone says how large its tiles are", "give it the same pattern on the desktop page");
        continue;
      }
      const boxes = [small, large, ...others].map((laid) => laid.get(key).box.slice(2));
      const fit = [0, 1].map((k) => {
        const [P, D, ...sides] = boxes.map((box) => box[k]);
        // As long as its label on both pages, it is that on every screen.
        if (Math.abs(here[k] - P) <= 1 && Math.abs(there[k] - D) <= 1) return [1, 0];
        const isSame = Math.abs(D - P) < 0.01 || isTooSteep(here[k], there[k], P, D);
        if (isSame && Math.abs(there[k] - here[k]) > 0.5) return null;
        const [scale, offset] = line(here[k], there[k], P, isSame ? P : D);
        return sides.every((side) => scale * side + offset > 0) ? [scale, offset] : null;
      });
      props.TileSize = { udim2: (fit.every(Boolean) ? fit : here.map((size, k) => [round(size / boxes[0][k]), 0])).flat() };
      // Its tiles keep the phone page's share of it.
      const said = fit.every(Boolean) ? null : patternSaid(here.map((size, k) => (size * boxes[1][k]) / boxes[0][k] / there[k]), ": no size fits both pages and every screen");
      if (said) list(names[node.i], said.what, "let the element and its pattern grow alike between the pages", { ...PATTERNS, px: said.px });
    }
  }

  /** The element that has the picture, for each one in it that isn't built. */
  const inPicture = new Map();
  /** Lists what the desktop page has another look for: the phone page's is built. */
  function listLooks(trees) {
    const [small, large] = [phone, desktop].map(({ screen }) => new Map(trees.flatMap((tree) => [...layout(tree, screen.slice(2))])));
    const grownBy = (key, side) => large.get(key).box[side] / small.get(key).box[side];
    const labelsBy = new Map(trees.flatMap(allIn).filter((part) => part.class === "TextLabel").map(({ key }) => [key.split("/", 1)[0], key]));
    for (const node of nodes) {
      const [twin, key] = [twins.get(node.i), names[node.i]];
      const holder = inPicture.get(node.i) ?? node;
      const drawn = names[holder.i];
      // One that a page hides is listed as that, and of a hidden one that holds what shows nothing is built.
      if (!twin || node.mock || !small.has(drawn) || node.shown !== twin.shown || (!node.shown && draws(phone, node))) continue;
      const cut = art.get(holder.i);
      const shape = cut ? `${drawn}/Art` : small.has(`${drawn}/Body`) ? `${drawn}/Body` : drawn;
      // A picture is stretched, but the ends of a sliced one keep their shape. A UICorner and a UIStroke are a share of the
      // shorter side, which can be another one there.
      const short = Math.min(...large.get(shape).box.slice(2)) / Math.min(...small.get(shape).box.slice(2));
      const grown = !cut ? [short, short] : [grownBy(shape, cut.slice ? 3 : 2), grownBy(shape, 3)];
      const bars = ["Top", "Right", "Bottom", "Left"].map((side, k) => large.get(`${key}/Border_${side}`)?.box[3 - (k % 2)]);
      const kinds = unlike(node, twin, grown, bars);
      const [text, there] = [styled.get(node.i).text, styledWide.get(twin.i).text];
      const shade = shadowOff(node, twin, cut ? grown : [2, 3].map((side) => grownBy(shape, side)), grown);
      const isShaded = shade !== null && Math.abs(shade.built - shade.there) > SEEN.size;
      let sizes = null;
      if (text && there) {
        const inkIn = ({ color, gradient }) => JSON.stringify([color, gradient?.stops]);
        const label = labelsBy.get(key);
        const built = text.size * (label ? grownBy(label, 3) : grown[1]);
        if (inkIn(text) !== inkIn(there)) kinds.push("text colour");
        if (breaksElsewhere(node, twin)) {
          // A line that the page has shorter there makes the letters of the whole label smaller.
          const lines = trees.flatMap(allIn).filter((part) => part.class === "TextLabel" && !part.shadowOf && part.key.split("/", 1)[0] === key);
          const [page, drawn] = [there.size, Math.min(...lines.map((one) => text.size * grownBy(one.key, 3) * shareOf(one, large.get(one.key).box)))].map(Math.round);
          const say = "its lines break in other places on the desktop page: its letters are";
          list(key, `${say} ${page} px there and ${drawn} px built`, "put a <br> where it breaks, at the same places on both pages", { alike: `${say} off by up to {px}`, px: Math.abs(page - drawn), worst: Math.max });
        } else if (Math.abs(built - there.size) > Math.max(1, there.size * 0.05)) sizes = [there.size, built].map(Math.round);
      }
      const say = (...ofSizes) => `looks different on the desktop page (${[...kinds, ...ofSizes].join(", ")})`;
      if (kinds.join() === "border" && !sizes) {
        // A few px are all of the look of a small part, as an eye or a mouth.
        const [[, , w, h], [, , tw, th]] = [large.get(shape).box, twin.box];
        const lines = thickerLines(node, twin, grown, bars).sort((a, b) => Math.abs(b.built - b.there) - Math.abs(a.built - a.there));
        if (lines.length > 0 && (lines[0].built > SEEN.border * Math.min(w, h) || lines[0].there > SEEN.border * Math.min(tw, th))) {
          const { built, there: page } = lines[0];
          const differs = "looks different to the player on the desktop page:";
          list(key, `${differs} its border is ${round(page, 1)} px there and ${round(built, 1)} px built, on ${Math.round(Math.min(w, h))} px`, "make both pages alike, or change it there from a script", { alike: `${differs} the border of small parts is off by up to {px}`, px: Math.abs(built - page), worst: Math.max });
          kinds.length = 0;
        }
      }
      const off = [
        ...(isShaded ? [{ what: "shadow", more: ` ${shade.of}`, there: round(shade.there, 1), built: round(shade.built, 1) }] : []),
        ...(sizes ? [{ what: "text", more: "", there: sizes[0], built: sizes[1] }] : []),
      ];
      if (kinds.length === 0 && off.length === 0) continue;
      const alike = off.length > 0 ? say(`${off.map(({ what }) => what).join(" and ")}, by up to {px}`) : say();
      list(key, say(...off.map(({ what, more, there: page, built }) => `${what}${more} ${page} px there and ${built} px built`)), "make both pages alike, or change it there from a script", { alike, px: Math.max(0, ...off.map(({ there: page, built }) => Math.abs(page - built))), worst: Math.max, kinds: [...kinds, ...off.map(({ what }) => what)] });
    }
  }

  /**
   * Lists what has another size or place on the desktop page than it is built with: in a block all is the phone page's share
   * of it. Each as it is on the screen and in the nearest part around it that is drawn, whose own difference is listed there.
   */
  function listShares(trees) {
    const laid = new Map(trees.flatMap((tree) => [...layout(tree, desktop.screen.slice(2))]));
    const isSeen = (node) => node.shown && !node.mock && laid.has(names[node.i]) && Boolean(twins.get(node.i)?.shown) && drawsItself(node);
    const screen = [0, 0, ...desktop.screen.slice(2)];
    const boxesOf = (node) => (node ? [drawnBox(twins.get(node.i), wideNodes), laid.get(names[node.i]).box] : [screen, screen]);
    const todo = "draw it the same share of what it is in on both pages, or set it there from a script";
    for (const node of nodes) {
      // How far a fill goes is for its script to say.
      if (!isSeen(node) || isSized(node, nodes)) continue;
      let holder = holderOf(node);
      while (holder && !isSeen(holder)) holder = holderOf(holder);
      const [there, built] = boxesOf(node);
      // One that is right on the screen would be wrong if it were drawn as its holder is.
      const inBoth = [boxesOf(), boxesOf(holder)];
      const larger = [0, 1].map((k) => inBoth.map(([holds, builtAround]) => Math.abs(built[k + 2] - (there[k + 2] * builtAround[k + 2]) / holds[k + 2])))
        .map((px, k) => (Math.min(...px) > Math.max(SEEN.size, there[k + 2] * SAME_SHAPE) ? px[0] : 0));
      if (Math.max(...larger) > 0) {
        const say = ([, , w, h]) => `${Math.round(w)}x${Math.round(h)}`;
        list(names[node.i], `is built ${say(built)} px on the desktop page's screen, where the page has it ${say(there)}`, todo, { alike: "is built in another size than the desktop page has it there, by up to {px}", px: Math.round(Math.max(...larger)), worst: Math.max });
      }
      // The two pages turn a tilted part around other points.
      if (isTilted(node)) continue;
      // One of another size is in its place when an edge or its middle is.
      const px = Math.max(...[0, 1].map((k) => inBoth.map(([holds, builtAround]) => {
        const [from, to] = [0, 1].map((end) => built[k] + end * built[k + 2] - builtAround[k] - ((there[k] + end * there[k + 2] - holds[k]) * builtAround[k + 2]) / holds[k + 2]);
        return from * to <= 0 ? 0 : Math.min(Math.abs(from), Math.abs(to));
      })).map((away) => (Math.min(...away) > SEEN.place ? away[0] : 0)));
      if (px > 0) list(names[node.i], `is built ${Math.round(px)} px from its place on the desktop page`, todo, { alike: "is built up to {px} from its place on the desktop page", px: Math.round(px), worst: Math.max });
    }
  }

  /** Lists the pictures that have fewer px than Studio draws them with on the desktop page's screen. */
  function listSoft(tree) {
    const sizes = new Map([...cuts.values()].map(({ picture, size: px }) => [picture, px]));
    const laid = layout(tree, desktop.screen.slice(2));
    for (const { key, props } of allIn(tree).filter((part) => part.class === "ImageLabel" && !part.props.ResampleMode)) {
      const { box: [, , w, h] } = laid.get(key);
      const [xs, xo, ys, yo] = props.TileSize?.udim2 ?? [1, 0, 1, 0];
      const [wide, high] = sizes.get(props.Image.slice("art:".length));
      // The parts of a sliced picture are as sharp as they are high: only what is alike all along is stretched.
      const sides = [...(props.ImageRectSize ? [] : [[wide, xs * w + xo]]), [high, ys * h + yo]].filter(([px, shown]) => shown - px > 0.5);
      if (sides.length === 0) continue;
      const [px, shown] = sides.sort((a, b) => b[0] - a[0])[0];
      const own = key.split("/", 1)[0];
      const todo = Math.max(wide, high) >= LARGEST_PICTURE ? `make it of smaller parts, or draw it with plain CSS: Roblox keeps ${LARGEST_PICTURE} px a side`
        : cuts.get(names.indexOf(own)).isFile ? "give the page a larger file" : "draw it nearer to its desktop size on the phone page";
      list(own, `its picture is ${px} px for ${Math.round(shown)} px on the desktop page: it looks soft there`, todo);
    }
  }

  /**
   * One element and what is in it.
   * @param {Node} node
   * @param {{ box: number[], desktop: number[] | null, built: number[] | null, follows: boolean }} parent its parent's box
   *   on both pages, and as it is built on the desktop page, so that its rounding isn't added to what is in it, or made many
   *   times larger; no desktop box inside a block, where everything is a Scale of it. `follows`: it is as large as the
   *   screen and only the phone page says so, and what is in it are blocks
   * @param {boolean} revealed it is in a hidden element that has a name, so it shows when that one does
   * @param {boolean} bare it draws nothing itself, only what is in it
   * @returns {TreeNode[]} empty when there is nothing to build
   */
  function build(node, parent, revealed, bare = false) {
    const key = names[node.i];
    if (!node.shown && !bare && draws(phone, node)) {
      // What shows itself in a hidden element is drawn: the element is built with nothing of its own.
      const seen = kidsOf(node.i).filter((kid) => draws(phone, kid)).map((kid) => names[kid.i]).join(" and ");
      if (isNamed(node)) list(key, `is hidden, and ${seen} in it isn't: its own look isn't built`, `write ${seen} beside it, or let a script show it`);
      return build({ ...node, shown: true, rows: [], textBox: null, pseudo: [] }, parent, false, true);
    }
    // A closed GUI is not Enabled; what is in it is there to be seen.
    const closed = node.gui !== null && !node.shown;
    const hidden = node.gui === null && (revealed ? node.hidden : !node.shown);
    if (hidden && node.ui === null) {
      if (revealed && node.style.display !== "none" && area(node.box)) list(key, "hides itself in a hidden element and has no name, so it isn't built", "give it a data-ui name, or take its own visibility: hidden off");
      for (const part of namedIn(node)) list(part, "is in a hidden element with no name, so it isn't built", "give that element a data-ui name");
      return [];
    }
    const same = bare ? undefined : twins.get(node.i);
    const wordsOf = ({ text }) => (text === null ? "nothing" : `"${text.replace(/\s+/g, " ")}"`);
    if (same && !same.hidden && wordsOf(same) !== wordsOf(node)) list(key, `its text is ${wordsOf(same)} on the desktop page, and ${wordsOf(node)} is built`, "write the same on both pages, or change it from a script");
    const box = drawnBox(node, nodes);
    if (!area(box)) {
      const lost = node.shown ? node.pseudo.map(lostOf) : [];
      for (const [what, todo] of lost) list(key, what, todo);
      if (node.shown && !bare && node.style["box-shadow"] !== "none") list(key, "its box-shadow, on an element with no size", "give it a size");
      else if (lost.length === 0 && isNamed(node)) list(key, node.hidden ? "hidden with display: none, so it has no size" : "is empty and has no size, so it isn't built", node.hidden ? "hide it with visibility: hidden" : "give it a width and a height, or let the script make it");
      return [];
    }
    const drawn = styled.get(node.i);
    const look = bare ? { ...drawn, props: { BackgroundTransparency: 1 }, helpers: [], sides: [], text: null, art: null, tile: null, shaded: false, onto: [], listed: [], errors: [] } : drawn;
    // What pictureParts says with more.
    for (const { what, todo } of look.listed) if (todo !== ONE_EACH || !art.has(node.i)) list(key, what, todo);
    const onto = [...new Set(look.onto.map(labelOf))].map((i) => names[i]);
    if (onto.length > 0) list(key, `its shadow falls on ${onto.join(" and on ")}`, "the page draws it behind both: give each part a drop-shadow of its own there");
    for (const error of look.errors) fontError(key, error);

    const over = zOf(node) < 0 && (hidden || draws(phone, node)) ? buriedUnder(node) : null;
    if (over) list(key, `its z-index ${zOf(node)} puts it behind ${names[over.i]}, and in Roblox it covers ${names[over.i]}`, `write it as an element beside ${names[over.i]}, not in it, with a data-ui name and the same z-index`);

    const twin = parent.desktop === null ? null : twins.get(node.i);
    if (node.shown && !bare && twins.get(node.i)?.hidden) list(key, "hidden on the desktop page", "hide it there from a script");
    if (desktop && !twins.has(node.i)) {
      if (isNamed(node)) list(key, "only on the phone page", "hide it on a desktop from a script, or add it to the desktop page");
      else if (twin === undefined && draws(phone, node)) list(key, "has no twin on the desktop page, so it stretches with what it is in", node.pseudoOf === null ? "give it a data-ui name on both pages"
        : `give the element the same ::${node.pseudoOf} on the desktop page, or write it as an element with a data-ui name on both`);
    }
    const wide = twin && drawnBox(twin, desktop.nodes);
    const start = startOf(node, nodes);
    /** Only the phone page places it. */
    const alone = parent.follows || (parent.desktop !== null && (twin ? !area(wide) : isNamed(node)));
    const follows = alone && !start && fillsScreen(node);
    // One that draws nothing itself is where what it holds is: a title at the left of a line as wide as the screen.
    const seen = alone && !drawsItself(node) ? drawnIn(node).flatMap(({ solid }) => solid) : [];
    const drawnAt = seen.length > 0 ? around(seen) : box;
    const gaps = gapsBeside(node);
    const isThin = gaps.length > 0 && givesWay(node);
    /** Its box in what it is in, and the size of that, on each page that places it. */
    const placedOn = [[box, parent.box], ...(!alone && wide ? [[wide, parent.built]] : [])].map(([at, of]) => [relative(at, of), of.slice(2)]);
    let fit = placedOn.length === 2
      ? (isThin ? fitLines : fitBlock)(...placedOn.map(([at, of]) => ({ box: at, parent: of })), start)
      : alone && !start && !follows && !isThin ? fitPhone(relative(box, parent.box), parent.box.slice(2), pinOf(drawnAt, parent.follows ? undefined : parent.box))
      : fitInside(box, parent.box, start ?? undefined);
    fit = shrinks(node, fit);
    if (isThin) for (const axis of [0, 1]) fit = narrowed(fit, axis, [false, true].map((after) => (gaps.some((one) => one.axis === axis && one.after === after) ? TILTED : 0)), placedOn);
    for (const { other, gap } of gaps.filter((one) => one.after)) {
      const px = round(Math.max(0, gap - 2 * TILTED + TILTED * [node, other].filter(givesWay).length), 1);
      if (px < 1) list(key, `its gap to ${names[other.i]} is tilted, and drawn ${px} px wide`, "make it 2 px or wider on the page, or draw the tilted part as one picture", { alike: "its gap to what is beside it is tilted, and drawn {px} wide", px });
    }
    if (alone && fit.block) {
      const [across, down] = edgeToEdge(drawnAt);
      if (across !== down) list(key, `is as ${across ? "wide" : "high"} as the screen, and keeps its shape: on a larger one it ends before the edges`, "draw it on the desktop page too, or split it into a part at each edge");
    }
    if (isSized(node, nodes)) {
      const k = Number(start[0] === 0.5);
      const [there, trackThere, built] = !alone && wide ? [wide, parent.desktop, parent.built] : [box, parent.box, parent.box];
      const fullThere = fullIn(there, trackThere, start) + built[k + 2] - trackThere[k + 2];
      const [scale, offset] = line(fullIn(box, parent.box, start), fullThere, parent.box[k + 2], built[k + 2]);
      if (scale !== 1 || offset !== 0) list(key, `if a script sizes it, it is full at Size ${"XY"[k]} ${round(scale, 3)}${offset === 0 ? "" : ` and ${offset} px`}, not at 1`, "size it up to that from the script");
    }
    if (parent.follows && start && !fillsScreen(node)) list(key, "stretches with the screen, its thickness too", "put the fill in a track");

    const cut = bare ? undefined : art.get(node.i);
    // A lean with nothing to cut is only passed on: what is inside leans by itself.
    if (look.art && !cut && !(look.art === "skew" && node.shown)) list(key, `its ${look.art}: ${node.shown ? "there is nothing of its own to cut" : "it is hidden, so it wasn't cut"}`, node.shown ? "put it on the shape itself" : "show it on the page, and hide it from the script");
    // The letters of a ::before that the reader left as it was aren't in a shape's picture.
    if (look.art && !cut?.whole) for (const which of node.pseudo) list(key, ...lostOf(which));
    if (!look.art && wide && twin.lines > 1 && node.lines === 1) list(key, ...overLines(twin, " on the desktop page"));
    const tile = tiles.get(node.i);
    if (look.tile && !tile) list(key, "its pattern: it is hidden, so it wasn't cut", "show it on the page, and hide it from the script");
    const kids = besideArt(node);
    for (const { i, pseudoOf, style } of cut ? partsIn(node, cut.whole) : []) {
      inPicture.set(i, node);
      if (isMissing(phone, nodes[i])) for (const error of styled.get(i).errors) fontError(names[i], error);
      const todo = pseudoOf !== null && nodes[i].parent === node.i ? "at rest in its parent's picture: to play it, write it as an element with a data-ui name" : `at rest in the picture of ${key}: to play it, give it a data-ui name`;
      if (style["animation-name"] !== "none") list(names[i], `the animation ${style["animation-name"]}`, todo);
    }
    const across = fit.block || !wide || !area(wide) ? null : wide;
    /** The same as it is built. */
    const built = across && builtIn(fit, parent.built);
    /** A box in another on both pages. Without the desktop's, a Scale of it. */
    const fitIn = (at, wideAt, of = box, wideOf = built) => (wideAt && wideOf
      ? fitLines({ box: relative(at, of), parent: of.slice(2) }, { box: relative(wideAt, wideOf), parent: wideOf.slice(2) })
      : fitInside(at, of));
    // CSS cuts and scrolls inside the border.
    const [hole, wideHole] = [insideOf(node, box), built && insideOf(twin, built)];
    const hasRim = hole.some((n, k) => n !== box[k]);
    const clips = Boolean(drawn.props.ClipsDescendants) && (kids.length > 0 || look.text !== null);
    // On either page is enough: on the other the canvas is as large as the hole.
    const scrolls = [0, 1].map((k) => clips && [node.scroll, across && twin.scroll].some((one) => one && one[k] !== null));
    const canvasOf = (of, { scroll: long }) => of.slice(2).map((size, k) => long?.[k] ?? size);
    const scroll = scrolls.includes(true) ? canvasOf(hole, node) : null;
    if (cut && node.scroll && !scroll && kidsOf(node.i).length > 0) list(key, "scrolls, and what is below the fold isn't in its picture", "write what scrolls as elements in it, not as ::before or ::after");
    const corners = cutCorners(node);
    const alike = cornerOf(node) !== null && corners.every((radius) => Math.abs(radius - corners[0]) <= 0.01);
    const cutsRound = clips && Math.max(...corners) > 0.5 && (scroll !== null || reachesCorner(node, hole, shapesIn(node)) || Boolean(across && reachesCorner(twin, insideOf(twin, across), shapesIn(twin, onWide))));
    if (cutsRound && !alike) list(key, "rounded corners that cut what is inside", "Roblox cuts it square: keep what is inside away from the corners, or give the box four corners and borders alike");
    const inGroup = cutsRound && alike;
    // A frame of its own cuts inside a border, and leaves out the shadow in the element's own picture. Only a CanvasGroup
    // cuts round, and a button can't be one. A picture has its round corners already: cut again, its edge would be thinner.
    // It is a fill's track too, which ends at the border: so the fill is full at Scale 1.
    const apart = (hasRim && kids.some((kid) => startOf(kid, nodes))) || (inGroup ? hasRim || node.button || look.art !== null
      : scroll ? hasRim : clips && ((hasRim && sticksOut(contentOf(node), hole)) || Boolean(cut?.outset.some((n) => n > 0))));
    const pageHole = across && insideOf(twin, across);
    // What is in it is in a frame of the converter's own then, with whole offsets of its own.
    const holder = built && (apart ? builtIn(fitIn(hole, wideHole), built) : built);
    const canvas = scroll && [hole[0], hole[1], ...scroll];
    const { Size: canvasSize } = scroll ? fitIn(canvas, holder && [holder[0], holder[1], ...canvasOf(holder, twin)], hole, holder) : {};
    const room = scroll ? { box: canvas, desktop: across && [pageHole[0], pageHole[1], ...canvasOf(pageHole, twin)], built: holder && [holder[0], holder[1], ...[0, 1].map((k) => canvasSize[2 * k] * holder[k + 2] + canvasSize[2 * k + 1])] }
      : apart ? { box: hole, desktop: pageHole, built: holder } : { box, desktop: across, built };
    const inner = { ...room, follows };
    const other = twins.get(node.i);
    const loose = clips ? placedOutside(node).filter((kid) => isBuilt(kid) && (scroll || passes(kid, hole))) : [];
    const looseThere = clips && other ? placedOutside(other, onWide).filter((kid) => scroll || passes(kid, insideOf(other, drawnBox(other, desktop.nodes)), onWide)) : [];
    const mineOf = looseThere.flatMap((kid) => nodes.filter((one) => twins.get(one.i) === kid && isBuilt(one) && !loose.includes(one)));
    for (const [some, where] of [[loose, "the page"], [mineOf, "the desktop page"]]) {
      for (const kid of some) list(names[kid.i], `isn't ${scroll ? "scrolled" : "cut"} by ${key} on ${where}, and is in Roblox`, `put position: relative on ${key}, or move it out of ${key}`);
    }
    const bar = scroll && (node.scrollbar ?? other?.scrollbar);
    if (bar) {
      const ink = bar.color && parseColor(bar.color);
      const look = [`ScrollBarImageColor3${ink ? ` to ${ink.hex}` : ""}`, ...(ink?.alpha < 1 ? [`ScrollBarImageTransparency to ${round(1 - ink.alpha, 3)}`] : [])];
      const all = bar.thick === null ? [...look, "a ScrollBarThickness"] : [`ScrollBarThickness to ${bar.thick}`, ...look];
      list(key, "its scrollbar isn't built", `set ${all.slice(0, -1).join(", ")} and ${all.at(-1)} on its Scroll from the script`);
    } else if (scroll) list(key, "scrolls, and shows no bar", "set ScrollBarThickness on its Scroll from the script");
    if (scroll && (node.fromEnd || other?.fromEnd)) list(key, `opens at its end on the ${node.fromEnd ? "" : "desktop "}page, and at its start in Roblox`, "set CanvasPosition of its Scroll from a script");
    for (const kid of cut && scroll ? kidsOf(node.i).filter(({ pseudoOf, shown }) => pseudoOf !== null && shown) : []) {
      const stays = /sticky|fixed/.test(kid.style.position) || (kid.style.position === "absolute" && !holdsAbsolute(node));
      if (!stays) list(names[kid.i], "stays still in Roblox while the list scrolls: it is in the list's picture", "write it as an element in the list, with a data-ui name");
    }
    if (cut && !cut.whole) {
      const onlyShape = "it changes the element's own shape alone: give what is inside its final look, or make it one picture, with no text, data-ui, data-button or data-live inside";
      // A drop shadow falls behind the shape: what is inside the shape adds none.
      if (!/^(none|(drop-shadow\((?:[^()]|\([^()]*\))*\)\s*)+)$/.test(node.style.filter)) list(key, `its filter ${node.style.filter}`, onlyShape);
      if (node.style["mask-image"] !== "none") list(key, "its mask", onlyShape);
    }
    if (look.shaded && !cut?.whole && sticksOut(contentOf(node), box)) list(key, "its drop-shadow doesn't fall from what sticks out of it", "give what sticks out a drop-shadow of its own");
    if (node.cut) list(key, "is cut by a clip-path", "keep it inside the shape, or make the whole shape one picture");
    if (cut && follows) list(key, "its picture is stretched: it is as large as the screen", "draw it with plain CSS, or accept that");
    const drawing = cut ? pictureParts(node, cut, { box, built, fitIn, follows }) : tile && !bare ? tileParts(node, tile, { hole, wideHole, twin, fitIn, follows, isCut: inGroup && !apart }) : null;
    // What is cut out of the page has 3 px for each of its px: sharp, and with edges that are smooth.
    if (cut?.isFile && node.style["image-rendering"] === "pixelated") drawing.props.ResampleMode = enumOf("ResamplerMode", "Pixelated");
    orderKids(kids, node);
    let content = settle([
      ...(bare ? [] : labels(node, inner.box, inner.built && { node: twin, box: inner.built }, follows)),
      ...kids.flatMap((kid) => build(kid, inner, revealed || closed || (hidden && node.ui !== null))),
    ]);
    const props = {
      ...placed(fit), ...look.props, ZIndex: zIndexes.get(node.i) ?? drawOrder(node, nodes),
      ...(node.rotation === 0 ? {} : { Rotation: node.rotation }),
      ...(hidden ? { Visible: false } : {}),
      ...(node.button ? { AutoButtonColor: false } : {}),
    };
    if (clips && !inGroup && isTilted(node) && sticksOut(contentOf(node), hole)) list(key, "cuts what is in it while it is tilted", "Roblox cuts only upright boxes: keep what is inside within the box, or make it one picture");
    let className = node.button ? "ImageButton" : "Frame";
    if (scroll) {
      const [xs, xo, ys, yo] = canvasSize;
      content = [frame(key, "Scroll", hole, hole, {
        CanvasSize: { udim2: [...(scrolls[0] ? [xs, xo] : [0, 0]), ...(scrolls[1] ? [ys, yo] : [0, 0])] },
        ScrollingDirection: enumOf("ScrollingDirection", `${scrolls[0] ? "X" : ""}${scrolls[1] ? "Y" : ""}`), ScrollBarThickness: SCROLL_BAR,
      }, content, "ScrollingFrame")];
    }
    if (clips && !apart && !inGroup && !scroll) props.ClipsDescendants = true;
    else delete props.ClipsDescendants;
    if (apart) {
      const curve = inGroup ? [helper(`${key}/Inside`, "UICorner", { CornerRadius: { udim: [round(Math.min(0.5, corners[0] / Math.min(hole[2], hole[3]))), 0] } })] : [];
      content = [frame(key, "Inside", hole, box, { ...placed(fitIn(hole, wideHole)), ...(inGroup || scroll || !clips ? {} : { ClipsDescendants: true }) }, [...curve, ...content], inGroup ? "CanvasGroup" : "Frame")];
    } else if (inGroup) className = "CanvasGroup";
    const bars = look.sides.map(({ side, color, transparency }) => {
      const at = barOf(node, side, box);
      const wideAt = built && barOf(twin, side, built);
      return frame(key, `Border_${side}`, at, box, { ...placed(fitIn(at, wideAt && area(wideAt) ? wideAt : null)), BackgroundColor3: color, BackgroundTransparency: transparency, ZIndex: 0 }, []);
    });
    // A tile over a colour is two things that fade as one.
    const isFull = content.length + bars.length > 0 || Boolean(tile && drawing && (props.BackgroundTransparency < 1 || look.helpers.some(({ class: kind }) => kind === "UIStroke")));
    let fade = null;
    const helpers = look.helpers.map((part) => ({ ...part, props: { ...part.props } }));
    if (look.opacity < 1) {
      if (isFull && node.button) list(key, `its opacity ${look.opacity}`, "a button can't fade as one: give its parts see-through colours, or fade a wrapper around it");
      else if (isFull && sticksOut([...(cut ? [coverOf(node)] : []), ...(clips ? [] : contentOf(node))], box)) fade = coverOf(node);
      else {
        // A CanvasGroup fades its fill and what is in it, not its own strokes and shadows.
        for (const { class: kind, props: own } of helpers) if (kind === "UIStroke" || kind === "UIShadow") own.Transparency = fadeBy(own.Transparency, look.opacity);
        if (isFull) {
          className = "CanvasGroup";
          props.GroupTransparency = fadeBy(0, look.opacity);
        } else {
          props.BackgroundTransparency = fadeBy(props.BackgroundTransparency, look.opacity);
          if (drawing) fadeImages(drawing, look.opacity);
        }
      }
    }
    const counts = {};
    const shaped = helpers.map(({ class: kind, props: own }) => {
      counts[kind] = (counts[kind] ?? 0) + 1;
      return { ...helper(key, kind, own), key: `${key}/${kind}_${counts[kind]}` };
    });
    const shape = keepShape(key, fit);
    const inside = [...(drawing ? [drawing] : []), ...bars, ...content];
    // Of a live text its label counts, which has a mark of its own.
    const marks = node.live && look.text === null && { live: true };
    if (!fade) return [{ key, name: key, class: className, props, ...marks, children: [...shaped, ...shape, ...inside] }];
    // A CanvasGroup cuts at its own box, so it is as large as all that fades, with the element in its place inside.
    const { BackgroundColor3, BackgroundTransparency, ClipsDescendants, ...rest } = props;
    const own = { ...(BackgroundColor3 && { BackgroundColor3 }), BackgroundTransparency, ...(ClipsDescendants && { ClipsDescendants }) };
    const body = frame(key, "Body", box, fade, own, [...shaped, ...inside]);
    return [{
      key, name: key, class: className, props: { ...rest, BackgroundTransparency: 1 }, ...marks,
      children: [...shape, frame(key, "Fade", fade, box, { GroupTransparency: fadeBy(0, look.opacity) }, [body], "CanvasGroup")],
    }];
  }

  // A headline written twice, its outline under its gradient, is one label. It has the upper one's name, unless only the
  // lower one was given a name.
  for (const upper of nodes) {
    if (upper.mock || upper.gui !== null || merged.has(upper.i) || kidsOf(upper.i).length > 0) continue;
    const below = kidsOf(upper.parent).filter((node) => node.i !== upper.i && kidsOf(node.i).length === 0 && (drawOrder(node, nodes) < drawOrder(upper, nodes) || (drawOrder(node, nodes) === drawOrder(upper, nodes) && node.i < upper.i)));
    const lower = below.reverse().find((node) => mergeCopies(upper, node, styled));
    if (!lower) continue;
    const both = mergeCopies(upper, lower, styled);
    const [kept, gone] = upper.ui === null && lower.ui !== null ? [lower, upper] : [upper, lower];
    styled.set(kept.i, both);
    merged.set(gone.i, kept.i);
    const [wideUpper, wideLower] = [upper, lower].map(({ i }) => twins.get(i));
    const wideBoth = wideUpper && wideLower && mergeCopies(wideUpper, wideLower, styledWide);
    if (wideBoth) styledWide.set(twins.get(kept.i).i, wideBoth);
    if (gone.ui !== null) list(gone.ui, `is one label with ${kept.ui}`, `use ${kept.ui} in a script`);
  }

  const screen = { box: [0, 0, phone.screen[2], phone.screen[3]], ...Object.fromEntries(["desktop", "built"].map((which) => [which, desktop && [0, 0, ...desktop.screen.slice(2)]])), follows: !desktop };
  const roots = kidsOf(-1);
  orderKids(roots);
  const blocks = settle(roots.flatMap((node) => (!isNamed(node) && draws(phone, node) ? [] : build(node, screen, false))));
  const panels = guis.map((node) => ({ node, built: settle(build(node, screen, false)) })).filter(({ built }) => built.length > 0)
    .sort((a, b) => paint.get(a.node.i) - paint.get(b.node.i));
  panels.forEach(({ node }, k) => {
    const key = names[node.i];
    if (Number(node.style.opacity) === 0) list(key, "its opacity 0: it is built open, and clear", "hide it with visibility: hidden");
    for (let at = nodes[node.parent]; at; at = nodes[at.parent]) {
      if (at.gui !== null) list(key, `is in ${at.gui} on the page, and beside it in Roblox`, `open and close it with ${at.gui} from the script`);
      const cutsIt = styled.get(at.i).props.ClipsDescendants && sticksOut([coverOf(node)], insideOf(at, drawnBox(at, nodes)));
      const does = [at.rotation !== 0 && "tilts", Number(at.style.opacity) < 1 && "fades", cutsIt && "cuts"].filter(Boolean).join(" and ");
      if (does !== "") list(key, `is in ${names[at.i]}, which ${does} it on the page alone`, `write it outside ${names[at.i]}`);
    }
    // A ScreenGui is drawn whole, over those with a lower DisplayOrder.
    const above = drawnIn(node);
    for (const low of [...roots, ...panels.slice(0, k).map((one) => one.node)]) {
      for (const { over, shade } of outermost(wrongWay(drawnIn(low), above, paint))) list(names[over], `${lies(shade)} over ${node.gui} on the page, and under it in Roblox`, `write it in ${node.gui}, or let ${node.gui} cover it on the page too`);
    }
  });
  // The desktop page's fonts decide the size of its lines, for the parts that the phone page has too.
  const paired = new Set([...twins.values()].map(({ i }) => i));
  for (const node of wideNodes) {
    if (!paired.has(node.i)) continue;
    const inPicture = node.pseudoOf !== null && styledWide.get(node.parent).art !== null;
    if (node.shown && !node.mock && (!inPicture || isMissing(desktop, node))) for (const error of styledWide.get(node.i).errors) fontError("desktop page", error);
  }
  const wideNames = nameNodes(wideNodes);
  for (const node of onlyDesktop) if (node.parent !== -1 && draws(desktop, node)) list(wideNames[node.i], "only on the desktop page", ON_BOTH);
  const isKnown = (node) => nodes.some(({ ui, gui }) => (ui !== null && ui === node.ui) || (gui !== null && gui === node.gui));
  for (const node of theirs) if (!isKnown(node)) list(node.ui ?? node.gui, "only on the desktop page", ON_BOTH);

  // Two slashes in a panel's key: "/Root" is the first GUI's own Root, and a data-gui can have that name.
  const screenGui = (key, own, props, children) => ({
    key, name: own, class: "ScreenGui",
    props: { ScreenInsets: enumOf("ScreenInsets", "DeviceSafeInsets"), ResetOnSpawn: false, ZIndexBehavior: enumOf("ZIndexBehavior", "Sibling"), ...props },
    children: [{ key: `${key === "/" ? "" : key}/Root`, name: "Root", class: "Frame", props: { Size: { udim2: [1, 0, 1, 0] }, BackgroundTransparency: 1 }, children }],
  });
  const trees = [
    screenGui("/", name, { DisplayOrder: 0 }, blocks),
    ...panels.map(({ node, built }, k) => screenGui(`//${node.gui}`, node.gui, { DisplayOrder: PANEL + k, Enabled: node.shown || draws(phone, node) }, built)),
  ];
  if (desktop) {
    trees.forEach(fitTiles);
    trees.forEach(listSoft);
    listStretched(trees);
    listLooks(trees);
    listShares(trees);
  }
  if (errors.length === 0) errors.push(...trees.flatMap(checkTree));
  const late = saidAlready(listed);
  const lines = listed.map((entry) => {
    const line = lineOf(entry);
    return { line, turn: late.has(entry) ? 2 : turnOf(line) };
  });
  return { trees, errors, listed: lines.sort((a, b) => a.turn - b.turn).map(({ line }) => line) };
}
