/**
 * server/lib/uikit/components/hud.mjs
 * The HUD: one shared ScreenGui ("HUD") for the top-level Bars, Buttons and
 * Texts of a place. Each zone is a fixed place on the screen, clear of the
 * touch controls measured in Play (gaxia-ui .../after-hours/review/s9.md):
 * the thumbstick's drag area (x 0-0.40 below y 1/3) and the jump button
 * (x 0.75-1 below y 0.55). A zone stacks its items with gaps and, when they
 * are taller than its band, flows them into columns side by side (in order);
 * a top-left or top-right zone may widen to the other side's band edge while
 * top-center holds nothing. It grows like a picture (UIAspectRatioConstraint,
 * capped at GROW); its position is a fraction of the screen, so it keeps clear
 * of those areas on every screen.
 *
 * Over the 3D world, text needs a backing: HUD Texts sit on "hud" chips, and
 * the Bars of a zone (each run of them) share one meter chip, a row per meter:
 * label, meter (track and fill) and the value as a percent. Buttons are filled.
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { REF, GROW } from "../scale.mjs";
import { addPiece, scaleOf, padding, list, r5, nameOf } from "./kit.mjs";
import { Button } from "./button.mjs";
import { specJson, onePrimary } from "./panel.mjs";
import { METER_H, MIN_METER, percent } from "./bar.mjs";

export const THUMB = Object.freeze({ r: 0.4, t: 1 / 3 }); // keep out: x under 0.40 and y past 1/3
export const JUMP = Object.freeze({ l: 0.75, t: 0.55 }); // keep out: x past 0.75 and y past 0.55
const EDGE = 12; // px from the screen's edge on the reference screen
const CLEAR = 4; // px kept between a zone and a touch control's area (more than a button's 2 px outline)
const SIDE_W = 0.34; // the left and right bands' width, as a fraction of the screen
const CENTER_W = 0.28; // the top-center zone's widest
const BAR_W = 160; // a HUD bar's width on the reference screen

const ZONES = {
  "top-left": { name: "TopLeft", band: "left", ax: 0, ay: 0, align: "Left" },
  left: { name: "Left", band: "left", ax: 0, ay: 1, align: "Left" },
  "top-center": { name: "TopCenter", band: "center", ax: 0.5, ay: 0, align: "Center" },
  "top-right": { name: "TopRight", band: "right", ax: 1, ay: 0, align: "Right" },
  right: { name: "Right", band: "right", ax: 1, ay: 1, align: "Right" },
  "bottom-center": { name: "BottomCenter", band: "bottom", ax: 0.5, ay: 1, align: "Center" },
};
const COLOR = { display: "hudText", title: "hudText", body: "hudText", number: "hudText", caption: "hudTextDim" };

/** The instance name a HUD item gets: its `name`, else its text in PascalCase plus Label, Bar or Button. */
export function itemName(n) {
  if (n.use === "Text") return nameOf(n, n.text, "Label", "Label");
  return nameOf(n, n.label, n.use, n.use);
}

/**
 * The size a HUD Text of `role` is designed at. Zones stop at GROW while windows grow to the theme's windowGrow,
 * so a display Text is designed that much bigger: at the cap it reads as large as a window's title.
 */
function hudSize(kit, role) {
  const S = kit.size(role);
  return role === "display" ? Math.min(kit.theme.text.display.max, (S * kit.grow) / GROW) : S;
}

/** A Text on a hud chip. */
const HudText = {
  measure(n, kit, availW) {
    const S = hudSize(kit, n.role);
    const padX = Math.max(kit.sp.inset(kit.skin.textStrokePx(n.role)) + 0.25, 0.6 * S);
    const padY = kit.sp.inset(kit.skin.textStrokePx(n.role)) + 0.25;
    const room = availW - 2 * padX;
    if (!kit.fits(n.role, n.text, room, S)) {
      kit.error(`${n.at}.text`, `"${n.text}" is too wide for the ${n.zone} zone`, `shorten it to at most ${kit.maxChars(n.role, n.text, room)} characters`);
    }
    return { w: Math.min(availW, kit.width(n.role, n.text, S) + 2 * padX), h: kit.line(S) + 2 * padY, k: 0, S, padX, padY };
  },
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "TextLabel", itemName(n), "Text/Text", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order },
      kit.skin.text(n.role, COLOR[n.role], n.text), kit.skin.fill("hud"));
    padding(t, id, { l: m.padX, r: m.padX, t: m.padY, b: m.padY }, f.w, f.h);
    return kit.from(id, `${n.at}.text`);
  },
};

