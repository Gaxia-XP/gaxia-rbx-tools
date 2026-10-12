/**
 * server/lib/uikit/components/nameplate.mjs
 * Nameplate: a BillboardGui sized in studs 1.5 studs above a model's head (or
 * its bounding box's top): title, optional subtitle and a health row (a HEALTH
 * label, the meter and its percent). It grows as
 * the camera comes closer, like the world around it (round 0: a pixel plate was
 * 94 px wide on a 1080p screen 12 studs away). On a character (a Model's Head)
 * its bottom sits CLEAR studs over the head, clear of Roblox's own name label.
 * The plate is measured in px on a
 * 640x360 screen at its read distance (WORLD.read of its range), where its text
 * is the theme's sizes, and must fit 35% x 15% of that screen there.
 *
 * `target` is kit_probe's answer for the adornee:
 *   {path, class, attach (the part the GUI goes in), pos, rot (9 numbers), size, top}
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { addPiece, scaleOf, padding, list, r5, worldRootProps } from "./kit.mjs";
import { specJson } from "./panel.mjs";
import { WORLD } from "../world.mjs";
import { studsFor } from "./sign.mjs";
import { percent } from "./bar.mjs";

const PAD = 5; // px left and right of the plate's content
const PAD_Y = 4; // px above and below it
const GAP = 4; // px between the health row's label, meter and percent
const ROW_GAP = 2; // px between rows (plus the caption's stroke): a text line box holds its own space above and below the ink
const BAR_H = 5; // the health bar
const BAR_MIN = 64; // the health bar's narrowest
export const ABOVE = 1.5; // studs from the target's top to the plate's centre
export const CLEAR = 2.2; // studs from a character's head top to the plate's bottom (a first guess: the live check decides)

const rowGap = (kit) => ROW_GAP + kit.skin.textStrokePx("caption");

function measurePlate(n, kit, T, S) {
  const rows = [{ kind: "title", h: kit.line(T), w: kit.width("title", n.title, T) }];
  if (n.subtitle) rows.push({ kind: "subtitle", h: kit.line(S), w: kit.width("caption", n.subtitle, S) });
  if (n.health !== undefined) {
    // The label's and the percent's strokes draw past their boxes: inset each by its stroke.
    const sl = kit.skin.textStrokePx("caption"), sv = kit.skin.textStrokePx("number");
    const lw = kit.width("caption", "HEALTH", S), vw = kit.width("number", "100%", S);
    rows.push({ kind: "health", h: Math.max(kit.line(S), BAR_H), w: sl + lw + GAP + BAR_MIN + GAP + vw + sv, lw, vw, sl, sv });
  }
  const innerW = Math.max(...rows.map((r) => r.w));
  const innerH = rows.reduce((s, r) => s + r.h, 0) + rowGap(kit) * (rows.length - 1);
  const rim = kit.skin.innerPx("world");
  // Inside the plate's rim (stroke.world), if it draws one, the content keeps the 4 px touch inset.
  const px = Math.max(PAD, WORLD.gap + rim), py = Math.max(PAD_Y, WORLD.gap + rim);
  return { rows, px, py, W: Math.ceil(innerW + 2 * px), H: Math.ceil(innerH + 2 * py) };
}

/**
 * on: set when it stacks over another billboard on the same adornee (compile.mjs): it shares that one's anchor (`lift`
 * studs over the target's top) and its bottom sits `from` studs over that anchor. SizeOffset places it, in its own
 * heights, so the stack holds the same from every camera (both are sized in studs at the same depth).
 */
