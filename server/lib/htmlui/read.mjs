import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { familiesOf, nameOf } from "./fonts.mjs";
import { inPage, pseudosToElements } from "./pseudos.mjs";

/**
 * What the converter reads from a mockup page. The page is changed first: it is brought to rest (no transitions, each
 * animation at its end, an endless one off; what scrolls, at its start), each ::before and ::after that draws becomes a
 * <span data-pseudo> in its place, and every tilt is taken off, around the element's own centre, so each box is upright
 * and what is in a tilted card is placed as the card is. It stays that way, with `data-node="<i>"` on every element read,
 * so art.mjs can find and cut them, and the style attribute a tilted one had in `data-as-written`.
 *
 * A Node is one element inside the screen (`.safe`, else `.stage`), in document order:
 * - `parent` is its parent's index, -1 for a child of the screen. What is inside an OPAQUE element (an <svg>'s shapes)
 *   is not read; a <br> is a line break in its parent's text.
 * - `ui` is its data-ui name and `gui` its data-gui, the ScreenGui of its own that it becomes; `button`, `live` and
 *   `mock` say whether data-button, data-live or data-mock is set. The mockup's own furniture (MOCK) is mock too, and so
 *   is everything inside a mock element.
 * - `text` is its own text, null when blank; beside element children, its own text nodes with an element as a space.
 *   `rows` is that text as drawn, a line at a time, each with its box; `textBox` is the box around them, null if none.
 * - `fonts` names the fonts that drew its own text, the one with most letters first (`letters` counts glyphs, spaces
 *   too); `custom` is one from an @font-face. Empty when the text has no layout.
 * - `box` is its upright border box and `rotation` its own tilt in degrees, as seen on the page; `zoom` the scale it is
 *   drawn at, from its own transform and CSS zoom and those it is in, the screen's and what is around that too. An element
 *   with no size is turned around the box of what is in it. A data-live one that leans, in what doesn't, has the box it
 *   would have without its lean. `scales` is that scale across and down, which differ in a scaleY(1.6).
 * - `lines` is on how many lines of the page the box of an inline element is, when it draws one; 1 for any other.
 * - `mirror` is whether it is drawn mirrored, [left to right, top to bottom], from its own transform and those it is in. A
 *   mirror is not a tilt: scaleX(-1) reads 0.
 * - `scroll` is how large what it scrolls is, null for the axis that doesn't, and null when neither does. `fromEnd` is
 *   whether the page opens it at its end, as a column-reverse list. `scrollbar` is the look that the page gives its bar, how
 *   thick in page px and its thumb's colour, each null when it doesn't say; null for Chrome's own bar, or none.
 * - `hugs` is whether it is only as wide as what is in it. It is read for an element with a text of its own, and on from
 *   that for what it is in, up to the first that isn't; false for the others.
 * - `skewed` is whether it leans, from its own transform and those it is in. `cut` is whether a clip-path, its own or one
 *   it is in, cuts what it draws.
 * - `src` is its image: an <img>'s, the one that Chrome chose, or the url of a background with exactly one.
 * - `shown` is whether it is drawn; `hidden` whether it hides itself: it would in a parent that shows, too.
 * - `animated` names the properties that an animation sets on it at rest: one that ended, and stays in effect.
 * - `pseudoOf` is "before" or "after" for an element that stands in for its parent's, with that as its class, else null.
 *   `pseudo` lists the ones of its own that draw and couldn't become elements: counter() and the like, and where one
 *   element more changes something else on the page (:first-child rules). With them stand its "marker" (the bullet or number
 *   of a list item), a "first-letter" that looks unlike the rest, and its "shadow-root", as nothing of these is read.
 * - `style` holds the computed STYLE_PROPS, as the page had them, and AS_WRITTEN, with every colour as rgb() or rgba(). Clear or half-clear
 *   letters over a parent's `background-clip: text` have that parent's background, text under a parent's text-decoration
 *   that line. An inline element has no transform: CSS ignores it.
 * Boxes are [x, y, w, h] in CSS px from the screen's corner. Numbers have 3 decimals.
 *
 * @typedef {[number, number, number, number]} Box
 * @typedef {{ i: number, parent: number, tag: string, id: string | null, classes: string[], ui: string | null,
 *   gui: string | null, button: boolean, live: boolean, mock: boolean, src: string | null, text: string | null,
 *   rows: { text: string, box: Box }[], textBox: Box | null, fonts: { family: string, custom: boolean, letters: number }[], box: Box, rotation: number, zoom: number, scales: [number, number], lines: number,
 *   mirror: [boolean, boolean], scroll: [number | null, number | null] | null, scrollbar: { thick: number | null, color: string | null } | null, fromEnd: boolean, hugs: boolean, skewed: boolean, cut: boolean, shown: boolean, hidden: boolean, animated: string[], pseudoOf: "before" | "after" | null, pseudo: string[], style: { [cssProp: string]: string } }} Node
 * @typedef {{ kind: "phone" | "desktop", screen: Box, nodes: Node[], outside: string[], loose: string[],
 *   missing: string[], web: string[], errors: string[], console: string[] }} Snapshot
 *   `outside` names what the page draws outside the screen and isn't mock; `loose` is what the screen itself draws, its
 *   "::before" or "text ...". None of it is converted. `missing` names the first fonts of its texts, mock ones left out,
 *   that this PC doesn't have; `web` the families the page has an @font-face for. `console` is what Chrome logged about the
 *   page, its exceptions and all files that didn't load: no errors by themselves, as they are often only the backdrop's.
 */

/** Elements whose inside is not read: replaced elements and form controls. */
const OPAQUE = ["svg", "canvas", "video", "audio", "iframe", "object", "embed", "input", "select", "textarea"];

