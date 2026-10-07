/**
 * server/lib/asset-vet.mjs
 * `asset insert` and `asset scan` with the vetting judge (security-01).
 * The plugin collects and edits; lib/vet.mjs judges; nothing here trusts what
 * the asset contains.
 * - insert: the plugin's asset_insert loads the asset unparented, collects it,
 *   applies the scripts mode (strip / quarantine / keep) and parents it. This
 *   judges the collect, then asset_release stamps VetVerdict on the asset. For
 *   `keep` on an asset the user doesn't own (it waits in quarantine), the
 *   release also moves it to its parent, but only on a clean verdict, or a
 *   review verdict with allow_live; a reject (a critical finding, or a collect
 *   or judge that failed) never leaves quarantine.
 * - scan: asset_collect collects a subtree in place, one page per call
 *   (`cursor`), and this judges the page.
 * Failures fail closed: a missing or broken collect is judged as a reject, and
 * an insert that errored after it may have placed the asset is a reject too.
 * Lures in the collected text (lib/lures.mjs) join the judge's findings as
 * lure_<kind>: medium, or high for GUI text.
 * Both take a `send(command, payload, timeoutMs)` to one pinned Studio, and
 * `judgeMs` (tests) to override the judge's time budget.
 */
import { judge } from "./vet.mjs";
import { scanLures, withLures } from "./lures.mjs";
import { toolTimeoutMs } from "./helpers.mjs";

export const MAX_FINDINGS = 50;

// The judge's result as the agent sees it: the worst findings first, capped.
function report(judged) {
  const findings = judged.findings.slice(0, MAX_FINDINGS);
  const out = { verdict: judged.verdict, counts: judged.counts, findings };
  if (judged.findings.length > findings.length) out.findings_omitted = judged.findings.length - findings.length;
  if (judged.too_large_to_vet) out.too_large_to_vet = true;
  if (judged.failed) out.failed = judged.failed;
  return out;
}

const serious = (counts) => counts.critical + counts.high;

/**
 * The plugin's code and candidates when a collect failed on its path: a plain
 * path that matches several instances fails (ambiguous_path), so a verdict
 * never covers one of them while the agent means another.
 */
export function pathProblem(r) {
  if (!r || typeof r !== "object" || typeof r.code !== "string") return {};
  return { code: r.code, ...(Array.isArray(r.candidates) ? { candidates: r.candidates } : {}) };
}
const send3 = (send, command, payload) => send(command, payload, toolTimeoutMs(command, payload));

/** asset insert {asset_id, parent?, scripts?, allow_live?, name?, uploaded?, retry?, intent?}. */
export async function runAssetInsert(a, { send, judgeMs }) {
  const parent = a.parent ?? "Workspace";
  const payload = { assetId: a.asset_id, parent };
  if (a.scripts !== undefined) payload.scripts = a.scripts;
  if (a.uploaded) payload.uploaded = true;
  if (a.retry) payload.retry = true;
  if (a.name !== undefined) payload.name = a.name;
  const r = await send3(send, "asset_insert", payload);
  if (r && typeof r === "object" && r.error && r.placed === "none") return r; // the plugin stopped before placing anything
  if (!r || typeof r !== "object" || r.error) {
    // a timeout, an unencodable result or a crash can come after the asset was placed
    const why = r && typeof r === "object" && r.error ? String(r.error) : "Studio returned no result";
    const judged = await judge({ failed: why, nodes: [] }, { timeoutMs: judgeMs });
    return {
      error: `asset insert: ${why}`,
      ...report(judged),
      warning: `the asset may already be in the place with VetVerdict "pending" (explore find attribute=SourceAssetId, or look in ServerStorage.Quarantine_${a.asset_id}): delete it`,
    };
  }
  const { collect, token, release, ...rest } = r;
  const input = collect && Array.isArray(collect.nodes) ? collect : { failed: "the insert returned no collector data" };
  // lures in its text (lib/lures.mjs) are findings too, so they count in the verdict the release stamps
  const judged = withLures(await judge(input, { timeoutMs: judgeMs, intent: a.intent }), await scanLures(input, { timeoutMs: judgeMs }));
  const out = { ...rest, ...report(judged) };
  if (r.placed === "none" || !token) return out;

  // allow_live releases high findings the user accepted, never a reject (a
  // critical finding, or a collect or judge that failed: not all of it was read)
  const move = release === true && (judged.verdict === "clean" || (a.allow_live === true && judged.verdict === "review"));
  // the paths the agent gave resolve as given (a quoted name with a dot); the
  // plugin's full names may not
  const container = r.placed === "quarantine" ? r.container : parent;
  const rel = await send3(send, "asset_release", { container, token, verdict: judged.verdict, ...(move ? { parent } : {}) });
  if (!rel || rel.error) {
    const where = r.placed === "quarantine" ? `still in ${r.container}` : `at ${r.container}`;
    out.warning = `the verdict wasn't stamped (${rel?.error ?? "no result"}): the asset is ${where} with VetVerdict "pending"`;
    if (release) out.error = `not released: ${out.warning}`;
    return out;
  }
  if (move) {
    out.placed = "target";
    out.container = r.target;
    out.inserted = rel.roots;
    out.released = true;
    if (judged.verdict !== "clean") out.warning = `released with a ${judged.verdict} verdict because allow_live was set`;
  } else if (release) {
    const head = `kept in quarantine at ${r.container}: the verdict is ${judged.verdict} (${serious(judged.counts)} critical/high findings). `
      + "Edits made in quarantine are not judged again, so delete the quarantine folder and insert again with scripts: \"strip\"";
    out.error = judged.verdict === "review"
      ? `${head}, or with allow_live: true only if the user read these findings and accepts them.`
      : `${head}. allow_live can't release a reject.`;
  }
  return out;
}

