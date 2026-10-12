/**
 * server/lib/uikit/layout.mjs
 * Predict where Roblox lays out a kit tree on a screen, for the subset of
 * layout the kit emits: Scale/Offset sizes and positions, AnchorPoint,
 * UIPadding, UIListLayout, UIGridLayout (with constraints under it),
 * UIAspectRatioConstraint (FitWithinMaxSize), UISizeConstraint,
 * ScrollingFrame canvases and TextScaled text. Each rule is pinned by a case
 * measured in Studio (docs/notes/2026-10-04-studio-layout-probes.md).
 *
 * A ScrollingFrame lays its children out on its canvas, scrolled to the top:
 * as wide as the window (less the bar and the 1 px default border when the
 * bar is inset), and as tall as CanvasSize (whose Scale counts against the
 * parent's content box, like Size) or, with AutomaticCanvasSize Y, the window.
 *
 * Nodes are {id, parent, class, name, props}; modifiers (UIPadding, ...) are
 * nodes too, children of the GuiObject they modify. UDim2 = [xs, xo, ys, yo],
 * UDim = [s, o], Vector2 = [x, y].
 */
import { rect, grow } from "./geometry.mjs";
import { textWidth, largestOneLine, largestWrapped, MARGIN, FONTS } from "./metrics.mjs";

const MODIFIERS = new Set(["UIPadding", "UIListLayout", "UIGridLayout", "UIAspectRatioConstraint", "UISizeConstraint", "UITextSizeConstraint", "UICorner", "UIStroke", "UIGradient", "UIShadow", "UIFlexItem"]);
const TEXT_CLASSES = new Set(["TextLabel", "TextButton", "TextBox"]);
const ROOTS = new Set(["ScreenGui", "BillboardGui", "SurfaceGui"]);
const DEFAULT_TEXT_MAX = 100; // TextScaled tops out at 100 px without a UITextSizeConstraint

export const isGuiObject = (n) => !MODIFIERS.has(n.class) && !ROOTS.has(n.class);
export const isText = (n) => TEXT_CLASSES.has(n.class) && typeof n.props.Text === "string" && n.props.Text !== "";

function constrain(w, h, sizeC, aspectC) {
  if (sizeC) {
    const [minW, minH] = sizeC.props.MinSize ?? [0, 0];
    const [maxW, maxH] = sizeC.props.MaxSize ?? [Infinity, Infinity];
    w = Math.min(Math.max(w, minW), maxW);
    h = Math.min(Math.max(h, minH), maxH);
  }
  if (aspectC) {
    const r = aspectC.props.AspectRatio ?? 1;
    if (w / h > r) w = h * r;
    else h = w / r;
  }
  return [w, h];
}

/**
 * @param {object[]} nodes  one root's nodes (the root is the node with parent null)
 * @param {{w:number,h:number}|null} screen  a ScreenGui's screen, or a SurfaceGui's canvas; ignored for a BillboardGui
 * @returns {{rects: Map, drawn: Map, text: Map, canvas: Map}}  rects by id ({l,t,r,b}), drawn rects (box + outer stroke, or null),
 *   text predictions ({size|null, font, text, ink: the line box placed by alignment, stroke: px around the glyphs}),
 *   and ScrollingFrame canvas heights (explicit, or what the children fill)
 */