/** The classes the mockup skill gives to what isn't UI: the backdrop, the caption and the phone's own parts. */
export const MOCK = ["bg2", "label", "notch", "safe-line", "homebar"];

const SIDES = ["top", "right", "bottom", "left"];

/** The computed style properties a Node carries. */
export const STYLE_PROPS = Object.freeze([
  "display", "position", "overflow-x", "overflow-y", "z-index", "opacity", "visibility",
  "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-clip", "background-origin", "background-blend-mode",
  ...SIDES.flatMap((side) => [`border-${side}-width`, `border-${side}-color`, `border-${side}-style`, `padding-${side}`]),
  "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
  "border-image-source", "outline-width", "outline-color", "outline-style", "outline-offset", "box-shadow",
  "color", "font-family", "font-weight", "font-style", "font-size", "line-height", "letter-spacing", "word-spacing", "font-variant-caps", "text-align", "white-space-collapse",
  "flex-direction", "flex-grow", "justify-content", "column-rule-style", "column-rule-width",
  "text-decoration-line", "text-overflow", "-webkit-line-clamp", "text-shadow", "-webkit-text-stroke-width", "-webkit-text-stroke-color",
  "-webkit-text-fill-color", "paint-order", "object-fit", "image-rendering", "transform", "rotate", "scale", "filter", "backdrop-filter", "mix-blend-mode",
  "clip-path", "mask-image", "-webkit-mask-image", "animation-name", "writing-mode",
  "translate", "perspective", "transform-style", "isolation", "contain", "will-change",
]);

/** The ones it has as the page's CSS sets them: their computed style is the px they came to, also where they are auto. */
const AS_WRITTEN = ["left", "right", "margin-left", "margin-right"];

