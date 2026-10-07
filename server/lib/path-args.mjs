/**
 * server/lib/path-args.mjs
 * Session ids ("#i3k-1a2b3c") and positional names ("Workspace.M.Part[2]") in
 * the path arguments of a flow that reads paths on the server. The uikit
 * compares and joins paths as text, so before it runs, those arguments are
 * swapped for the canonical path the plugin echoes back (one resolve_paths
 * call). Plain dotted paths go through untouched. Tools that hand their paths
 * straight to the plugin need none of this: its resolver reads both forms.
 * The script hash map and the ProcessReceipt check key scripts by path, so they
 * look up the canonical path of a #id or [n] path the same way (canonicalPaths).
 *
 * resolve_paths {paths} -> {resolved: [{path, id} | {path, error, code, candidates?}]}
 *
 * The uikit is imported when a uikit call needs it, so this module stays light
 * for lib/script-guard.mjs, which also runs in a worker.
 */

const WAIT_MS = 30_000;

/** A path argument the plugin must resolve first: it holds a #id or a [n]. */
export const needsResolving = (p) => typeof p === "string" && /#|\[\d+\]/.test(p);

/**
 * given path -> the plugin's canonical path, for each of `paths` that holds a
 * #id or a [n] and resolves to one instance. `resolve(paths)` sends
 * resolve_paths; a path it can't resolve (or an older plugin without the
 * command) is left out, so callers fall back to the text they were given.
 */
export async function canonicalPaths(paths, resolve) {
  const asked = [...new Set((paths ?? []).filter(needsResolving))];
  const out = new Map();
  if (!asked.length) return out;
  let r;
  try {
    r = await resolve(asked);
  } catch {
    return out;
  }
  if (!r || r.error || !Array.isArray(r.resolved)) return out;
  asked.forEach((p, k) => {
    const got = r.resolved[k];
    if (got && typeof got.path === "string" && !got.error) out.set(p, got.path);
  });
  return out;
}

/**
 * The uikit arguments that are Studio paths and need resolving, as
 * {at, value, put(args, path)}. check and retheme take `path`; a build's world
 * components (Nameplate, Marker, Sign) take `adornee`.
 */
function uikitSpots(action, a) {
  const spots = [];
  if ((action === "check" || action === "retheme") && needsResolving(a.path)) {
    spots.push({ at: "path", value: a.path, put: (args, p) => { args.path = p; } });
  }
  if (action === "build" && a.spec && typeof a.spec === "object") {
    const list = Array.isArray(a.spec) ? a.spec : [a.spec];
    list.forEach((n, i) => {
      if (!n || !needsResolving(n.adornee)) return;
      const at = Array.isArray(a.spec) ? `spec[${i}].adornee` : "spec.adornee";
      spots.push({
        at, value: n.adornee,
        put: (args, p) => {
          if (Array.isArray(args.spec)) args.spec = args.spec.map((m, k) => (k === i ? { ...m, adornee: p } : m));
          else args.spec = { ...args.spec, adornee: p };
        },
      });
    });
  }
  return spots;
}

/**
 * uikit's arguments with every #id and [n] path resolved: {args}, or {reply}
 * (uikit's reply shape) when one doesn't resolve to exactly one instance.
 */
export async function resolveUikitPaths(action, a, send) {
  const spots = a && typeof a === "object" ? uikitSpots(action, a) : [];
  if (!spots.length) return { args: a };
  const { reply } = await import("./uikit/report.mjs");
  const r = await send("resolve_paths", { paths: spots.map((s) => s.value) }, WAIT_MS);
  if (!r || r.error || !Array.isArray(r.resolved) || r.resolved.length !== spots.length) {
    const say = r?.error ?? "Studio didn't answer resolve_paths";
    return { reply: reply({ issues: [{ code: "studio", path: "resolve_paths", say, next: "check the connection with studio status (an older plugin needs updating for #id paths), or pass the plain path" }] }) };
  }
  const args = { ...a };
  const issues = [];
  let candidates;
  spots.forEach((s, k) => {
    const got = r.resolved[k] ?? {};
    if (typeof got.path === "string" && !got.error) {
      s.put(args, got.path);
      return;
    }
    const code = got.code ?? "not_found";
    const next = code === "ambiguous_path"
      ? "pass one of the candidates' ids (#id) or paths"
      : "list the instance again (explore find or tree) and pass its current id or path";
    issues.push({ code: "spec_error", path: s.at, say: `${s.value}: ${code}: ${got.error ?? "not found"}`, next });
    if (code === "ambiguous_path" && Array.isArray(got.candidates) && !candidates) candidates = got.candidates;
  });
  if (issues.length) return { reply: reply({ issues, extra: candidates ? { candidates } : {} }) };
  return { args };
}

/**
 * runUikit, with #id and [n] path arguments resolved first. The plugin's
 * warnings (a plain path that matched several instances, read as the first)
 * reach the reply as `warnings`: the uikit itself drops them.
 */
export async function runUikitResolved(action, a, deps) {
  const { runUikit } = await import("./uikit/index.mjs");
  if (action === "catalog" || typeof deps?.send !== "function") return runUikit(action, a, deps);
  const warnings = [];
  const send = async (command, payload, timeoutMs) => {
    const r = await deps.send(command, payload, timeoutMs);
    if (r && typeof r === "object" && Array.isArray(r.warnings)) {
      for (const w of r.warnings) if (typeof w === "string" && !warnings.includes(w)) warnings.push(w);
    }
    return r;
  };
  const pre = await resolveUikitPaths(action, a, send);
  const out = pre.reply ?? (await runUikit(action, pre.args, { ...deps, send }));
  if (warnings.length && out && typeof out === "object" && !Array.isArray(out)) {
    out.warnings = [...(Array.isArray(out.warnings) ? out.warnings : []), ...warnings];
  }
  return out;
}
