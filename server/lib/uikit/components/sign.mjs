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

const READ_MIN = 6; // studs: the nearest a sign reads from before the kit asks for shorter text

/**
 * The sign's sizes read from `d` studs in `cols` columns of lines, or the first thing that doesn't fit: the
 * lines at the smallest size that reads 12 px from d, the title 1.35 times that or less (never under the lines).
 */
function planAt(d, cols, n, fw, fh, theme, kit) {
  let pps = theme.world.pixelsPerStud, L, T;
  for (;;) {
    L = Math.ceil(studsFor(WORLD.minPx, d) * pps) + 1;
    T = Math.ceil(L * TITLE_STEP);
    if (T <= MAX_TEXT) break;
    pps = Math.floor((pps * MAX_TEXT) / (T + 1));
  }
  const W = fw * pps, H = fh * pps;
  const pad = Math.ceil(0.4 * L), gap = Math.ceil(0.25 * L), colGap = L;
  const lines = n.lines ?? [];
  const room = W - 2 * pad, colW = (room - (cols - 1) * colGap) / cols;
  while (T > L && kit.width("title", n.title, T) > room) T--;
  const problems = [];
  const tooWide = (role, text, size, w, at) => {
    if (kit.width(role, text, size) <= w) return;
    const chars = Array.from(text);
    let k = chars.length;
    while (k > 1 && kit.width(role, chars.slice(0, k).join(""), size) > w) k--;
    problems.push({ at, problem: `"${text}" is too wide for the ${n.face} face (${fw} studs) read from ${d} studs`, fix: `shorten it to at most ${k} characters` });
  };
  tooWide("title", n.title, T, room, `${n.at}.title`);
  lines.forEach((s, i) => tooWide("body", s, L, colW, `${n.at}.lines[${i}]`));
  const perCol = Math.ceil(lines.length / cols);
  const rows = 1 + perCol;
  const need = kit.line(T) + perCol * kit.line(L) + gap * (rows - 1) + 2 * pad;
  if (need > H) problems.push({ at: n.at, problem: `the ${n.face} face is ${fh} studs (${Math.floor(H)} px) tall and the text needs ${Math.ceil(need)} px read from ${d} studs`, fix: "use fewer lines, or a taller part" });
  return { d, cols, pps, L, T, W, H, pad, gap, colGap, colW, perCol, problems };
}

export function compileSign(n, target, kit) {
  const { theme, skin } = kit;
  const f = FACES[n.face];
  const fw = target.size[AXIS[f.canvas[0]]], fh = target.size[AXIS[f.canvas[1]]];
  const lines = n.lines ?? [];
  // The largest read distance, down to READ_MIN, at which every line fits; two columns when one won't.
  let plan = null;
  for (let d = n.read_distance; d >= Math.min(READ_MIN, n.read_distance) && !plan; d -= 0.5) {
    for (const cols of lines.length >= 4 ? [1, 2] : [1]) {
      const p = planAt(d, cols, n, fw, fh, theme, kit);
      if (!p.problems.length) {
        plan = p;
        break;
      }
    }
  }
  const fitted = Boolean(plan);
  if (!plan) {
    plan = planAt(Math.min(READ_MIN, n.read_distance), 1, n, fw, fh, theme, kit);
    for (const e of plan.problems) kit.error(e.at, e.problem, e.fix);
  }
  const { d, cols, pps, L, T, W, H, pad, gap, colGap, colW, perCol } = plan;
  if (fitted && (d < n.read_distance || cols > 1)) {
    kit.fixed.push(`${n.name ?? "Sign"}: reads from ${d} studs${cols > 1 ? " in two columns" : ""} so every line fits the ${n.face} face`);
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
  const texts = [];
  const text = (parent, pw, ph, i, s, role, size, order) => {
    const id = addPiece(t, parent, "TextLabel", i === 0 ? "Title" : `Line${i}`, i === 0 ? "Sign/Title" : "Sign/Line",
      { Size: scaleOf(pw, kit.line(size), pw, ph), LayoutOrder: order },
      skin.text(role, "signText", s, { size }));
    texts.push({ path: `${target.attach}.${id}`, studs: size / pps });
  };
  text(board, cw, ch, 0, n.title, "title", T, 1);
  if (cols === 1) lines.forEach((s, i) => text(board, cw, ch, i + 1, s, "body", L, i + 2));
  else {
    // Two columns side by side under the title, filled down the first, then the second.
    const colH = perCol * kit.line(L) + gap * (perCol - 1);
    const row = addPiece(t, board, "Frame", "Columns", "Sign/Columns", { Size: scaleOf(cw, colH, cw, ch), LayoutOrder: 2 }, skin.clear());
    list(t, row, { vertical: false, gap: colGap, along: cw, h: "Center", v: "Top" });
    for (let c = 0; c < cols; c++) {
      const col = addPiece(t, row, "Frame", `Column${c + 1}`, "Sign/Column", { Size: scaleOf(colW, colH, cw, colH), LayoutOrder: c + 1 }, skin.clear());
      list(t, col, { vertical: true, gap, along: colH, h: "Center", v: "Top" });
      lines.slice(c * perCol, (c + 1) * perCol).forEach((s, j) => text(col, colW, colH, c * perCol + j + 1, s, "body", L, j + 1));
    }
  }
  const g = faceGeometry(target, n.face);
  const world = {
    path: `${target.attach}.${name}`, class: "SurfaceGui", kind: "Sign", anchor: g.centre, normal: g.normal, corners: g.corners,
    maxDistance: range, far: d, alwaysOnTop: false, texts, input: { has: false }, canvas: [W, H],
  };
  return { root: name, nodes: t.nodes, parent: target.attach, world };
}
