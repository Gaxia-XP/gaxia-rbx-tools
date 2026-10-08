/**
 * server/lib/uikit/components/hud.mjs
 * The HUD: one shared ScreenGui ("HUD") for the top-level Bars, Buttons and
 * Texts of a place. Each zone is a fixed place on the screen, clear of the
 * touch controls measured in Play (gaxia-ui .../after-hours/review/s9.md):
 * the thumbstick's drag area (x 0-0.40 below y 1/3) and the jump button
 * (x 0.75-1 below y 0.55). A zone stacks its items with gaps and grows like a
 * picture (UIAspectRatioConstraint, capped at GROW); its position is a
 * fraction of the screen, so it keeps clear of those areas on every screen.
 *
 * Over the 3D world, text needs a backing: HUD Texts and Bars sit on "hud"
 * chips; Buttons are filled anyway.
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { REF, GROW } from "../scale.mjs";
import { addPiece, scaleOf, padding, list, r5, nameOf } from "./kit.mjs";
import { Button } from "./button.mjs";
import { specJson, onePrimary } from "./panel.mjs";
import { METER_H, MIN_METER } from "./bar.mjs";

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

/** A Bar on a hud chip: label, then the meter (Track and Fill). */
const HudBar = {
  measure(n, kit, availW) {
    const S = kit.size("caption");
    const pad = kit.sp.inset(kit.skin.textStrokePx("caption")) + 0.25;
    const padX = Math.max(pad, 0.5 * S);
    const lw = kit.width("caption", n.label, S);
    const g = kit.gap("s");
    const w = Math.min(availW, BAR_W);
    if (lw + g + MIN_METER + 2 * padX > w) kit.error(`${n.at}.label`, `"${n.label}" leaves the bar no room for its meter`, "shorten the label");
    return { w, h: Math.max(kit.line(S), METER_H) + 2 * pad, k: 0, S, pad, padX, lw, g };
  },
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "Frame", itemName(n), "Bar/Bar", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order }, kit.skin.fill("hud"));
    padding(t, id, { l: m.padX, r: m.padX, t: m.pad, b: m.pad }, f.w, f.h);
    const cw = f.w - 2 * m.padX, ch = f.h - 2 * m.pad;
    kit.from(addPiece(t, id, "TextLabel", "Label", "Bar/Label", { Size: scaleOf(m.lw, kit.line(m.S), cw, ch), Position: [0, 0, 0.5, 0], AnchorPoint: [0, 0.5] },
      kit.skin.text("caption", "hudTextDim", n.label, { align: "Left" })), `${n.at}.label`);
    const meter = addPiece(t, id, "Frame", "Meter", "Bar/Meter", { Size: scaleOf(cw - m.lw - m.g, METER_H, cw, ch), Position: [1, 0, 0.5, 0], AnchorPoint: [1, 0.5] }, kit.skin.clear());
    addPiece(t, meter, "Frame", "Track", "Bar/Track", { Size: [1, 0, 1, 0] }, kit.skin.fill("track"));
    addPiece(t, meter, "Frame", "Fill", "Bar/Fill", { Size: [r5(n.value), 0, 1, 0] }, kit.skin.fill(n.kind));
    return id;
  },
};

const ITEMS = { Text: HudText, Bar: HudBar, Button };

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

  // Stack each zone.
  const zones = {};
  for (const n of items) {
    const z = (zones[n.zone] ??= { key: n.zone, def: ZONES[n.zone], items: [] });
    z.items.push({ n, m: ITEMS[n.use].measure(n, kit, bandW[ZONES[n.zone].band]) });
  }
  for (const z of Object.values(zones)) {
    const k = Math.max(0, ...z.items.map((x) => x.m.k));
    z.gap = kit.gap("s", k);
    z.w = Math.max(...z.items.map((x) => x.m.w));
    z.h = z.items.reduce((s, x) => s + x.m.h, 0) + z.gap * (z.items.length - 1);
  }

  // Each band's height, with the zones that share it.
  const h = (key) => zones[key]?.h ?? 0;
  const both = (a, b) => (zones[a] && zones[b] ? gap : 0);
  const bands = [
    [THUMB.t * H - CLEAR - EDGE, h("top-left") + h("left") + both("top-left", "left"), "the top-left and left zones hold", "top-right or right"],
    [JUMP.t * H - CLEAR - EDGE, h("top-right") + h("right") + both("top-right", "right"), "the top-right and right zones hold", "top-left or left"],
    [THUMB.t * H - CLEAR - EDGE, h("top-center"), "the top-center zone holds", "another zone"],
    [(1 - JUMP.t) * H - CLEAR - EDGE, h("bottom-center"), "the bottom-center zone holds", "another zone"],
  ];
  for (const [have, need, what, other] of bands) {
    if (need > have) kit.error("spec", `${what} ${Math.ceil(need)} px of items and have room for ${Math.floor(have)} px`, `move some items to ${other}, or into a Panel`);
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
    list(t, zone, { vertical: true, gap: z.gap, along: z.h, h: d.align, v: "Top" });
    z.items.forEach(({ n, m }, i) => ITEMS[n.use].build(t, zone, n, kit, { w: m.w, h: m.h, pw: z.w, ph: z.h, order: i + 1, m }));
  }
  return { root: "HUD", nodes: t.nodes };
}