/** Runs in the page: takes the tilts off, then reads the elements. */
function readInPage(styleProps, asWritten, opaque, mockClasses) {
  const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "NOSCRIPT", "TITLE", "BASE", "BR"]);
  const CASE = {
    uppercase: (text) => text.toUpperCase(),
    lowercase: (text) => text.toLowerCase(),
    capitalize: (text) => text.replace(/(^|\s)(\S)/g, (_, space, first) => space + first.toUpperCase()),
  };
  const round = (n) => Math.round(n * 1000) / 1000 + 0;
  const kidsOf = (el) => (opaque.includes(el.tagName.toLowerCase()) ? [] : [...el.children].filter((kid) => !SKIP.has(kid.tagName)));
  const callIt = (el) => el.dataset.ui ?? (el.id || el.getAttribute("class") || el.tagName.toLowerCase());

  const stage = document.querySelector(".stage");
  const safe = document.querySelector(".safe") ?? stage;
  if (!safe) return { screen: [0, 0, 0, 0], nodes: [], outside: [], loose: [], pictures: [], symbols: [], errors: ["the page has no .safe or .stage element: that is the screen's box"] };
  const errors = [];
  const isMock = (el) => el.dataset.mock !== undefined || mockClasses.some((name) => el.classList.contains(name));

  /** The 2x2 part of an element's own transform (the rotate and scale properties, then transform), and its translation. */
  function ownTransform(style) {
    const turn = new DOMMatrix();
    if (style.rotate !== "none") {
      const [degrees, ...axis] = style.rotate.split(" ").reverse(); // "30deg", "y 180deg" or "1 1 0 30deg"
      const [x, y, z] = { x: [1, 0, 0], y: [0, 1, 0] }[axis[0]] ?? (axis.length === 3 ? axis.reverse().map(Number) : [0, 0, 1]);
      turn.rotateAxisAngleSelf(x, y, z, Number.parseFloat(degrees));
    }
    if (style.scale !== "none") {
      const [sx, sy = sx] = style.scale.split(" ").map(Number);
      turn.scaleSelf(sx, sy);
    }
    const rest = style.transform === "none" ? new DOMMatrix() : new DOMMatrix(style.transform);
    const m = turn.multiply(rest);
    let angle = m.is2D ? Math.atan2(m.b, m.a) : 0;
    // A mirror turns the x axis around; that is not a tilt.
    if (m.a * m.d - m.b * m.c < 0 && Math.abs(angle) > Math.PI / 2) angle -= Math.sign(angle) * Math.PI;
    return { m, angle: Math.abs(angle) < 1e-6 ? 0 : angle };
  }

  /** The same value with its colours as rgb() or rgba(): color-mix(), oklch() and the like are computed to other forms. */
  const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const inRgb = (value) => value.replace(/\b(?:color|oklch|oklab|lch|lab)\((?:[^()]|\([^()]*\))*\)/g, (color) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${round(a / 255)})`;
  });

  /** A gradient's colours too. One of oklch() stops and the like is mixed in oklab, and rgb() ones only when it says so. */
  const gradientInRgb = (value) => {
    const plain = inRgb(value);
    return plain === value || /\bin /.test(value) ? plain : plain.replace(/linear-gradient\((?:(-?[\d.]+deg|to [a-z ]+), )?/g, (_, way) => `linear-gradient(${way ? `${way} ` : ""}in oklab, `);
  };

  /** An inline element, or one with no box of its own, isn't transformed; an <img> and the like are. */
  const isFlat = (el, style) => style.display === "contents" || (style.display === "inline" && el.tagName !== "IMG" && !opaque.includes(el.tagName.toLowerCase()));

  // First pass, before anything moves: every element's styles, tilt, and the transform that draws it upright.
  const read = new Map();
  function readOne(el, lineOutside) {
    const style = getComputedStyle(el);
    const { m, angle } = isFlat(el, style) ? { m: new DOMMatrix(), angle: 0 } : ownTransform(style);
    const kept = Object.fromEntries(styleProps.map((prop) => [prop, /(color|shadow|filter)$/.test(prop) ? inRgb(style.getPropertyValue(prop)) : style.getPropertyValue(prop)]));
    const written = el.computedStyleMap();
    for (const prop of asWritten) kept[prop] = String(written.get(prop));
    kept["animation-name"] = el.dataset.pseudoAnimation ?? kept["animation-name"];
    if (isFlat(el, style)) for (const prop of ["transform", "rotate", "scale", "translate"]) kept[prop] = "none";
    // A line under a text goes on in what is inside, but not in what is out of its flow or a box in a line.
    const line = kept["text-decoration-line"];
    if (line === "none" && !/absolute|fixed/.test(style.position) && style.float === "none" && !style.display.startsWith("inline-")) kept["text-decoration-line"] = lineOutside;
    let upright = null;
    let turned = new DOMMatrix([m.a, m.b, m.c, m.d, 0, 0]);
    if (angle !== 0) {
      const back = new DOMMatrix([Math.cos(angle), -Math.sin(angle), Math.sin(angle), Math.cos(angle), 0, 0]);
      const straight = (turned = back.multiply(turned));
      const [ox, oy] = style.transformOrigin.split(" ").map(Number.parseFloat);
      const dx = (el.offsetWidth ?? el.clientWidth) / 2 - ox;
      const dy = (el.offsetHeight ?? el.clientHeight) / 2 - oy;
      straight.e = m.e + m.a * dx + m.c * dy - straight.a * dx - straight.c * dy;
      straight.f = m.f + m.b * dx + m.d * dy - straight.b * dx - straight.d * dy;
      upright = straight.toString();
    }
    read.set(el, { style: kept, angle, matrix: new DOMMatrix([turned.a, turned.b, turned.c, turned.d, 0, 0]), scale: Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)), upright });
    return kept["text-decoration-line"];
  }
  const above = [];
  for (let el = safe.parentElement; el; el = el.parentElement) above.unshift(el);
  for (const el of above) readOne(el, "none");
  (function look(el, lineOutside) {
    const line = readOne(el, lineOutside);
    for (const kid of kidsOf(el)) look(kid, line);
  })(safe, "none");
  for (const [el, { upright }] of read) {
    if (upright === null) continue;
    el.dataset.asWritten = el.getAttribute("style") ?? "";
    el.style.setProperty("rotate", "none", "important");
    el.style.setProperty("scale", "none", "important");
    el.style.setProperty("transform", upright, "important");
  }
  const outside = above.reduce((all, el) => ({ matrix: all.matrix.multiply(read.get(el).matrix), scale: all.scale * read.get(el).scale }), { matrix: new DOMMatrix(), scale: 1 });

  const scrolls = (value) => /auto|scroll/.test(value);
  // The least it can be scrolled: below 0 in a list that is written from its end.
  for (const [el, { style }] of read) if (scrolls(style["overflow-x"]) || scrolls(style["overflow-y"])) el.scrollTo({ left: -1e9, top: -1e9, behavior: "instant" });
  /** The bar that the page gives an element that scrolls; null for Chrome's own, and for none that is seen. */
  function scrollbarOf(el, [, y], zoom) {
    const own = getComputedStyle(el);
    const [bar, thumb] = ["", "-thumb"].map((part) => getComputedStyle(el, `::-webkit-scrollbar${part}`));
    if (own.scrollbarWidth === "none") return null;
    // Chrome leaves out the ::-webkit- ones when one of these is set.
    if (own.scrollbarWidth !== "auto" || own.scrollbarColor !== "auto") {
      const color = own.scrollbarColor === "auto" ? null : /^[a-z]+\([^)]*\)/.exec(inRgb(own.scrollbarColor))[0];
      return color !== null && isClear(color) ? null : { thick: null, color };
    }
    const thick = Number.parseFloat(y !== null ? bar.width : bar.height);
    const color = isClear(inRgb(thumb.backgroundColor)) ? null : inRgb(thumb.backgroundColor);
    const isSeen = color !== null || thumb.backgroundImage !== "none" || thumb.boxShadow !== "none" || (thumb.borderTopStyle !== "none" && !isClear(inRgb(thumb.borderTopColor)));
    if (bar.display === "none" || thick === 0 || !isSeen) return null;
    return { thick: Number.isNaN(thick) ? null : round(thick * zoom), color };
  }

  /** How large what an element scrolls is, in page px, null for an axis or a whole that doesn't. Chrome rounds these sizes, so a px more is none. */
  function scrollOf(el, style, zoom) {
    const x = scrolls(style["overflow-x"]) && el.scrollWidth > el.clientWidth + 1;
    const y = scrolls(style["overflow-y"]) && el.scrollHeight > el.clientHeight + 1;
    return !x && !y ? null : [x ? round(el.scrollWidth * zoom) : null, y ? round(el.scrollHeight * zoom) : null];
  }

  const corner = safe.getBoundingClientRect();
  const boxOf = (rect) => [rect.left - corner.left, rect.top - corner.top, rect.width, rect.height].map(round);
  const around = (boxes) => {
    const left = Math.min(...boxes.map((b) => b[0]));
    const top = Math.min(...boxes.map((b) => b[1]));
    return [left, top, Math.max(...boxes.map((b) => b[0] + b[2])) - left, Math.max(...boxes.map((b) => b[1] + b[3])) - top].map(round);
  };

  function imageOf(el, style) {
    if (el.tagName === "IMG") return el.currentSrc || el.src || null;
    const urls = [...style["background-image"].matchAll(/url\("?(.*?)"?\)/g)].map((found) => found[1]);
    return urls.length === 1 ? urls[0] : null;
  }

  /** Whether a <br> is there and breaks no line. */
  const isHiddenBreak = (kid) => kid.tagName === "BR" && getComputedStyle(kid).display === "none";

  /** An element's own text (see the header). Not innerText: that is empty while the element is hidden. */
  function ownText(el, textCase, keepsBreaks) {
    let text = "";
    for (const kid of el.childNodes) {
      if (kid.nodeType === Node.TEXT_NODE) text += kid.data.replace(keepsBreaks ? /[^\S\n]+/g : /\s+/g, " ");
      else if (isHiddenBreak(kid)) continue;
      else if (kid.tagName === "BR") text += "\n";
      else if (kid.nodeType === Node.ELEMENT_NODE) text += " ";
    }
    text = text.split("\n").map((line) => line.replace(/ +/g, " ").trim()).join("\n").trim();
    return CASE[textCase]?.(text) ?? text;
  }

  /** The element's own text as drawn: its letters grouped by the line they are on. */
  function textRows(el, textCase) {
    const rows = [];
    const range = document.createRange();
    let row = null;
    let space = false;
    for (const kid of el.childNodes) {
      if (kid.nodeType === Node.ELEMENT_NODE && !isHiddenBreak(kid)) row = null;
      if (kid.nodeType !== Node.TEXT_NODE) continue;
      for (let k = 0; k < kid.data.length; k += 1) {
        if (/\s/.test(kid.data[k])) {
          space = true;
          continue;
        }
        const code = kid.data.codePointAt(k);
        const end = k + (code > 0xffff ? 2 : 1);
        range.setStart(kid, k);
        range.setEnd(kid, end);
        const rect = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0);
        if (rect) {
          const box = boxOf(rect);
          if (row && Math.abs(row.box[1] - box[1]) <= 1) {
            row.text += (space ? " " : "") + kid.data.slice(k, end);
            row.box = around([row.box, box]);
          } else rows.push((row = { text: kid.data.slice(k, end), box }));
        }
        space = false;
        k = end - 1;
      }
    }
    return rows.map((row) => ({ ...row, text: CASE[textCase]?.(row.text) ?? row.text }));
  }

  // An element with no size turns around a point; the GUI turns it around the box of what it holds. So that box goes to
  // where its middle is on the page, the innermost ones first.
  const matrixOf = (el) => (el === null || !read.has(el) ? new DOMMatrix() : matrixOf(el.parentElement).multiply(read.get(el).matrix));
  function boxesIn(el, shown) {
    const own = boxOf(el.getBoundingClientRect());
    if (own[2] > 0 && own[3] > 0) return !shown || read.get(el).style.visibility === "visible" ? [own] : [];
    const range = document.createRange();
    const texts = [...el.childNodes].filter((kid) => kid.nodeType === Node.TEXT_NODE).flatMap((kid) => {
      range.selectNodeContents(kid);
      return [...range.getClientRects()].map(boxOf);
    });
    return [...texts, ...kidsOf(el).filter((kid) => !isMock(kid)).flatMap((kid) => boxesIn(kid, shown))].filter(([, , w, h]) => w > 0 && h > 0);
  }
  for (const [el, { angle, upright }] of [...read].reverse()) {
    if (el.contains(safe)) continue;
    const { left, top, width, height } = el.getBoundingClientRect();
    if (upright === null || (width > 0 && height > 0)) continue;
    const held = [boxesIn(el, true), boxesIn(el, false)].find((boxes) => boxes.length > 0);
    if (!held) continue;
    const [x, y, w, h] = around(held);
    const outer = matrixOf(el.parentElement);
    const turn = outer.a * outer.d - outer.b * outer.c < 0 ? -angle : angle;
    const [dx, dy] = [corner.left + x + w / 2 - left - width / 2, corner.top + y + h / 2 - top - height / 2];
    const move = outer.inverse().transformPoint({ x: dx * Math.cos(turn) - dy * Math.sin(turn) - dx, y: dx * Math.sin(turn) + dy * Math.cos(turn) - dy });
    const zoom = el.currentCSSZoom;
    el.style.setProperty("transform", `translate(${move.x / zoom}px, ${move.y / zoom}px) ${upright}`, "important");
  }

  /** The files that an element and its pseudo-elements draw. A mask is loaded by other rules than a picture. */
  function filesOf(el) {
    const styles = [null, ...drawnPseudos(el).map((which) => `::${which}`)].map((which) => getComputedStyle(el, which));
    return [
      ...(el.tagName === "IMG" ? [el.currentSrc || el.src] : []),
      ...(el.tagName.toLowerCase() === "svg" ? [...el.querySelectorAll("image")].filter((image) => image.href.baseVal !== "").map((image) => new URL(image.href.baseVal, document.baseURI).href) : []),
      ...styles.flatMap((style, k) => urlsIn([k === 0 ? "" : style.content, style.backgroundImage, style.borderImageSource].join())),
    ].map((url) => ({ url, mask: false })).concat(styles.flatMap((style) => urlsIn(style.maskImage)).map((url) => ({ url, mask: true })));
  }
  /** The symbols in other files that an <svg> uses, as they are written. */
  const symbolsOf = (el) => (el.tagName.toLowerCase() !== "svg" ? [] : [...el.querySelectorAll("use")].map((use) => use.href.baseVal)
    .filter((href) => href !== "" && new URL(href, document.baseURI).href.split("#")[0] !== document.URL.split("#")[0]));
  const columnsLean = ({ a, b, c, d }) => Math.abs(a * c + b * d) > 1e-6 * (Math.abs(a * d) + Math.abs(b * c) + 1);

  /** The box of a fill that leans in a track that doesn't: less what the lean puts outside it, as a script sizes that one. */
  const uprightOf = ([x, y, w, h], { c, d }) => {
    const lean = Math.abs(c / d) * h;
    return [x + lean / 2, y, w - lean, h].map(round);
  };

  /** On how many lines an inline element's box is. One that draws none has a rectangle for each thing in it instead. */
  function linesOf(el, style) {
    if (style.display !== "inline" || !paints(getComputedStyle(el))) return 1;
    const tops = [...el.getClientRects()].filter(({ width }) => width > 0).map(({ top }) => top).sort((a, b) => a - b);
    return Math.max(1, tops.filter((top, k) => k === 0 || top - tops[k - 1] > 1).length);
  }

  /** What the browser draws in an element by itself, or by a rule that no element can stand in for (see `pseudo`). */
  function extrasOf(el, { display }) {
    const [own, marker, first] = [null, "::marker", "::first-letter"].map((which) => getComputedStyle(el, which));
    const hasMarker = display === "list-item" && (marker.content === "normal" ? own.listStyleImage !== "none" || !["none", '""'].includes(own.listStyleType) : !["none", '""'].includes(marker.content));
    const hasFirst = /^(block|inline-block|list-item|flow-root|table-cell)$/.test(display) && el.textContent.trim() !== "" &&
      (first.float !== "none" || !isClear(first.backgroundColor) || ["fontSize", "fontFamily", "fontWeight", "fontStyle", "color", "webkitTextFillColor", "textTransform"].some((prop) => first[prop] !== own[prop]));
    return [hasMarker && "marker", hasFirst && "first-letter", el.shadowRoot && "shadow-root"].filter(Boolean);
  }

  /** What `look` gives while some elements have these properties. */
  function whileSet(els, props, look) {
    const written = els.map((one) => one.getAttribute("style"));
    for (const one of els) for (const [prop, value] of Object.entries(props)) one.style.setProperty(prop, value, "important");
    const seen = look();
    els.forEach((one, k) => (written[k] === null ? one.removeAttribute("style") : one.setAttribute("style", written[k])));
    return seen;
  }

  /** Whether an element is only as wide as what is in it: made so, it is as wide as before. */
  function hugsOf(el) {
    const widthOf = () => el.getBoundingClientRect().width;
    const width = widthOf();
    return width > 0 && Math.abs(whileSet([el], { width: "max-content", "min-width": "0", "max-width": "none", flex: "none" }, widthOf) - width) <= 0.5;
  }

  /**
   * Whether a point of an element's text is in the window, and in all that its overflow would cut it by. Asked of the boxes:
   * elementsFromPoint doesn't find a text where it is past its element's own box.
   */
  function isWithin(el, [x, y]) {
    const isIn = ({ left, top, right, bottom }) => corner.left + x >= left && corner.left + x < right && corner.top + y >= top && corner.top + y < bottom;
    if (!isIn({ left: 0, top: 0, right: innerWidth, bottom: innerHeight })) return false;
    for (let at = el; at && at !== document.body; at = getComputedStyle(at).position === "absolute" ? at.offsetParent : at.parentElement) {
      if (getComputedStyle(at).overflow !== "visible" && !isIn(at.getBoundingClientRect())) return false;
    }
    return true;
  }

  /** Whether one of the clip-paths cuts a corner that the element paints, or a line of its text. */
  function isCut(el, clippers, rows) {
    const hits = (part, [x, y]) => document.elementsFromPoint(corner.left + x, corner.top + y).includes(part);
    const [x, y, w, h] = boxOf(el.getBoundingClientRect());
    const around = clippers.filter((clipper) => clipper !== el);
    let corners = [];
    if (around.length > 0 && (paints(getComputedStyle(el)) || opaque.includes(el.tagName.toLowerCase()) || el.tagName === "IMG")) {
      // Without the shapes around it a point is the element's where its own shape has it.
      corners = whileSet(around, { "clip-path": "none" }, () => [[x + 1, y + 1], [x + w - 1, y + 1], [x + 1, y + h - 1], [x + w - 1, y + h - 1]].filter((point) => hits(el, point)));
    }
    const ends = clippers.length === 0 ? [] : rows.flatMap(({ box: [rx, ry, rw, rh] }) => [[rx + 1, ry + rh / 2], [rx + rw - 1, ry + rh / 2]]).filter((point) => isWithin(el, point));
    return around.some((clipper) => corners.some((point) => !hits(clipper, point))) || clippers.some((clipper) => ends.some((point) => !hits(clipper, point)));
  }

  /** The properties that the animations in effect on an element set, as CSS writes them. */
  const animatedOf = (el) => [...new Set(el.getAnimations().flatMap(({ effect }) => effect.getKeyframes())
    .flatMap(({ offset, computedOffset, easing, composite, ...props }) => Object.keys(props).map((prop) => prop.replace(/[A-Z]/g, (capital) => `-${capital.toLowerCase()}`))))];

  /** Whether the background in the letters is seen: through a clear fill, or a half-clear one with no other box behind it. */
  const showsLetters = (style) => isClear(style["-webkit-text-fill-color"]) || (style["-webkit-text-fill-color"].startsWith("rgba(") &&
    (style["background-clip"] === "text" || (isClear(style["background-color"]) && style["background-image"] === "none")));

  const nodes = [];
  const elements = [];
  const pictures = [];
  const symbols = [];
  (function walk(el, parent, scaledOutside, displayedOutside, mockOutside, matrixOutside, clippersOutside, lettersOutside) {
    const { style, angle, scale, matrix: own } = read.get(el);
    const matrix = matrixOutside.multiply(own);
    const clippers = style["clip-path"] === "none" ? clippersOutside : [...clippersOutside, el];
    const letters = style["background-clip"] === "text" ? gradientInRgb(style["background-image"]) : lettersOutside;
    const live = getComputedStyle(el);
    const scaled = scaledOutside * scale;
    const zoom = scaled * el.currentCSSZoom;
    const displayed = displayedOutside && (style.display === "contents" || el.getClientRects().length > 0);
    const mock = mockOutside || (el !== safe && isMock(el));
    let i = -1;
    if (el !== safe) {
      i = nodes.length;
      elements.push(el);
      el.dataset.node = String(i);
      const text = ownText(el, live.textTransform, live.whiteSpaceCollapse !== "collapse");
      const rows = text.trim() === "" ? [] : textRows(el, live.textTransform);
      const shown = displayed && style.visibility === "visible";
      const scroll = displayed ? scrollOf(el, style, zoom) : null;
      nodes.push({
        i, parent, tag: el.tagName.toLowerCase(), id: el.id || null, classes: el.dataset.pseudo ? [el.dataset.pseudo] : [...el.classList], ui: el.dataset.ui ?? null, gui: el.dataset.gui ?? null,
        button: el.dataset.button !== undefined, live: el.dataset.live !== undefined, mock,
        src: imageOf(el, style), text: text.trim() === "" ? null : text,
        rows, textBox: rows.length === 0 ? null : around(rows.map((row) => row.box)), fonts: [],
        box: el.dataset.live !== undefined && !columnsLean(matrixOutside) && columnsLean(matrix) ? uprightOf(boxOf(el.getBoundingClientRect()), matrix) : boxOf(el.getBoundingClientRect()), rotation: round(((matrixOutside.a * matrixOutside.d - matrixOutside.b * matrixOutside.c < 0 ? -angle : angle) * 180) / Math.PI), zoom: round(zoom), scales: [matrix.a, matrix.d].map((n) => round(Math.abs(n) * el.currentCSSZoom)), lines: linesOf(el, style),
        mirror: [matrix.a < 0, matrix.d < 0], scroll, scrollbar: scroll && scrollbarOf(el, scroll, zoom), fromEnd: el.scrollLeft < 0 || el.scrollTop < 0, hugs: false, skewed: columnsLean(matrix), cut: shown && isCut(el, clippers, rows), shown,
        // Visibility is inherited, display is not.
        hidden: el.hidden || style.display === "none" || (style.visibility !== "visible" && hidesIn(el.parentElement, () => getComputedStyle(el).visibility)),
        animated: animatedOf(el),
        pseudoOf: el.dataset.pseudo || null, pseudo: [...drawnPseudos(el), ...extrasOf(el, style)],
        style: letters !== null && showsLetters(style) ? { ...style, "background-clip": "text", "background-image": letters } : style,
      });
      if (displayed && !mock) {
        pictures.push(...filesOf(el).map((file) => ({ i, ...file })));
        symbols.push(...symbolsOf(el).map((href) => ({ i, href })));
      }
    }
    for (const kid of kidsOf(el)) walk(kid, i, scaled, displayed, mock, matrix, clippers, letters);
  })(safe, -1, outside.scale, true, false, outside.matrix, [], null);
  for (const { rows, i } of nodes) {
    if (rows.length > 0) for (let at = nodes[i]; at && !at.hugs && (at.hugs = hugsOf(elements[at.i])); at = nodes[at.parent]);
  }
  const looseText = ownText(safe, getComputedStyle(safe).textTransform);
  const loose = [...drawnPseudos(safe).map((which) => `::${which}`), ...(looseText === "" ? [] : [`text ${looseText}`])];

  // The page's other elements: each outermost one that isn't mock, has a size, and doesn't hold the screen.
  const beside = [];
  (function look(el) {
    for (const kid of kidsOf(el)) {
      if (kid === safe || isMock(kid)) continue;
      if (kid.contains(safe)) look(kid);
      else if ([kid, ...kid.querySelectorAll("*")].some((part) => !part.closest("[data-mock]") && !mockClasses.some((name) => part.closest(`.${name}`)) && part.getClientRects().length > 0 && part.getBoundingClientRect().width > 0)) beside.push(callIt(kid));
    }
  })(document.body);
  return { screen: [corner.left, corner.top, corner.width, corner.height].map(round), nodes, outside: beside, loose, pictures, symbols, errors };
}

/** Runs in the page: which of these files don't load, as { url, mask }. */
const brokenInPage = async (files) => (await Promise.all(files.map(async (file) => {
  const img = new Image();
  if (file.mask) img.crossOrigin = "anonymous";
  img.src = file.url;
  return img.decode().then(() => [], () => [file]);
}))).flat();

/** A url without its %20 and the like; as it is when a % in it stands for itself. */
function readable(url) {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

/** An error for each picture of the UI that doesn't load, with the elements that have it. */
async function pictureErrors(page, { nodes, pictures }, folder) {
  const names = nameNodes(nodes);
  const files = new Map(pictures.map(({ url, mask }) => [`${mask} ${url}`, { url, mask }]));
  const broken = await inPage(page, brokenInPage, [...files.values()]);
  return broken.map(({ url, mask }) => {
    const where = new Set(pictures.filter((one) => one.url === url && one.mask === mask).map(({ i }) => names[i]));
    const file = url === "" ? "with no src" : url.startsWith("data:") ? `${url.slice(0, 60)}...` : readable(url.startsWith(folder) ? url.slice(folder.length) : url);
    return `${[...where].join(", ")}: the picture ${file} doesn't load${mask && url.startsWith("file:") ? ": a page on this PC can take a mask only from a data: URL" : ""}`;
  });
}

