/**
 * server/lib/uikit/components/marker.mjs
 * Marker: a pixel-sized BillboardGui 3 studs above its target that shows
 * through walls (AlwaysOnTop) out to 200 studs: a glyph, a short label, or
 * both side by side on a world chip, within 20% x 20% of a 640x360 screen.
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { addPiece, scaleOf, padding, list, r5, worldRootProps } from "./kit.mjs";
import { specJson } from "./panel.mjs";
import { WORLD } from "../world.mjs";

const PAD = 5; // px around the chip's content
const GAP = 6; // px between the glyph and the label
const ASSET = /^rbxassetid:\/\//;
export const ABOVE = 3; // studs above the target's top

function chipOf(n, kit, G, L) {
  const parts = [];
  if (n.icon) parts.push({ kind: "icon", w: ASSET.test(n.icon) ? G : kit.width("title", n.icon, G), h: kit.line(G) });
  if (n.label) parts.push({ kind: "label", w: kit.width("caption", n.label, L), h: kit.line(L), size: L });
  const innerW = parts.reduce((s, p) => s + p.w, 0) + GAP * (parts.length - 1);
  const innerH = Math.max(...parts.map((p) => p.h));
  const H = Math.ceil(innerH + 2 * PAD);
  return { parts, H, W: Math.max(H, Math.ceil(innerW + 2 * PAD)) };
}

export function compileMarker(n, target, kit) {
  const { theme, skin } = kit;
  const G = theme.world.glyph;
  const name = n.name ?? "Marker";
  const [fw, fh] = WORLD.footprint.Marker;
  const maxW = fw * WORLD.screen.w, maxH = fh * WORLD.screen.h;
  // Lower the label a step at a time, never under the world floor, until the chip fits a phone screen.
  let L = theme.world.label, c = chipOf(n, kit, G, L);
  while (c.W > maxW && n.label && L - 2 >= WORLD.minPx) c = chipOf(n, kit, G, (L -= 2));
  if (L < theme.world.label && c.W <= maxW) kit.fixed.push(`${name}: label at ${L} px so the marker fits a phone screen`);
  const { parts, W, H } = c;
  if (W > maxW || H > maxH) kit.error(n.at, `the marker is ${W}x${H} px and may cover ${maxW}x${maxH} px of a 640x360 screen`, "shorten the label, or drop the icon");

  const raise = kit.opts.raise?.[n.at] ?? 0, range = kit.opts.range?.[n.at] ?? theme.world.markerRange;
  const t = new Tree("BillboardGui", name, "Marker", worldRootProps("BillboardGui", {
    Size: [0, W, 0, H], StudsOffsetWorldSpace: [0, r5(target.top - target.pos[1] + ABOVE), 0], AlwaysOnTop: true, MaxDistance: range, SizeOffset: [0, r5(raise)],
  }, theme));
  Object.assign(t.get(name).attrs, { GaxiaKit_Spec: specJson(n), GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name });
  const chip = addPiece(t, name, "Frame", "Chip", "Marker/Chip", { Size: [1, 0, 1, 0] }, skin.fill("world"));
  padding(t, chip, { l: PAD, r: PAD, t: PAD, b: PAD }, W, H);
  const cw = W - 2 * PAD, ch = H - 2 * PAD;
  list(t, chip, { vertical: false, gap: GAP, along: cw, h: "Center", v: "Center" });
  const texts = [];
  parts.forEach((p, i) => {
    const place = { Size: scaleOf(p.w, p.h, cw, ch), LayoutOrder: i + 1 };
    if (p.kind === "icon" && ASSET.test(n.icon)) {
      addPiece(t, chip, "ImageLabel", "Icon", "Marker/Icon", { ...place, Image: n.icon, ScaleType: "Fit", BackgroundTransparency: 1, BorderSizePixel: 0 });
    } else if (p.kind === "icon") {
      const id = addPiece(t, chip, "TextLabel", "Glyph", "Marker/Glyph", place, skin.text("title", "worldText", n.icon, { size: G }));
      texts.push({ path: id, px: G });
    } else {
      const id = addPiece(t, chip, "TextLabel", "Label", "Marker/Label", place, skin.text("caption", "worldText", n.label, { size: p.size }));
      texts.push({ path: id, px: p.size });
    }
  });
  const world = {
    path: `${target.attach}.${name}`, class: "BillboardGui", kind: "Marker", anchor: [target.pos[0], target.top + ABOVE, target.pos[2]], px: [W, H], sizeOffset: [0, r5(raise)],
    maxDistance: range, far: range, alwaysOnTop: true,
    texts: texts.map((x) => ({ ...x, path: `${target.attach}.${x.path}` })), input: { has: false },
  };
  return { root: name, nodes: t.nodes, parent: target.attach, world };
}
