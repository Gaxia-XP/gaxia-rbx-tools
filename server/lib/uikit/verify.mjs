/**
 * server/lib/uikit/verify.mjs
 * The checks `ui lint` runs in Studio, predicted from layout.mjs, so the
 * compiler can prove a tree on all seven screens before anything is built.
 * The spacing rules (crowded, near_edge, lopsided) mirror the plugin's pure
 * helpers case for case; the plugin's measurement stays the ground truth.
 */
import { gap, contains, union, grow } from "./geometry.mjs";
import { layout, isGuiObject, isText } from "./layout.mjs";

// listGap and listFloor: the closest that siblings of one list or grid may sit when each draws its own fill or stroke (A1).
export const SPACING = Object.freeze({ gap: 12, floor: 4, touch: 4, breakOut: 0.25, listGap: 6, listFloor: 2 });

/** The plugin's SCREEN_PRESETS, in its order. */
export const SCREENS = Object.freeze([
  { name: "phone_small", w: 640, h: 360 },
  { name: "phone", w: 749, h: 368 },
  { name: "tablet", w: 1024, h: 768 },
  { name: "tablet_large", w: 1366, h: 1024 },
  { name: "desktop", w: 1280, h: 720 },
  { name: "desktop_hd", w: 1920, h: 1080 },
  { name: "vr", w: 687, h: 678 },
]);

/** Codes that fail a build; anything else is a note. */
export const FAILING = Object.freeze(["text_overflow", "off_screen", "overlap", "small_target", "low_contrast", "crowded", "near_edge", "lopsided"]);

const f0 = (n) => n.toFixed(0);
const meets = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
function clipped(a, by) {
  if (!a) return null;
  const r = { l: Math.max(a.l, by.l), t: Math.max(a.t, by.t), r: Math.min(a.r, by.r), b: Math.min(a.b, by.b) };
  return r.l < r.r && r.t < r.b ? r : null;
}

/** Two sibling blocks as drawn: the gap when closer than minGap, else null (also when nested or overlapping on purpose). */
export function crowdedGap(a, b, minGap) {
  if (contains(a, b) || contains(b, a)) return null;
  const g = gap(a, b);
  if (g >= minGap) return null;
  const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
  const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  const w = Math.min(a.r - a.l, b.r - b.l);
  const h = Math.min(a.b - a.t, b.b - b.t);
  if (ox >= SPACING.breakOut * w && oy >= SPACING.breakOut * h) return null;
  return g;
}

/**
 * How drawn element `d` meets a box it sits in (box, box less an Inner stroke, box plus an Outer stroke); null when fine.
 * `scroll`: the box is a scrolling window and this is its ScrollingDirection; the sides along it don't count, since
 * scrolled content runs under them.
 */
export function nearEdge(box, inner, outer, d, touch, minGap, scroll = "") {
  const same = (a, b) => Math.abs(a.l - b.l) <= 1 && Math.abs(a.t - b.t) <= 1 && Math.abs(a.r - b.r) <= 1 && Math.abs(a.b - b.b) <= 1;
  if (same(d, box) || same(d, inner) || same(d, outer)) return null;
  const w = d.r - d.l, h = d.b - d.t;
  const spansX = d.l < box.r && d.r > box.l, spansY = d.t < box.b && d.b > box.t;
  const sides = [
    { name: "left", axis: "X", inside: d.l - inner.l, past: outer.l - d.l, size: w, spans: spansY, clear: outer.l - d.r },
    { name: "top", axis: "Y", inside: d.t - inner.t, past: outer.t - d.t, size: h, spans: spansX, clear: outer.t - d.b },
    { name: "right", axis: "X", inside: inner.r - d.r, past: d.r - outer.r, size: w, spans: spansY, clear: d.l - outer.r },
    { name: "bottom", axis: "Y", inside: inner.b - d.b, past: d.b - outer.b, size: h, spans: spansX, clear: d.t - outer.b },
  ].filter((s) => !scroll.includes(s.axis));
  for (const s of sides) {
    if (s.clear >= 0) return s.clear < minGap ? `sits ${f0(s.clear)} px beside its ${s.name} edge (keep ${f0(minGap)} px)` : null;
  }
  for (const s of sides) {
    // Studio lays out in whole px; a layout's float noise (3.9976 px for 4) isn't a touch.
    if (!s.spans || s.inside >= touch - 0.01) continue;
    if (s.inside >= 0) return `touches the ${s.name} edge from inside (${f0(s.inside)} px): keep ${f0(touch)} px inside, or break out by ${SPACING.breakOut * 100}% of its size`;
    if (s.past < SPACING.breakOut * s.size) {
      return `grazes the ${s.name} edge (${f0(s.past)} px past it, ${Math.floor((100 * s.past) / Math.max(s.size, 1))}% of its size): move it ${f0(touch)} px inside, or break out by ${SPACING.breakOut * 100}%`;
    }
  }
  return null;
}