export function compileNameplate(n, target, kit, on) {
  const { theme, skin } = kit;
  const S = theme.world.subtitle;
  const name = n.name ?? "Nameplate";
  const [fw, fh] = WORLD.footprint.Nameplate;
  const maxW = fw * WORLD.screen.w, maxH = fh * WORLD.screen.h;
  // Lower the title a step at a time, never under the world floor, until the plate fits a phone screen.
  let T = theme.world.title, p = measurePlate(n, kit, T, S);
  while ((p.W > maxW || p.H > maxH) && T - 2 >= WORLD.minPx) p = measurePlate(n, kit, (T -= 2), S);
  if (T < theme.world.title && p.W <= maxW && p.H <= maxH) kit.fixed.push(`${name}: title at ${T} px so the nameplate fits a phone screen`);
  const { rows, px, py, W, H } = p;
  if (W > maxW) kit.error(`${n.at}.title`, `the nameplate is ${W} px wide and may cover ${maxW} px of a 640x360 screen`, "shorten the title or subtitle");
  if (H > maxH) kit.error(n.at, `the nameplate is ${H} px tall and may cover ${maxH} px of a 640x360 screen`, "drop the subtitle or the health bar");

  const range = kit.opts.range?.[n.at] ?? theme.world.nameplateRange;
  // Studs per px of a 640x360 screen at the theme range's read distance: a repaired (shorter) range sets only MaxDistance.
  const k = studsFor(1, theme.world.nameplateRange * WORLD.read);
  const character = target.class === "Model" && /\.Head$/.test(target.attach);
  const lift = on ? on.lift : character ? CLEAR + (H * k) / 2 : ABOVE; // from the target's top to the anchor
  const raise = on ? on.from / (H * k) + 0.5 : kit.opts.raise?.[n.at] ?? 0;
  const offset = [0, r5(target.top - target.pos[1] + lift), 0];
  const t = new Tree("BillboardGui", name, "Nameplate", worldRootProps("BillboardGui", {
    Size: [r5(W * k), 0, r5(H * k), 0], StudsOffsetWorldSpace: offset, AlwaysOnTop: false, MaxDistance: range, SizeOffset: [0, r5(raise)],
  }, theme));
  Object.assign(t.get(name).attrs, { GaxiaKit_Spec: specJson(n), GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name });
  const fill = skin.fill("world");
  // The corner grows with the plate: its px at the read distance, as a share of the shorter side.
  for (const m of fill.mods) if (m.class === "UICorner" && m.props.CornerRadius[0] === 0) m.props.CornerRadius = [r5(m.props.CornerRadius[1] / Math.min(W, H)), 0];
  const plate = addPiece(t, name, "Frame", "Plate", "Nameplate/Plate", { Size: [1, 0, 1, 0] }, fill);
  padding(t, plate, { l: px, r: px, t: py, b: py }, W, H);
  const cw = W - 2 * px, ch = H - 2 * py;
  list(t, plate, { vertical: true, gap: rowGap(kit), along: ch, h: "Center", v: "Center" });
  const texts = [];
  rows.forEach((r, i) => {
    if (r.kind === "title") {
      const id = addPiece(t, plate, "TextLabel", "Title", "Nameplate/Title", { Size: scaleOf(cw, r.h, cw, ch), LayoutOrder: i + 1 }, skin.text("title", "worldText", n.title, { free: true }));
      texts.push({ path: id, studs: T * k });
    } else if (r.kind === "subtitle") {
      const id = addPiece(t, plate, "TextLabel", "Subtitle", "Nameplate/Subtitle", { Size: scaleOf(cw, r.h, cw, ch), LayoutOrder: i + 1 }, skin.text("caption", "worldTextDim", n.subtitle, { free: true }));
      texts.push({ path: id, studs: S * k });
    } else {
      const row = addPiece(t, plate, "Frame", "Health", "Nameplate/Health", { Size: scaleOf(cw, r.h, cw, ch), LayoutOrder: i + 1 }, skin.clear());
      const label = addPiece(t, row, "TextLabel", "Label", "Nameplate/HealthLabel", { Size: scaleOf(r.lw, kit.line(S), cw, r.h), Position: [r5(r.sl / cw), 0, 0.5, 0], AnchorPoint: [0, 0.5] },
        skin.text("caption", "worldTextDim", "HEALTH", { free: true, align: "Left" }));
      const meter = addPiece(t, row, "Frame", "Meter", "Nameplate/Meter", { Size: scaleOf(cw - r.sl - r.lw - r.vw - r.sv - 2 * GAP, BAR_H, cw, r.h), Position: [r5((r.sl + r.lw + GAP) / cw), 0, 0.5, 0], AnchorPoint: [0, 0.5] }, skin.clear());
      addPiece(t, meter, "Frame", "Track", "Nameplate/Track", { Size: [1, 0, 1, 0] }, skin.fill("track"));
      addPiece(t, meter, "Frame", "Fill", "Nameplate/Fill", { Size: [r5(n.health), 0, 1, 0] }, skin.fill("health"));
      const value = addPiece(t, row, "TextLabel", "Value", "Nameplate/HealthValue", { Size: scaleOf(r.vw, kit.line(S), cw, r.h), Position: [r5(1 - r.sv / cw), 0, 0.5, 0], AnchorPoint: [1, 0.5] },
        skin.text("number", "worldText", percent(n.health), { free: true, align: "Right" }));
      texts.push({ path: label, studs: S * k }, { path: value, studs: S * k });
    }
  });
  const anchor = [target.pos[0], target.top + lift, target.pos[2]];
  const world = {
    path: `${target.attach}.${name}`, class: "BillboardGui", kind: "Nameplate", anchor, studs: [W * k, H * k], canvas: [W, H], sizeOffset: [0, r5(raise)],
    maxDistance: range, far: range, alwaysOnTop: false,
    texts: texts.map((x) => ({ ...x, path: `${target.attach}.${x.path}` })), input: { has: false },
  };
  return { root: name, nodes: t.nodes, parent: target.attach, world };
}