/** An error for each symbol of another file that the UI's <svg>s use: Chrome draws nothing there. */
function symbolErrors({ nodes, symbols }) {
  const names = nameNodes(nodes);
  return [...new Set(symbols.map(({ href }) => href))].map((href) => {
    const where = new Set(symbols.filter((one) => one.href === href).map(({ i }) => names[i]));
    return `${[...where].join(", ")}: its symbol ${href} isn't drawn: a page on this PC can't take a symbol from another file, put the symbol in the page`;
  });
}

/** Runs in the page: its stylesheet links, and whether each is for this screen. */
const linksInPage = () => [...document.querySelectorAll('link[rel~="stylesheet" i]')].map((link) => (
  { url: link.href, href: link.getAttribute("href"), applies: !link.relList.contains("alternate") && matchMedia(link.media).matches }));

/** The services whose stylesheets hold only the fonts of texts. */
const FONT_SERVICES = new Set(["fonts.googleapis.com", "fonts.bunny.net", "fonts.cdnfonts.com", "api.fontshare.com", "fast.fonts.net", "use.typekit.net", "p.typekit.net"]);

/**
 * An error for each stylesheet that didn't load, by the name it has on the page. What is missing of a font service's is
 * its fonts, which `missing` names where a text uses one; not of an icon font's, whose class is in the stylesheet too.
 * @param {{ url: string, href?: string }[]} sheets `href`: as its link has it; an @import has none
 */
