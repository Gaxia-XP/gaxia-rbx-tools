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
import { payloadSources } from "./script-guard.mjs";

/** The StringValue that holds why a place works without Gaxia. In ServerStorage, so clients never get it. */
export const SKIP_PATH = "ServerStorage.__NoGaxiaPackages";
const [SKIP_PARENT, SKIP_NAME] = SKIP_PATH.split(".");

const REMEMBER_MS = 10 * 60_000;
const ASK_MS = 15_000;
const MAKES_SCRIPTS = new Set(["script_write", "instance_create", "ui_build"]);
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

/** The scripts a call would make, as paths; for script write only those not in the place yet. */
async function newScripts(command, payload, send) {
  if (!MAKES_SCRIPTS.has(command)) return [];
  if (command !== "script_write") return payloadSources(command, payload).sources.map((s) => s.path);
  const paths = payload.items.filter((item) => item && typeof item === "object" && typeof item.source === "string").map((item) => itemPath(item));
  if (!paths.length) return [];
  const r = await send("inspect", { paths, properties: ["Name"] }, ASK_MS);
  return paths.filter((_, i) => r?.items?.[i]?.exists === false).map(normScriptPath);
}

export function createGaxiaRule({ now = Date.now } = {}) {
  // Studio -> { at, missing }: what it answered. Missing only quiets the notice on edits:
  // a new script always asks again, so an install by anyone is seen at once.
  const seen = new Map();

  return {
    async before(command, payload, scope, send) {
      const writes = command === "script_write" || command === "script_edit"
        || (MAKES_SCRIPTS.has(command) && payloadSources(command, payload).sources.length > 0);
      if (!writes) return {};
      const known = seen.get(scope);
      if (known && now() - known.at < REMEMBER_MS && !(known.missing && command !== "script_edit")) return {};
      const s = scope === "all" ? { state: "unknown", why: "the call goes to every Studio at once" } : await gaxiaState(send);
      const notice = gaxiaNotice(s);
      if (s.state === "missing") {
        const fresh = await newScripts(command, payload, send);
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