/**
 * A run of Bars on one hud chip (After Hours DESIGN.md "MeterChip"): per Bar a row of its label, its meter (Track and
 * Fill) and its value as a percent. The labels share a column and so do the values, so the meters line up.
 */
const HudMeters = {
  measure(n, kit, availW) {
    const S = kit.size("caption");
    const Sv = Math.max(S, kit.theme.text.number.min);
    const pad = kit.sp.inset(Math.max(kit.skin.textStrokePx("caption"), kit.skin.textStrokePx("number"))) + 0.25;
    const padX = Math.max(pad, 0.5 * S);
    const g = kit.gap("s");
    const lw = Math.max(...n.bars.map((b) => kit.width("caption", b.label, S)));
    const vw = kit.width("number", "100%", Sv);
    const w = Math.min(availW, BAR_W + g + vw);
    const mw = w - 2 * padX - lw - vw - 2 * g;
    if (mw < MIN_METER) {
      const b = n.bars.reduce((x, y) => (kit.width("caption", y.label, S) > kit.width("caption", x.label, S) ? y : x));
      kit.error(`${b.at}.label`, `"${b.label}" leaves the bar no room for its meter`, "shorten the label");
    }
    const rowH = Math.max(kit.line(S), kit.line(Sv), METER_H);
    const h = 2 * pad + n.bars.length * rowH + (n.bars.length - 1) * g;
    return { w, h, k: 0, S, Sv, pad, padX, g, lw, vw, mw: Math.max(0, mw), rowH };
  },
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "Frame", n.name, "HUD/Meters", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order }, kit.skin.fill("hud"));
    padding(t, id, { l: m.padX, r: m.padX, t: m.pad, b: m.pad }, f.w, f.h);
    const cw = f.w - 2 * m.padX, ch = f.h - 2 * m.pad;
    list(t, id, { vertical: true, gap: m.g, along: ch, h: "Left", v: "Top" });
    n.bars.forEach((b, i) => {
      const row = addPiece(t, id, "Frame", itemName(b), "Bar/Bar", { Size: scaleOf(cw, m.rowH, cw, ch), LayoutOrder: i + 1 }, kit.skin.clear());
      kit.from(addPiece(t, row, "TextLabel", "Label", "Bar/Label", { Size: scaleOf(m.lw, kit.line(m.S), cw, m.rowH), Position: [0, 0, 0.5, 0], AnchorPoint: [0, 0.5] },
        kit.skin.text("caption", "hudTextDim", b.label, { align: "Left" })), `${b.at}.label`, b.label);
      const meter = addPiece(t, row, "Frame", "Meter", "Bar/Meter", { Size: scaleOf(m.mw, METER_H, cw, m.rowH), Position: [r5((m.lw + m.g) / cw), 0, 0.5, 0], AnchorPoint: [0, 0.5] }, kit.skin.clear());
      addPiece(t, meter, "Frame", "Track", "Bar/Track", { Size: [1, 0, 1, 0] }, kit.skin.fill("track"));
      addPiece(t, meter, "Frame", "Fill", "Bar/Fill", { Size: [r5(b.value), 0, 1, 0] }, kit.skin.fill(b.kind));
      kit.from(addPiece(t, row, "TextLabel", "Value", "Bar/Value", { Size: scaleOf(m.vw, kit.line(m.Sv), cw, m.rowH), Position: [1, 0, 0.5, 0], AnchorPoint: [1, 0.5] },
        kit.skin.text("number", "hudText", percent(b.value), { align: "Right" })), `${b.at}.value`);
    });
    return id;
  },
};

const ITEMS = { Text: HudText, Meters: HudMeters, Button };

/**
 * @param {object[]} items  validated top-level Bar, Button and Text nodes, each with a zone
 * @param {object} kit      makeKit(theme)
 * @returns {{root: string, nodes: object[]}}
 */