/** Padding problems of a drawn box: one side empty, uneven opposite paddings, a wide bar under half full. */
export function paddingIssues(inner, content, minGap, band) {
  const found = [];
  const w = inner.r - inner.l, h = inner.b - inner.t;
  const L = content.l - inner.l, R = inner.r - content.r, T = content.t - inner.t, B = inner.b - content.b;
  if (Math.max(L, R) > 0.25 * w && Math.abs(L - R) > 0.12 * w) found.push(`${f0(L)} px empty on the left, ${f0(R)} px on the right of ${f0(w)} px`);
  if (Math.max(T, B) > 0.3 * h && Math.abs(T - B) > 0.15 * h) found.push(`${f0(T)} px empty above, ${f0(B)} px below of ${f0(h)} px`);
  const even = (a, b, size, axis) => {
    if (a >= 0 && b >= 0 && Math.max(a, b) < 0.25 * size && Math.abs(a - b) > Math.max(minGap / 2, 0.4 * Math.max(a, b))) found.push(`${axis} padding ${f0(a)} / ${f0(b)} px`);
  };
  even(L, R, w, "left/right");
  even(T, B, h, "top/bottom");
  if (found.length === 0 && !band && w > 2 * h && content.r - content.l < 0.5 * w) {
    found.push(`the content fills ${Math.floor((100 * (content.r - content.l)) / w)}% of the width`);
  }
  return found;
}

/**
 * The lint checks on one laid-out tree.
 * @param {object[]} nodes   one root's nodes
 * @param {object} out       layout(nodes, ...)
 * @param {{w:number,h:number}} screen  the screen (ScreenGui) or canvas (world GUIs)
 * @param {{minGap?:number, touch?:number, world?:boolean}} opts  world GUIs set their own minimums and skip screen-only checks
 * @returns {{code:string, id:string, detail:string}[]}
 */
