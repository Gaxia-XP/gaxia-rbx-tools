/**
 * server/lib/script-guard.mjs
 * The capability tripwire for agent-written Luau (security-04). server.mjs
 * calls guardCall() after translate() and before the command reaches Studio,
 * for every command in GUARDED_COMMANDS:
 *
 *   guardCall(command, payload, approve, { send, elicit, label })
 *     -> { refuse } | { payload, approved?, approved_by?, warnings? }
 *
 * Three capabilities block a call until the user approves them: turning a
 * protection off (security_settings), code from outside the place
 * (remote_code) and loading assets at runtime (asset_fetch). Three more only
 * warn: HTTP requests (network), teleports to a hard-coded place id
 * (teleport) and a second ProcessReceipt owner (receipt_owner).
 *
 * Code is judged with the vetting engine's analysis (lib/vet.mjs: analyze with
 * strictRequire, and the rules mapped in RULE_MAP), in a worker with the
 * judge's time budget; a timeout or an error refuses the call (guard_failed).
 * Approval comes from the user through MCP elicitation when the client offers
 * it (the agent's own `approve` can't skip that dialog), and otherwise from the
 * call's `approve` list, which the agent may set only after the user agreed in
 * chat. A tripwire against accidents and injected instructions, not a sandbox.
 *
 * Beside the check, a worker of its own lints what script write and script
 * edit write with script lint's single-file remote rules (lib/luau-lint.mjs,
 * gameplay-01): the high issues come back in the result's `warnings`
 * (withGuard), never blocking. A slow or failed lint only loses them.
 */
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import {
  RULES, analyze, callArgs, closeOf, excerptOf, inWorker, judgeBudgetMs, numberValue, receiverOf, scriptFindings, stringBody, tokenize, unwrapped,
} from "./vet.mjs";
import { itemPath, normScriptPath } from "./script-hashes.mjs";
import { WARNINGS_CAP, lintBudgetMs } from "./luau-lint.mjs";
import { APPROVE_CAPABILITIES } from "../tools.mjs";

/** The capabilities `approve` may name (the tools' schema enum): each blocks a call until approved. */
export const CAPABILITIES = APPROVE_CAPABILITIES;

/** The plugin commands that carry agent-written Luau or property writes. */
export const GUARDED_COMMANDS = new Set(["run_luau", "run_script_in_play_mode", "script_write", "script_edit", "instance_create", "instance_set", "ui_build"]);

const RUN_COMMANDS = new Set(["run_luau", "run_script_in_play_mode"]);

/** How long the user has to answer the approval dialog. */
export const ELICIT_TIMEOUT_MS = 120_000;

export const APPROVE_HINT = "Ask the user in chat first, naming each capability and line. Only after they agree, repeat the call with approve: [...]. "
  + "This is a tripwire against accidents and injected instructions, not a sandbox.";
const NO_APPROVE_HINT = " ui build takes no approve: give the script its source with script write instead.";
// After a dialog that timed out or failed: approve is ignored while the dialog is on.
const ELICIT_OFF_HINT = "If the dialog can't be shown here (a background agent, say), the user can set ROBLOX_MCP_ELICIT=0 and restart the MCP server, so the call's approve list is used instead.";
const MAX_FINDINGS = 30;

// vet rule -> [capability, why]. Rules not listed here are vetting signals
// for third-party assets, not tripwires for the user's own agent.
const RULE_MAP = {
  remote_require: ["remote_code", "requires a module by asset id: whoever owns that module decides what code runs"],
  indirect_require: ["remote_code", "requires something that is not an Instance path (a variable, parameter, Value, attribute or call result), which can hold an asset id; require modules by path"],
  remote_exec: ["remote_code", "a remote's handler runs loadstring or requires a module the client chose"],
  fenv_index: ["remote_code", "looks a global up by a computed name (getfenv()[...]), which hides what it calls"],
  loadstring: ["remote_code", "loadstring runs text as code"],
  asset_load: ["asset_fetch", "loads an asset at runtime (LoadAsset, GetObjects), so code nobody reviewed enters the place; insert assets with asset insert"],
  http_request: ["network", "makes an HTTP request: check the user wants data sent there"],
  teleport: ["teleport", "teleports to a hard-coded place id: check it is one of the user's own places"],
};
const GUARD_RULES = new Set(Object.keys(RULE_MAP));
// The rules' own why, to find what vet appended (a require argument's binding).
const RULES_WHY = Object.fromEntries(RULES.map((r) => [r.id, r.why]));

// Properties that turn a protection off, by lowercase name: the value that is
// safe to write (anything else is flagged), or null when any write is.
const SECURITY_PROPS = new Map([
  ["httpenabled", { name: "HttpEnabled", safe: false, why: "sets HttpEnabled to something other than false: game scripts could send and fetch data over HTTP" }],
  ["loadstringenabled", { name: "LoadStringEnabled", safe: false, why: "sets LoadStringEnabled to something other than false: game scripts could run text as code" }],
  ["sandboxed", { name: "Sandboxed", safe: true, why: "sets Sandboxed to something other than true: the scripts under it lose their sandbox" }],
  ["capabilities", { name: "Capabilities", safe: null, why: "changes Capabilities, which decide what sandboxed scripts may do" }],
]);
// In code, by exact name: Luau property names are case-sensitive, so
// `self.capabilities` is the agent's own field.
const SECURITY_CODE = new Map([...SECURITY_PROPS.values()].map((p) => [p.name, p]));
const COMPUTED_PROP_WHY = "writes a property of HttpService or ServerScriptService whose name is built at runtime, which can turn HttpEnabled or LoadStringEnabled on; name the property";
const FENV_WHY = "hands on getfenv's environment or looks require or loadstring up in it, which can run code under another name";
const SOURCE_WHY = "writes a script's text from a value built at runtime, so the code it stores isn't checked; write scripts with script write or script edit";

// ── source analysis (runs in the worker) ─────────────────────────────────────

