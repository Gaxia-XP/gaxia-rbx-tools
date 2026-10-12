/**
 * server/lib/uikit/components/sign.mjs
 * Sign: a SurfaceGui on one face of a part, its canvas the face times
 * PixelsPerStud. Text is sized from read_distance so that it shows at least
 * 12 px on a 640x360 screen from there (0.75 studs at 16 studs); the title is
 * a step bigger. The sign shows out to 4 x read_distance, and at least
 * WORLD.range.Sign studs; its read distance is written on it
 * (GaxiaKit_ReadDistance), where the plugin judges its text. The theme's
 * layout.sign draws it plain, as a ledger or as a board (planAt).
 *
 * Canvas axes per face were measured in Studio (probe notes, World GUIs):
 * Front and Back X x Y, Left and Right Z x Y, Top and Bottom Z x X.
 */
import { Tree, KIT_VERSION } from "../nodes.mjs";
import { FOV } from "../geometry.mjs";
import { addPiece, scaleOf, padding, list, r5, worldRootProps } from "./kit.mjs";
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

const READ_NEAR = 6; // studs: the nearest a sign reads from before it reads from nearer still or drops its lines' emoji
const READ_MIN = 4; // studs: the nearest a sign reads from (12 px there); lines that still don't fit are left out

// A price list: two lines or more, every one ending in a number, optionally followed by one word of at most 8 letters
// ("Taffy 10", "Gummy Bear 8 Gems"). The rule is about the text's shape: the name and the price are drawn apart.
const PRICE = /^(.*\S)\s+(\d[\d,.]*(?:\s+[A-Za-z]{1,8})?)$/;
const DESCENDS = /[gjpqy,;Q_]/; // text whose ink reaches the bottom of its line box

/**
 * The px a pill keeps above and below a text line of `size` in `role` (the same both ways, so it looks centred) so the
 * drawn ink stays the touch inset (WORLD.gap) inside it: the ink sits 18% inside the line box, grown by its stroke,
 * and reaches the box's bottom when the text descends.
 */
function pillPad(kit, role, texts, size) {
  const need = WORLD.gap + kit.skin.textStrokePx(role);
  return texts.some((s) => DESCENDS.test(s)) ? Math.ceil(need) : Math.max(1, Math.ceil(need - 0.18 * kit.line(size)));
}

/** Each line as [name, price] when the lines are a price list, else null. */
export function priceRows(lines) {
  if (lines.length < 2) return null;
  const rows = lines.map((s) => PRICE.exec(s));
  return rows.every(Boolean) ? rows.map((m) => [m[1], m[2]]) : null;
}

/**
 * The sign's sizes read from `d` studs in `cols` columns of lines, or the first thing that doesn't fit: the
 * lines at the smallest size that reads 12 px from d, the title 1.35 times that or less (never under the lines).
 * The theme's layout.sign draws it: "plain" (centred lines), "ledger" (After Hours: title left, the subtitle as
 * a mono unit line, a tube, then indexed rows each with a rule under it) or "board" (Candy Night: the title on a
 * header pill). Every extra is sized from the lines' size L, so it reads the same from any distance.
 */