export function checkView(nodes, out, screen, opts = {}) {
  const issues = [];
  const add = (code, id, detail) => issues.push({ code, id, detail });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map();
  for (const n of nodes) {
    if (n.parent && out.rects.has(n.id) && isGuiObject(n)) {
      if (!kids.has(n.parent)) kids.set(n.parent, []);
      kids.get(n.parent).push(n);
    }
  }
  const childrenOf = (id) => kids.get(id) ?? [];
  const modOf = (id, cls) => nodes.find((m) => m.parent === id && m.class === cls);
  const strokes = new Map();
  for (const m of nodes) {
    if (m.class !== "UIStroke") continue;
    if (!strokes.has(m.parent)) strokes.set(m.parent, []);
    strokes.get(m.parent).push(m);
  }
  const rootNode = nodes.find((n) => !n.parent);
  const root = rootNode.class === "ScreenGui" ? nodes.find((n) => n.parent === rootNode.id && n.name === "Screen") ?? rootNode : rootNode;
  const area = { l: 0, t: 0, r: screen.w, b: screen.h };
  const minGap = opts.minGap ?? Math.max(SPACING.floor, (SPACING.gap * screen.h) / 1080);
  const listGap = Math.max(SPACING.listFloor, (SPACING.listGap * screen.h) / 1080);
  const touch = opts.touch ?? Math.max(SPACING.touch, (SPACING.touch * screen.h) / 1080);
  const rectOf = (id) => out.rects.get(id);
  const widthOf = (id) => rectOf(id).r - rectOf(id).l;

  // Every UIStroke counts: a button may outline its box and its text at once, and a frame may stack strokes.
  function strokeOf(id) {
    const n = byId.get(id);
    const out = { outer: 0, inner: 0, around: 0 };
    for (const s of strokes.get(id) ?? []) {
      if (s.props.Enabled === false || (s.props.Transparency ?? 0) >= 1) continue;
      const th = s.props.Thickness ?? 1;
      const mode = s.props.ApplyStrokeMode ?? "Contextual";
      const where = s.props.BorderStrokePosition ?? "Outer";
      if (isText(n) && mode !== "Border") out.around = Math.max(out.around, th);
      else if (where === "Inner") out.inner = Math.max(out.inner, th);
      else if (where === "Center") {
        out.outer = Math.max(out.outer, th / 2);
        out.inner = Math.max(out.inner, th / 2);
      } else out.outer = Math.max(out.outer, th);
    }
    return out;
  }
  const drawsBox = (id) => {
    const n = byId.get(id);
    const st = strokeOf(id);
    return n.props.BackgroundTransparency !== undefined ? n.props.BackgroundTransparency < 0.95 || st.outer > 0 || st.inner > 0 : isGuiObject(n);
  };
  // The ink: the line box less the empty band above the caps and below the baseline (18% each), unless the text has descenders.
  function glyphs(id, optical) {
    const t = out.text.get(id);
    const line = t.ink, h = line.b - line.t;
    const descends = !optical && /[gjpqy,;Q_]/.test(t.text);
    return grow({ l: line.l, t: line.t + 0.18 * h, r: line.r, b: line.t + (descends ? 1 : 0.82) * h }, t.stroke ?? 0);
  }
  function drawnSelf(id, optical) {
    const n = byId.get(id);
    const box = rectOf(id);
    let acc = drawsBox(id) ? grow(box, strokeOf(id).outer) : null;
    if ((n.class === "ImageLabel" || n.class === "ImageButton") && n.props.Image && (n.props.ImageTransparency ?? 0) < 0.95) {
      let img = box;
      if (n.props.ScaleType === "Fit") {
        const side = Math.min(box.r - box.l, box.b - box.t), cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2;
        img = { l: cx - side / 2, t: cy - side / 2, r: cx + side / 2, b: cy + side / 2 };
      }
      acc = union(acc, img);
    }
    if (isText(n)) acc = union(acc, glyphs(id, optical));
    return acc;
  }
  const clips = (id) => byId.get(id).class === "ScrollingFrame" || byId.get(id).props.ClipsDescendants === true;
  const memo = [new Map(), new Map()];
  function drawnTree(id, optical) {
    const slot = memo[optical ? 1 : 0];
    if (slot.has(id)) return slot.get(id);
    let acc = drawnSelf(id, optical);
    const window = clips(id) ? rectOf(id) : null;
    for (const c of childrenOf(id)) {
      const r = drawnTree(c.id, optical);
      acc = union(acc, window ? clipped(r, window) : r);
    }
    slot.set(id, acc);
    return acc;
  }
  function inScroll(id) {
    for (let a = byId.get(id).parent; a; a = byId.get(a)?.parent) if (byId.get(a)?.class === "ScrollingFrame") return true;
    return false;
  }
  function cutOff(id) {
    const box = rectOf(id);
    if (!contains(area, box)) return true;
    for (let a = byId.get(id).parent; a && a !== root.id; a = byId.get(a).parent) {
      if (clips(a) && !contains(rectOf(a), box)) return true;
    }
    return false;
  }

  const visible = nodes.filter((n) => out.rects.has(n.id) && isGuiObject(n) && n.id !== root.id);
  // Screen-only checks, as lintView runs them.
  for (const n of visible) {
    const r = rectOf(n.id);
    const t = out.text.get(n.id);
    if (t && t.size === null) add("text_overflow", n.id, `"${t.text.slice(0, 40)}" doesn't fit ${f0(r.r - r.l)}x${f0(r.b - r.t)} px`);
    if (opts.world) continue;
    if ((n.class === "TextButton" || n.class === "ImageButton" || n.class === "TextBox") && Math.min(r.r - r.l, r.b - r.t) < 44 - 1e-6) { // r - l loses ~1e-13 to float error
      add("small_target", n.id, `${f0(r.r - r.l)}x${f0(r.b - r.t)} px; touch targets need 44 px`);
    }
    if (!inScroll(n.id) && (r.l < -2 || r.t < -2 || r.r > screen.w + 2 || r.b > screen.h + 2)) {
      add("off_screen", n.id, `at ${f0(r.l)},${f0(r.t)} size ${f0(r.r - r.l)}x${f0(r.b - r.t)} on a ${screen.w}x${screen.h} screen`);
    }
  }
  if (!opts.world) {
    const interactive = (n) => n.class === "TextButton" || n.class === "ImageButton" || n.class === "TextBox";
    const parentsOfButtons = new Set(visible.filter(interactive).map((n) => n.parent));
    for (const p of parentsOfButtons) {
      if (modOf(p, "UIListLayout") || modOf(p, "UIGridLayout")) continue;
      const bs = childrenOf(p).filter(interactive);
      for (let i = 0; i < bs.length; i++) {
        for (let j = i + 1; j < bs.length; j++) {
          const a = rectOf(bs[i].id), b = rectOf(bs[j].id);
          if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) add("overlap", bs[i].id, `overlaps ${bs[j].name}`);
        }
      }
    }
  }

  // Spacing as drawn (crowded, near_edge, lopsided).
  const parents = [root, ...visible];
  for (const p of parents) {
    const listed = !opts.world && Boolean(modOf(p.id, "UIListLayout") || modOf(p.id, "UIGridLayout"));
    const ks = [];
    for (const c of childrenOf(p.id)) {
      const r = drawnTree(c.id, false);
      if (r && meets(r, area)) ks.push({ c, r });
    }
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const need = listed && drawsBox(ks[i].c.id) && drawsBox(ks[j].c.id) ? listGap : minGap;
        const g = crowdedGap(ks[i].r, ks[j].r, need);
        if (g !== null) add("crowded", ks[i].c.id, `${f0(g)} px from ${ks[j].c.name} as drawn; keep ${f0(need)} px, or overlap on purpose by ${SPACING.breakOut * 100}%`);
      }
    }
    if (p.id === root.id || !drawsBox(p.id) || widthOf(p.id) <= 24) continue;
    const st = strokeOf(p.id);
    const box = rectOf(p.id);
    const inner = grow(box, -st.inner), outer = grow(box, st.outer);
    if (isText(p)) {
      const ink = glyphs(p.id, false);
      for (const k of ks) {
        const g = crowdedGap(k.r, ink, minGap);
        if (g !== null) add("crowded", k.c.id, `${f0(g)} px from ${p.name}'s text as drawn; keep ${f0(minGap)} px`);
      }
      const msg = nearEdge(box, inner, outer, ink, touch, minGap);
      if (msg) add("near_edge", p.id, `its text ${msg}`);
    }
    if (p.class === "ScrollingFrame" || cutOff(p.id)) continue;
    let content = isText(p) ? glyphs(p.id, true) : null;
    for (const k of ks) {
      const o = drawnTree(k.c.id, true), r = k.r;
      const breaks = outer.l - r.l >= SPACING.breakOut * (r.r - r.l) || r.r - outer.r >= SPACING.breakOut * (r.r - r.l)
        || outer.t - r.t >= SPACING.breakOut * (r.b - r.t) || r.b - outer.b >= SPACING.breakOut * (r.b - r.t);
      content = union(content, breaks ? clipped(o, box) : o);
    }
    if (content) {
      const parentNode = byId.get(p.parent);
      const band = parentNode && out.rects.has(parentNode.id) && isGuiObject(parentNode) && widthOf(p.id) >= 0.9 * widthOf(parentNode.id);
      const found = paddingIssues(inner, content, minGap, band);
      if (found.length) add("lopsided", p.id, `${found.join("; ")}: centre the content or size the box to it`);
    }
  }
  // Near-miss edges: each drawn element against every box it sits in.
  for (const g of visible) {
    let r = drawnSelf(g.id, false);
    for (let a = g.parent; r && a && a !== root.id; a = byId.get(a).parent) if (clips(a)) r = clipped(r, rectOf(a));
    if (!r || !meets(r, area)) continue;
    for (let a = g.parent; a; a = byId.get(a)?.parent) {
      const an = byId.get(a);
      if (!an || !out.rects.has(a) || !isGuiObject(an)) break;
      if (drawsBox(a) && widthOf(a) > 24) {
        const st = strokeOf(a);
        const box = rectOf(a);
        const scroll = an.class === "ScrollingFrame" ? an.props.ScrollingDirection ?? "XY" : "";
        const msg = nearEdge(box, grow(box, -st.inner), grow(box, st.outer), r, touch, minGap, scroll);
        if (msg) {
          add("near_edge", g.id, `${an.name}: ${msg}`);
          break;
        }
      }
      if (a === root.id) break;
    }
  }
  return issues;
}

