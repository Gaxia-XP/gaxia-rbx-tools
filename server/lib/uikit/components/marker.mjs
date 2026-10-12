/**
 * server/lib/uikit/components/marker.mjs
 * Marker: a BillboardGui sized in studs (like a nameplate) whose bottom sits
 * just above its target, and that shows through walls (AlwaysOnTop) out to 200
 * studs: a glyph, a short label, or both side by side on a world chip. It is
 * measured in px on a 640x360 screen at its read distance (WORLD.read of its
 * range), where it must fit 20% x 20% of that screen; nearer, it grows, up to
 * CAP x that size in px (a UISizeConstraint on its chip).
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { addPiece, scaleOf, padding, list, r5, worldRootProps } from "./kit.mjs";
import { specJson } from "./panel.mjs";
import { WORLD } from "../world.mjs";
import { studsFor } from "./sign.mjs";

const PAD = 5; // px around the chip's content
const GAP = 6; // px between the glyph and the label
const ASSET = /^rbxassetid:\/\//;
export const ABOVE = 0.5; // studs from the target's top to the marker's bottom
// The chip stops at this many times its 640x360 read size, in px: 1080 / 360, so on 1080p it never draws bigger than
// at its read distance (fix round 3, H08: EXIT grew to 364 x 218 px from 12 studs).
export const CAP = 3;

function chipOf(n, kit, G, L) {
  const parts = [];
  if (n.icon) parts.push({ kind: "icon", w: ASSET.test(n.icon) ? G : kit.width("title", n.icon, G), h: kit.line(G) });
  if (n.label) parts.push({ kind: "label", w: kit.width("caption", n.label, L), h: kit.line(L), size: L });
  const innerW = parts.reduce((s, p) => s + p.w, 0) + GAP * (parts.length - 1);
  const innerH = Math.max(...parts.map((p) => p.h));
  const pad = Math.max(PAD, WORLD.gap + kit.skin.innerPx("world")); // the 4 px touch inset inside the chip's rim, if any
  const H = Math.ceil(innerH + 2 * pad);
  return { parts, pad, H, W: Math.max(H, Math.ceil(innerW + 2 * pad)) };
}

/**
 * on: set when it stacks over another billboard on the same adornee (compile.mjs): it shares that one's anchor (`lift`
 * studs over the target's top) and its bottom sits `from` studs over that anchor. SizeOffset places it, in its own
 * heights, so the stack holds the same from every camera (both are sized in studs at the same depth).
 */
export function compileMarker(n, target, kit, on) {
  n = { ...n, icon: kit.icon(n.icon) };
  const { theme, skin } = kit;
  const G = theme.world.glyph;
  const name = n.name ?? "Marker";
  const [fw, fh] = WORLD.footprint.Marker;
  const maxW = fw * WORLD.screen.w, maxH = fh * WORLD.screen.h;
  // Lower the label a step at a time, never under the world floor, until the chip fits a phone screen.
  let L = theme.world.label, c = chipOf(n, kit, G, L);
  while (c.W > maxW && n.label && L - 2 >= WORLD.minPx) c = chipOf(n, kit, G, (L -= 2));
  if (L < theme.world.label && c.W <= maxW) kit.fixed.push(`${name}: label at ${L} px so the marker fits a phone screen`);
  const { parts, pad, W, H } = c;
  if (W > maxW || H > maxH) kit.error(n.at, `the marker is ${W}x${H} px and may cover ${maxW}x${maxH} px of a 640x360 screen`, "shorten the label, or drop the icon");

  const range = kit.opts.range?.[n.at] ?? theme.world.markerRange;
  // Studs per px of a 640x360 screen at the theme range's read distance: a repaired (shorter) range sets only MaxDistance.
  const k = studsFor(1, theme.world.markerRange * WORLD.read);
  const lift = on ? on.lift : ABOVE + (H * k) / 2; // from the target's top to the anchor (alone: the marker's centre)
  const raise = on ? on.from / (H * k) + 0.5 : kit.opts.raise?.[n.at] ?? 0;
  const t = new Tree("BillboardGui", name, "Marker", worldRootProps("BillboardGui", {
    Size: [r5(W * k), 0, r5(H * k), 0], StudsOffsetWorldSpace: [0, r5(target.top - target.pos[1] + lift), 0], AlwaysOnTop: true, MaxDistance: range, SizeOffset: [0, r5(raise)],
  }, theme));
  Object.assign(t.get(name).attrs, { GaxiaKit_Spec: specJson(n), GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name });
  const fill = skin.fill("world");
  // The corner grows with the chip: its px at the read distance, as a share of the shorter side.
  for (const m of fill.mods) if (m.class === "UICorner" && m.props.CornerRadius[0] === 0) m.props.CornerRadius = [r5(m.props.CornerRadius[1] / Math.min(W, H)), 0];
  const chip = addPiece(t, name, "Frame", "Chip", "Marker/Chip", { Size: [1, 0, 1, 0], AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0] }, fill);
  padding(t, chip, { l: pad, r: pad, t: pad, b: pad }, W, H);
  const cw = W - 2 * pad, ch = H - 2 * pad;
  list(t, chip, { vertical: false, gap: GAP, along: cw, h: "Center", v: "Center" });
  t.mod(chip, "UISizeConstraint", { MaxSize: [CAP * W, CAP * H] });
  const texts = [];
  parts.forEach((p, i) => {
    const place = { Size: scaleOf(p.w, p.h, cw, ch), LayoutOrder: i + 1 };
    if (p.kind === "icon" && ASSET.test(n.icon)) {
      addPiece(t, chip, "ImageLabel", "Icon", "Marker/Icon", { ...place, Image: n.icon, ScaleType: "Fit", BackgroundTransparency: 1, BorderSizePixel: 0 });
    } else if (p.kind === "icon") {
      const id = addPiece(t, chip, "TextLabel", "Glyph", "Marker/Glyph", place, skin.text("title", "worldText", n.icon, { free: true }));
      texts.push({ path: id, studs: G * k });
    } else {
      const id = addPiece(t, chip, "TextLabel", "Label", "Marker/Label", place, skin.text("caption", "worldText", n.label, { free: true }));
      texts.push({ path: id, studs: p.size * k });
    }
  });
  const world = {
    path: `${target.attach}.${name}`, class: "BillboardGui", kind: "Marker", anchor: [target.pos[0], target.top + lift, target.pos[2]], studs: [W * k, H * k], canvas: [W, H], capPx: [CAP * W, CAP * H], sizeOffset: [0, r5(raise)],
    maxDistance: range, far: range, alwaysOnTop: true,
    texts: texts.map((x) => ({ ...x, path: `${target.attach}.${x.path}` })), input: { has: false },
  };
  return { root: name, nodes: t.nodes, parent: target.attach, world };
}