function planAt(d, cols, n, fw, fh, theme, kit, pills = true) {
  let pps = theme.world.pixelsPerStud, L, T;
  for (;;) {
    L = Math.ceil(studsFor(WORLD.minPx, d) * pps) + 1;
    T = Math.ceil(L * TITLE_STEP);
    if (T <= MAX_TEXT) break;
    pps = Math.floor((pps * MAX_TEXT) / (T + 1));
  }
  const kind = theme.layout?.sign ?? "plain";
  // A ledger with nothing under its title (no subtitle, no lines) is a plain sign: a title alone, centred, no tube.
  const ledger = kind === "ledger" && Boolean(n.subtitle || n.lines?.length), board = kind === "board";
  const W = fw * pps, H = fh * pps;
  // Inside the board's rim (stroke.sign, in screen px at the read distance, where 12 px are L - 1 canvas px) the text
  // keeps the touch inset, its stroke included.
  const rim = Math.round((kit.skin.innerPx("sign") * (L - 1)) / WORLD.minPx);
  const strokes = Math.max(...["title", "display", "body", "number"].map((r) => kit.skin.textStrokePx(r)));
  const pad = Math.max(Math.ceil(0.4 * L), rim ? rim + WORLD.gap + strokes : 0), gap = Math.max(WORLD.gap + 1, Math.ceil((ledger ? 0.12 : 0.25) * L)), colGap = L; // + 1: Scale rounding never draws it under
  const lines = n.lines ?? [];
  const prices = priceRows(lines);
  const room = W - 2 * pad, colW = (room - (cols - 1) * colGap) / cols;
  // The title: on a header pill (board) or a line of its own.
  const titleRole = board ? "display" : "title";
  const pillX = board ? Math.ceil(0.5 * L) : 0;
  while (T > L && kit.width(titleRole, n.title, T) > room - 2 * pillX) T--;
  const tp = board ? pillPad(kit, titleRole, [n.title], T) : 0;
  // Rows: an index (ledger), the line or the item's name, its price (a price list), a rule under it (ledger).
  const idxW = ledger ? kit.width("number", "00", L) : 0, idxGap = ledger ? Math.ceil(0.3 * L) : 0;
  // A price: a pill sized to it (board, when it fits) or a right-aligned value; the names keep the widest price's room.
  const priceRole = "number", pilled = board && Boolean(prices) && pills, pillX2 = pilled ? Math.ceil(0.4 * L) : 0;
  const priceWs = prices ? prices.map(([, p]) => kit.width(priceRole, p, L) + 2 * pillX2) : [];
  const priceW = prices ? Math.max(...priceWs) : 0;
  const pp = pilled ? pillPad(kit, priceRole, prices.map(([, p]) => p), L) : 0;
  const pillH = kit.line(L) + 2 * pp;
  const priceGap = prices ? Math.ceil(0.4 * L) : 0;
  const nameW = colW - idxW - idxGap - priceW - priceGap;
  const ruleH = ledger ? Math.max(1, Math.round(0.04 * L)) : 0;
  const rowH = Math.max(kit.line(L), pilled ? pillH : 0) + (ledger ? gap + ruleH : 0);
  const tubeH = ledger ? Math.max(2, Math.round(0.08 * L)) : 0;
  const problems = [];
  const tooWide = (role, text, size, w, at) => {
    if (kit.width(role, text, size) <= w) return;
    const chars = Array.from(text);
    let k = chars.length;
    while (k > 1 && kit.width(role, chars.slice(0, k).join(""), size) > w) k--;
    problems.push({ at, problem: `"${text}" is too wide for the ${n.face} face (${fw} studs) read from ${d} studs`, fix: `shorten it to at most ${k} characters` });
  };
  tooWide(titleRole, n.title, T, room - 2 * pillX, `${n.at}.title`);
  if (n.subtitle) tooWide(ledger ? "number" : "body", n.subtitle, L, room, `${n.at}.subtitle`);
  lines.forEach((s, i) => tooWide("body", prices ? prices[i][0] : s, L, nameW, `${n.at}.lines[${i}]`));
  const perCol = Math.ceil(lines.length / cols);
  // Under a pill (a box) at the top, a board whose lowest thing is a text line leaves the room the line's ink leaves
  // under it (18% of its box, as the eye sees it) above the content too, so the content sits centred as drawn.
  const lift = board && !pilled && (lines.length || n.subtitle) ? Math.round(0.18 * kit.line(L)) : 0;
  const blocks = [kit.line(T) + 2 * tp, ...(n.subtitle ? [kit.line(L)] : []), ...(ledger ? [tubeH] : []), ...(perCol ? [perCol * rowH + (perCol - 1) * gap] : [])];
  const need = blocks.reduce((s, h) => s + h, 0) + gap * (blocks.length - 1) + 2 * pad + lift;
  if (need > H) problems.push({ at: n.at, problem: `the ${n.face} face is ${fh} studs (${Math.floor(H)} px) tall and the text needs ${Math.ceil(need)} px read from ${d} studs`, fix: "use fewer lines, or a taller part" });
  return { d, cols, pps, L, T, W, H, pad, gap, colGap, colW, perCol, problems, kind, ledger, board, prices, rim, lift, titleRole, pillX, tp, idxW, idxGap, priceW, priceWs, pp, pillH, priceGap, pilled, pillX2, nameW, ruleH, rowH, tubeH };
}