/** The window frame of a Panel root (its "Panel/Panel" node), or null for a root that has none (the HUD). */
const windowOf = (nodes) => nodes.find((n) => n.attrs?.GaxiaKit === "Panel/Panel") ?? null;

/**
 * Kit-only: Studio's lint sees one ScreenGui at a time, so two windows of one build drawn over each other pass it.
 * Lay each Panel root out on every screen and report window_overlap for each pair at the same DisplayOrder whose
 * windows (box and outer stroke) sit closer than the spacing gap. The finding is on the later root and names the other.
 * @param {object[]} roots  compiled roots ({kind, path, nodes})
 */
export function checkScreenRoots(roots, screens = SCREENS) {
  const wins = roots.filter((r) => r.kind === "screen").map((r) => ({ r, w: windowOf(r.nodes), order: r.nodes[0].props.DisplayOrder ?? 0 })).filter((x) => x.w);
  const byKey = new Map();
  for (const s of screens) {
    const minGap = Math.max(SPACING.floor, (SPACING.gap * s.h) / 1080);
    const drawn = wins.map((x) => {
      const out = layout(x.r.nodes, s);
      return out.drawn.get(x.w.id) ?? out.rects.get(x.w.id);
    });
    for (let j = 1; j < wins.length; j++) {
      for (let i = 0; i < j; i++) {
        if (wins[i].order !== wins[j].order || gap(drawn[i], drawn[j]) >= minGap) continue;
        const key = `${wins[j].r.path}|${wins[i].r.path}`;
        if (!byKey.has(key)) byKey.set(key, { code: "window_overlap", path: wins[j].r.path, detail: `its window covers or crowds ${wins[i].r.path}'s window (both are shown at once)`, screens: [] });
        byKey.get(key).screens.push(s.name);
      }
    }
  }
  return [...byKey.values()];
}