// The agent-facing cursor: the plugin's next index and the debug id of the
// last instance sent, so a subtree that changed between pages is caught.
export const cursorOf = (r) => `${r.cursor}:${r.mark ?? ""}`;

/** A cursor cursorOf made -> {cursor, mark} for asset_collect, or null when it isn't one. */
export function parseCursor(c) {
  const m = /^(\d+):(.+)$/.exec(String(c));
  return m ? { cursor: Number(m[1]), mark: m[2] } : null;
}

/** asset scan {path, cursor?, intent?}: one page of the subtree at `path`. */
export async function runAssetScan(a, { send, judgeMs }) {
  const payload = { path: a.path };
  if (a.cursor !== undefined) {
    const c = parseCursor(a.cursor);
    if (!c) {
      const why = `cursor ${JSON.stringify(a.cursor)} is not one this tool returned: pass back the cursor string exactly, or scan again without one`;
      const judged = await judge({ failed: why, root: a.path, nodes: [] }, { timeoutMs: judgeMs });
      return { error: `asset scan: ${why}`, path: a.path, ...report(judged) };
    }
    payload.cursor = c.cursor;
    payload.mark = c.mark;
  }
  const r = await send3(send, "asset_collect", payload);
  if (!r || typeof r !== "object" || r.error || !Array.isArray(r.nodes)) {
    const why = r && typeof r === "object" && r.error ? r.error : "Studio returned no collector data";
    const judged = await judge({ failed: why, root: a.path, nodes: [] }, { timeoutMs: judgeMs });
    return { error: `asset scan: ${why}`, path: a.path, ...report(judged), ...pathProblem(r) };
  }
  // a page that isn't the whole subtree is `partial`: rules over the whole asset skip it
  const partial = a.cursor !== undefined || Boolean(r.cursor);
  const input = { nodes: r.nodes, root: r.root, partial };
  const judged = withLures(await judge(input, { timeoutMs: judgeMs, intent: a.intent }), await scanLures(input, { timeoutMs: judgeMs }));
  const out = { path: r.root, ...report(judged), nodes: judged.nodes, scripts: judged.scripts, total: r.total };
  if (r.cursor) {
    // the rest of the subtree is unread: never clean before the last page
    out.page_verdict = judged.verdict;
    if (judged.verdict === "clean") out.verdict = "review";
    out.complete = false;
    out.cursor = cursorOf(r);
    out.note = `this page ends before node ${r.cursor} of ${r.total}, so the verdict is at most review until the last page and page_verdict covers this page only: call asset scan again with cursor "${out.cursor}" (every page must be clean; if the subtree changes, start again without a cursor)`;
  } else {
    out.complete = true;
    if (partial && judged.verdict === "clean") {
      // the last page of a paged scan: the rules over the whole tree saw one page at a time
      out.page_verdict = judged.verdict;
      out.verdict = "review";
      out.note = "this scan came in pages, and hidden_host and no_visual_parts see one page at a time, so the verdict is at most review and page_verdict covers this page only: if every page_verdict was clean, run asset kit_audit on the same path, which judges its pages as one";
    }
  }
  return out;
}