export function stylesheetErrors(sheets, folder) {
  const isFonts = (url) => FONT_SERVICES.has(new URL(url).hostname) && !/icon|symbols/i.test(url);
  return sheets.filter(({ url }) => !isFonts(url)).map(({ url, href }) => (
    `the stylesheet ${href ?? readable(url.startsWith(folder) ? url.slice(folder.length) : url)} doesn't load, so the page isn't drawn as designed`));
}

/** The page's stylesheets that didn't load and are for this screen. */
async function lostSheets(page) {
  const links = await inPage(page, linksInPage);
  return [...new Set(page.sheets)].flatMap((url) => {
    const same = links.filter((link) => link.url === url);
    const link = same.find(({ applies }) => applies);
    return same.length > 0 && !link ? [] : [{ url, href: link?.href }];
  });
}

/** How many letters a name can have. */
const LONGEST = 50;

/**
 * A name for every element, by its index: its data-ui, else its data-gui, else its nearest named ancestor's and its class
 * or tag ("Coins_Icon", an <svg> being an icon), with _ for what a file name can't hold, cut at the end to LONGEST. One
 * that is taken gets a number; capitals don't tell two apart, as they don't in a file name on Windows.
 */
export function nameNodes(nodes) {
  const capital = (word) => word.replace(/\W/g, "_").replace(/^./, (first) => first.toUpperCase());
  const names = [];
  const taken = new Set(nodes.map((node) => node.ui?.toLowerCase()));
  for (const node of nodes) {
    if (node.ui !== null) {
      names.push(node.ui);
      continue;
    }
    let near = nodes[node.parent];
    while (near && near.ui === null && !near.gui) near = nodes[near.parent];
    const own = capital(node.classes[0] ?? (node.tag === "svg" ? "icon" : node.tag));
    const base = node.gui || [(near?.ui ?? near?.gui) || (/^[A-Z]/.test(own) ? "" : capital(node.tag)), own].filter(Boolean).join("_");
    let name = base.slice(0, LONGEST);
    for (let k = 2; taken.has(name.toLowerCase()); k += 1) name = `${base.slice(0, LONGEST - `_${k}`.length)}_${k}`;
    taken.add(name.toLowerCase());
    names.push(name);
  }
  return names;
}

