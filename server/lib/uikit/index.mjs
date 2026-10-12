/**
 * server/lib/uikit/index.mjs
 * `uikit`: build, check and retheme Roblox GUIs from a component spec. The
 * model picks components; the kit sets every number, proves the layout on the
 * seven screens, builds in one undo step, checks what Studio laid out, and
 * repairs (at most ROUNDS rounds) before it answers in the one reply format
 * (report.mjs). send(command, payload, timeoutMs) reaches the Studio this
 * call is pinned to; the plugin's kit_* ops are:
 *   kit_probe   {adornees, specs?} -> {theme, hud, targets: [...], specs?: [{path, found, spec}]}
 *   kit_build   {theme, roots}     -> {ok: true, made} | {ok: false, conflicts: [{path, edits}]}
 *   kit_check   {paths}            -> {asleep, screen: [findings], world: [GUI descriptors], checked, missing: [paths]}
 *   kit_retheme {theme, root}      -> {ok: true, made, kept: [{path, prop, now}], lost: [...]}
 */
import { validate } from "./validate.mjs";
import { loadTheme, listThemes } from "./theme.mjs";
import { describeCatalog } from "./catalog.mjs";
import { compile, buildOps, HUD_USES } from "./compile.mjs";
import { itemName } from "./components/hud.mjs";
import { checkScreenRoot, checkScreenRoots, checkScrollWindows } from "./verify.mjs";
import { checkWorld } from "./world.mjs";
import { repair } from "./fix.mjs";
import { reply, isFailing, KIT_ONLY } from "./report.mjs";
import { contentsOf, driftOf } from "./drift.mjs";

export const ROUNDS = 2;
const WAIT = { probe: 30_000, build: 120_000, check: 120_000 };

// What this server process remembers between builds (fix round 3): the theme a build passed that validated (a build
// that fails before kit_build stores none in the place; H05 spent two calls on no_theme; a theme passed, or one stored
// in the place, wins over it), and each root's last built spec, or its first asked one while none is built (drift.mjs).
const session = { theme: null, roots: new Map() };
/** Forget what earlier builds in this process left (tests). */
export function resetSession() {
  session.theme = null;
  session.roots.clear();
}

const specIssue = (e) => ({ code: "spec_error", path: e.at, say: e.problem, next: e.fix, ...(e.example ? { example: e.example } : {}) });
const studioIssue = (r, step) => ({ code: "studio", path: step, say: r?.error ?? `Studio didn't answer ${step}`, next: "check the connection with studio status, then call uikit again" });
const within = (paths, p) => p && paths.some((m) => p === m || p.startsWith(`${m}.`));

function conflictIssue(c) {
  const edits = c.edits ?? [];
  // The root itself has no GaxiaKit tag: a GUI made by hand that happens to have the kit's name.
  if (edits.some((e) => e.path === c.path && e.prop === "(added)")) {
    return { code: "exists", path: c.path, say: `${c.path} already exists and wasn't made by the kit`, next: "ask the user whether to replace it; only if they agree, build again with replace: true. Or give the new GUI another name" };
  }
  // A property edit is "<path>.<prop>"; an instance added or removed by hand is "<path> added|removed".
  const list = edits.slice(0, 5).map((e) => (e.prop.startsWith("(") ? `${e.path} ${e.prop.slice(1, -1)}` : `${e.path}.${e.prop}`)).join(", ");
  return {
    code: "exists", path: c.path,
    say: edits.length ? `${c.path} already exists, and a rebuild would lose ${edits.length} edit${edits.length > 1 ? "s" : ""} made by hand (${list})` : `${c.path} already exists`,
    next: edits.length ? "ask the user whether to drop those edits; only if they agree, build again with replace: true" : "build again with replace: true to rebuild it",
  };
}

function adorneesOf(spec) {
  const list = Array.isArray(spec) ? spec : [spec];
  return [...new Set(list.filter((n) => n && typeof n.adornee === "string" && n.adornee.trim()).map((n) => n.adornee.trim()))];
}

function themeOf(name) {
  if (!name) return { issue: { code: "no_theme", path: "theme", say: "this place has no kit theme yet", next: `pass theme: ${listThemes().join(" or ")} (the one whose DESIGN.md fits the game)` } };
  try {
    return { theme: loadTheme(name) };
  } catch (e) {
    return { issue: { code: "spec_error", path: "theme", say: e.message, next: `use one of ${listThemes().join(", ")}` } };
  }
}

