/**
 * server/lib/uikit/components/panel.mjs
 * Panel: its own ScreenGui with a Screen frame and a window holding a header
 * (title and close button), an optional subtitle line, the After Hours rule,
 * and a body for the content. The theme's layout places the window (centred,
 * or anchored left) and may put the close and the Buttons that end the
 * content in a footer of tapes at the bottom right (After Hours; a close alone
 * there sits at the header's right when the footer would hide rows). In the
 * other themes the Buttons that end a body that scrolls leave it for a bar
 * under it, so they never scroll out of view; a Button left under the body's
 * window is an error. The window
 * is laid out on the reference screen (two Panels of one build in the slots
 * compile.mjs gives them, side by side), locked to that shape
 * (UIAspectRatioConstraint) and stops at the theme's windowGrow times that
 * size (UISizeConstraint), or more on a big screen when that shows more of
 * its ItemGrid's cards (itemgrid.mjs cardCap). A body taller than the window allows scrolls; an
 * ItemGrid takes what the other content leaves and scrolls its own cards.
 * A full page whose ItemGrid or body scrolls fills the screen less a margin,
 * while its content stops at GROW, as in a window, and the ItemGrid or
 * scrolling body is drawn as a well in the track colour (A2 §2); one whose
 * items all show is the largest window, sized to its rows.
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { REF } from "../scale.mjs";
import { addPiece, scaleOf, padding, list, r5 } from "./kit.mjs";
import { Text } from "./text.mjs";
import { Button } from "./button.mjs";
import { Bar } from "./bar.mjs";
import { Group } from "./group.mjs";
import { ItemGrid } from "./itemgrid.mjs";
import { ListRow, Rows, runsOfRows } from "./listrow.mjs";
import { Ledger, LedgerRows } from "./ledger.mjs";
import { Tabs } from "./tabs.mjs";
import { Shop } from "./shop.mjs";

export const CONTENT = { Text, Button, Bar, Group, ItemGrid, ListRow, Rows, Tabs };
/** The content table of a theme: After Hours draws its shop and its lists as a hairline ledger; Candy Night its shop as cards beside a detail pane. */
const contentOf = (L) => ({ ...CONTENT, ...(L.shop === "ledger" ? { ItemGrid: Ledger } : L.shop === "detail" ? { ItemGrid: Shop } : {}), ...(L.list === "hairline" ? { Rows: LedgerRows } : {}) });
const WIDTH = { small: 0.5, medium: 0.7, large: 0.9 };
const MAX_H = 0.9; // of the screen height
const HEADER_H = 44; // the header's least height; a title taller than that with its insets makes it taller
const RULE_H = 2; // px on every screen (Offset): the After Hours tube
const FOOTER_MAX = 6; // tapes a footer holds (After Hours DESIGN.md: at most 6, two to a row)
const PAIR_CHARS = 21; // two tapes share a footer row when their labels total this many characters or fewer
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
 * becomes secondary in a theme without premium colours. With `taken`, the screen's primary is
 * already drawn (a shop's detail pane Buy), so every primary here turns secondary.
 */
export function onePrimary(nodes, kit, where, taken = false) {
  let seen = taken;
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

/**
 * Inside a panel a theme may draw some button styles plain (Candy Night: secondary and danger are grape, keeping
 * red for the close button and gold for prices); say so once per screen.
 */
function plainInPanel(nodes, kit, where) {
  const map = kit.theme.layout.buttons?.inPanel ?? {};
  const turned = [];
  const walk = (list) => {
    for (const c of list) {
      const b = c.use === "Button" ? c : c.use === "ListRow" ? c.action : null;
      if (b && map[b.style] && !kit.theme.layout.buttons?.colors?.[b.color]) {
        b.style = map[b.style];
        turned.push(`"${b.label}"`);
      }
      if (c.content) walk(c.content);
    }
  };
  walk(nodes);
  if (!turned.length) return;
  const names = turned.length > 1 ? `${turned.slice(0, -1).join(", ")} and ${turned.at(-1)} are` : `${turned[0]} is`;
  kit.fixed.push(`${where}: ${names} plain (in a panel ${kit.theme.title} draws ${Object.keys(map).join(" and ")} buttons plain)`);
}

/** A Panel's width on the reference screen when it is laid out alone (compile.mjs fits two of them side by side). */
export function panelWidth(n, kit) {
  const L = kit.theme.layout, LP = L.panel ?? {};
  const grid = n.content.some((c) => c.use === "ItemGrid");
  if (n.size === "full") return REF.w - 2 * kit.gap("s");
  return ((grid && LP.shop) || LP.width?.[n.size] || WIDTH[n.size]) * REF.w;
}

/** The outer stroke a Panel's window draws past its box, in px. */
export const windowStrokePx = (kit) => (kit.theme.frame ? kit.theme.frame[0] + kit.theme.frame[1] : kit.skin.strokePx("panel"));

/** The Buttons that end the content: a run of Buttons, or a last Group (row or column) whose content is all Buttons. */
function trailingOf(content) {
  let k = content.length;
  while (k > 0 && content[k - 1].use === "Button") k--;
  if (k < content.length) return { rest: content.slice(0, k), buttons: content.slice(k), group: null };
  const last = content.at(-1);
  if (last?.use === "Group" && last.content.every((c) => c.use === "Button")) return { rest: content.slice(0, -1), buttons: last.content, group: last };
  return { rest: content, buttons: [], group: null };
}

/** Is a content entry Buttons only (a Button, or a Group of them)? */
const buttonsOnly = (c) => c.use === "Button" || (c.use === "Group" && c.content.every((x) => x.use === "Button"));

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
 * @param {{x: number, w: number, other: string}} [slot]  a side panel: its left edge and width on the reference screen, and
 *   the spec path of the Panel beside it
 * @returns {{root: string, nodes: object[]}}
 */
export function compilePanel(n, kit, slot = null) {
  const { theme, skin, sp } = kit;
  const GROW = kit.grow;
  const spec = specJson(n);
  n = JSON.parse(JSON.stringify(n));
  const L = theme.layout;
  // A theme whose shop has a detail pane draws a Panel holding an ItemGrid as its shop modal (at "size": "full" the full
  // page's size, still a window: the Shop has no page path), and the pane's Buy is the screen's one primary.
  const modal = L.shop === "detail" && n.content.some((c) => c.use === "ItemGrid");
  // An inventory (ItemGrid each) has no pane, so no Buy takes the screen's primary.
  onePrimary(n.content, kit, n.name, modal && !n.content.some((c) => c.use === "ItemGrid" && c.each));
  plainInPanel(n.content, kit, n.name);
  n.content = runsOfRows(n.content);
  const C = contentOf(L);
  // In a hairline list a lone row is a run of one: it needs its rule.
  if (L.list === "hairline") n.content = n.content.map((c) => (c.use === "ListRow" ? { use: "Rows", at: c.at, rows: [c] } : c));

  // A full page is the reference screen less a margin all round. One that fills grows without the cap (A1 §2.5) while
  // its content stops at GROW; one with short content stops at GROW like a window (A2 §2). A shop modal never fills.
  const full = n.size === "full" && !slot;
  const margin = kit.gap("s");
  const LP = L.panel ?? {};
  const shopW = n.content.some((c) => c.use === "ItemGrid") && LP.shop;
  const W = slot ? slot.w : full ? REF.w - 2 * margin : (shopW || LP.width?.[n.size] || WIDTH[n.size]) * REF.w;
  const left = !full && !slot && LP.anchor === "left";
  // A shop window may be taller than other windows (LP.shopHeight: Candy Night's modal, an After Hours ledger).
  const maxH = full ? (REF.h - 2 * margin) / REF.h : shopW || modal ? LP.shopHeight ?? MAX_H : MAX_H;
  const close = n.close ? { use: "Button", label: theme.button.close.label, style: theme.button.close.style, at: `${n.at}.close` } : null;
  // A footer (After Hours): the close and the Buttons that end the content (a run of Buttons, or a last Group of
  // Buttons, row or column) become tapes at the bottom right, the primary last. More than FOOTER_MAX stay in the body.
  let tapes = [];
  if (L.footer) {
    const { rest, buttons: trailing } = trailingOf(n.content);
    const all = [...(close ? [close] : []), ...trailing];
    if (all.length <= FOOTER_MAX) n.content = rest;
    const moved = all.length <= FOOTER_MAX ? all : close ? [close] : [];
    tapes = [...moved.filter((b) => b.style !== "primary"), ...moved.filter((b) => b.style === "primary")];
  }
  let headClose = L.footer ? null : close; // the close button in the header
  // A theme that fills its columns gives a Button in the body the body's width, as in a column Group.
  const fillButtons = L.buttons?.column === "fill";
  const measureRows = (w) => n.content.map((c) => {
    const m = C[c.use].measure(c, kit, w);
    return fillButtons && c.use === "Button" ? { ...m, w } : m;
  });
  const probe = trial(kit, () => measureRows(W));
  const kRows = Math.max(0, ...probe.map((m) => m.k));
  const closeK = Math.max(0, ...[headClose, ...tapes].filter(Boolean).map((b) => skin.strokePx(b.style)));
  const P = kit.pad("panelPad", Math.max(kRows, closeK));
  const innerW = W - 2 * P;
  const G = kit.gap("m", Math.max(kRows, closeK));
  const gB = kit.gap("l", kRows);
  const rule = theme.header.rule;
  const S = kit.size("display");
  const unit = L.header?.subtitle === "unit"; // After Hours: the subtitle is the unit id line, mono and in capitals
  const subS = kit.size("caption");
  const subText = n.subtitle === undefined ? null : unit ? String(n.subtitle).toUpperCase() : n.subtitle;
  const subH = subText === null ? 0 : kit.line(subS);
  const gT = kit.gap("m", closeK);
  const chars = (b) => Array.from(b.label).length;
  /** The header and footer for a close in the header (hc) and footer tapes (tp), and the body room they leave. */
  const frame = (hc, tp) => {
    // A header that holds a button or a title band is at least 44 px, plus a quarter px so Scale rounding in a page that
    // fills can't take the close button under 44 px; a bare title (After Hours, its close in the footer) is its line.
    const headerH = hc || theme.header.fill ? Math.max(HEADER_H, kit.line(S) + 2 * sp.inset(skin.textStrokePx("display"))) + 0.25 : kit.line(S);
    const headH = headerH + (subH ? G + subH : 0) + (rule ? G + RULE_H : 0);
    // Footer rows from the end, so the last row is the fullest and ends with the primary.
    const tm = tp.map((b) => Button.measure(b, kit, innerW));
    const footRows = [];
    for (let i = tp.length - 1; i >= 0; ) {
      const pair = i > 0 && chars(tp[i - 1]) + chars(tp[i]) <= PAIR_CHARS && tm[i - 1].w + gT + tm[i].w <= innerW;
      footRows.unshift(pair ? [i - 1, i] : [i]);
      i -= pair ? 2 : 1;
    }
    const tapeH = Math.max(0, ...tm.map((m) => m.h)) + (tp.length ? 0.25 : 0); // the header's quarter px, for the same reason
    const footAdd = footRows.length ? G + footRows.length * tapeH + (footRows.length - 1) * G : 0;
    return { headerH, headH, tm, footRows, tapeH, footAdd, bodyMax: maxH * REF.h - 2 * P - headH - G - footAdd };
  };
  const natural = (ms) => ms.reduce((s, m) => s + m.h, 0) + gB * Math.max(0, ms.length - 1);
  /** How many items (an ItemGrid's) or content rows show whole at scroll 0 in a body `room` px tall (0: it scrolls). */
  const shownIn = (room) => {
    const ms = trial(kit, () => measureRows(innerW));
    const g = ms.find((m, i) => n.content[i].use === "ItemGrid");
    if (!g) return natural(ms) <= room ? ms.length : 0;
    const left = room - (natural(ms) - g.h);
    return g.fit && left >= g.minH ? g.fit(left).shown ?? 0 : 0;
  };
  let fr = frame(headClose, tapes);
  // [ BACK ] alone in a footer costs the body a tape row: when that hides items, it sits at the header's right (a theme
  // deviation from After Hours' footer rule).
  if (close && tapes.length === 1 && tapes[0] === close) {
    const folded = frame(close, []);
    const [was, now] = [shownIn(fr.bodyMax), shownIn(folded.bodyMax)];
    if (now > was) {
      [fr, headClose, tapes] = [folded, close, []];
      const what = shopW ? `${now} items show without scrolling (${was} with it in a footer)` : "the body shows without scrolling";
      kit.fixed.push(`${n.name}: [ ${close.label} ] in the header, so ${what}`);
    }
  }
  const { headerH, headH, tm, footRows, tapeH, footAdd } = fr;
  let { bodyMax } = fr;

  // Body: natural height, a flexible ItemGrid, or a scrolling canvas.
  let rows = trial(kit, () => measureRows(innerW));
  const gi = n.content.findIndex((c) => c.use === "ItemGrid");
  // Without a footer, the Buttons that end a body that scrolls sit in a bar under it (a row, centred, or the Group as
  // the spec gave it), so they never scroll out of view; they stay when the bar would leave the body less than a touch
  // target's height (a row, or the first entry when it is shorter).
  let bar = null, barAdd = 0;
  if (!L.footer && gi < 0 && natural(rows) > bodyMax) {
    const tr = trailingOf(n.content);
    const asBar = (direction) => {
      const node = tr.group ? { ...tr.group, name: "Footer" } : { use: "Group", direction, gap: "m", align: "center", content: tr.buttons, at: tr.buttons[0].at, name: "Footer" };
      const was = kit.errors.length;
      const m = Group.measure(node, kit, innerW);
      const ok = kit.errors.length === was;
      kit.errors.length = was;
      return ok ? { node, m } : null;
    };
    const b = tr.buttons.length && tr.rest.length ? (tr.group ? asBar() : asBar("row") ?? asBar("column")) : null;
    if (b && Math.min(rows[0].h, kit.sp.target) <= bodyMax - G - b.m.h) {
      [bar, barAdd] = [b, G + b.m.h];
      n.content = tr.rest;
      bodyMax -= barAdd;
      rows = trial(kit, () => measureRows(innerW));
    }
  }
  let scroll = false, bodyW = innerW, bodyH = natural(rows), canvasH = 0;
  if (gi < 0 && bodyH > bodyMax) {
    scroll = true;
    bodyW = innerW - 2 * (BAR + 2);
  }
  // A full page fills the screen only when it has something to fill it with: rows that scroll, or an ItemGrid with more
  // whole rows than the largest window shows. A handful of items is the largest window, sized to its rows.
  const overflows = () => {
    const g = rows[gi];
    return Boolean(g.fit?.(Math.max(bodyMax - (natural(rows) - g.h), g.minH)).scroll);
  };
  const fills = full && !modal && (scroll || (gi >= 0 && overflows()));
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
    // A Button left in a body that scrolls must show at scroll 0 (a body of Buttons only is a menu that scrolls).
    if (!n.content.every(buttonsOnly)) {
      let y = 0;
      rows.forEach((m, i) => {
        const c = n.content[i];
        const tops = c.use === "Button" ? [[c, y]] : c.use === "Group" && c.direction === "column"
          ? c.content.map((x, j) => [x, y + m.ms.slice(0, j).reduce((s, q) => s + q.h + m.g, 0)])
          : c.use === "Group" ? c.content.map((x) => [x, y]) : [];
        for (const [b, top] of tops) {
          if (b.use === "Button" && top >= bodyH - 0.01) kit.error(b.at, `"${b.label}" is under the scrolling body's window (${Math.floor(bodyH)} px tall), so it doesn't show until the player scrolls`, "move it to the end of the content");
        }
        y += m.h + gB;
      });
    }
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
      const fullRoom = REF.h - 2 * margin - 2 * P - headH - G - footAdd - others;
      const hint = !full && fullRoom >= rows[gi].minH ? 'use "size": "full", or ' : "";
      // With nothing else in the body, the header takes the room: a full page, or no subtitle.
      // A Panel alone gets a second Panel beside it; a side panel already has its neighbour.
      const where = slot ? `to ${slot.other} (the Panel beside this one)` : "to a second Panel; the kit puts it beside this one";
      const fix = move.length ? `${hint}move ${move.join(" and ")} ${where}` : hint || n.subtitle === undefined ? 'use "size": "full"' : "remove the subtitle";
      kit.error(`${n.at}.content`, `the other content leaves the ItemGrid ${Math.max(0, Math.floor(room))} px and ${rows[gi].card ? "a row of cards" : "a row"} needs ${Math.ceil(rows[gi].minH)} px`, fix);
    }
    // The grid (or ledger) picks its columns for the room and ends its window under a whole row; in a page that fills
    // it takes the rest.
    if (rows[gi].fit) {
      rows[gi] = rows[gi].fit(Math.max(room, rows[gi].minH), fills);
      heights[gi] = fills ? Math.max(room, rows[gi].minH) : rows[gi].h;
    }
    bodyH = others + heights[gi];
  } else {
    bodyH = natural(rows);
  }
  const hasBody = n.content.length > 0;
  const innerH = headH + (hasBody ? G + bodyH : 0) + barAdd + footAdd;
  const H = innerH + 2 * P;

  const t = new Tree("ScreenGui", n.name, "Panel", { ResetOnSpawn: false, ZIndexBehavior: "Sibling", ScreenInsets: "CoreUISafeInsets", DisplayOrder: 10, Enabled: true });
  Object.assign(t.get(n.name).attrs, { GaxiaKit_Spec: spec, GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name });
  const screen = t.add(n.name, "Frame", "Screen", { Size: [1, 0, 1, 0], BackgroundTransparency: 1, BorderSizePixel: 0 }, "Panel/Screen");
  if (n.backdrop === "dim") {
    addPiece(t, screen, "Frame", "Backdrop", "Panel/Backdrop", { Size: [1, 0, 1, 0] },
      { props: { BackgroundColor3: theme.color.backdrop ?? theme.color.surface, BackgroundTransparency: 0.45, BorderSizePixel: 0 }, mods: [] });
  }
  // A side panel sits at its slot's left edge; its aspect lock and cap shrink it toward that edge, so two never meet.
  const place = slot ? { AnchorPoint: [0, 0.5], Position: [r5(slot.x / REF.w), 0, 0.5, 0] }
    : left ? { AnchorPoint: [0, 0.5], Position: [LP.x, 0, 0.5, 0] } : { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0] };
  const panel = addPiece(t, screen, "Frame", "Panel", "Panel/Panel", { ...place, Size: [r5(W / REF.w), 0, r5(maxH), 0] }, skin.fill("panel"));
  t.mod(panel, "UIAspectRatioConstraint", { AspectRatio: r5(W / H) });
  if (!fills) t.mod(panel, "UISizeConstraint", { MaxSize: [r5(W * GROW), r5(H * GROW)] });
  padding(t, panel, { l: P, r: P, t: P, b: P }, W, H);
  list(t, panel, { vertical: true, gap: G, along: innerH, h: "Center", v: "Top" });

  // Header: the title on the left and the close button on the right (the title centred when there is none, unless the
  // theme puts it on the left).
  const header = addPiece(t, panel, "Frame", "Header", "Panel/Header", { Size: scaleOf(innerW, headerH, innerW, innerH), LayoutOrder: 1 }, skin.clear());
  if (fills) t.mod(header, "UISizeConstraint", { MaxSize: [WIDE, r5(headerH * GROW)] });
  const closeM = headClose ? Button.measure(headClose, kit, innerW) : null;
  const titleRoom = headClose ? innerW - closeM.w - G : innerW;
  if (theme.header.fill) {
    const padX = Math.max(sp.inset(skin.textStrokePx("display")), 0.6 * S);
    // The band takes the title room, the title centred on it. It sits in a clear bar as wide as that room, so the band
    // spans its container (a title bar: lint allows a narrow centred title there).
    const w = titleRoom;
    if (!kit.fits("display", n.title, w - 2 * padX, S)) kit.error(`${n.at}.title`, `"${n.title}" is too wide for the title bar`, `shorten it to at most ${kit.maxChars("display", n.title, w - 2 * padX)} characters`);
    const bar = addPiece(t, header, "Frame", "TitleBar", "Panel/TitleBar", { Size: scaleOf(w, headerH, innerW, headerH), Position: [0, 0, 0.5, 0], AnchorPoint: [0, 0.5] }, skin.clear());
    if (fills) t.mod(bar, "UIAspectRatioConstraint", { AspectRatio: r5(w / headerH) });
    const title = addPiece(t, bar, "TextLabel", "Title", "Panel/Title", { Size: [1, 0, 1, 0] }, skin.text("display", "text", n.title), skin.fill("header"));
    kit.from(title, `${n.at}.title`);
    const v = (headerH - kit.line(S)) / 2;
    padding(t, title, { l: padX, r: padX, t: v, b: v }, w, headerH);
  } else {
    if (!kit.fits("display", n.title, titleRoom, S)) kit.error(`${n.at}.title`, `"${n.title}" is too wide for the title bar`, `shorten it to at most ${kit.maxChars("display", n.title, titleRoom)} characters`);
    kit.from(addPiece(t, header, "TextLabel", "Title", "Panel/Title", { Size: scaleOf(titleRoom, kit.line(S), innerW, headerH), Position: [0, 0, 0.5, 0], AnchorPoint: [0, 0.5] },
      skin.text("display", "text", n.title, { align: headClose || L.header?.align === "left" ? "Left" : "Center" })), `${n.at}.title`);
  }
  if (headClose) {
    const id = Button.build(t, header, headClose, kit, { w: closeM.w, h: headerH, pw: innerW, ph: headerH, m: closeM, name: "Close", tag: "Panel/Close", place: { Position: [1, 0, 0, 0], AnchorPoint: [1, 0] } });
    if (fills) t.mod(id, "UIAspectRatioConstraint", { AspectRatio: r5(closeM.w / headerH) });
  }
  if (subText !== null) {
    const role = unit ? "number" : "caption"; // the font it is drawn in (a unit id fits at the number role's smallest size)
    if (!kit.fits(role, subText, innerW, subS)) kit.error(`${n.at}.subtitle`, `"${n.subtitle}" is too wide for the panel`, `shorten it to at most ${kit.maxChars(role, subText, innerW)} characters`);
    const id = addPiece(t, panel, "TextLabel", "Subtitle", "Panel/Subtitle", { Size: scaleOf(innerW, subH, innerW, innerH), LayoutOrder: 2 },
      skin.text("caption", "textDim", subText, { align: unit ? "Left" : "Center" }), ...(unit ? [{ props: { Font: theme.font.number }, mods: [] }] : []));
    if (fills) t.mod(id, "UISizeConstraint", { MaxSize: [WIDE, r5(subH * GROW)] });
    kit.from(id, `${n.at}.subtitle`, n.subtitle);
  }
  if (rule) addPiece(t, panel, "Frame", "Rule", "Panel/Rule", { Size: [1, 0, 0, RULE_H], LayoutOrder: 3 }, skin.fill("rule"));
  // Body.
  if (hasBody) {
    const along = scroll ? canvasH : bodyH;
    let body;
    if (scroll) {
      body = addPiece(t, panel, "ScrollingFrame", "Body", "Panel/Body", {
        Size: scaleOf(innerW, bodyH, innerW, innerH), LayoutOrder: 4, BackgroundTransparency: 1, BorderSizePixel: 0,
        CanvasSize: [0, 0, r5(canvasH / innerH), 0], AutomaticCanvasSize: "None", ScrollBarThickness: BAR, VerticalScrollBarInset: "None",
        ScrollingDirection: "Y", ScrollBarImageColor3: theme.color.textDim,
      }, ...(fills ? [skin.fill("well")] : [])); // in a page that fills, the scrolling body is a well (A2 §2)
      padding(t, body, { l: BAR + 2, r: BAR + 2 }, innerW, canvasH);
    } else {
      body = addPiece(t, panel, "Frame", "Body", "Panel/Body", { Size: scaleOf(innerW, bodyH, innerW, innerH), LayoutOrder: 4 }, skin.clear());
    }
    // The body takes the height the capped header leaves.
    if (fills) t.mod(body, "UIFlexItem", { FlexMode: "Fill" });
    list(t, body, { vertical: true, gap: gB, along, h: "Center", v: "Top" });
    n.content.forEach((c, i) => {
      // win: the window on the reference screen, for an ItemGrid whose cards stop growing before it does; widen lets
      // the window grow past windowGrow on big screens so they show more cards (12c).
      const widen = (F) => capBox(t, panel, W, H, F);
      const id = C[c.use].build(t, body, c, kit, { w: rows[i].w, h: heights[i], pw: bodyW, ph: along, order: i + 1, m: rows[i], page: fills, win: fills ? null : { W, H, maxH, widen } });
      // In a page that fills, every component but the ItemGrid stops at GROW, centred by the body's list.
      if (fills && id && c.use !== "ItemGrid") capBox(t, id, rows[i].w, heights[i], GROW);
    });
  }
  // The bar of Buttons under a body that scrolls (themes without a footer).
  if (bar) {
    const id = Group.build(t, panel, bar.node, kit, { w: innerW, h: bar.m.h, pw: innerW, ph: innerH, order: 5, m: bar.m });
    if (fills) capBox(t, id, innerW, bar.m.h, GROW);
  }
  // Footer rows: tapes right-aligned, the primary last.
  footRows.forEach((row, r) => {
    const id = addPiece(t, panel, "Frame", r === 0 ? "Footer" : `Footer${r + 1}`, "Panel/Footer", { Size: scaleOf(innerW, tapeH, innerW, innerH), LayoutOrder: 5 + r }, skin.clear());
    if (fills) t.mod(id, "UISizeConstraint", { MaxSize: [WIDE, r5(tapeH * GROW)] });
    list(t, id, { vertical: false, gap: gT, along: innerW, h: "Right", v: "Center" });
    row.forEach((i, j) => {
      const b = tapes[i];
      const named = b === close ? { name: "Close", tag: "Panel/Close" } : {};
      const tape = Button.build(t, id, b, kit, { w: tm[i].w, h: tapeH, pw: innerW, ph: tapeH, order: j + 1, m: tm[i], ...named });
      if (fills) t.mod(tape, "UIAspectRatioConstraint", { AspectRatio: r5(tm[i].w / tapeH) });
    });
  });
  return { root: n.name, nodes: t.nodes };
}