/** How much of a text says which element is meant. */
const WORDS = 24;
/**
 * Elements without a name, so that each can be found on the page: its classes and the first words in it, or its place and size
 * where it has none or another one has the same.
 * @param {Node[]} some of `nodes` @returns {string[]}
 */
export function findable(some, nodes) {
  const isIn = (node, outer) => node !== undefined && (node === outer || isIn(nodes[node.parent], outer));
  const called = some.map((node) => {
    const words = nodes.find((one) => one.text !== null && isIn(one, node))?.text.replace(/\s+/g, " ");
    const first = words?.length > WORDS ? `${words.slice(0, WORDS).trim()}...` : words;
    return { name: `${node.id || node.classes.join(".") || node.tag}${first ? ` "${first}"` : ""}`, isPlain: !first };
  });
  return called.map(({ name, isPlain }, k) => {
    const [x, y, w, h] = some[k].box.map(Math.round);
    return isPlain || called.filter((one) => one.name === name).length > 1 ? `${name} at ${x},${y} ${w}x${h}` : name;
  });
}

/** What to do on a page where nothing has a name. */
function unnamedErrors(nodes) {
  if (nodes.length === 0 || nodes.some((node) => node.ui !== null)) return [];
  const top = findable(nodes.filter((node) => node.parent === -1 && !node.mock), nodes);
  return [`the page has no data-ui names. Name each part of the UI with data-ui="...", and mark what isn't part of it data-mock${top.length > 0 ? `: ${top.join(", ")}` : ""}`];
}