/** A HUD item already built that `theme` refuses: what to add to this build to replace it. */
function hudItemIssue(raw, name, e, theme) {
  const field = e.at.replace(/^spec\.?/, "") || "item";
  return {
    code: "spec_error", path: "StarterGui.HUD",
    say: `the HUD already built holds ${raw.use} ${JSON.stringify(raw.text ?? raw.label)}; its ${field} ${e.problem} in ${theme.name}`,
    next: `${e.fix}: add it to this build with "name": "${name}" and the new ${field} (the same name replaces it)`,
    example: { ...raw, name },
  };
}

/**
 * The HUD already built, to merge this build's HUD items into: its items validated in `theme`,
 * except the ones this build replaces (same name), which stay as placeholders so they're replaced
 * in place. An unreadable spec, or an item the theme refuses, is an issue instead: never silently lost.
 */
function storedHud(json, added, theme, replace) {
  let items;
  try {
    items = JSON.parse(json);
  } catch {
    items = null;
  }
  if (!Array.isArray(items) || !items.every((x) => x && HUD_USES.has(x.use))) {
    if (replace) return { hud: [] };
    return { issues: [{ code: "exists", path: "StarterGui.HUD", say: "StarterGui.HUD already exists, and its GaxiaKit_Spec isn't readable, so the kit can't add to it", next: "ask the user whether to rebuild the HUD with only this build's items; only if they agree, build again with replace: true" }] };
  }
  const replaced = new Set(added.map(itemName));
  const hud = [], issues = [];
  items.forEach((raw, i) => {
    const name = itemName(raw);
    if (replaced.has(name)) return void hud.push({ use: raw.use, name });
    const v = validate(raw, theme);
    issues.push(...v.errors.map((e) => hudItemIssue(raw, name, e, theme)));
    if (!v.errors.length) hud.push({ ...v.nodes[0], at: `hud[${i}]` });
  });
  return issues.length ? { issues } : { hud };
}

const kitOnly = (i) => KIT_ONLY.includes(i.code);

/** What the kit's own predictors find on compiled roots (failing codes only), kit-only rules across roots included. */
export function predict(roots) {
  const out = [];
  for (const r of roots.filter((x) => x.kind === "screen")) {
    for (const i of checkScreenRoot(r.nodes)) out.push({ code: i.code, path: `${r.container}.${i.id}`, screens: i.screens, detail: i.detail });
  }
  out.push(...checkScreenRoots(roots), ...checkScrollWindows(roots));
  out.push(...checkWorld(roots.filter((x) => x.world).map((x) => x.world), { close: true }));
  return out.filter((i) => isFailing(i.code));
}

/**
 * Studio's findings on what this build made: screen lint, and world checks on every world GUI near ours. A capped
 * marker's scaled text is measured against the billboard at the edit camera's distance, where the cap may hold its chip
 * small: its text size is the kit's prediction (from studs), not Studio's (`capped`: the world paths with a capPx).
 */
function liveFindings(c, made, capped = []) {
  const world = checkWorld(c.world ?? []).filter((i) => (within(made, i.path) || within(made, i.other)) && !(i.code === "world_text_small" && within(capped, i.path)));
  return [...(c.screen ?? []), ...world].filter((i) => isFailing(i.code));
}

