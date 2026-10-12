/**
 * server/lib/uikit/world.mjs
 * Judge world GUIs (BillboardGui, SurfaceGui) the way players see them: text
 * height on a 640x360 screen at the farthest distance it shows, footprint,
 * overlap from sample cameras around every adornee, clickability, and range.
 * The plugin measures (kit_check); this file decides. Kit-built GUIs pass by
 * construction; the same checks judge anyone's world GUIs in `uikit check`.
 *
 * A GUI is described by:
 *   {path, class, kind?, anchor:[x,y,z], px?:[w,h], studs?:[w,h], capPx?:[w,h], sizeOffset?:[x,y],
 *    corners?:[[x,y,z]x4], normal?:[x,y,z], maxDistance, far, alwaysOnTop,
 *    texts:[{path, px?|studs?}], input?:{has, underPlayerGui, adornee}}
 * px: a billboard sized in pixels; studs: one sized in studs (capPx: its content stops at that many px, centred);
 * corners and normal:
 * a SurfaceGui's face. far: the distance its text must read at (MaxDistance, or a
 * sign's read_distance: the plugin reads the kit's GaxiaKit_ReadDistance, else takes a quarter of MaxDistance). A
 * text's height is px on screen (pixel billboards) or studs.
 *
 * world_hidden: a billboard that doesn't show from both WORLD.views distances (MaxDistance under the far one, or drawn
 * off a 640x360 screen from the near one, aimed at its anchor); a sign whose MaxDistance is under the far one (0 is no
 * limit).
 *
 * world_close (opts.close, the kit's own descriptors only: Studio's don't report a cap): a billboard in studs drawn
 * bigger than its footprint share of a 1920x1080 screen from WORLD.close.d studs.
 *
 * Overlap is judged between neighbours (anchors within WORLD.near studs) seen
 * side by side (about the same depth from the camera), such as two NPCs next to
 * each other. One GUI well behind another is ordinary depth: the nearer one
 * reads, and any two GUIs line up that way from some angle.
 */
import { FOV, gap, textPx, project, sampleCameras } from "./geometry.mjs";

export const WORLD = Object.freeze({
  screen: { w: 640, h: 360 },
  minPx: 12, // world text on 640x360 at its far distance
  gap: 4, // px between two neighbouring world GUIs' rects, from any sample camera
  near: 16, // studs: GUIs whose anchors are this close are neighbours (farther ones line up from some angle anyway)
  depth: 0.25, // two GUIs are side by side for a camera when their depths differ by at most this share of the nearer
  footprint: { Nameplate: [0.35, 0.15], Marker: [0.2, 0.2] }, // of the 640x360 screen
  range: { Nameplate: 80, Marker: 200, Sign: 60 }, // a sign: at least this (4 x its read distance when more)
  read: 0.125, // a billboard sized in studs reads at this share of its MaxDistance (round 2: a quarter cut nameplates off at 40 studs)
  minRange: 40, // studs: no repair shows a world GUI out to less (fix round 3: H02's tags were cut to 10 studs, gone at 12)
  views: [12, 40], // studs: a billboard shows from both (world_hidden); the bench's world captures stand there
  close: { d: 12, screen: { w: 1920, h: 1080 } }, // world_close: a studs billboard seen from this near on this screen
});

const f0 = (n) => n.toFixed(0);
const kindOf = (g) => g.kind ?? (g.class === "SurfaceGui" ? "Sign" : g.alwaysOnTop ? "Marker" : "Nameplate");
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Where `g` draws on the screen of camera `cam` ({pos, look, fov, w, h}), or null when it doesn't show. */
export function screenRect(g, cam) {
  if (g.class === "SurfaceGui") {
    if (g.maxDistance > 0 && dist(cam.pos, g.anchor) > g.maxDistance) return null;
    const toCam = [cam.pos[0] - g.anchor[0], cam.pos[1] - g.anchor[1], cam.pos[2] - g.anchor[2]];
    if (toCam[0] * g.normal[0] + toCam[1] * g.normal[1] + toCam[2] * g.normal[2] <= 0) return null;
    const ps = g.corners.map((p) => project(cam, p));
    if (ps.some((p) => !p)) return null;
    const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
    const depth = project(cam, g.anchor)?.depth ?? Math.min(...ps.map((p) => p.depth));
    return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys), depth };
  }
  if (dist(cam.pos, g.anchor) > g.maxDistance) return null;
  const c = project(cam, g.anchor);
  if (!c) return null;
  let w, h;
  if (g.px) [w, h] = g.px;
  else {
    const f = cam.h / 2 / Math.tan(((cam.fov ?? FOV) / 2) * (Math.PI / 180));
    [w, h] = [(g.studs[0] * f) / c.depth, (g.studs[1] * f) / c.depth];
  }
  const [sx, sy] = g.sizeOffset ?? [0, 0];
  const x = c.x + sx * w, y = c.y - sy * h;
  // A capped billboard's content stops at capPx, centred where the whole billboard is.
  if (g.capPx) [w, h] = [Math.min(w, g.capPx[0]), Math.min(h, g.capPx[1])];
  return { l: x - w / 2, t: y - h / 2, r: x + w / 2, b: y + h / 2, depth: c.depth };
}

/** Are two drawn GUIs at about the same depth from the camera (rather than one behind the other)? */
const sideBySide = (ra, rb) => Math.abs(ra.depth - rb.depth) <= WORLD.depth * Math.min(ra.depth, rb.depth);