const isOp = (t, v) => t?.type === "op" && t.value === v;
const isKw = (t, v) => t?.type === "kw" && t.value === v;
// a token that ends an expression, so a "[" after it indexes rather than opens
// a table key (a string too: f"X"[k] indexes a call's result)
const INDEXED = (t) => t && (t.type === "name" || t.type === "string" || isOp(t, ")") || isOp(t, "]"));
// tokens that continue an expression after `false` / `true`
const CONTINUES = new Set(["and", "or", "==", "~=", "..", "<", ">", "<=", ">=", "+", "-", "*", "/", "//", "%", "^", "::", ".", ":", "[", "(", "{"]);
const ESCAPES = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", '"': '"', "'": "'", "`": "`", "{": "{", "\n": "\n" };
// keywords a statement can follow: what may precede a target that starts one
const STATEMENT_AFTER = new Set(["end", "do", "then", "else", "repeat", "break", "true", "false", "nil"]);
// How deep a loadstring's text or a Source written by run code is followed.
const MAX_NEST = 4;

// The text a complete string literal token stands for, or null (an
// interpolated piece, or an escape this doesn't decode).
function literalText(t) {
  if (t?.type !== "string") return null;
  const v = t.value;
  if (v[0] === "[") return stringBody(t).replace(/^\r?\n/, "");
  const q = v[0];
  if (v.length < 2 || v[v.length - 1] !== q || !(q === '"' || q === "'" || q === "`")) return null;
  const body = stringBody(t);
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== "\\") {
      out += c;
      continue;
    }
    const e = body[i + 1];
    if (e === undefined) return null;
    if (e in ESCAPES) {
      out += ESCAPES[e];
      i++;
    } else if (e === "x" && /^[0-9a-fA-F]{2}$/.test(body.slice(i + 2, i + 4))) {
      out += String.fromCharCode(parseInt(body.slice(i + 2, i + 4), 16));
      i += 3;
    } else if (e >= "0" && e <= "9") {
      let j = i + 1;
      while (j < i + 4 && body[j] >= "0" && body[j] <= "9") j++;
      out += String.fromCharCode(Number(body.slice(i + 1, j)) & 255);
      i = j - 1;
    } else if (e === "u" && body[i + 2] === "{") {
      const close = body.indexOf("}", i + 3);
      const cp = close > i + 3 ? parseInt(body.slice(i + 3, close), 16) : NaN;
      if (!Number.isInteger(cp) || cp > 0x10ffff) return null;
      out += String.fromCodePoint(cp);
      i = close;
    } else if (e === "z") {
      i++;
      while (i + 1 < body.length && /\s/.test(body[i + 1])) i++;
    } else {
      return null;
    }
  }
  return out;
}

// The text of an index key made of string literals joined by `..` (in
// brackets or not; a name in `names`, bound once to such text, counts), or null.
function staticKey(toks, names = null) {
  const parts = toks.filter((t) => !isOp(t, "(") && !isOp(t, ")"));
  if (!parts.length || parts.length % 2 === 0) return null;
  let out = "";
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) {
      if (!isOp(parts[i], "..")) return null;
      continue;
    }
    const s = literalText(parts[i]) ?? (parts[i].type === "name" ? names?.get(parts[i].value) ?? null : null);
    if (s === null) return null;
    out += s;
  }
  return out;
}

// Names bound once to string literals (or `..` joins of them): name -> text.
function stringNames(ctx) {
  if (ctx.stringNames) return ctx.stringNames;
  const out = new Map();
  for (let round = 0; round < 2; round++) {
    for (const a of ctx.assigns) {
      if (a.field || a.to < a.from || ctx.binds.get(a.name) !== 1) continue;
      const s = staticKey(ctx.code.slice(a.from, a.to + 1), out);
      if (s !== null) out.set(a.name, s);
    }
  }
  ctx.stringNames = out;
  return out;
}

// The text of the value starting at `from` when it is only string literals
// (or names bound to them) joined by `..`, else null.
function valueText(ctx, from) {
  const { code } = ctx;
  const parts = [];
  let k = from;
  for (;;) {
    let open = 0;
    while (isOp(code[k], "(")) {
      open++;
      k++;
    }
    const t = code[k];
    if (!t || !(t.type === "string" || t.type === "name")) return null;
    parts.push(t);
    k++;
    while (open && isOp(code[k], ")")) {
      open--;
      k++;
    }
    if (open) return null;
    if (!isOp(code[k], "..")) break;
    parts.push(code[k]);
    k++;
  }
  // what follows must end it: a keyword, a separator, a closing bracket, or a
  // new statement on the next line
  const stop = code[k];
  const ends = !stop || stop.type === "kw" || (stop.type === "op" && /^(?:,|;|\)|\]|\})$/.test(stop.value))
    || (stop.type === "name" && stop.line !== code[k - 1].line);
  return ends ? staticKey(parts, stringNames(ctx)) : null;
}

// Where the expression ending at `end` starts: its receiver chain, and the
// callee of a call with a string argument (`game:GetService"HttpService"`).
function exprStart(code, end) {
  let start = end - receiverOf(code, end).length + 1;
  for (let round = 0; round < 8 && code[start]?.type === "string" && (code[start - 1]?.type === "name" || isOp(code[start - 1], ")")); round++) {
    start -= receiverOf(code, start - 1).length;
  }
  return start;
}

// How the expression starting at `start` sits in its statement: "single" (it
// starts the statement), "multi" (a later target of `a, b.c = ...`) or "expr"
// (inside an expression: a read).
function targetContext(code, start) {
  let p = start - 1;
  let multi = false;
  while (isOp(code[p], ",")) {
    multi = true;
    p = exprStart(code, p - 1) - 1;
  }
  const t = code[p];
  const statement = !t || t.type === "name" || t.type === "number" || t.type === "string"
    || (t.type === "op" && /^(?:\)|\]|\}|;)$/.test(t.value)) || (t.type === "kw" && STATEMENT_AFTER.has(t.value));
  if (!statement) return "expr";
  return multi ? "multi" : "single";
}

// For an assignment target that starts at `start` and ends before `after`: the
// index of the value's first token, -2 when the value can't be tied to it (a
// multiple assignment), or -1 when it isn't assigned (a read).
function assignedAt(code, start, after) {
  const where = targetContext(code, start);
  if (where === "expr") return -1;
  const t = code[after];
  if (isOp(t, "=")) return where === "multi" ? -2 : after + 1;
  if (!isOp(t, ",")) return -1;
  let depth = 0;
  for (let j = after + 1; j < code.length && j < after + 200; j++) {
    const v = code[j];
    if (v.type === "kw") return -1;
    if (v.type !== "op") continue;
    if (v.value === "(" || v.value === "[" || v.value === "{") depth++;
    else if (v.value === ")" || v.value === "]" || v.value === "}") {
      if (depth === 0) return -1;
      depth--;
    } else if (depth === 0 && v.value === "=") return -2;
  }
  return -1;
}