async function build(a, send, log) {
  if (a.spec === undefined || a.spec === null) {
    return reply({ issues: [{ code: "spec_error", path: "spec", say: "build needs a spec", next: 'pass spec: one component or a list, e.g. {"use": "Panel", "name": "Shop", "title": "Shop"} (uikit catalog lists them)' }] });
  }
  // What this build drops or moves since the last build of the same root: named in the reply once something is built.
  // A refused build is the baseline only for a root nothing was built for yet (H12: ten rules refused, then five).
  const now = contentsOf(a.spec), drift = driftOf(session.roots, now);
  for (const [k, r] of now) if (!session.roots.has(k)) session.roots.set(k, r);
  const probe = await send("kit_probe", { adornees: adorneesOf(a.spec) }, WAIT.probe);
  if (!probe || probe.error) return reply({ issues: [studioIssue(probe, "kit_probe")] });
  const remembered = !a.theme && !probe.theme && session.theme;
  const { theme, issue } = themeOf(a.theme ?? probe.theme ?? session.theme);
  if (issue) return reply({ issues: [issue] });
  const v = validate(a.spec, theme);
  if (v.errors.length) return reply({ issues: v.errors.map(specIssue) });
  if (a.theme) session.theme = theme.name;
  const targets = new Map((probe.targets ?? []).map((t) => [t.path, t]));
  // HUD items join the HUD already built, which this build then rebuilds.
  const added = v.nodes.filter((n) => HUD_USES.has(n.use));
  let hud = null;
  if (probe.hud && added.length) {
    const s = storedHud(probe.hud, added, theme, a.replace === true);
    if (s.issues) return reply({ issues: s.issues });
    hud = s.hud;
  }
  let opts = {}, made = [];
  const mine = new Set(), fixed = remembered ? [`theme ${theme.name}, from the last build`] : [];
  for (let round = 0; ; round++) {
    const { roots, kit } = compile(v.nodes, theme, { targets, hud, replace: a.replace === true, opts });
    if (kit.errors.length) return reply({ made, fixed, issues: kit.errors.map(specIssue) });
    const all = predict(roots);
    // Studio never reports a kit-only finding and repair has nothing for one: it goes to the reply after the live round.
    const predicted = all.filter((i) => !kitOnly(i)), only = all.filter(kitOnly);
    if (predicted.length && round < ROUNDS) {
      const r = repair(predicted, roots, kit, opts);
      if (r.changed) {
        opts = r.opts;
        fixed.push(...r.fixed);
        continue;
      }
    }
    const ops = buildOps(roots.map((r) => (mine.has(r.path) ? { ...r, replace: true } : r)), theme);
    const b = await send("kit_build", ops, WAIT.build);
    if (!b || b.error) return reply({ made, fixed, issues: [studioIssue(b, "kit_build")] });
    if (!b.ok) return reply({ made, fixed, issues: (b.conflicts ?? []).map(conflictIssue) });
    made = b.made;
    for (const p of made) mine.add(p);
    for (const [k, r] of now) session.roots.set(k, r);
    const notes = [...kit.fixed, ...fixed, ...drift.fixed], leftOut = [...kit.leftOut, ...drift.leftOut];
    const c = await send("kit_check", { paths: made }, WAIT.check);
    if (!c || c.error) return reply({ made, leftOut, fixed: notes, issues: [studioIssue(c, "kit_check")] });
    if (c.asleep) return reply({ made, leftOut, fixed: notes, asleep: true });
    const live = liveFindings(c, made, roots.filter((x) => x.world?.capPx).map((x) => x.world.path));
    // On the last round nothing is repaired: every failing finding reaches the reply.
    const r = live.length ? repair(live, roots, kit, opts, { last: round >= ROUNDS, world: c.world ?? [] }) : null;
    if (r?.changed) {
      opts = r.opts;
      fixed.push(...r.fixed);
      continue;
    }
    const out = reply({ made, leftOut, fixed: notes, issues: [...(r ? r.needs : []), ...only] });
    const bugs = out.issues.filter((i) => i.code === "kit_bug");
    if (bugs.length) log(`[uikit] kit_bug ${JSON.stringify({ theme: theme.name, spec: a.spec, bugs })}`);
    return out;
  }
}

async function check(a, send) {
  const c = await send("kit_check", { paths: a.path ? [a.path] : null }, WAIT.check);
  if (!c || c.error) return reply({ issues: [studioIssue(c, "kit_check")] });
  if (c.asleep) return reply({ asleep: true });
  // A path that doesn't resolve was checked by nobody: never a PASS.
  const missing = (c.missing ?? []).map((p) => ({ code: "spec_error", path: "path", say: `${p} doesn't exist`, next: "check the path with explore, then call uikit check again" }));
  // A path where nothing was linted or measured was checked by nobody either.
  if (a.path && !missing.length && !(c.checked > 0) && !(c.world ?? []).some((g) => within([a.path], g.path))) {
    return reply({ issues: [{ code: "spec_error", path: "path", say: `${a.path} has no GUI the kit can check (nothing shown at or under it)`, next: "check the path with explore: pass a ScreenGui, an enabled BillboardGui or SurfaceGui, or something inside one" }] });
  }
  // With a path, only what concerns it: findings at, under or above it, and overlaps with its neighbours.
  const concerns = (i) => !a.path || within([a.path], i.path) || within([i.path], a.path) || within([a.path], i.other);
  const found = [...(c.screen ?? []), ...checkWorld(c.world ?? [])].filter((i) => isFailing(i.code) && concerns(i));
  const out = reply({ issues: [...missing, ...found] });
  if (out.status === "PASS") out.tell_user = `Checked ${c.checked ?? 0} GUI objects: nothing to fix.`;
  return out;
}