const BUTTONS = new Set(["TextButton", "ImageButton"]);
const REPEATED = new Set(["ItemGrid/Card", "ItemGrid/Row"]); // a grid card or a ledger row: items that scroll by design
const repeated = (n) => REPEATED.has(n.attrs?.GaxiaKit) || /^ListRow\//.test(n.attrs?.GaxiaKit ?? "");

/**
 * Kit-only: Studio's lint never judges what sits under a ScrollingFrame's window. Lay each screen root out on every
 * screen, scrolled to the top, and per ScrollingFrame report scroll_hidden for a Button wholly or partly under the
 * window (not part of a repeated item: a grid card, a ledger row, a ListRow) and cut_item for a grid card or ledger row
 * whose drawn content (boxes and text ink) the window's bottom edge cuts (one wholly under it is fine: it scrolls; so is
 * a clear sliver of a row). A window that holds Buttons only is a menu that scrolls: its Buttons are its items. A window
 * that fills a page (UIFlexItem Fill: After Hours' ledger well) takes the rest, so a part row there is its scroll cue
 * (A2 §2), not a cut item; so is a part row of cards at their grid's largest size (they stopped growing so a big screen
 * shows more, 12b).
 * @param {object[]} roots  compiled roots ({kind, container, path, nodes})
 */
