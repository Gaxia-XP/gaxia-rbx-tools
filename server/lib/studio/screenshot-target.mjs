// Which Studio window a `view screenshot` / `view diff` captures. The broker
// labels each Studio "<place name> #<first 4 chars of its studio id>" (plugin
// setStudioLabel), and Studio titles a place's window "<place name> - Roblox
// Studio" (a local file: "<folder path>/<place name> - Roblox Studio"), so the
// label of the Studio a call is routed to names its window.

import { normTarget } from "../broker/dispatch-routing.mjs";

// A capture doesn't need the broker, so it waits on it only briefly.
const RESOLVE_TIMEOUT_MS = 3_000;

// "DEV #bfa6" -> "DEV". A suffix cut short by the 80-char label cap is dropped
// too. null for a missing or empty label.
export function studioPlaceName(label) {
  if (typeof label !== "string") return null;
  const name = label.replace(/ #[^\s#]{0,8}$/, "").trim();
  return name || null;
}

// `promise`, or `fallback` if it rejects or takes longer than `ms`.
function within(promise, ms, fallback) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); });
  return Promise.race([Promise.resolve(promise).catch(() => fallback), late]).finally(() => clearTimeout(timer));
}

// The Studio a capture targets, with routeCall's precedence: `studioTarget`,
// else `sessionTarget` (ROBLOX_MCP_TARGET), else the session's pairing.
//   { label }               that Studio's broker label
//   { label: null }         no single Studio by design ("all", inline mode)
//   { label: null, code }   no target without an explicit one (NO_TARGET, ...):
//                           the capture falls back and warns
//   { error, code, ... }    an explicit target that doesn't resolve: the call
//                           fails, as a plugin call with that target would
export async function resolveCaptureTarget({ studioTarget, sessionTarget } = {}, { resolveSessionTarget, listStudios }, { timeoutMs = RESOLVE_TIMEOUT_MS } = {}) {
  const target = normTarget(studioTarget) ?? normTarget(sessionTarget);
  if (target === "all") return { label: null };
  const noBroker = { error: "broker connection lost", code: "NO_BROKER" };
  const sel = await within(resolveSessionTarget(target ?? undefined), timeoutMs, noBroker);
  let failed = null;
  if (!sel || sel.error || !sel.studioId) {
    failed = sel && (sel.error || sel.code) ? sel : { error: "no studio resolved", code: "NO_TARGET" };
  } else {
    const list = await within(listStudios(), timeoutMs, noBroker);
    if (list && list.code === "INLINE_MODE") return { label: null };
    const st = Array.isArray(list?.studios) ? list.studios.find((s) => s.studioId === sel.studioId) : null;
    if (st && typeof st.label === "string") return { label: st.label };
    // listStudios answers {} when the request fails: a failed listing, not a missing studio
    failed = Array.isArray(list?.studios)
      ? { error: "the target studio isn't listed", code: "UNKNOWN_TARGET" }
      : { error: list?.error || "broker connection lost", code: list?.code || "NO_BROKER" };
  }
  const code = failed.code || failed.error;
  if (target === null) return { label: null, code };
  return { ...failed, code, error: `target ${JSON.stringify(target)} didn't resolve (${code}): ${failed.message || failed.error}` };
}

// A warning for the result when the capture may not show the targeted Studio.
// `match`: how the picker found the window (exact | prefix | none).
export function captureWarning({ label, code, title, matches, match }) {
  const shot = `"${title ?? "?"}"`;
  if (!label) return code ? `no single target Studio (${code}); captured ${shot}, the Studio using the most memory` : null;
  if (!matches) return `no window found for studio "${label}"; captured ${shot}, the Studio using the most memory, instead`;
  if (matches > 1) return `${matches} windows match studio "${label}"; captured the topmost, ${shot}`;
  if (match === "prefix") return `no window is titled exactly after studio "${label}"; captured ${shot}, whose title starts with its place name`;
  return null;
}