async function retheme(a, send) {
  const { theme, issue } = themeOf(a.theme);
  if (issue) return reply({ issues: [issue] });
  if (!a.path) return reply({ issues: [{ code: "spec_error", path: "path", say: "retheme needs path", next: "pass path: a GUI the kit built, e.g. StarterGui.Shop" }] });
  const probe = await send("kit_probe", { adornees: [], specs: [a.path] }, WAIT.probe);
  if (!probe || probe.error) return reply({ issues: [studioIssue(probe, "kit_probe")] });
  const s = probe.specs?.[0];
  if (!s?.found) return reply({ issues: [{ code: "spec_error", path: "path", say: `${a.path} wasn't built by the kit (it has no GaxiaKit_Spec)`, next: "retheme moves kit-built GUIs only; build this one with uikit build instead" }] });
  let spec;
  try {
    spec = JSON.parse(s.spec);
  } catch {
    return reply({ issues: [{ code: "spec_error", path: "path", say: `${a.path}'s GaxiaKit_Spec isn't readable`, next: "rebuild it with uikit build and replace: true" }] });
  }
  const adornees = adorneesOf(spec);
  const found = adornees.length ? await send("kit_probe", { adornees }, WAIT.probe) : { targets: [] };
  if (!found || found.error) return reply({ issues: [studioIssue(found, "kit_probe")] });
  const v = validate(spec, theme);
  if (v.errors.length) return reply({ issues: v.errors.map((e) => ({ ...specIssue(e), next: `${e.fix} in a new build; ${theme.name} is stricter here` })) });
  const { roots, kit } = compile(v.nodes, theme, { targets: new Map((found.targets ?? []).map((t) => [t.path, t])), replace: true });
  if (kit.errors.length) return reply({ issues: kit.errors.map(specIssue) });
  const root = roots.find((r) => r.path === a.path) ?? roots[0];
  const r = await send("kit_retheme", { theme: theme.name, root: buildOps([root], theme).roots[0] }, WAIT.build);
  if (!r || r.error || !r.ok) return reply({ issues: [studioIssue(r, "kit_retheme")] });
  // Hand edits the plugin couldn't carry over (their path isn't in the new theme's tree).
  const lost = r.lost ?? [];
  const extra = { kept: r.kept ?? [], ...(lost.length ? { lost } : {}) };
  const c = await send("kit_check", { paths: r.made }, WAIT.check);
  if (!c || c.error) return reply({ made: r.made, leftOut: kit.leftOut, issues: [studioIssue(c, "kit_check")], extra });
  if (c.asleep) return reply({ made: r.made, leftOut: kit.leftOut, asleep: true, extra });
  const out = reply({ made: r.made, leftOut: kit.leftOut, fixed: kit.fixed, issues: liveFindings(c, r.made, root.world?.capPx ? [root.world.path] : []), extra });
  if (out.tell_user && lost.length) {
    const list = lost.slice(0, 5).map((e) => `${e.path}.${e.prop}`).join(", ");
    out.tell_user = out.tell_user.replace(/\.$/, `; dropped ${lost.length} hand edit${lost.length > 1 ? "s" : ""} ${theme.name} has no place for (${list}).`);
  }
  return out;
}

function catalog(a) {
  const { theme, issue } = themeOf(a.theme ?? "after-hours");
  if (issue) return { error: issue.say, next: issue.next };
  const all = describeCatalog(theme);
  const out = { ...all, limits_for: theme.name };
  if (!a.component) return out;
  const c = all.components.find((x) => x.use.toLowerCase() === String(a.component).toLowerCase());
  if (!c) return { error: `no component ${a.component}`, next: `use one of ${all.components.map((x) => x.use).join(", ")}` };
  return { ...c, zones: all.zones, themes: all.themes, limits_for: theme.name };
}

/**
 * Run one uikit action: catalog, build, check, retheme.
 * @param {object} deps  send(command, payload, timeoutMs) reaches the pinned Studio; log for kit_bug reports
 */
export async function runUikit(action, a = {}, { send, log = (m) => console.error(m) } = {}) {
  switch (action) {
    case "catalog": return catalog(a);
    case "build": return build(a, send, log);
    case "check": return check(a, send);
    case "retheme": return retheme(a, send);
    default: return { error: `uikit: unknown action ${action} (catalog, build, check, retheme)` };
  }
}