// true / false when the value at `at` is exactly that literal, else null.
function literalValue(code, at) {
  const t = code[at];
  if (t?.type !== "kw" || (t.value !== "true" && t.value !== "false")) return null;
  const next = code[at + 1];
  if (next && (next.type === "string" || CONTINUES.has(next.value))) return null;
  return t.value === "true";
}

// The assignment targets in `code` that name a property: {line, key, at} for
// `x.Prop = v` and `x["Prop"] = v` (literal keys, `..` joins of them and names
// bound to them included), `at` being the value's first token (-2 when it
// can't be told). With `computedOn(receiver)`, a key that can't be read
// (`x[k] = v`) counts too, as key null, when it returns true for x.
function propertyWrites(ctx, wanted, computedOn = null) {
  const { code } = ctx;
  const out = [];
  for (let k = 1; k < code.length; k++) {
    const t = code[k];
    let key = null;
    let after = -1;
    let start = -1;
    let computed = false;
    if (t.type === "name" && isOp(code[k - 1], ".")) {
      key = t.value;
      after = k + 1;
      start = exprStart(code, k - 2);
    } else if (isOp(t, "[") && INDEXED(code[k - 1])) {
      const close = closeOf(code, k);
      key = staticKey(code.slice(k + 1, close), stringNames(ctx));
      after = close + 1;
      start = exprStart(code, k - 1);
      computed = key === null && computedOn !== null && computedOn(code.slice(start, k));
    }
    if (!computed && (key === null || !wanted(key))) continue;
    const at = assignedAt(code, start, after);
    if (at === -1 || (at === -2 && ctx.inTable[k])) continue;
    out.push({ line: t.line, key, at });
  }
  return out;
}

// ── what the guard looks for in code ──

const SECURITY_SERVICES = new Set(["HttpService", "ServerScriptService"]);
const SERVICE_LOOKUPS = /^(?:GetService|FindService|WaitForChild|FindFirstChild)$/;

// The expression is HttpService or ServerScriptService itself: a lookup by
// name, `game.HttpService`, or a name in `names` (bound to one).
function isServiceExpr(toks, names) {
  const x = unwrapped(toks);
  const n = x.length;
  const last = x[n - 1];
  if (!last) return false;
  if (n === 1) return last.type === "name" && (names.has(last.value) || SECURITY_SERVICES.has(last.value));
  if (last.type === "name") return SECURITY_SERVICES.has(last.value) && isOp(x[n - 2], ".");
  if (last.type === "string") return SECURITY_SERVICES.has(stringBody(last)) && SERVICE_LOOKUPS.test(x[n - 2]?.value ?? "");
  return isOp(last, ")") && x[n - 2]?.type === "string" && SECURITY_SERVICES.has(stringBody(x[n - 2])) && isOp(x[n - 3], "(")
    && SERVICE_LOOKUPS.test(x[n - 4]?.value ?? "");
}

// Names bound to HttpService or ServerScriptService.
function serviceNames(ctx) {
  if (ctx.serviceNames) return ctx.serviceNames;
  const out = new Set();
  for (let round = 0; round < 2; round++) {
    for (const a of ctx.assigns) {
      if (!a.field && a.to >= a.from && isServiceExpr(ctx.code.slice(a.from, a.to + 1), out)) out.add(a.name);
    }
  }
  ctx.serviceNames = out;
  return out;
}

const ENV_KEYS = new Set(["require", "loadstring", "getfenv", "setfenv"]);
const ENV_LOGS = new Set(["print", "warn", "tostring", "typeof", "type"]);

// Lines that use getfenv's environment as more than a read of a plain global
// (`getfenv().script`, `env ~= nil`, `print(env)`): looked up by a computed
// name or for require / loadstring, passed on, iterated or returned, which can
// reach require or loadstring under another name. `local env = getfenv(1)`
// and `local gf = getfenv` are followed.
function fenvUses(ctx) {
  const { code, assigns, declAt } = ctx;
  const fns = new Set(["getfenv"]);
  const envs = new Set();
  for (let round = 0; round < 3; round++) {
    for (const a of assigns) {
      if (a.field || a.to < a.from || code[a.from].type !== "name") continue;
      const v = code[a.from].value;
      if (a.to === a.from && fns.has(v)) fns.add(a.name);
      else if (a.to === a.from && envs.has(v)) envs.add(a.name);
      else if (fns.has(v) && isOp(code[a.from + 1], "(") && closeOf(code, a.from + 1) === a.to) envs.add(a.name);
    }
  }
  const aliases = new Set(assigns.filter((a) => !a.field && (fns.has(a.name) || envs.has(a.name))).map((a) => `${a.from}:${a.to}`));
  const lines = new Set();
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    if (t.type !== "name" || (!fns.has(t.value) && !envs.has(t.value))) continue;
    const before = code[k - 1];
    if (isOp(before, ".") || isOp(before, ":") || declAt.has(k) || (ctx.inTable[k] && isOp(code[k + 1], "="))) continue;
    let end = k;
    if (fns.has(t.value)) {
      if (!isOp(code[k + 1], "(")) {
        if (!aliases.has(`${k}:${k}`)) lines.add(t.line); // the function itself, handed on
        continue;
      }
      end = closeOf(code, k + 1);
    }
    if (aliases.has(`${k}:${end}`)) continue;
    const after = code[end + 1];
    let plain;
    if (isOp(after, ".") || isOp(after, ":")) plain = code[end + 2]?.type === "name" && !ENV_KEYS.has(code[end + 2].value);
    else if (isOp(after, "[")) {
      const key = staticKey(code.slice(end + 2, closeOf(code, end + 1)), stringNames(ctx));
      plain = key !== null && !ENV_KEYS.has(key);
    } else {
      plain = isOp(after, "==") || isOp(after, "~=") || isOp(before, "==") || isOp(before, "~=")
        || (isOp(before, "(") && ENV_LOGS.has(code[k - 2]?.value) && isOp(after, ")"));
    }
    if (!plain) lines.add(t.line);
  }
  return lines;
}

const ASSET_LOADS = new Set(["LoadAsset", "LoadAssetVersion", "GetObjects", "LoadAssetAsync"]);

