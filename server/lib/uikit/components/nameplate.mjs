/**
 * server/lib/uikit/components/nameplate.mjs
 * Nameplate: a BillboardGui sized in studs 1.5 studs above a model's head (or
 * its bounding box's top): title, optional subtitle and health bar. It grows as
 * the camera comes closer, like the world around it (round 0: a pixel plate was
 * 94 px wide on a 1080p screen 12 studs away). The plate is measured in px on a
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

const PAD = 5; // px around the plate's content
const GAP = 4; // px between its rows
const BAR_H = 5; // the health bar
const BAR_MIN = 64; // the health bar's narrowest
export const ABOVE = 1.5; // studs above the head

function measurePlate(n, kit, T, S) {
  const rows = [{ kind: "title", h: kit.line(T), w: kit.width("title", n.title, T) }];
  if (n.subtitle) rows.push({ kind: "subtitle", h: kit.line(S), w: kit.width("caption", n.subtitle, S) });
  if (n.health !== undefined) rows.push({ kind: "health", h: BAR_H, w: BAR_MIN });
  const innerW = Math.max(...rows.map((r) => r.w));
  const innerH = rows.reduce((s, r) => s + r.h, 0) + GAP * (rows.length - 1);
  return { rows, W: Math.ceil(innerW + 2 * PAD), H: Math.ceil(innerH + 2 * PAD) };
}

export function compileNameplate(n, target, kit) {
  const { theme, skin } = kit;
  const S = theme.world.subtitle;
  const name = n.name ?? "Nameplate";
  const [fw, fh] = WORLD.footprint.Nameplate;
  const maxW = fw * WORLD.screen.w, maxH = fh * WORLD.screen.h;
  // Lower the title a step at a time, never under the world floor, until the plate fits a phone screen.
  let T = theme.world.title, p = measurePlate(n, kit, T, S);
  while (p.W > maxW && T - 2 >= WORLD.minPx) p = measurePlate(n, kit, (T -= 2), S);
  if (T < theme.world.title && p.W <= maxW) kit.fixed.push(`${name}: title at ${T} px so the nameplate fits a phone screen`);
  const { rows, W, H } = p;
  if (W > maxW) kit.error(`${n.at}.title`, `the nameplate is ${W} px wide and may cover ${maxW} px of a 640x360 screen`, "shorten the title or subtitle");
  if (H > maxH) kit.error(n.at, `the nameplate is ${H} px tall and may cover ${maxH} px of a 640x360 screen`, "drop the subtitle or the health bar");

  const offset = [0, r5(target.top - target.pos[1] + ABOVE), 0];
  const raise = kit.opts.raise?.[n.at] ?? 0, range = kit.opts.range?.[n.at] ?? theme.world.nameplateRange;
  const k = studsFor(1, range * WORLD.read); // studs per px of a 640x360 screen at the read distance
  const t = new Tree("BillboardGui", name, "Nameplate", worldRootProps("BillboardGui", {
    Size: [r5(W * k), 0, r5(H * k), 0], StudsOffsetWorldSpace: offset, AlwaysOnTop: false, MaxDistance: range, SizeOffset: [0, r5(raise)],
  }, theme));
  Object.assign(t.get(name).attrs, { GaxiaKit_Spec: specJson(n), GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name });
  const fill = skin.fill("world");
  // The corner grows with the plate: its px at the read distance, as a share of the shorter side.
  for (const m of fill.mods) if (m.class === "UICorner" && m.props.CornerRadius[0] === 0) m.props.CornerRadius = [r5(m.props.CornerRadius[1] / Math.min(W, H)), 0];
  const plate = addPiece(t, name, "Frame", "Plate", "Nameplate/Plate", { Size: [1, 0, 1, 0] }, fill);
  padding(t, plate, { l: PAD, r: PAD, t: PAD, b: PAD }, W, H);
  const cw = W - 2 * PAD, ch = H - 2 * PAD;
  list(t, plate, { vertical: true, gap: GAP, along: ch, h: "Center", v: "Center" });
  const texts = [];
  rows.forEach((r, i) => {
    if (r.kind === "title") {
      const id = addPiece(t, plate, "TextLabel", "Title", "Nameplate/Title", { Size: scaleOf(cw, r.h, cw, ch), LayoutOrder: i + 1 }, skin.text("title", "worldText", n.title, { free: true }));
      texts.push({ path: id, studs: T * k });
    } else if (r.kind === "subtitle") {
      const id = addPiece(t, plate, "TextLabel", "Subtitle", "Nameplate/Subtitle", { Size: scaleOf(cw, r.h, cw, ch), LayoutOrder: i + 1 }, skin.text("caption", "worldTextDim", n.subtitle, { free: true }));
      texts.push({ path: id, studs: S * k });
    } else {
      const bar = addPiece(t, plate, "Frame", "Health", "Nameplate/Health", { Size: scaleOf(cw, BAR_H, cw, ch), LayoutOrder: i + 1 }, skin.clear());
      addPiece(t, bar, "Frame", "Track", "Nameplate/Track", { Size: [1, 0, 1, 0] }, skin.fill("track"));
      addPiece(t, bar, "Frame", "Fill", "Nameplate/Fill", { Size: [r5(n.health), 0, 1, 0] }, skin.fill("health"));
    }
  });
  const anchor = [target.pos[0], target.top + ABOVE, target.pos[2]];
  const world = {
    path: `${target.attach}.${name}`, class: "BillboardGui", kind: "Nameplate", anchor, studs: [W * k, H * k], canvas: [W, H], sizeOffset: [0, r5(raise)],
    maxDistance: range, far: range, alwaysOnTop: false,
    texts: texts.map((x) => ({ ...x, path: `${target.attach}.${x.path}` })), input: { has: false },
  };
  return { root: name, nodes: t.nodes, parent: target.attach, world };
}