export function layout(nodes, screen) {
  const kids = new Map();
  for (const n of nodes) {
    if (!n.parent) continue;
    if (!kids.has(n.parent)) kids.set(n.parent, []);
    kids.get(n.parent).push(n);
  }
  const childrenOf = (id) => kids.get(id) ?? [];
  const mod = (id, cls) => childrenOf(id).find((c) => c.class === cls);
  const rects = new Map(), drawn = new Map(), text = new Map(), canvas = new Map();

  const root = nodes.find((n) => !n.parent);
  // A pixel billboard is its own Size; one in studs (or a SurfaceGui) is laid out on the canvas it is given.
  const rootRect = root.class === "BillboardGui" && !screen ? rect(0, 0, root.props.Size[1], root.props.Size[3]) : rect(0, 0, screen.w, screen.h);
  rects.set(root.id, rootRect);
  drawn.set(root.id, null);
  placeChildren(root, rootRect, null);
  return { rects, drawn, text, canvas };

  function contentOf(n, r) {
    const p = mod(n.id, "UIPadding")?.props ?? {};
    const u = (v, size) => (v ? v[0] * size + v[1] : 0);
    const w = r.r - r.l, h = r.b - r.t;
    return { l: r.l + u(p.PaddingLeft, w), r: r.r - u(p.PaddingRight, w), t: r.t + u(p.PaddingTop, h), b: r.b - u(p.PaddingBottom, h) };
  }

  function sizeIn(n, cw, ch) {
    const s = n.props.Size ?? [0, 0, 0, 0];
    return constrain(s[0] * cw + s[1], s[2] * ch + s[3], mod(n.id, "UISizeConstraint"), mod(n.id, "UIAspectRatioConstraint"));
  }

  // Every UIStroke counts: a button may outline its box and its text at once, and a frame may stack strokes.
  function strokeOf(n) {
    const out = { outer: 0, glyph: 0 };
    for (const s of childrenOf(n.id)) {
      if (s.class !== "UIStroke" || s.props.Enabled === false || (s.props.Transparency ?? 0) >= 1) continue;
      const th = s.props.Thickness ?? 1;
      const mode = s.props.ApplyStrokeMode ?? "Contextual";
      const where = s.props.BorderStrokePosition ?? "Outer";
      if (TEXT_CLASSES.has(n.class) && mode !== "Border") out.glyph = Math.max(out.glyph, th);
      else if (where !== "Inner") out.outer = Math.max(out.outer, where === "Center" ? th / 2 : th);
    }
    return out;
  }

  // `box`: the parent's content box ({w, h}), which CanvasSize Scale counts against.
  function record(n, r, box) {
    rects.set(n.id, r);
    const st = strokeOf(n);
    const draws = (n.props.BackgroundTransparency ?? 0) < 0.95 || st.outer > 0;
    drawn.set(n.id, draws ? grow(r, st.outer) : null);
    if (isText(n)) {
      const c = contentOf(n, r);
      const cw = c.r - c.l, ch = c.b - c.t;
      const font = FONTS.includes(n.props.Font) ? n.props.Font : "SourceSansBold";
      const tsc = mod(n.id, "UITextSizeConstraint")?.props ?? {};
      let size, wrapped = null;
      const limits = { min: tsc.MinTextSize ?? 1, max: tsc.MaxTextSize ?? DEFAULT_TEXT_MAX };
      if (n.props.TextScaled && n.props.TextWrapped) {
        // Wrapped between words: the lines stack (a line is its size tall); the ink is the widest line.
        wrapped = largestWrapped(n.props.Text, font, cw, ch, limits);
        size = wrapped?.size ?? null;
      } else if (n.props.TextScaled) size = largestOneLine(n.props.Text, font, cw, ch, limits);
      else {
        const ts = n.props.TextSize ?? 14;
        size = textWidth(n.props.Text, font, ts) * MARGIN <= cw && ts <= ch ? ts : null;
      }
      const tw = Math.min(cw, wrapped ? wrapped.w : size ? textWidth(n.props.Text, font, size) : cw), th = wrapped ? wrapped.lines * size : size ?? ch;
      const xa = n.props.TextXAlignment ?? "Center", ya = n.props.TextYAlignment ?? "Center";
      const x = xa === "Left" ? c.l : xa === "Right" ? c.r - tw : c.l + (cw - tw) / 2;
      const y = ya === "Top" ? c.t : ya === "Bottom" ? c.b - th : c.t + (ch - th) / 2;
      text.set(n.id, { size, font, text: n.props.Text, ink: { l: x, t: y, r: x + tw, b: y + th }, stroke: st.glyph });
    }
    placeChildren(n, r, box);
  }

  function placeChildren(n, r, box) {
    let area = r, explicit = null;
    if (n.class === "ScrollingFrame") {
      const p = n.props;
      const bar = p.VerticalScrollBarInset === "Always" ? (p.ScrollBarThickness ?? 12) + (p.BorderSizePixel ?? 1) : 0;
      let h = r.b - r.t;
      if (p.AutomaticCanvasSize !== "Y" && p.CanvasSize && box) h = explicit = Math.max(h, p.CanvasSize[2] * box.h + p.CanvasSize[3]);
      area = { l: r.l, t: r.t, r: r.r - bar, b: r.t + h };
    }
    const c = contentOf(n, area);
    const cw = c.r - c.l, ch = c.b - c.t;
    const inner = { w: cw, h: ch };
    const items = childrenOf(n.id).filter((k) => isGuiObject(k) && k.props.Visible !== false);
    const sorted = (list) => list.map((k, i) => [k, i]).sort((a, b) => (a[0].props.LayoutOrder ?? 0) - (b[0].props.LayoutOrder ?? 0) || a[1] - b[1]).map((x) => x[0]);
    const list = mod(n.id, "UIListLayout");
    const grid = mod(n.id, "UIGridLayout");
    if (grid) {
      const gp = grid.props;
      const cell = gp.CellSize ?? [0, 100, 0, 100];
      const pad = gp.CellPadding ?? [0, 5, 0, 5];
      const gkids = childrenOf(grid.id);
      const [w, h] = constrain(cell[0] * cw + cell[1], cell[2] * ch + cell[3], gkids.find((k) => k.class === "UISizeConstraint"), gkids.find((k) => k.class === "UIAspectRatioConstraint"));
      const px = pad[0] * cw + pad[1], py = pad[2] * ch + pad[3];
      const cols = Math.max(1, Math.floor((cw + px) / (w + px) + 1e-9));
      const kidsSorted = sorted(items);
      // The block of columns sits by HorizontalAlignment; every row uses the same columns (A2 probe).
      const block = Math.min(cols, kidsSorted.length) * (w + px) - px;
      const ha = gp.HorizontalAlignment ?? "Left";
      const x0 = ha === "Center" ? c.l + (cw - block) / 2 : ha === "Right" ? c.r - block : c.l;
      kidsSorted.forEach((k, i) => {
        const x = x0 + (i % cols) * (w + px), y = c.t + Math.floor(i / cols) * (h + py);
        record(k, rect(x, y, w, h), inner);
      });
      const rows = Math.ceil(kidsSorted.length / cols);
      if (n.class === "ScrollingFrame") canvas.set(n.id, explicit ?? (rows > 0 ? rows * h + (rows - 1) * py : 0));
      return;
    }
    if (list) {
      const lp = list.props;
      const vertical = (lp.FillDirection ?? "Vertical") === "Vertical";
      const padU = lp.Padding ?? [0, 0];
      const pad = vertical ? padU[0] * ch + padU[1] : padU[0] * cw + padU[1];
      const kidsSorted = sorted(items);
      const sizes = kidsSorted.map((k) => sizeIn(k, cw, ch));
      // A UIFlexItem with FlexMode Fill takes its share of what the other children and the padding leave (A2 probe).
      const fills = kidsSorted.map((k, i) => (mod(k.id, "UIFlexItem")?.props.FlexMode === "Fill" ? i : -1)).filter((i) => i >= 0);
      if (fills.length) {
        const used = sizes.reduce((s, [w, h]) => s + (vertical ? h : w), 0) + pad * Math.max(0, kidsSorted.length - 1);
        const share = ((vertical ? ch : cw) - used) / fills.length;
        for (const i of fills) sizes[i] = vertical ? [sizes[i][0], sizes[i][1] + share] : [sizes[i][0] + share, sizes[i][1]];
      }
      const total = sizes.reduce((s, [w, h]) => s + (vertical ? h : w), 0) + pad * Math.max(0, kidsSorted.length - 1);
      const ha = lp.HorizontalAlignment ?? "Left", va = lp.VerticalAlignment ?? "Top";
      let pos;
      if (vertical) pos = va === "Center" ? c.t + (ch - total) / 2 : va === "Bottom" ? c.b - total : c.t;
      else pos = ha === "Center" ? c.l + (cw - total) / 2 : ha === "Right" ? c.r - total : c.l;
      kidsSorted.forEach((k, i) => {
        const [w, h] = sizes[i];
        let x, y;
        if (vertical) {
          y = pos;
          x = ha === "Center" ? c.l + (cw - w) / 2 : ha === "Right" ? c.r - w : c.l;
          pos += h + pad;
        } else {
          x = pos;
          y = va === "Center" ? c.t + (ch - h) / 2 : va === "Bottom" ? c.b - h : c.t;
          pos += w + pad;
        }
        record(k, rect(x, y, w, h), inner);
      });
      if (n.class === "ScrollingFrame") canvas.set(n.id, explicit ?? total);
      return;
    }
    for (const k of items) {
      const [w, h] = sizeIn(k, cw, ch);
      const p = k.props.Position ?? [0, 0, 0, 0];
      const a = k.props.AnchorPoint ?? [0, 0];
      record(k, rect(c.l + p[0] * cw + p[1] - a[0] * w, c.t + p[2] * ch + p[3] - a[1] * h, w, h), inner);
    }
    if (n.class === "ScrollingFrame" && explicit !== null) canvas.set(n.id, explicit);
  }
}