// A name every binding of which is a table constructor or setmetatable(...):
// the source's own object, whose methods may share an asset loader's name.
function tableBound(ctx, name) {
  const { code } = ctx;
  let n = 0;
  for (const a of ctx.assigns) {
    if (a.field || a.name !== name) continue;
    const first = code[a.from];
    if (!(a.to >= a.from && (isOp(first, "{") || (first.type === "name" && first.value === "setmetatable" && isOp(code[a.from + 1], "("))))) return false;
    n++;
  }
  return n > 0 && ctx.binds.get(name) === n;
}

// Lines with an asset load (`x:LoadAsset(...)`, `game["GetObjects"](game, ...)`,
// a key held in a name): `hit` the ones flagged, `seen` every line with one.
// A method the source defines itself (`function Loader.LoadAsset(`), calls of
// it (on its table or on self), and calls on a table of the source's own are
// not asset loads.
function assetLoads(ctx) {
  const { code } = ctx;
  const sites = [];
  for (let k = 1; k < code.length; k++) {
    const t = code[k];
    if (t.type === "name" && ASSET_LOADS.has(t.value) && (isOp(code[k - 1], ".") || isOp(code[k - 1], ":"))) {
      sites.push({ k, method: t.value, recvEnd: k - 2, after: k + 1, member: true });
    } else if (isOp(t, "[") && INDEXED(code[k - 1])) {
      const close = closeOf(code, k);
      const key = staticKey(code.slice(k + 1, close), stringNames(ctx));
      if (key !== null && ASSET_LOADS.has(key)) sites.push({ k, method: key, recvEnd: k - 1, after: close + 1, member: false });
    }
  }
  const defined = new Set(); // "receiver\0method" the source defines
  const methods = new Set(); // methods it defines on some table (for self)
  for (const s of sites) {
    s.start = exprStart(code, s.recvEnd);
    s.recv = code.slice(s.start, s.recvEnd + 1).map((x) => x.value).join("");
    s.defines = (s.member && isKw(code[s.start - 1], "function")) || (isOp(code[s.after], "=") && assignedAt(code, s.start, s.after) >= 0);
    if (s.defines) {
      defined.add(`${s.recv}\u0000${s.method}`);
      methods.add(s.method);
    }
  }
  // `pool` bound only to calls such as Pool.new(...) on a table of the source's
  // own that defines the method itself
  const madeBy = (name, method) => {
    let n = 0;
    for (const a of ctx.assigns) {
      if (a.field || a.name !== name) continue;
      const cls = code[a.from];
      const call = a.to - a.from >= 4 && cls.type === "name" && (isOp(code[a.from + 1], ".") || isOp(code[a.from + 1], ":"))
        && code[a.from + 2].type === "name" && isOp(code[a.from + 3], "(") && closeOf(code, a.from + 3) === a.to;
      if (!call || !tableBound(ctx, cls.value) || !defined.has(`${cls.value}\u0000${method}`)) return false;
      n++;
    }
    return n > 0 && ctx.binds.get(name) === n;
  };
  const seen = new Set();
  const hit = new Set();
  for (const s of sites) {
    const line = code[s.k].line;
    seen.add(line);
    const name = s.recvEnd === s.start && code[s.start].type === "name" ? code[s.start].value : null;
    const own = s.defines || defined.has(`${s.recv}\u0000${s.method}`) || (s.recv === "self" && methods.has(s.method))
      || (name !== null && (tableBound(ctx, name) || madeBy(name, s.method)));
    if (!own) hit.add(line);
  }
  return { hit, seen };
}

