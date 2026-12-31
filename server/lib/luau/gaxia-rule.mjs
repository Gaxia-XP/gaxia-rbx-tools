/**
 * server/lib/luau/gaxia-rule.mjs
 * The library rule in the tools: every game built with gaxia-rbx-tools uses Gaxia
 * Packages (skills/gaxia-packages/SKILL.md, "The two rules"). The words alone were
 * skipped once by a session that followed a plan which didn't name Gaxia, and no tool
 * said so. So server.mjs asks this module before a call that writes scripts:
 *
 *   createGaxiaRule().before(command, payload, scope, send) -> { refuse } | { notice } | {}
 *
 * - The place has Gaxia (any version, the old Gaxia_Packages names too): nothing to say.
 * - It has none, and the call makes a new script: refused with GAXIA_MISSING, nothing written.
 * - It has none, and the call only changes scripts that are there (a fix in a game
 *   written without Gaxia): goes through with a notice.
 * - Someone recorded why this place works without it (script install_gaxia skip): goes
 *   through with the reason, which is saved in the place for every later session.
 * - The place can't be asked (an older plugin, studio_target "all"): goes through, and
 *   the result says that it wasn't checked.
 *
 * script lint and script sync add the same notice (server.mjs). Code that script run
 * executes can still make scripts unseen: script lint finds the place without Gaxia.
 */
import { itemPath, normScriptPath } from "./script-hashes.mjs";

/** The StringValue that holds why a place works without Gaxia. In ServerStorage, so clients never get it. */
export const SKIP_PATH = "ServerStorage.__NoGaxiaPackages";
const [SKIP_PARENT, SKIP_NAME] = SKIP_PATH.split(".");

const REMEMBER_MS = 10 * 60_000;
const ASK_MS = 15_000;
const NEXT = [
  "A new game: call script install_gaxia, then repeat this call, using Gaxia for every job it covers (the gaxia-packages skill).",
  "A game that already has its own code without Gaxia: ask the user whether to install it for the new parts. Nobody there to answer: leave this part open and put the question first in your report.",
  "Only when the user said not to use Gaxia here, or this is a throwaway test place and no game: script install_gaxia skip=\"<the user's words, or what the place is for>\", then repeat this call, and say in your report that Gaxia isn't used.",
];

/**
 * What the place holds: {state: "present" | "missing"}, {state: "skipped", reason}
 * or {state: "unknown", why}.
 */
export async function gaxiaState(send) {
  const status = await send("gaxia_status", {}, ASK_MS);
  if (!status || status.error || typeof status.installed !== "boolean") return { state: "unknown", why: String(status?.error ?? "no answer") };
  if (status.installed) return { state: "present" };
  const reason = await skipReason(send);
  return reason === null ? { state: "missing" } : { state: "skipped", reason };
}

async function skipReason(send) {
  const r = await send("inspect", { paths: [SKIP_PATH], properties: ["Value"] }, ASK_MS);
  const item = r?.items?.[0];
  if (!item || item.exists === false) return null;
  return String(item.props?.Value ?? "") || "no reason given";
}

/** What a result says about a place's Gaxia, or null when it has it. */
export function gaxiaNotice(s) {
  if (s.state === "missing") {
    return { code: "GAXIA_MISSING", notice: "This place has no Gaxia Packages, the main library of every game built with gaxia-rbx-tools. Tell the user, and settle it before you write a new script (that is refused): script install_gaxia, or script install_gaxia skip=\"<the user's words>\" when the user doesn't want it here." };
  }
  if (s.state === "skipped") {
    return { code: "GAXIA_SKIPPED", reason: s.reason, notice: "This place works without Gaxia Packages for the reason recorded in it. Say so in your report. If the reason no longer holds, script install_gaxia puts Gaxia in." };
  }
  if (s.state === "unknown") {
    return { code: "GAXIA_NOT_CHECKED", notice: `Whether this place has Gaxia Packages couldn't be checked (${s.why}). Check it yourself: explore find for __GaxPkgs in ReplicatedStorage.` };
  }
  return null;
}

const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript"]);
const listOf = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const classOf = (spec) => spec?.class ?? spec?.className ?? spec?.ClassName;

/**
 * The script instances in a spec tree (instance create, ui build), as paths. Told by
 * class, not by Source: an empty script made first would turn the next script write
 * into a change of a script that is there.
 */