/**
 * How far to lift billboard `b` (SizeOffset Y, in its own heights) so it clears `a`
 * by WORLD.gap from every sample camera around either. A neighbour nearer the
 * camera draws lower, so its own height isn't always enough.
 */
export function raiseFor(a, b, { screen = WORLD.screen, around = [a.anchor, b.anchor] } = {}) {
  let need = 0;
  for (const at of around) {
    for (const c of sampleCameras(at)) {
      const cam = { ...c, fov: FOV, w: screen.w, h: screen.h };
      const ra = screenRect(a, cam), rb = screenRect({ ...b, sizeOffset: [0, 0] }, cam);
      if (!ra || !rb || !sideBySide(ra, rb) || rb.r + WORLD.gap <= ra.l || ra.r + WORLD.gap <= rb.l) continue;
      need = Math.max(need, (rb.b - ra.t + WORLD.gap) / (rb.b - rb.t));
    }
  }
  return need;
}

/** @returns {{code: string, path: string, detail: string}[]} */
export function checkWorld(guis, { screen = WORLD.screen, close = false } = {}) {
  const issues = [];
  const add = (code, path, detail) => issues.push({ code, path, detail });
  for (const g of guis) {
    const kind = kindOf(g);
    if (g.class === "BillboardGui" && !(g.maxDistance < Infinity)) {
      add("world_no_limit", g.path, `MaxDistance is infinite; a ${kind.toLowerCase()} needs about ${WORLD.range[kind] ?? 60} studs`);
    }
    if (g.input?.has && !(g.input.underPlayerGui && g.input.adornee)) {
      add("world_input", g.path, "it has buttons but players can't click it outside PlayerGui; put it in StarterGui with Adornee set to the part");
    }
    if ((g.class === "BillboardGui" || g.maxDistance > 0) && g.maxDistance < WORLD.minRange) {
      add("world_hidden", g.path, `not shown from ${WORLD.views[1]} studs (MaxDistance ${f0(g.maxDistance)})`);
    } else if (g.class === "BillboardGui") {
      const d = WORLD.views[0];
      const r = screenRect(g, { pos: [g.anchor[0], g.anchor[1], g.anchor[2] + d], look: g.anchor, fov: FOV, w: screen.w, h: screen.h });
      if (r && !(r.r > 0 && r.l < screen.w && r.b > 0 && r.t < screen.h)) add("world_hidden", g.path, `drawn off the screen from ${d} studs (SizeOffset ${(g.sizeOffset ?? [0, 0]).join(", ")})`);
    }
    const fp = WORLD.footprint[kind];
    if (close && fp && g.studs) {
      const { d, screen: s } = WORLD.close;
      const r = screenRect(g, { pos: [g.anchor[0], g.anchor[1], g.anchor[2] + d], look: g.anchor, fov: FOV, w: s.w, h: s.h });
      if (r && (r.r - r.l > fp[0] * s.w + 1e-6 || r.b - r.t > fp[1] * s.h + 1e-6)) {
        add("world_close", g.path, `${f0(r.r - r.l)}x${f0(r.b - r.t)} px from ${d} studs on ${s.w}x${s.h} covers more than ${fp[0] * 100}% x ${fp[1] * 100}% of the screen`);
      }
    }
    if (fp && g.px && (g.px[0] > fp[0] * screen.w + 1e-6 || g.px[1] > fp[1] * screen.h + 1e-6)) {
      add("world_footprint", g.path, `${f0(g.px[0])}x${f0(g.px[1])} px covers more than ${fp[0] * 100}% x ${fp[1] * 100}% of a ${screen.w}x${screen.h} screen (${f0(fp[0] * screen.w)}x${f0(fp[1] * screen.h)} px)`);
    }
    for (const t of g.texts ?? []) {
      // Pixel text keeps its size at any distance; text in studs reads at the GUI's far distance.
      const far = g.class === "BillboardGui" ? g.far * WORLD.read : g.far;
      const px = t.px ?? textPx(t.studs, far, screen.h);
      const where = t.px !== undefined ? "at any distance" : `at ${f0(far)} studs`;
      if (px < WORLD.minPx - 1e-6) add("world_text_small", t.path, `${px.toFixed(1)} px ${where} on ${screen.w}x${screen.h}; world text needs ${WORLD.minPx} px`);
    }
  }
  // Overlap, from cameras around every GUI.
  const seen = new Set();
  for (const g of guis) {
    for (const c of sampleCameras(g.anchor)) {
      const cam = { ...c, fov: FOV, w: screen.w, h: screen.h };
      const shown = [];
      for (const o of guis) {
        const r = screenRect(o, cam);
        if (r && r.r > 0 && r.l < screen.w && r.b > 0 && r.t < screen.h) shown.push({ o, r });
      }
      for (let i = 0; i < shown.length; i++) {
        for (let j = i + 1; j < shown.length; j++) {
          if (dist(shown[i].o.anchor, shown[j].o.anchor) > WORLD.near || !sideBySide(shown[i].r, shown[j].r)) continue;
          const d = gap(shown[i].r, shown[j].r);
          if (d >= WORLD.gap) continue;
          const [a, b] = [shown[i].o.path, shown[j].o.path].sort();
          const key = `${a}|${b}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const seenFrom = dist(cam.pos, g.anchor);
          issues.push({ code: "world_overlap", path: a, other: b, distance: seenFrom, around: g.anchor, detail: `${d < 0 ? "overlaps" : `is ${d.toFixed(1)} px from`} ${b} seen from ${f0(seenFrom)} studs away; keep ${WORLD.gap} px` });
        }
      }
    }
  }
  return issues;
}
