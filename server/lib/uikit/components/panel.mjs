/**
 * server/lib/uikit/components/panel.mjs
 * Panel: its own ScreenGui with a Screen frame and a centred window holding a
 * header (title and close button), the After Hours rule, and a body for the
 * content. The window is laid out on the reference screen, locked to that
 * shape (UIAspectRatioConstraint) and stops at the theme's windowGrow times that size
 * (UISizeConstraint). A body taller than the window allows scrolls; an
 * ItemGrid takes what the other content leaves and scrolls its own cards.
 * A full page with an ItemGrid or a scrolling body fills the screen less a
 * margin, while its content stops at GROW, as in a window, and the ItemGrid or
 * scrolling body is drawn as a well in the track colour (A2 §2).
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { REF } from "../scale.mjs";
import { addPiece, scaleOf, padding, list, r5 } from "./kit.mjs";
import { Text } from "./text.mjs";
import { Button } from "./button.mjs";
import { Bar } from "./bar.mjs";
import { Group } from "./group.mjs";
import { ItemGrid, ROW_GAP } from "./itemgrid.mjs";
import { ListRow, Rows, runsOfRows } from "./listrow.mjs";
import { Tabs } from "./tabs.mjs";

export const CONTENT = { Text, Button, Bar, Group, ItemGrid, ListRow, Rows, Tabs };
const WIDTH = { small: 0.5, medium: 0.7, large: 0.9 };
const MAX_H = 0.9; // of the screen height
const HEADER_H = 44; // the header's least height; a title taller than that with its insets makes it taller
const RULE_H = 2;
const BAR = 6; // scroll bar thickness, px
const WIDE = 100000; // a MaxSize side with no cap

/**
 * Cap a box at `grow` times its reference size; a UISizeConstraint it has gets the MaxSize. Below the cap the page
 * scales evenly, and both sides reach the cap together, so the box keeps its shape without an aspect constraint.
 */
function capBox(t, id, w, h, grow) {
  const sc = t.nodes.find((x) => x.parent === id && x.class === "UISizeConstraint");
  if (sc) sc.props.MaxSize = [r5(w * grow), r5(h * grow)];
  else t.mod(id, "UISizeConstraint", { MaxSize: [r5(w * grow), r5(h * grow)] });
}

/** The spec as the user gave it, without validate's bookkeeping. */
export function specJson(n) {
  return JSON.stringify(n, (k, v) => (k === "at" ? undefined : v));
}

/**
 * Keep the first primary Button of a screen; later ones become secondary. A premium Button
 * becomes secondary in a theme without premium colours.
 */
export function onePrimary(nodes, kit, where) {
  let seen = false;
  const walk = (list) => {
    for (const c of list) {
      const b = c.use === "Button" ? c : c.use === "ListRow" ? c.action : null;
      if (b?.style === "premium" && !kit.theme.premium) {
        b.style = "secondary";
        kit.fixed.push(`${where}: "${b.label}" is secondary (${kit.theme.title} has no premium colour)`);
      }
      if (b?.style === "primary") {
        if (seen) {
          b.style = "secondary";
          kit.fixed.push(`${where}: "${b.label}" is secondary (one primary button per screen)`);
        }
        seen = true;
      }
      if (c.content) walk(c.content);
    }
  };
  walk(nodes);
}

/** Lay out the body rows in a place `w` px wide, without keeping their errors. */
function trial(kit, f) {
  const n = kit.errors.length;
  const out = f();
  kit.errors.length = n;
  return out;
}

/**
 * @param {object} n    a validated Panel node
 * @param {object} kit  makeKit(theme); errors, leftOut and fixed collect on it
 * @returns {{root: string, nodes: object[]}}
 */