function scriptSpecs(specs, parent, defaults) {
  const out = [];
  const walk = (spec, at, fallback) => {
    if (!spec || typeof spec !== "object") return;
    const cls = classOf(spec) ?? fallback;
    const path = `${at}.${spec.name ?? cls ?? "?"}`;
    if (SCRIPT_CLASSES.has(cls)) out.push(path);
    for (const child of listOf(spec.children)) walk(child, path);
  };
  for (const spec of listOf(specs)) walk(spec, spec?.parent ?? defaults?.parent ?? parent, defaults?.class);
  return out;
}

/** The scripts a call may make, as paths, in the place already or not. */
function scriptsIn(command, payload) {
  if (command === "script_write") return listOf(payload.items).filter((i) => i && typeof i === "object" && typeof i.source === "string").map(itemPath);
  if (command === "instance_create") return scriptSpecs(payload.items, payload.parent ?? "Workspace", payload.defaults);
  if (command === "ui_build") return scriptSpecs(payload.tree, payload.parent ?? "StarterGui");
  return [];
}

/** Those that aren't there yet. instance create always makes a new one, whatever is at the path. */
async function newScripts(command, paths, send) {
  if (command === "instance_create" || !paths.length) return paths;
  const r = await send("inspect", { paths, properties: ["Name"] }, ASK_MS);
  return paths.filter((_, i) => r?.items?.[i]?.exists === false).map(normScriptPath);
}

export function createGaxiaRule({ now = Date.now } = {}) {
  // Studio -> { at, missing }: what it answered. Missing only quiets the notice on edits:
  // a new script always asks again, so an install by anyone is seen at once.
  const seen = new Map();

  return {
    async before(command, payload, scope, send) {
      const paths = scriptsIn(command, payload);
      if (command !== "script_edit" && !paths.length) return {};
      const known = seen.get(scope);
      if (known && now() - known.at < REMEMBER_MS && !(known.missing && command !== "script_edit")) return {};
      const s = scope === "all" ? { state: "unknown", why: "the call goes to every Studio at once" } : await gaxiaState(send);
      const notice = gaxiaNotice(s);
      if (s.state === "missing") {
        const fresh = await newScripts(command, paths, send);
        if (fresh.length) {
          return { refuse: {
            ok: false,
            code: "GAXIA_MISSING",
            error: "Nothing was written: this place has no Gaxia Packages, and every game built with gaxia-rbx-tools uses it as its main library. A plan or brief that doesn't name it is no reason to leave it out; only the user's own word is.",
            new_scripts: fresh.slice(0, 20),
            next: NEXT,
          } };
        }
      }
      if (s.state !== "unknown") seen.set(scope, { at: now(), missing: s.state === "missing" });
      return notice ? { notice } : {};
    },
    /** `result` with the notice beside it, when something was written. */
    with(result, { notice }) {
      return notice && result && typeof result === "object" && !Array.isArray(result) && !result.error ? { ...result, gaxia: notice } : result;
    },
    /** After an install or a skip: the next write asks the place again. */
    forget() {
      seen.clear();
    },
  };
}

/** script install_gaxia skip: records in the place why it works without Gaxia. */
export async function skipGaxia(reason, { send, today = new Date().toISOString().slice(0, 10) }) {
  const s = await gaxiaState(send);
  if (s.state === "unknown") return { ok: false, step: "status", error: s.why };
  if (s.state === "present") return { ok: false, code: "GAXIA_PRESENT", error: "This place already has Gaxia packages, so there is nothing to skip. Nothing was changed; use the Gaxia that is there." };
  const properties = { Value: `${reason.slice(0, 500)} (${today})` };
  const r = s.state === "skipped"
    ? await send("instance_set", { items: [{ path: SKIP_PATH, properties }] })
    : await send("instance_create", { items: [{ class: "StringValue", name: SKIP_NAME, parent: SKIP_PARENT, properties }] });
  if (!r || r.error || !(r.updated > 0 || r.created?.length > 0)) {
    return { ok: false, error: `couldn't record the reason in ${SKIP_PATH}: ${r?.error ?? (r?.errors ?? ["no answer"]).join("; ")}` };
  }
  return {
    ok: true,
    status: "skipped",
    reason: properties.Value,
    recorded_at: SKIP_PATH,
    next: "New scripts can be written now. Say in your report that this game doesn't use Gaxia Packages and why. script install_gaxia puts Gaxia in later and removes this record.",
  };
}

/** Removes the skip record after an install. True when there was one. */
export async function clearSkip(send) {
  if ((await skipReason(send)) === null) return false;
  const r = await send("instance_delete", { paths: [SKIP_PATH] });
  return !!r && !r.error;
}