export function compileHud(items, kit) {
  const { theme } = kit;
  const spec = `[${items.map(specJson).join(",")}]`;
  items = JSON.parse(JSON.stringify(items));
  onePrimary(items, kit, "HUD");
  const W = REF.w, H = REF.h;
  const gap = kit.gap("s"); // between two zones of a band
  const bandW = { left: SIDE_W * W - EDGE, right: SIDE_W * W - EDGE, center: CENTER_W * W, bottom: (JUMP.l - THUMB.r) * W - 2 * CLEAR };
  const have = { left: THUMB.t * H - CLEAR - EDGE, right: JUMP.t * H - CLEAR - EDGE, center: THUMB.t * H - CLEAR - EDGE, bottom: (1 - JUMP.t) * H - CLEAR - EDGE };
  // A top-left or top-right zone may reach the other side's band edge (a gap short of it when the other side's top zone is
  // there) while top-center holds nothing; only one of them does.
  const wideW = (key) => (1 - SIDE_W) * W - EDGE - (zones[key === "top-left" ? "top-right" : "top-left"] ? gap : 0);

  // Stack each zone; each run of Bars in it shares one meter chip.
  const zones = {};
  for (const n of items) {
    const z = (zones[n.zone] ??= { key: n.zone, def: ZONES[n.zone], items: [], runs: 0 });
    const last = z.items.at(-1);
    if (n.use === "Bar" && last?.n.use === "Meters") last.n.bars.push(n);
    else z.items.push({ n: n.use === "Bar" ? { use: "Meters", name: `Meters${++z.runs > 1 ? z.runs : ""}`, bars: [n] } : n });
  }
  /** Measure a zone's items for a band `bw` px wide and pack them in order into columns at most `cap` px tall. */
  const pack = (z, bw, cap) => {
    const was = kit.errors.length;
    for (const x of z.items) x.m = ITEMS[x.n.use].measure(x.n, kit, bw);
    z.errs = kit.errors.splice(was); // kept for the band the zone ends in: a narrow band's errors don't count in a wide one
    const k = Math.max(0, ...z.items.map((x) => x.m.k));
    z.gap = kit.gap("s", k);
    z.cols = [];
    for (const x of z.items) {
      const col = z.cols.at(-1);
      if (col && col.h + z.gap + x.m.h <= cap) Object.assign(col, { items: [...col.items, x], h: col.h + z.gap + x.m.h, w: Math.max(col.w, x.m.w) });
      else z.cols.push({ items: [x], h: x.m.h, w: x.m.w });
    }
    z.w = z.cols.reduce((s, c) => s + c.w, 0) + z.gap * (z.cols.length - 1);
    z.h = Math.max(...z.cols.map((c) => c.h));
    z.bw = bw;
    z.stacked = z.items.reduce((s, x) => s + x.m.h, 0) + z.gap * (z.items.length - 1); // in one column
    return z.w <= bw + 1e-9;
  };
  // Each band: its zones packed into columns; a lower zone (left, right) first, so the top zone gets what it leaves.
  const BANDS = { left: ["top-left", "left"], right: ["top-right", "right"], center: ["top-center"], bottom: ["bottom-center"] };
  const fits = {};
  for (const [band, keys] of Object.entries(BANDS)) {
    const [top, low] = keys.map((k) => zones[k]);
    const room = (z, other) => (other ? have[band] - gap - Math.max(...other.items.map((x) => x.m?.h ?? 0)) : have[band]);
    let ok = true;
    if (low) {
      const was = kit.errors.length;
      if (top) for (const x of top.items) x.m = ITEMS[x.n.use].measure(x.n, kit, bandW[band]);
      kit.errors.length = was;
      ok = pack(low, bandW[band], room(low, top));
    }
    if (top) {
      const cap = have[band] - (low ? gap + low.h : 0);
      const wide = (top.key === "top-left" || top.key === "top-right") && !zones["top-center"] && !(top.key === "top-right" && zones["top-left"]?.bw > bandW.left);
      ok = (pack(top, bandW[band], cap) || (wide && pack(top, wideW(top.key), cap))) && ok;
    }
    const used = (top?.h ?? 0) + (low?.h ?? 0) + (top && low ? gap : 0);
    fits[band] = ok && used <= have[band] + 1e-9;
  }
  for (const z of Object.values(zones)) kit.errors.push(...z.errs);

  // Each band's height in one column per zone (what an error names), with the zones that share it.
  const h = (key) => zones[key]?.stacked ?? 0;
  const both = (a, b) => (zones[a] && zones[b] ? gap : 0);
  const B = {
    left: { have: have.left, need: h("top-left") + h("left") + both("top-left", "left"), what: "the top-left and left zones hold", to: "top-left or left" },
    right: { have: have.right, need: h("top-right") + h("right") + both("top-right", "right"), what: "the top-right and right zones hold", to: "top-right or right" },
    center: { have: have.center, need: h("top-center"), what: "the top-center zone holds", to: "top-center" },
    bottom: { have: have.bottom, need: h("bottom-center"), what: "the bottom-center zone holds", to: null },
  };
  // Where items can go: the band along the same top edge first (top-center for a side band), then the other side,
  // each only when it has room for what overflows. The error fires only when no packing into columns fits.
  const NEXT = { left: ["center", "right"], right: ["center", "left"], center: ["left", "right"], bottom: [] };
  for (const [key, b] of Object.entries(B)) {
    if (fits[key]) continue;
    const over = b.need - b.have;
    const to = NEXT[key].filter((o) => B[o].have - B[o].need >= over).map((o) => B[o].to);
    const fix = key === "bottom" ? "move some items to another zone, or into a Panel" : to.length ? `move some items to ${to.join(", or to ")}, or into a Panel` : "move some items into a Panel";
    kit.error("spec", `${b.what} ${Math.ceil(b.need)} px of items and have room for ${Math.floor(b.have)} px`, fix);
  }

  const t = new Tree("ScreenGui", "HUD", "HUD", { ResetOnSpawn: false, ZIndexBehavior: "Sibling", ScreenInsets: "CoreUISafeInsets", DisplayOrder: 0, Enabled: true });
  Object.assign(t.get("HUD").attrs, { GaxiaKit_Spec: spec, GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name });
  const screen = t.add("HUD", "Frame", "Screen", { Size: [1, 0, 1, 0], BackgroundTransparency: 1, BorderSizePixel: 0 }, "HUD/Screen");
  const ex = EDGE / W, ey = EDGE / H;
  for (const key of Object.keys(ZONES)) {
    const z = zones[key];
    if (!z) continue;
    const d = z.def;
    let x = d.ax === 0 ? ex : d.ax === 1 ? 1 - ex : 0.5;
    let y = d.ay === 0 ? ey : 1 - ey;
    if (key === "left") y = THUMB.t - CLEAR / H;
    if (key === "right") y = JUMP.t - CLEAR / H;
    if (key === "bottom-center") x = Math.max(0.5, THUMB.r + (CLEAR + z.w / 2) / W); // centred unless that would reach the thumbstick
    const zone = addPiece(t, screen, "Frame", d.name, "HUD/Zone", { AnchorPoint: [d.ax, d.ay], Position: [r5(x), 0, r5(y), 0], Size: [r5(z.w / W), 0, r5(z.h / H), 0] }, kit.skin.clear());
    t.mod(zone, "UIAspectRatioConstraint", { AspectRatio: r5(z.w / z.h) });
    t.mod(zone, "UISizeConstraint", { MaxSize: [r5(z.w * GROW), r5(z.h * GROW)] });
    if (z.cols.length === 1) {
      list(t, zone, { vertical: true, gap: z.gap, along: z.h, h: d.align, v: "Top" });
      z.items.forEach(({ n, m }, i) => ITEMS[n.use].build(t, zone, n, kit, { w: m.w, h: m.h, pw: z.w, ph: z.h, order: i + 1, m }));
      continue;
    }
    // Columns side by side, in order from the zone's own edge outward; each stacks its items as a one-column zone does.
    const v = d.ay === 0 ? "Top" : "Bottom";
    list(t, zone, { vertical: false, gap: z.gap, along: z.w, h: d.align, v });
    let order = 0;
    z.cols.forEach((c, j) => {
      const col = addPiece(t, zone, "Frame", `Column${j + 1}`, "HUD/Column", { Size: scaleOf(c.w, c.h, z.w, z.h), LayoutOrder: d.ax === 1 ? z.cols.length - j : j + 1 }, kit.skin.clear());
      list(t, col, { vertical: true, gap: z.gap, along: c.h, h: d.align, v: "Top" });
      c.items.forEach(({ n, m }) => ITEMS[n.use].build(t, col, n, kit, { w: m.w, h: m.h, pw: c.w, ph: c.h, order: ++order, m }));
    });
  }
  return { root: "HUD", nodes: t.nodes };
}