export function compilePanel(n, kit) {
  const { theme, skin, sp } = kit;
  const GROW = kit.grow;
  const spec = specJson(n);
  n = JSON.parse(JSON.stringify(n));
  onePrimary(n.content, kit, n.name);
  n.content = runsOfRows(n.content);

  // A full page is the reference screen less a margin all round. One that fills grows without the cap (A1 §2.5) while
  // its content stops at GROW; one with short content stops at GROW like a window (A2 §2).
  const full = n.size === "full";
  const margin = kit.gap("s");
  const W = full ? REF.w - 2 * margin : WIDTH[n.size] * REF.w;
  const maxH = full ? (REF.h - 2 * margin) / REF.h : MAX_H;
  const close = n.close ? { use: "Button", label: theme.button.close.label, style: theme.button.close.style, at: `${n.at}.close` } : null;
  const measureRows = (w) => n.content.map((c) => CONTENT[c.use].measure(c, kit, w));
  const probe = trial(kit, () => measureRows(W));
  const kRows = Math.max(0, ...probe.map((m) => m.k));
  const closeK = close ? skin.strokePx(close.style) : 0;
  const P = kit.pad("panelPad", Math.max(kRows, closeK));
  const innerW = W - 2 * P;
  const G = kit.gap("m", Math.max(kRows, closeK));
  const gB = kit.gap("l", kRows);
  const rule = theme.header.rule;
  const S = kit.size("display");
  // A quarter px over the least: Scale rounding in a page that fills must not take the close button under 44 px.
  const headerH = Math.max(HEADER_H, kit.line(S) + 2 * sp.inset(skin.textStrokePx("display"))) + 0.25;
  const headH = headerH + (rule ? G + RULE_H : 0);
  const bodyMax = maxH * REF.h - 2 * P - headH - G;

  // Body: natural height, a flexible ItemGrid, or a scrolling canvas.
  const natural = (ms) => ms.reduce((s, m) => s + m.h, 0) + gB * Math.max(0, ms.length - 1);
  let rows = trial(kit, () => measureRows(innerW));
  const gi = n.content.findIndex((c) => c.use === "ItemGrid");
  let scroll = false, bodyW = innerW, bodyH = natural(rows), canvasH = 0;
  if (gi < 0 && bodyH > bodyMax) {
    scroll = true;
    bodyW = innerW - 2 * (BAR + 2);
  }
  // A full page fills the screen only when it has something to fill it with: an ItemGrid, or rows that scroll.
  const fills = full && (gi >= 0 || scroll);
  rows = measureRows(bodyW);
  const heights = rows.map((m) => m.h);
  if (scroll) {
    canvasH = natural(rows);
    // End the window halfway down a row: the cut row shows there is more, and no empty gap sits at the bottom.
    let y = 0, cut = 0;
    for (const m of rows) {
      if (y + m.h / 2 > bodyMax) break;
      cut = y + m.h / 2;
      y += m.h + gB;
    }
    bodyH = fills ? bodyMax : cut || bodyMax;
  } else if (gi >= 0) {
    const others = natural(rows) - rows[gi].h;
    const room = bodyMax - others;
    if (room < rows[gi].minH) {
      // The fewest other items (tallest first) whose leaving gives the grid a row of cards.
      const order = rows.map((_, i) => i).filter((i) => i !== gi).sort((a, b) => rows[b].h - rows[a].h);
      const move = [];
      for (let left = room; left < rows[gi].minH && order.length; ) {
        const i = order.shift();
        move.push(`${n.content[i].at} (${n.content[i].use})`);
        left += rows[i].h + gB;
      }
      // A full page is taller by the difference in margins; say so when that is enough.
      const fullRoom = REF.h - 2 * margin - 2 * P - headH - G - others;
      const hint = !full && fullRoom >= rows[gi].minH ? 'use "size": "full", or ' : "";
      kit.error(`${n.at}.content`, `the other content leaves the ItemGrid ${Math.max(0, Math.floor(room))} px and a row of cards needs ${Math.ceil(rows[gi].minH)} px`, `${hint}move ${move.join(" and ")} to another Panel`);
    }
    heights[gi] = fills ? Math.max(room, rows[gi].minH) : Math.min(rows[gi].h, Math.max(room, rows[gi].minH));
    // A grid window that ends between two rows of cards leaves an empty strip; end it under the last whole row.
    const card = rows[gi].card;
    const into = card ? heights[gi] % (card.h + ROW_GAP) : 0;
    if (!fills && card && heights[gi] < rows[gi].h && into > card.h) heights[gi] -= into - card.h;
    bodyH = others + heights[gi];
  } else {
    bodyH = natural(rows);
  }
  const hasBody = n.content.length > 0;
  const innerH = headH + (hasBody ? G + bodyH : 0);
  const H = innerH + 2 * P;

  const t = new Tree("ScreenGui", n.name, "Panel", { ResetOnSpawn: false, ZIndexBehavior: "Sibling", ScreenInsets: "CoreUISafeInsets", DisplayOrder: 10, Enabled: true });
  Object.assign(t.get(n.name).attrs, { GaxiaKit_Spec: spec, GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name });
  const screen = t.add(n.name, "Frame", "Screen", { Size: [1, 0, 1, 0], BackgroundTransparency: 1, BorderSizePixel: 0 }, "Panel/Screen");
  if (n.backdrop === "dim") {
    addPiece(t, screen, "Frame", "Backdrop", "Panel/Backdrop", { Size: [1, 0, 1, 0] },
      { props: { BackgroundColor3: theme.color.backdrop ?? theme.color.surface, BackgroundTransparency: 0.45, BorderSizePixel: 0 }, mods: [] });
  }
  const panel = addPiece(t, screen, "Frame", "Panel", "Panel/Panel", { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [r5(W / REF.w), 0, r5(maxH), 0] }, skin.fill("panel"));
  t.mod(panel, "UIAspectRatioConstraint", { AspectRatio: r5(W / H) });
  if (!fills) t.mod(panel, "UISizeConstraint", { MaxSize: [r5(W * GROW), r5(H * GROW)] });
  padding(t, panel, { l: P, r: P, t: P, b: P }, W, H);
  list(t, panel, { vertical: true, gap: G, along: innerH, h: "Center", v: "Top" });

  // Header: the title on the left and the close button on the right (the title centred when there is none).
  const header = addPiece(t, panel, "Frame", "Header", "Panel/Header", { Size: scaleOf(innerW, headerH, innerW, innerH), LayoutOrder: 1 }, skin.clear());
  if (fills) t.mod(header, "UISizeConstraint", { MaxSize: [WIDE, r5(headerH * GROW)] });
  const closeM = close ? Button.measure(close, kit, innerW) : null;
  const titleRoom = close ? innerW - closeM.w - G : innerW;
  if (theme.header.fill) {
    const padX = Math.max(sp.inset(skin.textStrokePx("display")), 0.6 * S);
    const w = close ? Math.min(kit.width("display", n.title, S) + 2 * padX, titleRoom) : innerW;
    if (!kit.fits("display", n.title, w - 2 * padX, S)) kit.error(`${n.at}.title`, `"${n.title}" is too wide for the title bar`, `shorten it to at most ${kit.maxChars("display", n.title, w - 2 * padX)} characters`);
    const title = addPiece(t, header, "TextLabel", "Title", "Panel/Title", { Size: scaleOf(w, headerH, innerW, headerH), Position: [0, 0, 0.5, 0], AnchorPoint: [0, 0.5] },
      skin.text("display", "text", n.title), skin.fill("header"));
    if (fills) t.mod(title, "UIAspectRatioConstraint", { AspectRatio: r5(w / headerH) });
    kit.from(title, `${n.at}.title`);
    const v = (headerH - kit.line(S)) / 2;
    padding(t, title, { l: padX, r: padX, t: v, b: v }, w, headerH);
  } else {
    if (!kit.fits("display", n.title, titleRoom, S)) kit.error(`${n.at}.title`, `"${n.title}" is too wide for the title bar`, `shorten it to at most ${kit.maxChars("display", n.title, titleRoom)} characters`);
    kit.from(addPiece(t, header, "TextLabel", "Title", "Panel/Title", { Size: scaleOf(titleRoom, kit.line(S), innerW, headerH), Position: [0, 0, 0.5, 0], AnchorPoint: [0, 0.5] },
      skin.text("display", "text", n.title, { align: close ? "Left" : "Center" })), `${n.at}.title`);
  }
  if (close) {
    const id = Button.build(t, header, close, kit, { w: closeM.w, h: headerH, pw: innerW, ph: headerH, m: closeM, name: "Close", tag: "Panel/Close", place: { Position: [1, 0, 0, 0], AnchorPoint: [1, 0] } });
    if (fills) t.mod(id, "UIAspectRatioConstraint", { AspectRatio: r5(closeM.w / headerH) });
  }
  if (rule) {
    const id = addPiece(t, panel, "Frame", "Rule", "Panel/Rule", { Size: scaleOf(innerW, RULE_H, innerW, innerH), LayoutOrder: 2 }, skin.fill("rule"));
    if (fills) t.mod(id, "UISizeConstraint", { MaxSize: [WIDE, r5(RULE_H * GROW)] });
  }
  if (!hasBody) return { root: n.name, nodes: t.nodes };

  // Body.
  const along = scroll ? canvasH : bodyH;
  let body;
  if (scroll) {
    body = addPiece(t, panel, "ScrollingFrame", "Body", "Panel/Body", {
      Size: scaleOf(innerW, bodyH, innerW, innerH), LayoutOrder: 3, BackgroundTransparency: 1, BorderSizePixel: 0,
      CanvasSize: [0, 0, r5(canvasH / innerH), 0], AutomaticCanvasSize: "None", ScrollBarThickness: BAR, VerticalScrollBarInset: "None",
      ScrollingDirection: "Y", ScrollBarImageColor3: theme.color.textDim,
    }, ...(fills ? [skin.fill("track")] : [])); // in a page that fills, the scrolling body is a well (A2 §2)
    padding(t, body, { l: BAR + 2, r: BAR + 2 }, innerW, canvasH);
  } else {
    body = addPiece(t, panel, "Frame", "Body", "Panel/Body", { Size: scaleOf(innerW, bodyH, innerW, innerH), LayoutOrder: 3 }, skin.clear());
  }
  // The body takes the height the capped header leaves.
  if (fills) t.mod(body, "UIFlexItem", { FlexMode: "Fill" });
  list(t, body, { vertical: true, gap: gB, along, h: "Center", v: "Top" });
  n.content.forEach((c, i) => {
    const id = CONTENT[c.use].build(t, body, c, kit, { w: rows[i].w, h: heights[i], pw: bodyW, ph: along, order: i + 1, m: rows[i], page: fills });
    // In a page that fills, every component but the ItemGrid stops at GROW, centred by the body's list.
    if (fills && id && c.use !== "ItemGrid") capBox(t, id, rows[i].w, heights[i], GROW);
  });
  return { root: n.name, nodes: t.nodes };
}