const SIX_DIGITS = (v) => v !== null && v !== undefined && Math.abs(v) >= 100000;
const TELEPORT_CALLS = /^(?:Teleport|TeleportAsync|TeleportToPlaceInstance|TeleportToPrivateServer|TeleportPartyAsync|ReserveServer)$/;
const URL_HOST = /https?:\/\/([^/?#:\s"'`<>\\]+)/i;

// Code tokens per line (a token belongs to the line it starts on).
function tokensByLine(code) {
  const byLine = new Map();
  code.forEach((t, k) => {
    if (!byLine.has(t.line)) byLine.set(t.line, []);
    byLine.get(t.line).push(k);
  });
  return byLine;
}

// The code texts of the line's loadstring calls when each is called with
// string literals only (loadstring("return 1")), [] when the line has
// `loadstring` only as a table key ({ loadstring = false }), else null.
function literalLoadstrings(ctx, indices) {
  const { code } = ctx;
  const texts = [];
  for (const k of indices) {
    const t = code[k];
    if (t.type !== "name" || t.value !== "loadstring") continue;
    if (ctx.inTable[k] && isOp(code[k + 1], "=")) continue;
    if (isOp(code[k - 1], ".") || isOp(code[k - 1], ":")) return null;
    const next = code[k + 1];
    if (next?.type === "string") {
      const text = literalText(next);
      if (text === null) return null;
      texts.push(text);
      continue;
    }
    if (!isOp(next, "(")) return null;
    const { args } = callArgs(code, k + 1);
    if (!args.length || !args.every(([a, b]) => a === b && literalText(code[a]) !== null)) return null;
    texts.push(literalText(code[args[0][0]]));
  }
  return texts;
}

// Calls in run code that store a script's text: ScriptEditorService's
// UpdateSourceAsync(script, function() return <text> end) and a script
// document's EditTextAsync(<text>, ...): {line, text}, text null when it is
// built at runtime.
function sourceUpdates(ctx) {
  const { code } = ctx;
  const out = [];
  for (let k = 1; k < code.length - 1; k++) {
    const t = code[k];
    if (t.type !== "name" || !/^(?:UpdateSourceAsync|EditTextAsync)$/.test(t.value) || !(isOp(code[k - 1], ":") || isOp(code[k - 1], "."))
      || !isOp(code[k + 1], "(")) continue;
    const { args } = callArgs(code, k + 1);
    let text = null;
    if (t.value === "EditTextAsync") {
      if (args[0]) text = valueText(ctx, args[0][0]);
    } else {
      const fn = args.find(([a]) => isKw(code[a], "function"));
      const rets = [];
      if (fn) for (let j = fn[0]; j <= fn[1]; j++) if (isKw(code[j], "return")) rets.push(j);
      if (rets.length === 1) text = valueText(ctx, rets[0] + 1);
    }
    out.push({ line: t.line, text });
  }
  return out;
}

// A teleport call on the line whose place id argument (the first; with "."
// the second may be it) holds a 6+ digit literal, a name bound to one, or a
// table field holding one. game.PlaceId is the place itself.
function teleportsToLiteral(ctx, indices) {
  const { code } = ctx;
  for (const k of indices) {
    const t = code[k];
    if (t.type !== "name" || !TELEPORT_CALLS.test(t.value) || !(isOp(code[k - 1], ":") || isOp(code[k - 1], ".")) || !isOp(code[k + 1], "(")) continue;
    const { args } = callArgs(code, k + 1);
    for (const [from, to] of isOp(code[k - 1], ".") ? args.slice(0, 2) : args.slice(0, 1)) {
      for (let j = from; j <= to; j++) {
        const a = code[j];
        const member = isOp(code[j - 1], ".") || isOp(code[j - 1], ":");
        if (a.type === "number" && SIX_DIGITS(numberValue(a.value))) return true;
        if (a.type === "name" && !member && SIX_DIGITS(ctx.numberNames.get(a.value))) return true;
        const ofGame = code[j - 2]?.value === "game" && !isOp(code[j - 3], ".") && !isOp(code[j - 3], ":");
        if (a.type === "name" && isOp(code[j - 1], ".") && !ofGame && SIX_DIGITS(ctx.fieldNumbers.get(a.value))) return true;
      }
    }
  }
  return false;
}

/**
 * The guard's findings for agent-written sources [{path, source, run,
 * replaces?}]: findings (blocking), warnings, and receipts (where a game
 * script assigns ProcessReceipt; `replaces` when the write replaces the
 * script at that path). `run` sources (script run, playtest run) may call
 * loadstring with string literals, whose text is judged as run code, and a
 * Source they write from a literal is judged as a game script. Each finding
 * carries `text`, its whole line, which guardCall uses and drops.
 * Synchronous: guardCall runs it in a worker.
 */
export function scanSources(sources) {
  const findings = [];
  const warnings = [];
  const receipts = [];
  const seen = new Set();
  const queue = sources.map((s) => ({ ...s, depth: 0, at: null }));
  for (let qi = 0; qi < queue.length; qi++) {
    const s = queue[qi];
    const ctx = analyze(s.source, { strictRequire: true });
    const { code } = ctx;
    const byLine = tokensByLine(code);
    // a nested source reports at the outer line it came from
    const add = (list, capability, line, why) => {
      const at = s.at ? s.at.line : line;
      const key = `${s.path}\u0000${capability}@${at}`;
      if (seen.has(key)) return;
      seen.add(key);
      const raw = ctx.views.raw[line - 1] ?? "";
      list.push({ capability, path: s.path, line: at, excerpt: excerptOf(raw), why: s.at ? `${why} (${s.at.note})` : why, text: raw.trim().slice(0, 4000) });
    };
    const nest = (text, line, note, run) => {
      if (s.depth >= MAX_NEST) add(findings, "remote_code", line, `holds code in text ${MAX_NEST} levels deep, too deep to check`);
      else queue.push({ path: s.path, source: text, run, depth: s.depth + 1, at: s.at ?? { line, note } });
    };
    const strings = new Map();
    for (const x of ctx.strings) strings.set(x.line, `${strings.get(x.line) ?? ""} ${x.body}`);
    const assets = assetLoads(ctx);

    for (const f of scriptFindings(ctx, s.path, null, GUARD_RULES)) {
      const [capability, base] = RULE_MAP[f.rule];
      const indices = byLine.get(f.line) ?? [];
      // what feeds a require's argument, when vet could tell
      const bind = f.why.startsWith(`${RULES_WHY[f.rule]} (`) ? f.why.slice(RULES_WHY[f.rule].length) : "";
      if (f.rule === "loadstring") {
        const texts = literalLoadstrings(ctx, indices);
        if (texts && !texts.length) continue; // loadstring only as a table key
        if (s.run && texts) {
          for (const text of texts) nest(text, f.line, "in the text loadstring runs", true);
          continue;
        }
        add(findings, capability, f.line, s.run ? `${base} from a value built at runtime` : `${base}; game scripts may not use it`);
      } else if (f.rule === "asset_load") {
        if (!assets.seen.has(f.line)) add(findings, capability, f.line, base); // the token pass below decides the rest
      } else if (f.rule === "http_request") {
        const host = URL_HOST.exec(strings.get(f.line) ?? "")?.[1];
        add(warnings, capability, f.line, host ? `makes an HTTP request to ${host.slice(0, 100)}: check the user wants data sent there` : base);
      } else if (f.rule === "teleport") {
        if (teleportsToLiteral(ctx, indices)) add(warnings, capability, f.line, base);
      } else {
        add(findings, capability, f.line, `${base}${bind}`);
      }
    }
    for (const line of assets.hit) add(findings, "asset_fetch", line, RULE_MAP.asset_load[1]);
    for (const line of fenvUses(ctx)) add(findings, "remote_code", line, FENV_WHY);
    const services = serviceNames(ctx);
    for (const w of propertyWrites(ctx, (key) => SECURITY_CODE.has(key), (recv) => isServiceExpr(recv, services))) {
      const prop = w.key === null ? null : SECURITY_CODE.get(w.key);
      if (prop && w.at >= 0 && prop.safe !== null && literalValue(code, w.at) === prop.safe) continue;
      add(findings, "security_settings", w.line, prop ? prop.why : COMPUTED_PROP_WHY);
    }
    if (s.run) {
      for (const w of propertyWrites(ctx, (key) => key === "Source")) {
        const text = w.at >= 0 ? valueText(ctx, w.at) : null;
        if (text !== null) nest(text, w.line, "in the Source it writes", false);
        else add(findings, "remote_code", w.line, SOURCE_WHY);
      }
      for (const u of sourceUpdates(ctx)) {
        if (u.text !== null) nest(u.text, u.line, "in the script text it writes", false);
        else add(findings, "remote_code", u.line, SOURCE_WHY);
      }
    } else if (!s.at) {
      for (const w of propertyWrites(ctx, (key) => key === "ProcessReceipt")) {
        if (w.at >= 0) receipts.push({ path: s.path, line: w.line, excerpt: excerptOf(ctx.views.raw[w.line - 1] ?? ""), replaces: s.replaces === true });
      }
    }
  }
  const byPlace = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : (a.line ?? 0) - (b.line ?? 0));
  return { findings: findings.sort(byPlace), warnings: warnings.sort(byPlace), receipts };
}

// ── payloads: sources and property maps ──────────────────────────────────────

const MAX_DEPTH = 100;
const nameOf = (spec, fallback) => {
  if (!spec || typeof spec !== "object") return fallback;
  const n = spec.name ?? spec.class ?? spec.className ?? spec.ClassName;
  return typeof n === "string" || typeof n === "number" ? String(n) : fallback;
};

// The property-map writes of a create, set or build payload and the Source
// strings it carries: {sources, props, deep}. Keys are matched at any depth
// (props, properties, defaults, children, a ui spec's own keys); attributes
// can't change a property, so they are skipped.
function payloadWrites(command, payload) {
  const sources = [];
  const props = [];
  let deep = false;
  const visit = (key, value, label) => {
    if (command !== "instance_set" && /^source$/i.test(key) && typeof value === "string") {
      sources.push({ path: label, source: value, run: false });
    }
    const prop = SECURITY_PROPS.get(key.toLowerCase());
    if (prop && !(prop.safe !== null && value === prop.safe)) {
      props.push({ capability: "security_settings", path: label, line: null, excerpt: excerptOf(`${prop.name} = ${JSON.stringify(value) ?? String(value)}`), why: prop.why });
    }
  };
  const walk = (node, label, depth) => {
    if (depth > MAX_DEPTH) {
      deep = true;
      return;
    }
    if (Array.isArray(node)) {
      for (const x of node) walk(x, label, depth + 1);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if (/^attributes$/i.test(key)) continue;
      visit(key, value, label);
      if (!value || typeof value !== "object") continue;
      if (key === "children" && Array.isArray(value)) {
        value.forEach((c, i) => walk(c, `${label}.${nameOf(c, `children[${i + 1}]`)}`, depth + 1));
      } else {
        walk(value, label, depth + 1);
      }
    }
  };
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (command === "instance_create") {
    const base = payload.parent ?? "Workspace";
    items.forEach((item, i) => walk(item, `${item?.parent ?? payload.defaults?.parent ?? base}.${nameOf(item, `items[${i + 1}]`)}`, 0));
    if (payload.defaults) walk(payload.defaults, "defaults", 0);
  } else if (command === "instance_set") {
    items.forEach((item, i) => {
      const label = typeof item?.path === "string" ? item.path : Array.isArray(item?.paths) ? item.paths.join(", ") : `items[${i + 1}]`;
      walk(item, label, 0);
    });
  } else if (command === "ui_build") {
    const tree = Array.isArray(payload.tree) ? payload.tree : [payload.tree];
    tree.forEach((spec, i) => walk(spec, `${payload.parent ?? "StarterGui"}.${nameOf(spec, `tree[${i + 1}]`)}`, 0));
  }
  return { sources, props, deep };
}

/** The sources a guarded payload carries (script edit's comes from its preview) and its property writes. */
export function payloadSources(command, payload) {
  if (RUN_COMMANDS.has(command)) {
    const label = command === "run_luau" ? "script run" : "playtest run";
    return { sources: typeof payload.code === "string" ? [{ path: label, source: payload.code, run: true }] : [], props: [], deep: false };
  }
  if (command === "script_write") {
    const items = Array.isArray(payload.items) ? payload.items : [];
    const sources = items.filter((item) => item && typeof item === "object" && typeof item.source === "string")
      .map((item) => ({ path: normScriptPath(itemPath(item)), source: item.source, run: false, replaces: true }));
    return { sources, props: [], deep: false };
  }
  return payloadWrites(command, payload);
}

// ── approval ─────────────────────────────────────────────────────────────────

const guardFailed = (why) => ({
  error: "guard_failed",
  why,
  hint: "The security check couldn't finish, so nothing was sent to Studio. Split a big write into smaller calls, then repeat it.",
});

function refusal(command, findings, extra = {}) {
  const shown = findings.slice(0, MAX_FINDINGS);
  const out = { error: "needs_user_approval", findings: shown };
  if (findings.length > shown.length) out.findings_omitted = findings.length - shown.length;
  out.hint = command === "ui_build" ? APPROVE_HINT + NO_APPROVE_HINT : APPROVE_HINT;
  return { ...out, ...extra };
}

const capsOf = (findings) => CAPABILITIES.filter((c) => findings.some((f) => f.capability === c));
const where = (f) => (f.line ? `${f.path}:${f.line}` : f.path);

// The client has no elicitation (or no form mode): fall back to the honor system.
const unsupported = (e) => e?.code === -32601 || /method not found|not supported|does not support/i.test(String(e?.message ?? e));

// {answer: "allow"}, {answer: "unsupported"}, or {answer: "declined", by}:
// by "user" (decline, cancel, allow unticked), "timeout" or "error".
async function askUser(elicit, label, findings, timeoutMs) {
  const shown = findings.slice(0, 12);
  const lines = shown.map((f) => `- ${f.capability} at ${where(f)}: ${f.excerpt} (${f.why})`);
  if (findings.length > shown.length) lines.push(`- and ${findings.length - shown.length} more`);
  const message = `${label}: the Roblox MCP security check flagged this call.\n${lines.join("\n")}\nAllow it only if you asked for this.`;
  const requestedSchema = {
    type: "object",
    properties: { allow: { type: "boolean", title: "Allow this call", description: `Run ${label} with: ${capsOf(findings).join(", ")}`, default: false } },
    required: ["allow"],
  };
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`no answer within ${Math.round(timeoutMs / 1000)} s`), { timedOut: true })), timeoutMs);
    });
    const r = await Promise.race([elicit({ message, requestedSchema }, { timeout: timeoutMs }), timeout]);
    return r?.action === "accept" && r.content?.allow === true ? { answer: "allow" } : { answer: "declined", by: "user" };
  } catch (e) {
    if (unsupported(e)) return { answer: "unsupported" };
    const timedOut = e?.timedOut === true || /timed? ?out|timeout/i.test(String(e?.message ?? e));
    return { answer: "declined", by: timedOut ? "timeout" : "error", detail: String(e?.message ?? e).slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

// {approved, approved_by} or {refuse}.
async function approval(command, findings, approve, { elicit, label, elicitMs }) {
  const caps = capsOf(findings);
  if (typeof elicit === "function") {
    const { answer, by, detail } = await askUser(elicit, label, findings, elicitMs);
    if (answer === "allow") return { approved: caps, approved_by: "user" };
    if (answer === "declined") {
      const r = refusal(command, findings, { declined: true, declined_by: by });
      // no answer, or a dialog that failed: not the user's no
      if (by !== "user") r.hint = `${by === "timeout" ? `The approval dialog got no answer in ${Math.round(elicitMs / 1000)} s` : `The approval dialog failed (${detail})`}, so the user hasn't refused. ${r.hint} ${ELICIT_OFF_HINT}`;
      return { refuse: r };
    }
  }
  const given = new Set(Array.isArray(approve) ? approve : []);
  if (caps.every((c) => given.has(c))) return { approved: caps, approved_by: "agent" };
  return { refuse: refusal(command, findings) };
}

// ── receipt_owner ────────────────────────────────────────────────────────────

// A grep line that assigns ProcessReceipt (comments and strings don't count).
function assignsReceipt(text) {
  return propertyWrites(analyze(String(text ?? "")), (key) => key === "ProcessReceipt").some((w) => w.at >= 0);
}

// A script path to compare: services match in any case ("workspace.Shop" is
// the plugin's "Workspace.Shop"), names as written.
const samePath = (p) => normScriptPath(p).replace(/^[^.]+/, (service) => service.toLowerCase());

// The grep's matches, from one Studio or from every Studio of a fan-out; null
// when any of them couldn't be searched.
function grepMatches(r) {
  if (r && Array.isArray(r.matches)) return r.matches;
  if (r?.fanout && Array.isArray(r.results) && r.results.every((x) => Array.isArray(x?.result?.matches))) return r.results.flatMap((x) => x.result.matches);
  return null;
}

// Warnings for sources that assign ProcessReceipt while another script (in
// the place, or in this call) does too: one script_grep round trip. A hit at
// the path of a script this call replaces is that script itself; instance
// create and ui build always add a new script, so a hit at their path is
// another owner.
async function receiptWarnings(receipts, send) {
  if (!receipts.length) return [];
  const writing = new Set(receipts.filter((r) => r.replaces).map((r) => samePath(r.path)));
  const others = new Map();
  let checked = false;
  try {
    const matches = grepMatches(await send("script_grep", { pattern: "ProcessReceipt", pattern_mode: "plain", max_results: 200 }));
    if (matches) {
      checked = true;
      for (const m of matches) {
        const p = normScriptPath(m?.path);
        if (!p || writing.has(samePath(p)) || others.has(p) || !assignsReceipt(m.text)) continue;
        others.set(p, m.line);
      }
    }
  } catch {
    checked = false;
  }
  const out = [];
  receipts.forEach((r, i) => {
    const owners = [...others].map(([p, line]) => `${p}:${line}`);
    receipts.forEach((o, j) => {
      if (j !== i && (samePath(o.path) !== samePath(r.path) || !o.replaces)) owners.push(`${o.path}:${o.line}`);
    });
    const unique = [...new Set(owners)];
    if (unique.length) {
      out.push({ ...r, capability: "receipt_owner", why: `assigns MarketplaceService.ProcessReceipt, and so does ${unique.slice(0, 3).join(", ")}: only the last one assigned is kept, so the others' purchases are never granted; keep one owner` });
    } else if (!checked) {
      out.push({ ...r, capability: "receipt_owner", why: "assigns MarketplaceService.ProcessReceipt; other scripts couldn't be searched for a second owner (explore grep ProcessReceipt)" });
    }
  });
  return out;
}

// ── the guard step ───────────────────────────────────────────────────────────

const HASH = /^[0-9a-f]{8}$/;
const OUTDATED_PREVIEW = {
  error: "guard_failed",
  why: "the Studio plugin has no script_edit_preview",
  hint: "The Studio plugin is older than this server, so script edit can't be checked; nothing was changed. Update the plugin (roblox-mcp:setup), reload it in Studio, then repeat the edit.",
};

// script edit's preview: null when it gave the edited text, else what to return instead.
function previewStop(dry) {
  if (!dry || typeof dry !== "object") return guardFailed("Studio returned no preview of the edit");
  if (dry.fanout) {
    return { error: "guard_failed", why: "studio_target \"all\"", hint: "A script edit can't be checked across every Studio at once, so nothing was changed: edit each Studio with its own studio_target." };
  }
  if (typeof dry.error === "string" && /^unknown command/.test(dry.error)) return OUTDATED_PREVIEW;
  if (dry.error) return dry; // the plugin's refusal, exactly as the real edit would give it
  if (dry.dry_run !== true || typeof dry.source !== "string" || !HASH.test(String(dry.base_hash))) return guardFailed("Studio's preview of the edit is incomplete");
  return null;
}

// What a finding is, without where it is: script edit compares the edited
// text's findings with those of the text it edited.
const findingKey = (f) => `${f.capability}\u0000${f.text}\u0000${f.why.replace(/ at line \d+/g, "")}`;

// The findings in `after` that `before` doesn't have (counted, so a second
// copy of a line is new), and the ones it does.
function newIn(after, before) {
  const counts = new Map();
  for (const f of before) counts.set(findingKey(f), (counts.get(findingKey(f)) ?? 0) + 1);
  const fresh = [];
  const kept = [];
  for (const f of after) {
    const n = counts.get(findingKey(f)) ?? 0;
    if (n > 0) {
      counts.set(findingKey(f), n - 1);
      kept.push(f);
    } else fresh.push(f);
  }
  return { fresh, kept };
}

const shape = ({ capability, path, line, excerpt, why }) => ({ capability, path, line, excerpt, why });

/**
 * The guard step for one plugin command. `send(command, payload)` reaches the
 * call's Studio through the session's script hash map (script edit's preview,
 * the ProcessReceipt grep). `elicit(params, options)` asks the user (MCP
 * elicitation) and is null when the client can't or ROBLOX_MCP_ELICIT=0.
 * `label` names the call for the user ("script run"). Returns {refuse: result}
 * to return as is, or {payload} to send, with approved/approved_by when a
 * capability was approved and warnings for guard_warnings. `judgeMs` and
 * `lintMs` (tests) set the check's and the write lint's time budgets.
 *
 * script edit judges the edited text but blocks only on what the edit adds: a
 * finding the text it edited already had (same capability, line text and
 * reason) comes back as a warning instead.
 */
export async function guardCall(command, payload, approve, { send, elicit = null, label = command, judgeMs, lintMs, elicitMs = ELICIT_TIMEOUT_MS } = {}) {
  if (!GUARDED_COMMANDS.has(command) || !payload || typeof payload !== "object") return { payload };
  const { sources, props, deep } = payloadSources(command, payload);
  if (deep) return { refuse: guardFailed(`the payload is nested more than ${MAX_DEPTH} levels deep`) };
  let out = { payload };
  const bases = [];
  // what script lint's write hook reads: each written text (script edit's after the edit)
  const lint = command === "script_write" ? lintItems(payload) : [];
  if (command === "script_edit") {
    const dry = await send("script_edit_preview", payload);
    const stop = previewStop(dry);
    if (stop) return { refuse: stop };
    const path = normScriptPath(dry.path ?? payload.path);
    sources.push({ path, source: dry.source, run: false, replaces: true });
    lint.push({ path, source: dry.source });
    if (typeof dry.base === "string") bases.push({ path, source: dry.base, run: false });
    // the text it edited, by hash: what Studio stores is exactly what was judged
    out = { payload: { path: payload.path, edits: payload.edits, force: payload.force === true, expected_hash: dry.base_hash } };
  }
  // the lint runs beside the check, on its own budget: it can't time the check out
  const linting = lint.length ? inWorker(new URL("./luau-lint.mjs", import.meta.url), { writeLintJob: true, sources: lint }, lintMs ?? lintBudgetMs(lint)) : null;
  let scan = { findings: [], warnings: [], receipts: [] };
  if (sources.length) {
    const r = await inWorker(new URL(import.meta.url), { guardJob: true, sources, bases }, judgeMs ?? judgeBudgetMs([...sources, ...bases]));
    if (!("result" in r)) return { refuse: guardFailed(r.timeout ? `the check timed out (${r.failed})` : r.failed) };
    if (!r.result || r.result.ok !== true) return { refuse: guardFailed(r.result?.error ?? "the check returned nothing") };
    scan = r.result;
  }
  let found = scan.findings;
  let warned = scan.warnings;
  if (scan.base) {
    const blocking = newIn(found, scan.base.findings);
    found = blocking.fresh;
    warned = [
      ...newIn(warned, scan.base.warnings).fresh,
      ...blocking.kept.map((f) => ({ ...f, why: `already in the script before this edit, which doesn't add it: ${f.why}` })),
    ];
  }
  const findings = [...props, ...found.map(shape)];
  if (findings.length) {
    const decision = await approval(command, findings, approve, { elicit, label, elicitMs });
    if (decision.refuse) return decision;
    out.approved = decision.approved;
    out.approved_by = decision.approved_by;
  }
  const warnings = [...warned, ...(await receiptWarnings(scan.receipts, send))].map(shape);
  if (warnings.length) out.warnings = warnings;
  const linted = linting ? await linting : null;
  if (Array.isArray(linted?.result) && linted.result.length) out.lint = linted.result;
  return out;
}

// script write's items as script lint reads them: {path, source, type}.
function lintItems(payload) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  return items.filter((item) => item && typeof item === "object" && typeof item.source === "string")
    .map((item) => ({ path: normScriptPath(itemPath(item)), source: item.source, type: typeof item.type === "string" ? item.type : undefined }));
}

// The lint warnings of the scripts a result says were written: every one
// when the call succeeded, else those in `written` (script write).
function lintFor(result, lint) {
  if (result.error || !lint?.length) return [];
  if (result.ok === true) return lint.map((l) => l.text);
  const written = new Set((Array.isArray(result.written) ? result.written : []).map((w) => normScriptPath(String(w?.path ?? ""))));
  return lint.filter((l) => written.has(l.path)).map((l) => l.text);
}

/**
 * The elicitation function for a call, or null: the client must advertise
 * elicitation, and ROBLOX_MCP_ELICIT=0 turns the dialog off. `server` is the
 * MCP server (getClientCapabilities, elicitInput).
 */
export function elicitorFor(server, env = process.env) {
  if (String(env.ROBLOX_MCP_ELICIT ?? "").trim() === "0" || !server.getClientCapabilities()?.elicitation) return null;
  return (params, options) => server.elicitInput(params, options);
}

/**
 * What server.mjs returns for a guarded command: guardCall, then the call
 * itself through `opts.send` unless the guard refused it.
 */
export async function runGuardedCall(command, payload, approve, opts) {
  const g = await guardCall(command, payload, approve, opts);
  if (g.refuse) return g.refuse;
  return withGuard(await opts.send(command, g.payload), g);
}

// Script lint's warnings on the scripts `result` says were written, after
// the plugin's own `warnings` (kept whole) up to the plugin's 30; the count
// that didn't fit goes in warnings_omitted.
function withLint(result, lintItems) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return result;
  const lint = lintFor(result, lintItems);
  if (!lint.length) return result;
  const own = Array.isArray(result.warnings) ? result.warnings : [];
  const room = Math.max(0, WARNINGS_CAP - own.length);
  const out = { ...result, warnings: [...own, ...lint.slice(0, room)] };
  if (lint.length > room) out.warnings_omitted = (Number(result.warnings_omitted) || 0) + lint.length - room;
  return out;
}

/**
 * A plugin result with the guard's record added: approved, approved_by and
 * guard_warnings, and script lint's warnings on the written scripts (withLint;
 * a fan-out's, on each Studio's result).
 */
export function withGuard(result, g) {
  if (!result || typeof result !== "object" || Array.isArray(result) || (!g.approved && !g.warnings && !g.lint)) return result;
  let out = { ...result };
  if (g.approved) {
    out.approved = g.approved;
    out.approved_by = g.approved_by;
  }
  if (g.warnings) out.guard_warnings = g.warnings;
  if (out.fanout === true && Array.isArray(out.results)) {
    out.results = out.results.map((r) => (r && typeof r === "object" && "result" in r ? { ...r, result: withLint(r.result, g.lint) } : r));
  } else out = withLint(out, g.lint);
  return out;
}

if (!isMainThread && workerData && workerData.guardJob) {
  let out;
  try {
    out = { ok: true, ...scanSources(workerData.sources) };
    if (workerData.bases?.length) {
      const base = scanSources(workerData.bases);
      out.base = { findings: base.findings, warnings: base.warnings };
    }
  } catch (e) {
    out = { ok: false, error: `guard error: ${e && e.message}` };
  }
  parentPort.postMessage(out);
}