/** Emoji (with their variation selectors, joiners and skin tones) and spaces at the start of a line. */
const LEAD_EMOJI = /^(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}\u{200D}]|\s)+/u;

export function compileSign(n, target, kit) {
  const { theme, skin } = kit;
  const asked = n;
  const f = FACES[n.face];
  const fw = target.size[AXIS[f.canvas[0]]], fh = target.size[AXIS[f.canvas[1]]];
  // The largest read distance, down to `lo`, at which every line fits; two columns when one won't. A board's price
  // pills go only when no distance fits them.
  const search = (m, lo) => {
    const count = (m.lines ?? []).length;
    for (const pills of [true, false]) {
      for (let d = m.read_distance; d >= Math.min(lo, m.read_distance); d -= 0.5) {
        for (const cols of count >= 4 ? [1, 2] : [1]) {
          const p = planAt(d, cols, m, fw, fh, theme, kit, pills);
          if (!p.problems.length) return p;
        }
      }
    }
    return null;
  };
  // A sign that doesn't fit first drops the emoji its lines start with (names and prices stay), before it asks for
  // fewer lines: told to cut lines, a model packed items into emoji-only lines and lost their names. Both are tried
  // down to READ_NEAR first, then down to READ_MIN.
  const bare = (n.lines ?? []).map((s) => s.replace(LEAD_EMOJI, ""));
  const stripped = bare.some((s, i) => s !== n.lines[i] && s.trim()) ? { ...n, lines: bare.map((s, i) => (s.trim() ? s : n.lines[i])) } : null;
  let plan = null;
  for (const lo of [READ_NEAR, READ_MIN]) {
    plan = search(n, lo);
    if (plan) break;
    plan = stripped && search(stripped, lo);
    if (plan) {
      kit.fixed.push(`${n.name ?? "Sign"}: the emoji at the start of its lines left out so every line fits the ${n.face} face`);
      n = stripped;
      break;
    }
  }
  // Lines that still don't fit go from the end, named in left_out (fix round 3: told "use fewer lines", models cut
  // rules silently). Only a title (and subtitle) that doesn't fit on its own is an error.
  let cut = false;
  for (let k = (n.lines ?? []).length - 1; !plan && k >= 0; k--) {
    const m = { ...n, lines: n.lines.slice(0, k) };
    plan = search(m, READ_MIN);
    if (plan) {
      kit.leftOut.push({ what: `lines ${n.lines.slice(k).map((s) => `"${s}"`).join(", ")}`, why: `they don't fit the ${n.face} face` });
      n = m;
      cut = true;
    }
  }
  const lines = n.lines ?? [];
  const fitted = Boolean(plan);
  if (!plan) {
    plan = planAt(Math.min(READ_MIN, n.read_distance), 1, { ...n, lines: [] }, fw, fh, theme, kit);
    for (const e of plan.problems) kit.error(e.at, e.problem, e.fix);
  }
  const { d, cols, pps, L, T, W, H, pad, gap, colGap, colW, perCol, ledger, board, prices, rowH } = plan;
  if (fitted && (d < n.read_distance || cols > 1)) {
    kit.fixed.push(`${n.name ?? "Sign"}: reads from ${d} studs${cols > 1 ? " in two columns" : ""} so ${cut ? "the rest fits" : "every line fits"} the ${n.face} face`);
  }
  if (fitted && board && prices && !plan.pilled) kit.fixed.push(`${n.name ?? "Sign"}: prices without their pills so every line fits the ${n.face} face`);
  const name = n.name ?? "Sign";
  const range = kit.opts.range?.[n.at] ?? Math.max(4 * d, WORLD.range.Sign);
  const t = new Tree("SurfaceGui", name, "Sign", worldRootProps("SurfaceGui", {
    Face: n.face, PixelsPerStud: pps, AlwaysOnTop: false, MaxDistance: range,
  }, theme));
  // GaxiaKit_ReadDistance: the plugin (kit_check) judges the sign's text there rather than at a quarter of its range.
  Object.assign(t.get(name).attrs, { GaxiaKit_Spec: specJson(asked), GaxiaKit_Version: KIT_VERSION, GaxiaKit_Theme: theme.name, GaxiaKit_ReadDistance: d });
  const fill = skin.fill("sign");
  // A rim (stroke.sign) is in px of the screen at the read distance, where 12 px are L - 1 canvas px.
  for (const m of fill.mods) if (m.class === "UIStroke") m.props.Thickness = plan.rim;
  const boardId = addPiece(t, name, "Frame", "Board", "Sign/Board", { Size: [1, 0, 1, 0] }, fill);
  padding(t, boardId, { l: pad, r: pad, t: pad + plan.lift, b: pad }, W, H);
  const cw = W - 2 * pad, ch = H - 2 * pad - plan.lift;
  list(t, boardId, { vertical: true, gap, along: ch, h: "Center", v: "Center" });
  const texts = [];
  const label = (parent, nm, tag, place, role, color, s, size, align) => {
    const id = addPiece(t, parent, "TextLabel", nm, tag, place, skin.text(role, color, s, { size, align }));
    texts.push({ path: `${target.attach}.${id}`, studs: size / pps });
    return id;
  };
  let order = 1;
  // The title: a line (left in a ledger) or on a header pill.
  if (board) {
    // At least 55% of the board's width: a narrower pill over short lines leaves the board looking empty (and lopsided).
    // Read from near (a small title), no wider than 1.8 times its title: a wide bar under half full is lopsided too.
    const tw = kit.width(plan.titleRole, n.title, T), ph = kit.line(T) + 2 * plan.tp, pw = Math.max(tw + 2 * plan.pillX, Math.min(0.55 * cw, 1.8 * tw));
    const pill = addPiece(t, boardId, "Frame", "TitlePill", "Sign/TitlePill", { Size: scaleOf(pw, ph, cw, ch), LayoutOrder: order++ }, skin.fill("banner"));
    label(pill, "Title", "Sign/Title", { Size: scaleOf(tw, kit.line(T), pw, ph), Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5] }, plan.titleRole, "text", n.title, T, "Center");
  } else {
    label(boardId, "Title", "Sign/Title", { Size: scaleOf(cw, kit.line(T), cw, ch), LayoutOrder: order++ }, "title", "signText", n.title, T, ledger ? "Left" : "Center");
  }
  if (n.subtitle) {
    label(boardId, "Subtitle", "Sign/Subtitle", { Size: scaleOf(cw, kit.line(L), cw, ch), LayoutOrder: order++ }, ledger ? "number" : "body", "signTextDim", n.subtitle, L, ledger ? "Left" : "Center");
  }
  if (ledger) addPiece(t, boardId, "Frame", "Tube", "Sign/Tube", { Size: scaleOf(cw, plan.tubeH, cw, ch), LayoutOrder: order++ }, skin.fill("rule"));
  // One line: as written (centred), or a row of its index, text or name, price and rule.
  const line = (parent, pw, ph, i, o) => {
    const s = lines[i];
    if (!ledger && !prices) return label(parent, `Line${i + 1}`, "Sign/Line", { Size: scaleOf(pw, kit.line(L), pw, ph), LayoutOrder: o }, "body", "signText", s, L, "Center");
    const row = addPiece(t, parent, "Frame", `Row${i + 1}`, "Sign/Row", { Size: scaleOf(pw, rowH, pw, ph), LayoutOrder: o }, skin.clear());
    // Texts centred down the row's line (the row is taller when a price pill is).
    const lh = kit.line(L), lineH = rowH - (ledger ? gap + plan.ruleH : 0), at = (x) => [r5(x / pw), 0, r5((lineH - lh) / 2 / rowH), 0];
    if (ledger) label(row, `Index${i + 1}`, "Sign/Index", { Size: scaleOf(plan.idxW, lh, pw, rowH), Position: at(0) }, "number", "signTextDim", String(i + 1).padStart(2, "0"), L, "Left");
    const x = plan.idxW + plan.idxGap;
    const textW = prices ? plan.nameW : pw - x;
    label(row, `Line${i + 1}`, "Sign/Line", { Size: scaleOf(textW, lh, pw, rowH), Position: at(x) }, "body", "signText", prices ? prices[i][0] : s, L, "Left");
    if (plan.pilled) {
      const w = plan.priceWs[i], h = plan.pillH;
      const pill = addPiece(t, row, "Frame", `Price${i + 1}Pill`, "Sign/PricePill", { Size: scaleOf(w, h, pw, rowH), Position: [1, 0, 0, 0], AnchorPoint: [1, 0] }, skin.fill("chip"));
      label(pill, `Price${i + 1}`, "Sign/Price", { Size: scaleOf(w - 2 * plan.pillX2, lh, w, h), Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5] }, "number", "chipText", prices[i][1], L, "Center");
    } else if (prices) {
      label(row, `Price${i + 1}`, "Sign/Price", { Size: scaleOf(plan.priceW, lh, pw, rowH), Position: [1, 0, at(0)[2], 0], AnchorPoint: [1, 0] }, "number", "signText", prices[i][1], L, "Right");
    }
    if (ledger) addPiece(t, row, "Frame", `Rule${i + 1}`, "Sign/Rule", { Size: scaleOf(pw, plan.ruleH, pw, rowH), Position: [0, 0, 1, 0], AnchorPoint: [0, 1] }, skin.fill("hairline"));
    return row;
  };
  if (cols === 1) lines.forEach((_, i) => line(boardId, cw, ch, i, order++));
  else {
    // Two columns side by side under the title, filled down the first, then the second.
    const colH = perCol * rowH + gap * (perCol - 1);
    const row = addPiece(t, boardId, "Frame", "Columns", "Sign/Columns", { Size: scaleOf(cw, colH, cw, ch), LayoutOrder: order++ }, skin.clear());
    list(t, row, { vertical: false, gap: colGap, along: cw, h: "Center", v: "Top" });
    for (let c = 0; c < cols; c++) {
      const col = addPiece(t, row, "Frame", `Column${c + 1}`, "Sign/Column", { Size: scaleOf(colW, colH, cw, colH), LayoutOrder: c + 1 }, skin.clear());
      list(t, col, { vertical: true, gap, along: colH, h: "Center", v: "Top" });
      for (let i = c * perCol; i < Math.min(lines.length, (c + 1) * perCol); i++) line(col, colW, colH, i, i - c * perCol + 1);
    }
  }
  const g = faceGeometry(target, n.face);
  const world = {
    path: `${target.attach}.${name}`, class: "SurfaceGui", kind: "Sign", anchor: g.centre, normal: g.normal, corners: g.corners,
    maxDistance: range, far: d, alwaysOnTop: false, texts, input: { has: false }, canvas: [W, H],
  };
  return { root: name, nodes: t.nodes, parent: target.attach, world };
}