/** Runs in the page: brings it to rest for good. Without transitions a change shows at once. */
function restInPage() {
  const sheet = document.createElement("style");
  sheet.textContent = "*, *::before, *::after { transition: none !important; pointer-events: auto !important; }";
  document.head.append(sheet);
  endAnimations();
}

/**
 * Runs in the page: the first font families of these texts, each as CSS writes it, that this PC doesn't have. A web font
 * (@font-face) is asked per drawn line: the page has loaded the faces it uses by now, and `check` loads no other, while
 * setting letters in it here would. `check` is false for a face that Chrome had no need of too (another file has the
 * letter), so one of the family must have failed. Any other font that is missing leaves the letters to the font after it,
 * so they are as wide as that one's.
 */
function absentInPage(texts) {
  const pen = document.createElement("canvas").getContext("2d");
  const width = (font) => {
    pen.font = `72px ${font}`;
    return pen.measureText("mmmMMMwwliWQ10").width;
  };
  const bare = (name) => name.replace(/["']/g, "").toLowerCase();
  const web = new Set([...document.fonts].map((face) => bare(face.family)));
  const failed = new Set([...document.fonts].filter((face) => face.status === "error").map((face) => bare(face.family)));
  const absent = new Set();
  for (const { family, style, weight, lines } of texts) {
    if (absent.has(family)) continue;
    const here = web.has(bare(family))
      ? !failed.has(bare(family)) || lines.every((line) => document.fonts.check(`${style} ${weight} 72px ${family}`, line))
      : width(`${family}, monospace`) === width(`${family}, serif`);
    if (!here) absent.add(family);
  }
  return [...absent];
}

/**
 * Fills in each node's `fonts` and returns the page's `missing` and `web`. The first two are two questions: Chrome names
 * the font that drew a text, but a font that is missing and one without these letters look the same there.
 */
async function readFonts(page, nodes) {
  const texts = new Map(nodes.filter((node) => node.rows.length > 0).map((node) => [String(node.i), node]));
  await page.send("DOM.enable");
  await page.send("CSS.enable");
  const { root } = await page.send("DOM.getDocument", { depth: -1 });
  const asked = [];
  (function walk({ attributes = [], children = [] }) {
    const at = attributes.findIndex((name, k) => k % 2 === 0 && name === "data-node");
    const node = at < 0 ? undefined : texts.get(attributes[at + 1]);
    // An element's own answer would count its children's letters too.
    if (node) asked.push({ node, own: children.filter((kid) => kid.nodeType === 3) });
    children.forEach(walk);
  })(root);
  await Promise.all(asked.map(async ({ node, own }) => {
    const answers = await Promise.all(own.map(({ nodeId }) => page.send("CSS.getPlatformFontsForNode", { nodeId }).catch((error) => {
      // A script of the page has put another text in its place.
      if (/Could not find node/.test(error.message)) return { fonts: [] };
      throw error;
    })));
    for (const { familyName: family, isCustomFont: custom, glyphCount: letters } of answers.flatMap(({ fonts }) => fonts)) {
      const same = node.fonts.find((font) => font.family === family && font.custom === custom);
      if (same) same.letters += letters;
      else node.fonts.push({ family, custom, letters });
    }
    node.fonts.sort((a, b) => b.letters - a.letters);
  }));
  await page.send("CSS.disable");
  await page.send("DOM.disable");
  const converted = [...texts.values()].filter((node) => !node.mock).map(({ style, rows }) => (
    { family: familiesOf(style["font-family"])[0], style: style["font-style"], weight: style["font-weight"], lines: rows.map((row) => row.text) }));
  const missing = (await page.eval(`(${absentInPage})(${JSON.stringify(converted)})`)).map(nameOf);
  return { missing, web: [...new Set((await page.eval("[...document.fonts].map((face) => face.family)")).map(nameOf))] };
}

/** The names that can be an instance's and a file's. */
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
/** What is wrong with a name that `of` gives, null for nothing. */
export const nameError = (of, name) => (NAME.test(name) && name.length <= LONGEST ? null
  : `${of} "${name}": use letters, digits and _, starting with a letter${name.length > LONGEST ? `, at most ${LONGEST} in all` : ""}`);
const badNames = (nodes) => nodes.flatMap(({ ui, gui }) => [["data-ui", ui], ["data-gui", gui]])
  .filter(([, name]) => name !== null).map(([attribute, name]) => nameError(attribute, name)).filter(Boolean);

const VIEWPORT = { phone: [844, 390], desktop: [1280, 720] };

/** Loads a mockup page at its size, with its fonts and pictures, and brings it to rest. Returns its address. */
export async function loadPage(page, file, kind) {
  await page.resize(...VIEWPORT[kind]);
  const { href } = pathToFileURL(resolve(file));
  await page.goto(href);
  // A picture that doesn't load never decodes; the reader names it. A lazy one off the screen would never load.
  await page.eval(`[...document.images].forEach((img) => (img.loading = "eager"));
    document.fonts.ready.then(() => Promise.allSettled([...document.images].map((img) => img.decode())))
    .then(() => new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)))).then(() => 1)`);
  await inPage(page, restInPage);
  return href;
}

/**
 * Loads a mockup page and reads it.
 * @param {object} page A page from withBrowser
 * @param {string} file The page's file on this machine
 * @param {"phone" | "desktop"} kind
 * @returns {Promise<Snapshot>}
 */
export async function readPage(page, file, kind) {
  if (/^[a-z][a-z\d+.-]+:/i.test(file)) throw new Error(`${file} is not a local file: save the mockup page and pass its path`);
  if (!existsSync(file)) throw new Error(`no such file: ${file}`);
  const href = await loadPage(page, file, kind);
  await pseudosToElements(page, { opaque: OPAQUE, mock: MOCK, styleProps: STYLE_PROPS });
  const { pictures, symbols, ...read } = await inPage(page, readInPage, STYLE_PROPS, AS_WRITTEN, OPAQUE, MOCK);
  const fonts = await readFonts(page, read.nodes);
  const folder = href.slice(0, href.lastIndexOf("/") + 1);
  const broken = [
    ...stylesheetErrors(await lostSheets(page), folder), ...await pictureErrors(page, { nodes: read.nodes, pictures }, folder), ...symbolErrors({ nodes: read.nodes, symbols }),
  ];
  return { kind, ...read, ...fonts, errors: [...unnamedErrors(read.nodes), ...read.errors, ...broken, ...badNames(read.nodes), ...page.errors], console: [...page.console] };
}
