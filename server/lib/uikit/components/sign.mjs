/**
 * server/lib/uikit/components/sign.mjs
 * Sign: a SurfaceGui on one face of a part, its canvas the face times
 * PixelsPerStud. Text is sized from read_distance so that it shows at least
 * 12 px on a 640x360 screen from there (0.75 studs at 16 studs); the title is
 * a step bigger. The sign shows out to 4 x read_distance.
 *
 * Canvas axes per face were measured in Studio (probe notes, World GUIs):
 * Front and Back X x Y, Left and Right Z x Y, Top and Bottom Z x X.
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { FOV } from "../geometry.mjs";
import { addPiece, scaleOf, padding, list, worldRootProps } from "./kit.mjs";
import { specJson } from "./panel.mjs";
import { WORLD } from "../world.mjs";

const AXIS = { x: 0, y: 1, z: 2 };
export const FACES = Object.freeze({
  Front: { normal: [0, 0, -1], canvas: ["x", "y"] },
  Back: { normal: [0, 0, 1], canvas: ["x", "y"] },
  Right: { normal: [1, 0, 0], canvas: ["z", "y"] },
  Left: { normal: [-1, 0, 0], canvas: ["z", "y"] },
  Top: { normal: [0, 1, 0], canvas: ["z", "x"] },
  Bottom: { normal: [0, -1, 0], canvas: ["z", "x"] },
});
const TITLE_STEP = 1.35; // the title's size over the lines'
const MAX_TEXT = 100; // Roblox's largest TextSize

/** Studs of text that show `px` on the 640x360 screen from `d` studs. */
export const studsFor = (px, d) => (px * 2 * d * Math.tan(((FOV / 2) * Math.PI) / 180)) / WORLD.screen.h;

/** rot is CFrame:GetComponents' rotation (row-major 3x3): world = pos + R * local. */
function toWorld(pos, rot, v) {
  return [0, 1, 2].map((i) => pos[i] + rot[3 * i] * v[0] + rot[3 * i + 1] * v[1] + rot[3 * i + 2] * v[2]);
}

/** The face's centre, outward normal and corners in world space. */
export function faceGeometry(target, face) {
  const f = FACES[face];
  const half = target.size.map((s) => s / 2);
  const a = f.normal.findIndex((x) => x !== 0);
  const [u, v] = [0, 1, 2].filter((i) => i !== a);
  const centre = [0, 0, 0];
  centre[a] = f.normal[a] * half[a];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => {
    const p = [...centre];
    p[u] = su * half[u];
    p[v] = sv * half[v];
    return toWorld(target.pos, target.rot, p);
  });
  const normal = toWorld([0, 0, 0], target.rot, f.normal);
  return { centre: toWorld(target.pos, target.rot, centre), normal, corners };
}

export function compileSign(n, target, kit) {
  const { theme, skin } = kit;
  const f = FACES[n.face];
  const fw = target.size[AXIS[f.canvas[0]]], fh = target.size[AXIS[f.canvas[1]]];
  const d = n.read_distance;
  let pps = theme.world.pixelsPerStud, L, T;
  for (;;) {
    L = Math.ceil(studsFor(WORLD.minPx, d) * pps) + 1;
    T = Math.ceil(L * TITLE_STEP);
    if (T <= MAX_TEXT) break;
    pps = Math.floor((pps * MAX_TEXT) / (T + 1));
  }
  const W = fw * pps, H = fh * pps;
  const pad = Math.ceil(0.4 * L), gap = Math.ceil(0.25 * L);
  const lines = n.lines ?? [];
  const rows = [{ role: "title", text: n.title, size: T, at: `${n.at}.title` }, ...lines.map((s, i) => ({ role: "body", text: s, size: L, at: `${n.at}.lines[${i}]` }))];
  const room = W - 2 * pad;
  for (const r of rows) {
    if (kit.width(r.role, r.text, r.size) > room) {
      const chars = Array.from(r.text);
      let k = chars.length;
      while (k > 1 && kit.width(r.role, chars.slice(0, k).join(""), r.size) > room) k--;
      kit.error(r.at, `"${r.text}" is too wide for the ${n.face} face (${fw} studs) read from ${d} studs`, `shorten it to at most ${k} characters, or use a smaller read_distance`);
    }
  }
  const need = rows.reduce((s, r) => s + kit.line(r.size), 0) + gap * (rows.length - 1) + 2 * pad;
  if (need > H) {
    kit.error(n.at, `the ${n.face} face is ${fh} studs (${Math.floor(H)} px) tall and the text needs ${Math.ceil(need)} px read from ${d} studs`, "use fewer lines, a smaller read_distance, or a taller part");
  }

  const name = n.name ?? "Sign";
  const range = kit.opts.range?.[n.at] ?? 4 * d;
  const t = new Tree("SurfaceGui", name, "Sign", worldRootProps("SurfaceGui", {
    Face: n.face, PixelsPerStud: pps, AlwaysOnTop: false, MaxDistance: range,
  }, theme));
  Object.assign(t.get(name).attrs, { GaxiaKit_Spec: specJson(n), GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name });
  const board = addPiece(t, name, "Frame", "Board", "Sign/Board", { Size: [1, 0, 1, 0] }, skin.fill("sign"));
  padding(t, board, { l: pad, r: pad, t: pad, b: pad }, W, H);
  const cw = W - 2 * pad, ch = H - 2 * pad;
  list(t, board, { vertical: true, gap, along: ch, h: "Center", v: "Center" });
  const texts = rows.map((r, i) => {
    const color = r.role === "title" ? "signText" : "signTextDim";
    const id = addPiece(t, board, "TextLabel", i === 0 ? "Title" : `Line${i}`, i === 0 ? "Sign/Title" : "Sign/Line",
      { Size: scaleOf(cw, kit.line(r.size), cw, ch), LayoutOrder: i + 1 }, skin.text(r.role, color, r.text, { size: r.size }));
    return { path: `${target.attach}.${id}`, studs: r.size / pps };
  });
  const g = faceGeometry(target, n.face);
  const world = {
    path: `${target.attach}.${name}`, class: "SurfaceGui", kind: "Sign", anchor: g.centre, normal: g.normal, corners: g.corners,
    maxDistance: range, far: d, alwaysOnTop: false, texts, input: { has: false }, canvas: [W, H],
  };
  return { root: name, nodes: t.nodes, parent: target.attach, world };
}