export function checkScrollWindows(roots, screens = SCREENS) {
  const byKey = new Map();
  for (const r of roots.filter((x) => x.kind === "screen")) {
    const byId = new Map(r.nodes.map((n) => [n.id, n]));
    /** The ancestors of `id` up to its nearest ScrollingFrame: that frame, and whether one is a Button or a repeated item. */
    const lineOf = (id) => {
      let button = false, item = repeated(byId.get(id));
      for (let p = byId.get(id).parent; p; p = byId.get(p)?.parent) {
        const a = byId.get(p);
        if (!a) break;
        if (a.class === "ScrollingFrame") return { sf: p, button, item };
        button ||= BUTTONS.has(a.class);
        item ||= repeated(a);
      }
      return null;
    };
    const lines = new Map(r.nodes.filter(isGuiObject).map((n) => [n.id, lineOf(n.id)]).filter(([, l]) => l));
    // A window that holds Buttons only (and the frames that lay them out) is a menu that scrolls.
    const menu = new Map();
    for (const [id, l] of lines) {
      const n = byId.get(id);
      if (!BUTTONS.has(n.class) && !l.button && n.class !== "Frame") menu.set(l.sf, false);
      else if (!menu.has(l.sf)) menu.set(l.sf, true);
    }
    const kidsOf = new Map();
    for (const n of r.nodes) if (n.parent) kidsOf.set(n.parent, [...(kidsOf.get(n.parent) ?? []), n.id]);
    const fills = (sf) => r.nodes.some((m) => m.parent === sf && m.class === "UIFlexItem" && m.props.FlexMode === "Fill");
    /** The largest width of a cell of the grid that lays out node `n`, or Infinity. */
    const cellMax = (n) => {
      const grid = r.nodes.find((m) => m.parent === n.parent && m.class === "UIGridLayout");
      const sc = grid && r.nodes.find((m) => m.parent === grid.id && m.class === "UISizeConstraint");
      return sc?.props.MaxSize?.[0] ?? Infinity;
    };
    for (const s of screens) {
      const out = layout(r.nodes, s);
      /** What node `id` and its descendants draw: boxes (with their outer strokes) and text ink. */
      const ink = (id) => [id, ...(kidsOf.get(id) ?? [])].reduce((acc, k) => {
        if (k !== id) return union(acc, ink(k));
        return union(union(acc, out.drawn.get(k) ?? null), out.text.get(k)?.ink ?? null);
      }, null);
      for (const [id, l] of lines) {
        const n = byId.get(id), sf = byId.get(l.sf);
        const w = out.rects.get(l.sf), b = out.rects.get(id);
        if (!w || !b) continue;
        const flag = (code, detail) => {
          const key = `${code}|${id}`;
          if (!byKey.has(key)) byKey.set(key, { code, path: `${r.container ?? "StarterGui"}.${id}`, detail, screens: [] });
          byKey.get(key).screens.push(s.name);
        };
        if (BUTTONS.has(n.class) && !l.item && !menu.get(l.sf) && b.b > w.b + 0.5) {
          flag("scroll_hidden", b.t >= w.b - 0.5 ? `is under ${sf.name}'s window at scroll 0: the player can't see it without scrolling` : `is cut by ${sf.name}'s window at scroll 0 (${f0(b.b - w.b)} of ${f0(b.b - b.t)} px hidden)`);
        }
        if (!REPEATED.has(n.attrs?.GaxiaKit) || fills(l.sf) || b.r - b.l >= cellMax(n) - 0.5 || !(b.t < w.b - 0.5 && b.b > w.b + 0.5)) continue;
        const d = ink(id);
        if (d && d.t < w.b - 0.5 && d.b > w.b + 0.5) flag("cut_item", `is cut by ${sf.name}'s window at scroll 0 (${f0(d.b - w.b)} of ${f0(d.b - d.t)} px of it hidden)`);
      }
    }
  }
  return [...byKey.values()];
}

/** Lay a ScreenGui tree out on every screen and merge its issues, each listing the screens it shows on. */
export function checkScreenRoot(nodes, screens = SCREENS) {
  const byKey = new Map();
  for (const s of screens) {
    const out = layout(nodes, s);
    for (const i of checkView(nodes, out, s)) {
      const key = `${i.code}|${i.id}`;
      if (!byKey.has(key)) byKey.set(key, { ...i, screens: [] });
      byKey.get(key).screens.push(s.name);
    }
  }
  return [...byKey.values()];
}
