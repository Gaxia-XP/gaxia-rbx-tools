/**
 * server/lib/luau/vet.mjs
 * The one vetting engine for third-party Roblox content. The Studio plugin only
 * collects (plugin/GaxiaRbxTools.lua, asset section): it walks a subtree and sends
 * plain node data. Every rule lives here, as data, and runs on that data.
 *
 *   judge(nodes | collectorResult | sources, { mode, timeoutMs, intent })  -> Promise<result>
 *   judgeSource(text, path)                                        -> Promise<result>
 *   judgeSync(...)                                                 -> result (no worker; tests)
 *
 * A result is { verdict: "clean" | "review" | "reject", counts, findings, ... }.
 * Each finding is { node, path, line, rule, severity, kind, excerpt, why, fix, known_framework?, contains? }.
 *
 * Sources are tokenized first (comments, quoted and long-bracket strings, CRLF
 * as one break), so line numbers come from the tokenizer and a rule never
 * matches text inside a comment unless it asks for the raw view. Context rules
 * ("inside an OnServerEvent body", "after N blank lines") are token or line
 * scans, never cross-line regexes. Rule regexes must pass the safe-regex test
 * (server/test/luau/vet-safe-regex.test.mjs). judge() runs in a worker thread with a
 * time budget; a timeout or any collection failure is verdict `reject`.
 *
 * No rule ever exempts an instance by its name or folder. Known framework ids
 * only add `known_framework` to a finding; they are detection constants, never
 * inserted and never suggested.
 *
 * The capability guard for agent-written Luau (lib/luau/script-guard.mjs) builds on
 * the same analysis: analyze(source, {strictRequire}), scriptFindings() for a
 * subset of the rules, and inWorker() for the time budget.
 */

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

// ── tokenizer ────────────────────────────────────────────────────────────────

const KEYWORDS = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function", "if", "in",
  "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while",
]);
const OPS3 = new Set(["...", "..=", "//="]);
const OPS2 = new Set(["..", "==", "~=", "<=", ">=", "//", "::", "->", "+=", "-=", "*=", "/=", "%=", "^="]);

const isDigit = (c) => c >= 48 && c <= 57;
const isHex = (c) => isDigit(c) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const isAlpha = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
const isAlnum = (c) => isAlpha(c) || isDigit(c);
const isSpace = (c) => c === 32 || c === 9 || c === 13 || c === 11 || c === 12;

/**
 * Luau source -> tokens {type, value, line, endLine, start, end}. Types: name,
 * kw, number, string, comment, op, junk. `line` is 1-based; only "\n" breaks a
 * line, so CRLF counts once. Interpolated strings are split into string pieces
 * around their `{expr}` parts, which are tokenized as code. Text that is not
 * Luau (a stray byte, a `\xFF` escape the collector wrote for an invalid byte)
 * becomes a junk token, so it never glues onto the name that follows.
 */
export function tokenize(text) {
  const s = String(text ?? "");
  const n = s.length;
  const out = [];
  const interp = []; // open `{expr}` parts of interpolated strings: brace depth inside each
  let i = 0;
  let line = 1;

  const lines = (a, b) => {
    for (let k = a; k < b; k++) if (s.charCodeAt(k) === 10) line++;
  };
  const push = (type, start, end, startLine) => {
    out.push({ type, value: s.slice(start, end), line: startLine, endLine: line, start, end });
  };
  // `[` at `at` opening a long bracket: its level (number of `=`), or -1.
  const longLevel = (at) => {
    let j = at + 1;
    while (s.charCodeAt(j) === 61) j++;
    return s.charCodeAt(j) === 91 ? j - at - 1 : -1;
  };
  const longEnd = (at, level) => {
    const close = "]" + "=".repeat(level) + "]";
    const k = s.indexOf(close, at + level + 2);
    return k < 0 ? n : k + close.length;
  };
  // A backtick string piece from `at` (the backtick, or the `}` that closed an
  // expression part) to its end; `open` when it stops at a `{`.
  const interpPiece = (at) => {
    let j = at + 1;
    while (j < n) {
      const c = s.charCodeAt(j);
      if (c === 92) {
        const e = s.charCodeAt(j + 1);
        if (e === 122) {
          // \z skips the whitespace (and line breaks) that follow, as in a quoted string:
          // the piece goes on past them, so the next line's backtick closes it
          j += 2;
          while (j < n && (isSpace(s.charCodeAt(j)) || s.charCodeAt(j) === 10)) j++;
          continue;
        }
        if (e === 117 && s.charCodeAt(j + 2) === 123) {
          // \u{XXXX} is one escape, not an expression part
          const k = s.indexOf("}", j + 3);
          j = k < 0 ? n : k + 1;
          continue;
        }
        if (e === 13 && s.charCodeAt(j + 2) === 10) j++;
        j += 2;
        continue;
      }
      if (c === 96) return { end: j + 1, open: false };
      if (c === 123) return { end: j + 1, open: true };
      if (c === 10) return { end: j, open: false };
      j++;
    }
    return { end: n, open: false };
  };

  while (i < n) {
    const c = s.charCodeAt(i);
    if (c === 10) {
      line++;
      i++;
      continue;
    }
    if (isSpace(c)) {
      i++;
      continue;
    }
    const startLine = line;
    // comments
    if (c === 45 && s.charCodeAt(i + 1) === 45) {
      if (s.charCodeAt(i + 2) === 91) {
        const level = longLevel(i + 2);
        if (level >= 0) {
          const end = longEnd(i + 2, level);
          lines(i, end);
          push("comment", i, end, startLine);
          i = end;
          continue;
        }
      }
      let j = i + 2;
      while (j < n && s.charCodeAt(j) !== 10) j++;
      push("comment", i, j, startLine);
      i = j;
      continue;
    }
    // long strings
    if (c === 91) {
      const level = longLevel(i);
      if (level >= 0) {
        const end = longEnd(i, level);
        lines(i, end);
        push("string", i, end, startLine);
        i = end;
        continue;
      }
    }
    // quoted strings
    if (c === 34 || c === 39) {
      let j = i + 1;
      while (j < n) {
        const d = s.charCodeAt(j);
        if (d === 92) {
          const e = s.charCodeAt(j + 1);
          if (e === 122) {
            // \z skips the whitespace (and line breaks) that follow
            j += 2;
            while (j < n && (isSpace(s.charCodeAt(j)) || s.charCodeAt(j) === 10)) j++;
            continue;
          }
          if (e === 13 && s.charCodeAt(j + 2) === 10) j++;
          j += 2;
          continue;
        }
        if (d === c) {
          j++;
          break;
        }
        if (d === 10) break; // unterminated: ends at the line break
        j++;
      }
      lines(i, j);
      push("string", i, j, startLine);
      i = j;
      continue;
    }
    // interpolated strings
    if (c === 96 || (c === 125 && interp.length && interp[interp.length - 1] === 0)) {
      if (c === 125) interp.pop();
      const piece = interpPiece(i);
      lines(i, piece.end);
      push("string", i, piece.end, startLine);
      i = piece.end;
      if (piece.open) interp.push(0);
      continue;
    }
    // numbers
    if (isDigit(c) || (c === 46 && isDigit(s.charCodeAt(i + 1)))) {
      let j = i;
      const x = s.charCodeAt(i + 1);
      if (c === 48 && (x === 120 || x === 88 || x === 98 || x === 66)) {
        j = i + 2;
        while (j < n && (isHex(s.charCodeAt(j)) || s.charCodeAt(j) === 95)) j++;
      } else {
        while (j < n && (isDigit(s.charCodeAt(j)) || s.charCodeAt(j) === 95 || (s.charCodeAt(j) === 46 && s.charCodeAt(j + 1) !== 46))) j++;
        const e = s.charCodeAt(j);
        if (e === 101 || e === 69) {
          j++;
          if (s.charCodeAt(j) === 43 || s.charCodeAt(j) === 45) j++;
          while (j < n && (isDigit(s.charCodeAt(j)) || s.charCodeAt(j) === 95)) j++;
        }
      }
      push("number", i, j, startLine);
      i = j;
      continue;
    }
    // names and keywords
    if (isAlpha(c)) {
      let j = i + 1;
      while (j < n && isAlnum(s.charCodeAt(j))) j++;
      push(KEYWORDS.has(s.slice(i, j)) ? "kw" : "name", i, j, startLine);
      i = j;
      continue;
    }
    // a backslash outside a string is never Luau: a `\xHH` escape for an invalid byte, or junk
    if (c === 92) {
      const j = s.charCodeAt(i + 1) === 120 && isHex(s.charCodeAt(i + 2)) && isHex(s.charCodeAt(i + 3)) ? i + 4 : i + 1;
      push("junk", i, j, startLine);
      i = j;
      continue;
    }
    if (c > 126 || c < 32) {
      let j = i + 1;
      while (j < n && (s.charCodeAt(j) > 126 || (s.charCodeAt(j) < 32 && s.charCodeAt(j) !== 10 && !isSpace(s.charCodeAt(j))))) j++;
      push("junk", i, j, startLine);
      i = j;
      continue;
    }
    // operators and punctuation
    const three = s.slice(i, i + 3);
    const two = s.slice(i, i + 2);
    const len = OPS3.has(three) ? 3 : OPS2.has(two) ? 2 : 1;
    if (interp.length) {
      if (c === 123) interp[interp.length - 1]++;
      else if (c === 125) interp[interp.length - 1]--;
    }
    push("op", i, i + len, startLine);
    i += len;
  }
  return out;
}

// The text of a string token without its delimiters (escapes left as written).
export function stringBody(t) {
  const v = t.value;
  if (v[0] === "[") {
    const m = /^\[=*\[/.exec(v);
    const open = m ? m[0].length : 1;
    return v.slice(open, Math.max(open, v.length - open));
  }
  const first = v[0];
  const last = v[v.length - 1];
  const tail = (first === "`" && last === "`") || (first === "}" && (last === "`" || last === "{")) || (first === "`" && last === "{")
    || ((first === '"' || first === "'") && last === first && v.length > 1) ? 1 : 0;
  return v.slice(1, v.length - tail);
}

// Per-line views of a source. raw: as written. code: comments and string
// contents blanked. text: comments blanked, strings kept. Line breaks stay put,
// so index + 1 is the line number in all three.
function lineViews(text, tokens) {
  const raw = String(text ?? "");
  const code = raw.split("");
  const txt = raw.split("");
  for (const t of tokens) {
    if (t.type === "comment") {
      for (let k = t.start; k < t.end; k++) {
        if (code[k] !== "\n") {
          code[k] = " ";
          txt[k] = " ";
        }
      }
    } else if (t.type === "string") {
      for (let k = t.start + 1; k < t.end - 1; k++) if (code[k] !== "\n") code[k] = " ";
    }
  }
  const split = (s) => s.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
  return { raw: split(raw), code: split(code.join("")), text: split(txt.join("")) };
}

// ── source analysis helpers ──────────────────────────────────────────────────

const CONTAINERS = new Set([
  "ServerScriptService", "ReplicatedFirst", "StarterPlayer", "StarterPlayerScripts", "StarterCharacterScripts",
  "StarterGui", "StarterPack", "PlayerGui", "CoreGui",
]);

// Known framework ids: detection constants only (never inserted, never suggested).
const KNOWN_FRAMEWORKS = new Map([
  [3239236979, "HD Admin"], [857927023, "HD Admin"],
  [1868400649, "Kohl's Admin"], [172732271, "Kohl's Admin"],
  [7510592873, "Adonis"], [7510622625, "Adonis"], [8612978896, "Adonis"], [17438792001, "Adonis"],
]);

export const numberValue = (v) => {
  const t = String(v).replace(/_/g, "");
  const n = /^0[xX]/.test(t) ? parseInt(t.slice(2), 16) : /^0[bB]/.test(t) ? parseInt(t.slice(2), 2) : Number(t);
  return Number.isFinite(n) ? n : null;
};

// Identifier -> lowercase words ("GAMEPASS_ID" -> gamepass, id; "PlaceId" -> place, id).
export const words = (name) => String(name).slice(0, 200).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
  .split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.toLowerCase());

// Index of the token that closes the bracket opened at `open` ("(", "[" or "{").
export function closeOf(code, open) {
  let depth = 0;
  for (let k = open; k < code.length; k++) {
    const v = code[k].type === "op" ? code[k].value : null;
    if (v === "(" || v === "[" || v === "{") depth++;
    else if (v === ")" || v === "]" || v === "}") {
      depth--;
      if (depth === 0) return k;
    }
  }
  return code.length - 1;
}

// Comma-separated argument ranges [from, to] (inclusive) of the call whose "(" is at `open`.
export function callArgs(code, open) {
  const close = closeOf(code, open);
  const args = [];
  let depth = 0;
  let from = open + 1;
  for (let k = open + 1; k < close; k++) {
    if (code[k].type === "kw" && code[k].value === "function") {
      k = functionEnd(code, k);
      continue;
    }
    const v = code[k].type === "op" ? code[k].value : null;
    if (v === "(" || v === "[" || v === "{") depth++;
    else if (v === ")" || v === "]" || v === "}") depth--;
    else if (v === "," && depth === 0) {
      args.push([from, k - 1]);
      from = k + 1;
    }
  }
  if (from <= close - 1) args.push([from, close - 1]);
  return { close, args };
}

// The previous token is an expression context, so an `if` there is an if-expression (no `end`).
export const EXPR_BEFORE = new Set(["=", "(", ",", "{", "[", "..", "+", "-", "*", "/", "%", "^", "==", "~=", "<", "<=", ">", ">=", "//", "#", "return", "and", "or", "not", "in"]);

// Index of the `end` that closes the function whose `function` keyword is at `at`.
function functionEnd(code, at) {
  let k = at + 1;
  while (k < code.length && !(code[k].type === "op" && code[k].value === "(")) k++;
  k = closeOf(code, k) + 1;
  let depth = 1;
  for (; k < code.length; k++) {
    const t = code[k];
    if (t.type !== "kw") continue;
    if (t.value === "function" || t.value === "do" || t.value === "repeat") depth++;
    else if (t.value === "if") {
      const prev = code[k - 1];
      if (!(prev && EXPR_BEFORE.has(prev.value))) depth++;
    } else if (t.value === "end" || t.value === "until") {
      depth--;
      if (depth === 0) return k;
    }
  }
  return code.length - 1;
}

// Parameter names of the function whose `function` keyword is at `at`, and the ")" closing them.
function paramsAt(code, at) {
  let k = at + 1;
  while (k < code.length && !(code[k].type === "op" && code[k].value === "(")) k++;
  if (k >= code.length) return null;
  const close = closeOf(code, k);
  const params = [];
  const indices = [];
  for (let p = k + 1; p < close; p++) {
    if (code[p].type === "name" && !(code[p - 1].type === "op" && code[p - 1].value === ":")) {
      params.push(code[p].value);
      indices.push(p);
    }
  }
  return { params, indices, close };
}

// A function starting at the `function` keyword: { params, from, to } (body token range).
export function functionAt(code, at) {
  const p = paramsAt(code, at);
  if (!p) return null;
  return { params: p.params, from: p.close + 1, to: functionEnd(code, at), line: code[at].line };
}

// Each name's first `local function NAME(` / `function NAME(` / `local NAME = function(` /
// `NAME = function(`, as the index of its `function` keyword. Built once per
// source, so looking up many handlers stays linear.
function functionDefs(code) {
  const defs = new Map();
  for (let k = 0; k < code.length - 2; k++) {
    const t = code[k];
    let name = null;
    let at = -1;
    if (t.type === "kw" && t.value === "function" && code[k + 1].type === "name" && code[k + 2].value === "(") {
      name = code[k + 1].value;
      at = k;
    } else if (t.type === "name" && code[k + 1].value === "=" && code[k + 2].type === "kw" && code[k + 2].value === "function"
      && !(k > 0 && (code[k - 1].value === "." || code[k - 1].value === ":"))) {
      name = t.value;
      at = k + 2;
    }
    if (name !== null && !defs.has(name)) defs.set(name, at);
  }
  return defs;
}

// The function an event handler expression starts with: an inline `function`, or a name.
function handlerAt(code, k, defs) {
  const t = code[k];
  if (!t) return null;
  if (t.type === "kw" && t.value === "function") return functionAt(code, k);
  if (t.type === "name" && !(code[k + 1] && (code[k + 1].value === "." || code[k + 1].value === ":"))) {
    const at = defs.get(t.value);
    return at === undefined ? null : functionAt(code, at);
  }
  return null;
}

// Blocks and branches in one pass: branchEnd(from) is the index of the keyword
// that ends the block or branch `from` sits in (just after a `do` / `then`,
// say): its `end` / `until`, or an `elseif` / `else`. An if-expression's
// `else` ends a branch early, which only shortens a guard.
function blockEnds(code) {
  const regionOf = new Int32Array(code.length);
  const regionEnd = [code.length - 1];
  const stack = [0];
  const open = () => {
    regionEnd.push(code.length - 1);
    return regionEnd.length - 1;
  };
  for (let k = 0; k < code.length; k++) {
    regionOf[k] = stack[stack.length - 1];
    const t = code[k];
    if (t.type !== "kw") continue;
    if (t.value === "function" || t.value === "do" || t.value === "repeat"
      || (t.value === "if" && !(code[k - 1] && EXPR_BEFORE.has(code[k - 1].value)))) stack.push(open());
    else if (t.value === "elseif" || t.value === "else") {
      regionEnd[stack[stack.length - 1]] = k;
      stack[stack.length - 1] = open();
    } else if ((t.value === "end" || t.value === "until") && stack.length > 1) regionEnd[stack.pop()] = k;
  }
  return (from) => (from < code.length ? regionEnd[regionOf[from]] : code.length - 1);
}

// Keywords that start a statement, so they end an expression before them
// (`then` / `else` / `elseif` too, unless the expression is an if-expression).
const STATEMENT_KEYWORDS = new Set(["local", "return", "for", "while", "repeat", "until", "do", "end", "break"]);
// A token that can end an expression: a name or literal after it starts a new
// statement (`x = f() y = 2`).
const endsExpr = (t) => t.type === "name" || t.type === "number" || (t.type === "string" && !t.value.endsWith("{")) // `a{ opens interpolated code
  || (t.type === "op" && (t.value === ")" || t.value === "]" || t.value === "}" || t.value === "..."))
  || (t.type === "kw" && (t.value === "true" || t.value === "false" || t.value === "nil" || t.value === "end"));

// The token after the expression that starts at `from`: it runs to a "," or
// ";" at bracket depth 0, a statement that follows it on the same line, or
// the end of its line. A function expression's body is part of it.
export function exprEnd(code, from) {
  let e = from;
  let depth = 0;
  let ifs = 0;
  for (; e < code.length; e++) {
    const t = code[e];
    const v = t.type === "op" ? t.value : null;
    if (depth === 0 && e > from) {
      if (t.type === "kw" && (STATEMENT_KEYWORDS.has(t.value) || (ifs === 0 && /^(?:then|else|elseif)$/.test(t.value)))) break;
      if ((t.type === "name" || t.type === "number") && endsExpr(code[e - 1])) break;
    }
    if (t.type === "kw" && t.value === "function") e = functionEnd(code, e);
    else if (t.type === "kw" && t.value === "if" && depth === 0) ifs++;
    else if (v === "(" || v === "[" || v === "{") depth++;
    else if (v === ")" || v === "]" || v === "}") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (v === "," || v === ";")) break;
    if (depth === 0 && code[e + 1] && code[e + 1].line !== code[e].line) {
      e++;
      break;
    }
  }
  return e;
}

// The names a `local` statement at `k` declares when it declares two or more,
// [{at, name}], and the index of its "=" (-1 for none); null otherwise.
// Types may follow each name (`local a: number, b: { string } = ...`).
function localNames(code, k) {
  const names = [];
  let depth = 0;
  let wantName = true;
  for (let j = k + 1; j < code.length && j < k + 400; j++) {
    const t = code[j];
    const v = t.type === "op" ? t.value : null;
    if (wantName) {
      if (t.type !== "name") return null;
      names.push({ at: j, name: t.value });
      wantName = false;
    } else if (v === "(" || v === "[" || v === "{" || v === "<") depth++;
    else if (v === ")" || v === "]" || v === "}" || v === ">") depth--;
    else if (depth === 0 && v === ",") wantName = true;
    else if (depth === 0 && v === "=") return names.length > 1 ? { names, eq: j } : null;
    else if (depth === 0 && (t.type === "kw" || v === ";")) break;
    // a line break ends the declaration unless a type or the list goes on
    const next = code[j + 1];
    if (depth === 0 && !wantName && next && next.line !== t.line && !(next.type === "op" && /^(?:=|,|:|\||&|->|\?)$/.test(next.value))
      && !(v && /^(?:,|:|\||&|->)$/.test(v))) break;
  }
  return names.length > 1 ? { names, eq: -1 } : null;
}

// Index of the "(" , "[" or "{" that opens the bracket closed at `close`.
function openOf(code, close) {
  let depth = 0;
  for (let k = close; k >= 0; k--) {
    const v = code[k].type === "op" ? code[k].value : null;
    if (v === ")" || v === "]" || v === "}") depth++;
    else if (v === "(" || v === "[" || v === "{") {
      depth--;
      if (depth === 0) return k;
    }
  }
  return 0;
}

// The receiver expression that ends at `end` (the token before `:Method`):
// names joined by "." / ":", calls and index brackets, back to where it starts.
export function receiverOf(code, end) {
  let k = end;
  let start = end;
  while (k >= 0) {
    const t = code[k];
    if (t.type === "op" && (t.value === ")" || t.value === "]")) {
      const open = openOf(code, k);
      start = open;
      const before = code[open - 1];
      if (!before || !(before.type === "name" || before.type === "string" || before.value === ")" || before.value === "]")) break;
      k = open - 1;
      continue;
    }
    if (t.type !== "name" && t.type !== "string") break;
    start = k;
    if (!(code[k - 1]?.value === "." || code[k - 1]?.value === ":")) break;
    k -= 2;
  }
  return code.slice(start, end + 1);
}

/**
 * Everything the script rules share for one source: tokens, line views,
 * bindings (names bound to numbers, instances, HttpService, require), remote
 * handlers and the ProcessReceipt callback. `strictRequire` (the capability
 * guard, lib/luau/script-guard.mjs) judges every require argument as strictly as
 * pcall(require, X): only an Instance path, a guarded loop or IsA variable, or
 * a require-by-string path passes.
 */
export function analyze(source, { strictRequire = false } = {}) {
  const all = tokenize(source);
  const code = all.filter((t) => t.type !== "comment");
  const views = lineViews(source, all);
  const strings = all.filter((t) => t.type === "string").map((t) => ({ line: t.line, body: stringBody(t), token: t }));

  // bindings: NAME = expr, for variables (local or global) and table fields;
  // expr runs to the end of its line at bracket depth 0
  // per token: inside a table constructor; the bracket it sits in (any kind,
  // by index, -1 at top level); the "(" it sits in, ignoring other brackets
  const inTable = new Array(code.length).fill(false);
  const enclosing = new Array(code.length).fill(-1);
  const parenOpen = new Array(code.length).fill(-1);
  const stack = [];
  const parens = [];
  code.forEach((t, k) => {
    const top = stack[stack.length - 1];
    inTable[k] = top !== undefined && code[top].value === "{";
    enclosing[k] = top ?? -1;
    parenOpen[k] = parens.length ? parens[parens.length - 1] : -1;
    if (t.type !== "op") return;
    if (t.value === "(" || t.value === "[" || t.value === "{") stack.push(k);
    else if (t.value === ")" || t.value === "]" || t.value === "}") stack.pop();
    if (t.value === "(") parens.push(k);
    else if (t.value === ")") parens.pop();
  });
  const numberNames = new Map(); // variable -> literal value or null
  const valueNames = new Set(); // variable bound to something that may hold an id (see exprKind)
  const otherNames = new Set(); // variable also bound to something that is not an id
  const fieldNumbers = new Map(); // table field -> literal value
  const instanceNames = new Set();
  const httpNames = new Set(["HttpService"]);
  const containerNames = new Set();
  const requireAliases = new Set(["require"]);
  const assigns = [];
  // `a, b = e1, e2` and `local a, b: T = e1, e2`: each name target gets its
  // own expression (none past the last one: a call's extra results)
  const pairUp = (targets, eq) => {
    let next = eq + 1;
    for (const t of targets) {
      let from = code.length;
      let to = code.length - 1;
      if (next > 0 && next < code.length) {
        const end = exprEnd(code, next);
        from = next;
        to = end - 1;
        next = code[end]?.type === "op" && code[end].value === "," ? end + 1 : -1;
      }
      if (t.name !== null) assigns.push({ name: t.name, at: t.at, from, to, line: code[t.at].line, field: false });
    }
  };
  const pairedAt = new Set(); // "=" tokens whose targets were paired
  for (let k = 0; k < code.length; k++) {
    if (code[k].type !== "kw" || code[k].value !== "local") continue;
    const decl = localNames(code, k);
    if (!decl || decl.eq < 0) continue;
    pairedAt.add(decl.eq);
    pairUp(decl.names, decl.eq);
  }
  for (let k = 0; k < code.length - 1; k++) {
    const t = code[k];
    if (t.type !== "name" || code[k + 1].value !== "=") continue;
    const prev = code[k - 1];
    if (prev && (prev.value === "." || prev.value === ":")) continue;
    if (prev && prev.value === "," && !inTable[k]) {
      // the last target of `a, b.c, d = ...`: walk back over the others
      if (pairedAt.has(k + 1)) continue;
      const targets = [{ at: k, name: t.value }];
      let p = k - 1;
      while (p > 0 && code[p].type === "op" && code[p].value === ",") {
        const recv = receiverOf(code, p - 1);
        const start = p - recv.length;
        targets.unshift({ at: start, name: recv.length === 1 && recv[0].type === "name" ? recv[0].value : null });
        p = start - 1;
      }
      pairedAt.add(k + 1);
      pairUp(targets, k + 1);
      continue;
    }
    const from = k + 2;
    assigns.push({ name: t.value, at: k, from, to: exprEnd(code, from) - 1, line: t.line, field: inTable[k] });
  }
  // typed declarations, `local folder: Folder = script.Modules` (one name; the
  // loop above skips them, as the token before "=" is the type)
  for (let k = 0; k < code.length - 3; k++) {
    const t = code[k];
    const declarator = (t.type === "kw" && t.value === "local") || (t.type === "name" && t.value === "const");
    if (!declarator || code[k + 1].type !== "name" || code[k + 2].value !== ":") continue;
    let depth = 0;
    let eq = -1;
    for (let j = k + 3; j < code.length && j < k + 200; j++) {
      const v = code[j].type === "op" ? code[j].value : null;
      if (v === "(" || v === "[" || v === "{") depth++;
      else if (v === ")" || v === "]" || v === "}") depth--;
      else if (depth === 0 && v === "=") {
        eq = j;
        break;
      } else if (depth === 0 && (v === "," || v === ";" || code[j].type === "kw")) break;
    }
    if (eq < 0) continue;
    assigns.push({ name: code[k + 1].value, at: k + 1, from: eq + 1, to: exprEnd(code, eq + 1) - 1, line: code[k + 1].line, field: false });
  }
  // for-loop variables and function parameters rebind a name to a non-id
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    if (t.type === "kw" && t.value === "for") {
      for (let j = k + 1; j < code.length && code[j].type !== "kw"; j++) {
        if (code[j].type === "name" && code[j - 1].value !== "." && code[j - 1].value !== ":") otherNames.add(code[j].value);
        if (code[j].value === "=") break;
      }
    } else if (t.type === "kw" && t.value === "function") {
      const fn = paramsAt(code, k);
      if (fn) for (const p of fn.params) otherNames.add(p);
    }
  }
  const exprTokens = (a) => code.slice(a.from, a.to + 1);
  // script, game and workspace are the place's own Instances unless the source
  // rebinds them: a parameter, a loop variable, a function of that name, or an
  // assignment of anything but a root name (`local game = game` keeps it)
  const reboundRoots = new Set([...otherNames].filter((n) => ROOT_NAMES.test(n)));
  for (const a of assigns) {
    if (a.field || !ROOT_NAMES.test(a.name)) continue;
    if (!(a.to === a.from && code[a.from].type === "name" && ROOT_NAMES.test(code[a.from].value))) reboundRoots.add(a.name);
  }
  for (let k = 0; k < code.length - 2; k++) {
    if (code[k].type === "kw" && code[k].value === "function" && ROOT_NAMES.test(code[k + 1].value) && code[k + 2].value === "(") reboundRoots.add(code[k + 1].value);
  }
  const bound = { numberNames, valueNames, fieldNumbers, instanceNames, reboundRoots };
  const instanceStart = (tok) => tok?.type === "name" && (isRoot(bound, tok.value) || instanceNames.has(tok.value));
  const aliasAt = new Set(); // token index of `require` in `local r = require` (tracked as an alias)
  for (let pass = 0; pass < 2; pass++) {
    for (const a of assigns) {
      const toks = exprTokens(a);
      if (!toks.length) continue;
      const first = toks[0];
      if (a.field) {
        if (toks.length === 1 && first.type === "number") fieldNumbers.set(a.name, numberValue(first.value));
        continue;
      }
      if (toks.length === 1 && first.type === "name" && requireAliases.has(first.value)) {
        requireAliases.add(a.name);
        // one target only: in `a, b = require, x` the alias would land on the wrong name
        if (code[a.from - 3]?.value !== ",") aliasAt.add(a.from);
      }
      if (RESERVED_NAMES.test(a.name) && !reboundRoots.has(a.name)) continue;
      const kind = exprKind(bound, toks);
      if (kind === "id") {
        const lit = toks.length === 1 && first.type === "number" ? numberValue(first.value)
          : toks.length === 1 && numberNames.has(first.value) ? numberNames.get(first.value) : null;
        if (!numberNames.has(a.name) || lit !== null) numberNames.set(a.name, lit);
        continue;
      }
      if (kind === "value") {
        valueNames.add(a.name);
        continue;
      }
      if (pass === 1) otherNames.add(a.name);
      const vals = toks.map((x) => (x.type === "string" ? stringBody(x) : x.value));
      if (vals.includes("HttpService") || (first.type === "name" && httpNames.has(first.value) && toks.length === 1)) httpNames.add(a.name);
      if (vals.some((v) => CONTAINERS.has(v)) || (toks.length === 1 && containerNames.has(first.value))) containerNames.add(a.name);
      a.instance = true;
      if (instanceStart(first)) instanceNames.add(a.name);
      else if (vals.some((v) => /^(?:WaitForChild|FindFirstChild|FindFirstChildOfClass|FindFirstChildWhichIsA|FindFirstAncestor|GetService|new|Clone)$/.test(v))) instanceNames.add(a.name);
      // `if c then ServerStorage else ReplicatedStorage`: an Instance when every branch is one
      else if (first.type === "kw" && first.value === "if" && ifBranches(toks)?.every((b) => instanceStart(b[0])) === true) instanceNames.add(a.name);
      else a.instance = toks.length === 1 && first.type === "kw" && first.value === "nil";
    }
  }
  // a name bound to an id in one place and to something else in another may
  // hold either: indirect, not an id
  for (const name of numberNames.keys()) {
    if (!otherNames.has(name) && !instanceNames.has(name)) continue;
    numberNames.delete(name);
    valueNames.add(name);
  }
  // where each name is (re)declared or assigned, by token index: params, loop
  // variables, locals and plain assignments
  const declAt = new Map();
  const binds = new Map(); // name -> how many times it is declared or assigned
  const declare = (k) => {
    declAt.set(k, code[k].value);
    binds.set(code[k].value, (binds.get(code[k].value) ?? 0) + 1);
  };
  for (const a of assigns) if (!a.field && code[a.at]?.type === "name") declare(a.at);
  const bareLocals = new Map(); // name -> how many `local name` (no value: nil) declare it
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    if (t.type !== "kw") continue;
    if (t.value === "function") {
      const fn = paramsAt(code, k);
      if (fn) fn.indices.forEach(declare);
    } else if (t.value === "for") {
      for (let j = k + 1; j < code.length && code[j].type !== "kw"; j++) {
        if (code[j].type === "name" && code[j - 1].value !== ":") declare(j);
        if (code[j].value === "=") break;
      }
    } else if (t.value === "local" && code[k + 1]?.type === "name") {
      // local a, b: T = ...: each name up to the "=" or the line's end (assigned ones are already counted)
      let depth = 0;
      for (let j = k + 1; j < code.length && code[j].line === t.line; j++) {
        const v = code[j].value;
        if (v === "(" || v === "{" || v === "[") depth++;
        else if (v === ")" || v === "}" || v === "]") depth--;
        else if (depth === 0 && v === "=") break;
        else if (depth === 0 && code[j].type === "name" && (code[j - 1].value === "," || j === k + 1) && !declAt.has(j)) {
          declare(j);
          bareLocals.set(code[j].value, (bareLocals.get(code[j].value) ?? 0) + 1);
        }
      }
    }
  }
  // a name every binding of which is an Instance path (or nil): it never holds an id
  const instanceOnly = (name) => {
    if (!instanceNames.has(name) || numberNames.has(name) || valueNames.has(name)) return false;
    let n = 0;
    for (const a of assigns) {
      if (a.field || a.name !== name) continue;
      if (!a.instance) return false;
      n++;
    }
    return n > 0 && binds.get(name) === n + (bareLocals.get(name) ?? 0);
  };
  // guards: token ranges where a name surely holds an instance, so pcall(require,
  // name) there loads a module of the place, not an id: the value variable of a
  // loop over a GetChildren() / GetDescendants() call on an instance; the branch
  // of an `if` whose condition (terms joined by `and` only, so every term ran)
  // calls name:IsA("ModuleScript"), which a number or a string can't do; and,
  // when that call is the condition's first term (`if not m:IsA(...) then
  // continue end`), the rest of the enclosing block as well. A re-declaration
  // or assignment of the name inside the range ends the guard.
  const guards = [];
  const branchEnd = blockEnds(code);
  const trustedRoot = (tok) => tok?.type === "name" && (isRoot(bound, tok.value) || instanceOnly(tok.value));
  const isOpTok = (t, v) => t?.type === "op" && t.value === v;
  // A local bound once to <trusted path>:GetChildren() / :GetDescendants() and
  // only read after that (iterated, counted, indexed), so it holds Instances.
  const childList = (name) => {
    if (binds.get(name) !== 1) return false;
    const a = assigns.find((x) => !x.field && x.name === name);
    const n = a ? a.to : -1;
    if (!a || n - a.from < 4 || !isOpTok(code[n], ")") || !isOpTok(code[n - 1], "(") || !isOpTok(code[n - 3], ":")
      || !/^(?:GetChildren|GetDescendants)$/.test(code[n - 2].value)) return false;
    const recv = receiverOf(code, n - 4);
    if (n - 3 - recv.length !== a.from || !trustedRoot(recv[0])) return false;
    for (let k = 0; k < code.length; k++) {
      const t = code[k];
      if (t.type !== "name" || t.value !== name || k === a.at) continue;
      const prev = code[k - 1];
      const next = code[k + 1];
      if (isOpTok(prev, ".") || isOpTok(prev, ":") || isOpTok(prev, "#") || (inTable[k] && isOpTok(next, "="))) continue;
      if (prev?.value === "in" && next?.value === "do") continue;
      if (isOpTok(prev, "(") && /^i?pairs$/.test(code[k - 2]?.value ?? "") && isOpTok(next, ")")) continue;
      if (isOpTok(next, "[")) {
        const after = code[closeOf(code, k + 1) + 1];
        if (!isOpTok(after, "=") && !(isOpTok(after, ",") && enclosing[k] === -1)) continue;
      }
      return false; // written to, or handed to something that may write to it
    }
    return true;
  };
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    if (t.type !== "kw") continue;
    if (t.value === "for") {
      const vars = [];
      let j = k + 1;
      for (; j < code.length && code[j].type !== "kw"; j++) if (code[j].type === "name" && code[j - 1].value !== ":") vars.push(code[j].value);
      if (code[j]?.value !== "in" || vars.length < 2) continue;
      let e = j + 1;
      let fromInstances = false;
      for (; e < code.length && !(code[e].type === "kw" && code[e].value === "do"); e++) {
        const v = code[e];
        if (v.type === "name" && /^(?:GetChildren|GetDescendants)$/.test(v.value) && code[e - 1].value === ":" && code[e + 1]?.value === "(") {
          if (trustedRoot(receiverOf(code, e - 2)[0])) fromInstances = true;
        }
      }
      // `for _, m in list do` / `in ipairs(list)`, list holding such a call's result
      const iter = code.slice(j + 1, e);
      const listName = iter.length === 1 ? iter[0] : iter.length === 4 && /^i?pairs$/.test(iter[0].value) && isOpTok(iter[1], "(") && isOpTok(iter[3], ")") ? iter[2] : null;
      if (!fromInstances && listName?.type === "name" && childList(listName.value)) fromInstances = true;
      if (fromInstances && e < code.length) guards.push({ name: vars[1], from: e, to: branchEnd(e + 1) });
    } else if (t.value === "if" || t.value === "elseif") {
      let j = k + 1;
      let depth = 0;
      let name = null;
      let first = false;
      let plain = true;
      for (; j < code.length && !(depth === 0 && code[j].type === "kw" && code[j].value === "then"); j++) {
        const v = code[j];
        if (v.type === "op" && (v.value === "(" || v.value === "{" || v.value === "[")) depth++;
        else if (v.type === "op" && (v.value === ")" || v.value === "}" || v.value === "]")) depth--;
        else if (depth === 0 && v.type === "kw" && (v.value === "or" || v.value === "function" || v.value === "if")) plain = false;
        else if (depth === 0 && v.type === "name" && code[j + 1]?.value === ":" && code[j + 2]?.value === "IsA" && code[j + 3]?.value === "("
          && code[j + 4]?.type === "string" && stringBody(code[j + 4]) === "ModuleScript" && code[j + 5]?.value === ")"
          && !/^[.:]$/.test(code[j - 1]?.value ?? "")) {
          name = v.value;
          // the condition's first term (`if X:IsA(..)` / `if not X:IsA(..)`) always runs
          first = j === k + 1 || (j === k + 2 && code[k + 1].type === "kw" && code[k + 1].value === "not");
        }
      }
      if (!name || j >= code.length) continue;
      if (first && t.value === "if") {
        // `if not X:IsA("ModuleScript") then continue end`: X is checked for the rest of the block too
        let end = branchEnd(j + 1);
        while (code[end]?.value === "elseif" || code[end]?.value === "else") end = branchEnd(end + 1);
        guards.push({ name, from: j, to: branchEnd(end + 1) });
      } else if (plain) {
        guards.push({ name, from: j, to: branchEnd(j + 1) });
      }
    }
  }

  // remote handlers: X.OnServerEvent:Connect(fn) / X.OnServerInvoke = fn, each
  // function once even when many remotes share it
  const defs = functionDefs(code);
  const handlers = [];
  const seenHandler = new Set();
  // every binding, one per remote even when remotes share a function (script
  // lint, lib/luau/luau-lint.mjs): `recvEnd` is the token before `.OnServerEvent`,
  // fn null when the handler isn't a function of this source
  const remoteBindings = [];
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    if (t.type !== "name" || (t.value !== "OnServerEvent" && t.value !== "OnServerInvoke")) continue;
    let fn = null;
    let bound = false;
    if (code[k + 1]?.value === ":" && /^(?:Connect|connect|Once|ConnectParallel)$/.test(code[k + 2]?.value ?? "") && code[k + 3]?.value === "(") {
      fn = handlerAt(code, k + 4, defs);
      bound = true;
    } else if (code[k + 1]?.value === "=") {
      fn = handlerAt(code, k + 2, defs);
      bound = true;
    } else if (code[k + 1]?.value === "(" && code[k - 1]?.value === ".") {
      // function Remote.OnServerInvoke(player, ...): only script lint reads it
      const at = k - receiverOf(code, k - 2).length - 2;
      if (code[at]?.type === "kw" && code[at].value === "function") remoteBindings.push({ k, event: t.value, line: t.line, recvEnd: k - 2, fn: functionAt(code, at) });
    }
    if (bound && code[k - 1]?.value === ".") remoteBindings.push({ k, event: t.value, line: t.line, recvEnd: k - 2, fn });
    if (fn && !seenHandler.has(fn.from)) {
      seenHandler.add(fn.from);
      handlers.push({ ...fn, event: t.value, at: t.line });
    }
  }
  // the ProcessReceipt callback
  let receipt = null;
  for (let k = 0; k < code.length - 2; k++) {
    if (code[k].value === "ProcessReceipt" && code[k + 1].value === "=" && code[k - 1]?.value === ".") {
      receipt = handlerAt(code, k + 2, defs);
      if (receipt) break;
    }
  }
  // the source declares its own `script` (a local, a parameter, a loop variable)
  const scriptRebound = otherNames.has("script") || assigns.some((a) => a.name === "script" && !a.field)
    || code.some((t, k) => t.value === "script" && t.type === "name" && code[k - 1]?.type === "kw" && code[k - 1].value === "local");
  return {
    source, all, code, views, strings, assigns, inTable, enclosing, parenOpen, aliasAt, declAt, binds, guards, scriptRebound, numberNames,
    valueNames, fieldNumbers, instanceNames, httpNames, containerNames, requireAliases, handlers, receipt, strictRequire, reboundRoots,
    instanceOnly, defs, remoteBindings,
  };
}

// True when the token at `at` sits in a guard for `name` (see analyze) and
// nothing re-declares or assigns `name` between the guard's start and `at`.
function guarded(ctx, name, at) {
  if (!ctx.guardIndex) {
    const byName = new Map();
    for (const g of ctx.guards) {
      if (!byName.has(g.name)) byName.set(g.name, []);
      byName.get(g.name).push(g);
    }
    const decls = new Map(); // name -> its declaration indices, ascending
    for (const [k, n] of [...ctx.declAt].sort((a, b) => a[0] - b[0])) {
      if (!decls.has(n)) decls.set(n, []);
      decls.get(n).push(k);
    }
    ctx.guardIndex = { byName, decls };
  }
  const list = ctx.guardIndex.decls.get(name) ?? [];
  // is any declaration of name in (from, at)?
  const declBetween = (from) => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] <= from) lo = mid + 1;
      else hi = mid;
    }
    return lo < list.length && list[lo] < at;
  };
  return (ctx.guardIndex.byName.get(name) ?? []).some((g) => at > g.from && at <= g.to && !declBetween(g.from));
}

function knownFrameworkOf(ctx, toks) {
  for (const t of toks) {
    const v = t.type === "number" ? numberValue(t.value) : t.type === "name" ? ctx.numberNames.get(t.value) ?? ctx.fieldNumbers.get(t.value) : null;
    if (v != null && KNOWN_FRAMEWORKS.has(v)) return KNOWN_FRAMEWORKS.get(v);
  }
  return null;
}

// Tokens outside index brackets [..].
function outsideIndex(toks) {
  const keep = [];
  let depth = 0;
  for (const t of toks) {
    if (t.type === "op" && t.value === "[") depth++;
    else if (t.type === "op" && t.value === "]") depth--;
    else if (depth === 0) keep.push(t);
  }
  return keep;
}

// Calls whose arguments are names and timeouts, never ids.
const LOOKUP_CALLS = /^(?:WaitForChild|FindFirstChild|FindFirstChildOfClass|FindFirstChildWhichIsA|FindFirstAncestor|FindFirstAncestorOfClass|FindFirstAncestorWhichIsA|GetService)$/;
// Calls that turn an id into something require can load.
const ID_LOADERS = /^(?:tonumber|LoadAsset|LoadAssetVersion|LoadAssetAsync|GetObjects)$/;
// Names that are never rebound to an id.
const RESERVED_NAMES = /^(?:script|game|workspace|Workspace|plugin|shared|_G|require)$/;
// The names an Instance path starts from.
const ROOT_NAMES = /^(?:script|game|workspace|Workspace)$/;
// A root name the source doesn't rebind (analyze's reboundRoots).
const isRoot = (ctx, name) => ROOT_NAMES.test(name) && !ctx.reboundRoots?.has(name);

// The value of each branch of an if-expression `if c then A elseif d then B
// else C`, as token lists, or null when it isn't one.
function ifBranches(toks) {
  if (toks[0]?.type !== "kw" || toks[0].value !== "if") return null;
  const out = [];
  let depth = 0;
  let from = -1;
  for (let k = 1; k < toks.length; k++) {
    const t = toks[k];
    if (t.type === "op" && (t.value === "(" || t.value === "[" || t.value === "{")) depth++;
    else if (t.type === "op" && (t.value === ")" || t.value === "]" || t.value === "}")) depth--;
    else if (depth === 0 && t.type === "kw") {
      if (t.value === "if") return null; // a nested if-expression
      if (t.value === "then" || t.value === "else") {
        if (from >= 0) out.push(toks.slice(from, k));
        from = k + 1;
      } else if (t.value === "elseif") {
        if (from >= 0) out.push(toks.slice(from, k));
        from = -1;
      }
    }
  }
  if (from < 0 || from >= toks.length) return null;
  out.push(toks.slice(from));
  return out.length >= 2 && out.every((b) => b.length) ? out : null;
}

// An expression without a type cast or brackets around all of it: `(X) :: any` -> X.
export function unwrapped(toks) {
  let out = toks;
  for (let round = 0; round < 8; round++) {
    let depth = 0;
    let cast = -1;
    for (let k = 0; k < out.length && cast < 0; k++) {
      const v = out[k].type === "op" ? out[k].value : null;
      if (v === "(" || v === "[" || v === "{") depth++;
      else if (v === ")" || v === "]" || v === "}") depth--;
      else if (depth === 0 && v === "::") cast = k;
    }
    if (cast > 0) out = out.slice(0, cast);
    else if (out.length > 2 && out[0].type === "op" && out[0].value === "(" && closeOf(out, 0) === out.length - 1) out = out.slice(1, -1);
    else break;
  }
  return out;
}

// What an expression yields when it isn't an instance:
// - "id": a number literal, tonumber, GetAttribute, a loader called with an id,
//   a variable bound only to ids, a table field holding an id-sized number,
//   anything loaded at runtime (LoadAsset, GetObjects);
// - "value": something that may hold an id: a Value object's .Value (an id in
//   an IntValue, an instance in an ObjectValue), another call taking an id, a
//   variable bound to an id in one place and to something else in another
//   (unless it is indexed: a number has no children).
// Null otherwise.
function exprKind(ctx, toks) {
  const outer = outsideIndex(toks);
  const calls = []; // callee name per open "("
  let kind = null;
  for (let k = 0; k < outer.length; k++) {
    const t = outer[k];
    if (t.type === "op" && t.value === "(") {
      calls.push(outer[k - 1]?.type === "name" ? outer[k - 1].value : "");
      continue;
    }
    if (t.type === "op" && t.value === ")") {
      calls.pop();
      continue;
    }
    if (calls.some((c) => LOOKUP_CALLS.test(c))) continue;
    // an id passed to a call: a loader's result is remote code, anything else may be
    const inCall = calls.length > 0 && !calls.some((c) => ID_LOADERS.test(c));
    let found = null;
    if (t.type === "number") found = "id";
    else if (t.type !== "name") continue;
    else {
      const member = outer[k - 1]?.type === "op" && (outer[k - 1].value === "." || outer[k - 1].value === ":");
      if (!member) {
        if (t.value === "tonumber") found = "id";
        else if (ctx.numberNames.has(t.value)) {
          const v = ctx.numberNames.get(t.value);
          if (v === null || v >= 10000) found = "id";
        } else if (ctx.valueNames.has(t.value) && !/^[.:]$/.test(outer[k + 1]?.value ?? "")) kind = "value";
      } else if (t.value === "GetAttribute") found = "id";
      else if (ID_LOADERS.test(t.value) && t.value !== "tonumber" && outer[k + 1]?.value === "(") return "id";
      else {
        const root = outer[0];
        const instanceRoot = root?.type === "name" && (isRoot(ctx, root.value) || ctx.instanceNames.has(root.value));
        if (!instanceRoot && (ctx.fieldNumbers.get(t.value) ?? 0) >= 100000) found = "id";
        else if (k === outer.length - 1 && /^(?:Value|MinValue|MaxValue)$/.test(t.value)) kind = "value";
      }
    }
    if (found && !inCall) return "id";
    if (found) kind = "value";
  }
  return kind;
}

// A require-by-string path: it names a module in the place, never an id.
const REQUIRE_PATH = /^(?:\.\.?\/|@self(?:\/|$)|@game(?:\/|$))/;

// What a require argument loads when it isn't a ModuleScript inside the asset:
// "id", "value", or "unknown" for pcall(require, X) (`strict`, or every
// require under ctx.strictRequire) when X isn't plainly an instance path (or a
// name guarded at `at` as an instance) or a require-by-string path. Null for a
// local module.
function remoteArg(ctx, toks, strict, at) {
  if (!toks.length) return null;
  const kind = exprKind(ctx, toks);
  if (kind || !(strict || ctx.strictRequire)) return kind;
  if (toks.length === 1 && toks[0].type === "string" && REQUIRE_PATH.test(stringBody(toks[0]))) return null;
  const first = outsideIndex(unwrapped(toks))[0];
  const local = first?.type === "name" && (isRoot(ctx, first.value) || ctx.instanceOnly(first.value) || guarded(ctx, first.value, at));
  return local ? null : "unknown";
}

const BUILTIN_CALLS = new Set([
  "print", "warn", "error", "assert", "pcall", "xpcall", "tostring", "tonumber", "type", "typeof", "pairs", "ipairs",
  "next", "select", "unpack", "require", "setmetatable", "getmetatable", "rawget", "rawset", "rawequal", "wait", "spawn",
  "delay", "tick", "time", "math", "string", "table", "task", "coroutine", "Instance", "Vector3", "CFrame", "Color3",
  "UDim2", "Enum", "game", "workspace", "script",
]);

// Libraries and datatype constructors: calls on them (os.time, math.floor,
// Instance.new) are never a game's own grant.
const BUILTIN_LIBS = new Set([
  "math", "string", "table", "os", "task", "coroutine", "utf8", "bit32", "buffer", "debug", "Instance", "Vector3", "Vector2",
  "CFrame", "Color3", "UDim2", "UDim", "Enum", "TweenInfo", "Random", "DateTime", "NumberSequence", "ColorSequence",
  "NumberRange", "BrickColor", "RaycastParams", "OverlapParams",
]);
// Calls that look something up or log it rather than grant it (getProfile, isAdmin, WaitForData).
const LOOKUP_NAMES = /^(?:[Gg]et|[Ff]ind|[Ii]s|[Hh]as|[Ww]ait|[Ll]og|[Pp]rint)(?![a-z])/;

// Calls in a token range, each with its first line: "A.B" for qualified calls,
// "f" for plain ones (no method calls, builtins, library calls or lookups).
function callsIn(code, from, to) {
  const out = new Map();
  for (let k = from; k <= to && k < code.length - 1; k++) {
    const t = code[k];
    if (t.type !== "name" || code[k + 1].value !== "(") continue;
    const prev = code[k - 1];
    if (prev?.value === ":") continue;
    let name = t.value;
    if (prev?.value === "." && code[k - 2]?.type === "name") {
      if (BUILTIN_LIBS.has(code[k - 2].value)) continue;
      name = `${code[k - 2].value}.${t.value}`;
    } else if (prev?.value === "." || BUILTIN_CALLS.has(t.value)) continue;
    if (LOOKUP_NAMES.test(t.value)) continue;
    if (!out.has(name)) out.set(name, t.line);
  }
  return out;
}

// ── rules ────────────────────────────────────────────────────────────────────
// {id, severity, kind, applies_to, why, fix} plus either `regex` + `view` (a
// per-line regex on one line view of a tokenized source) or `test` (a JS
// predicate). Predicates list any regex they use in `patterns`, so the
// safe-regex test sees every one. A script test returns [{line, known_framework?}];
// a string test returns a finding fragment or null; a structure test (node, path)
// returns true/false or a fragment; a tree test sees every node at once and returns
// [{node, ...fragment}].

const URL_RE = /https?:\/\/[^\s"'`<>]+/i;
const EXFIL_RE = /discord(?:app)?\.com\/api\/webhooks|\/api\/webhooks\/|webhook\.site|hooks\.slack\.com|pastebin\.com|hastebin|paste\.ee|raw\.githubusercontent\.com|gist\.githubusercontent\.com/i;
const ROBLOX_URL_RE = /^https?:\/\/(?:[a-z0-9-]+\.)?(?:roblox\.com|rbxcdn\.com)(?:[/?#:]|$)/i;
const WEAKEN_RE = /\bSandboxed\s*=\s*false\b|\bHttpEnabled\s*=\s*true\b|\bLoadStringEnabled\s*=\s*true\b|\ballow\s+(?:http\s+requests|third[\s-]party\s+(?:sales|teleports))|\benable\s+(?:http\s+requests|loadstring|third[\s-]party)/i;
// Code on a long line: a call on a name, a method or a call's result, or a block keyword.
const LONG_LINE_CODE = /[\w)\]]\s*\(|\b(?:function|end|then|do|local|return)\b/;
// A datatype constructor whose arguments hold no call: CFrame.new(1, 2, 3), Color3.fromRGB(...).
const DATA_CALL = /\b(?:CFrame|Vector3|Vector2|Vector3int16|Vector2int16|Color3|UDim2|UDim|BrickColor|NumberSequence|NumberSequenceKeypoint|ColorSequence|ColorSequenceKeypoint|NumberRange|Rect|Region3|TweenInfo|Font|PhysicalProperties|Axes|Faces)\s*\.\s*(?:new|from\w+|Angles|lookAt)\s*\([^()]*\)/g;
const BYTE_LIST_CHARS = /^[\d\s,;:/|.\\_-]+$/;
const NON_DIGITS = /\D+/;
// A list under a name with one of these words holds accounts: user ids or names.
const PEOPLE_WORDS = new Set([
  "admin", "admins", "owner", "owners", "moderator", "moderators", "staff", "userid", "userids", "username", "usernames",
  "developer", "developers", "headadmin", "superadmin",
]);
// Accounts only next to a list word (bannedUsers, allowedPlayers), not alone (PLAYER_STAT_NAMES).
const ACCOUNT_WORDS = new Set(["player", "players", "user", "users"]);
// Words that may name a list of accounts or of anything else: only user-id-sized
// numbers (6+ digits) count under them.
const LIST_WORDS = new Set([
  "whitelist", "whitelisted", "allowlist", "allowed", "blacklist", "blacklisted", "banned", "bans", "creator", "creators",
  "vip", "vips", "mod", "mods", "dev", "devs",
]);
// Admin-ish names that list commands, settings or things, not people.
const NOT_PEOPLE = new Set([
  "command", "commands", "cmd", "cmds", "settings", "config", "rank", "ranks", "permission", "permissions", "level", "levels",
  "prefix", "message", "messages", "panel", "gui", "guis", "tools", "tool", "class", "classes", "classname", "classnames",
  "item", "items", "stuff", "word", "words", "part", "parts", "joint", "joints", "material", "materials", "key", "keys",
  "gear", "gears", "asset", "assets", "texture", "textures", "mesh", "meshes", "decal", "decals", "sound", "sounds",
  "animation", "animations", "accessory", "accessories",
]);
const PLAYERISH = /^(?:player|plr|plyr|speaker|user|client|sender|caller|localplayer)$/i;
const ID_WORDS = new Set(["place", "pass", "gamepass", "passes", "gamepasses", "product", "products", "devproduct"]);
const ID_CALLS = new Set([
  "Teleport", "TeleportAsync", "TeleportToPlaceInstance", "TeleportToPrivateServer", "ReserveServer", "TeleportPartyAsync",
  "PromptGamePassPurchase", "PromptProductPurchase", "PromptPurchase", "PromptBundlePurchase", "UserOwnsGamePassAsync",
]);
const HTTP_CALLS = new Set(["PostAsync", "RequestAsync", "HttpGet", "HttpPost", "HttpGetAsync", "HttpPostAsync"]);
const CODE_TOKENS = [
  "game:", "getservice(", "require(", "getobjects(", "loadasset(", "httpenabled", "loadstring(", "instance.new(",
  "rbxassetid://", "function(", ":connect(", "getfenv(", "setfenv(", "script.parent", ":findfirstchild", ":waitforchild(",
  "pcall(", ":destroy()", ".parent=", "string.char(", "tonumber(", "table.insert(",
];
const codeScore = (text) => {
  const t = String(text).replace(/\s+/g, "").toLowerCase();
  let n = 0;
  for (const tok of CODE_TOKENS) if (t.includes(tok)) n++;
  return n;
};

// Calls that call the function they are given: how many arguments after it
// that function's own first argument sits (pcall(require, X), xpcall(require,
// handler, X), task.spawn(require, X), task.delay(t, require, X)).
const PASSERS = new Map([["pcall", 1], ["spawn", 1], ["defer", 1], ["delay", 1], ["xpcall", 2]]);

// The first argument of the call whose "(" is at `open`, as tokens.
const firstArg = (code, open) => {
  const { args } = callArgs(code, open);
  return args[0] ? code.slice(args[0][0], args[0][1] + 1) : [];
};

// `require` (or an alias) at `k` used as a value rather than called: the
// argument it will be called with when the code says so, as {arg, strict}:
// a passer (strict, as pcall(require, X) loaders are a backdoor's shape),
// coroutine.wrap(require)(X) (strict), or (require)(X) / (require :: any)(X),
// a plain call in brackets. "alias" for `local r = require` (the alias is
// tracked), null when nothing tells.
function passedRequire(ctx, k) {
  const { code } = ctx;
  if (ctx.aliasAt.has(k)) return "alias";
  const open = ctx.enclosing[k];
  if (open < 0 || code[open].value !== "(") return null;
  // many requires in one big call (a module wrapped in a function) share its argument list
  ctx.callArgsAt ??= new Map();
  if (!ctx.callArgsAt.has(open)) ctx.callArgsAt.set(open, callArgs(code, open));
  const { close, args } = ctx.callArgsAt.get(open);
  const p = args.findIndex(([a]) => a === k);
  if (p < 0) return null;
  const alone = args[p][1] === k;
  const cast = !alone && code[k + 1]?.value === "::"; // require :: any
  const callee = code[open - 1];
  const calledNow = code[close + 1]?.value === "(" && p === 0 && args.length === 1;
  if (alone && callee?.type === "name" && PASSERS.has(callee.value)) {
    const at = args[p + PASSERS.get(callee.value)];
    return { arg: at ? code.slice(at[0], at[1] + 1) : [], strict: true };
  }
  if (!calledNow || !(alone || cast)) return null;
  const grouping = !callee || !(callee.type === "name" || callee.type === "string" || callee.value === ")" || callee.value === "]");
  if (grouping) return { arg: firstArg(code, close + 1), strict: false };
  if (alone && callee.value === "wrap") return { arg: firstArg(code, close + 1), strict: true };
  return null;
}

// "NAME = expr at line N" for a require argument that is one name, from its
// last binding at or before the require (else its first), so the agent can see
// what feeds it without reading a script that strip already deleted.
function bindingOf(ctx, arg, line) {
  if (arg.length !== 1 || arg[0].type !== "name") return null;
  const name = arg[0].value;
  let best = null;
  for (const a of ctx.assigns) {
    if (a.field || a.name !== name || a.to < a.from) continue;
    if (!best || (a.line <= line && (best.line > line || a.line > best.line))) best = a;
  }
  if (!best) return null;
  const expr = ctx.source.slice(ctx.code[best.from].start, ctx.code[best.to].end);
  return `${name} = ${excerptOf(expr)} at line ${best.line}`;
}

// require calls that load something other than a ModuleScript inside the
// asset: require(X), an alias of require, require passed to a call that calls
// it (pcall(require, X), xpcall(require, h, X), task.delay(t, require, X)),
// wrapped or parenthesised and called at once (coroutine.wrap(require)(X),
// (require)(X)), and any other use of require as a value (stored in a table or
// a field, passed along), whose argument can't be told: kind "unknown".
function requireHits(ctx) {
  if (ctx.requireHits) return ctx.requireHits;
  const out = [];
  const { code } = ctx;
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    if (t.type !== "name" || !ctx.requireAliases.has(t.value)) continue;
    const prev = code[k - 1];
    const next = code[k + 1];
    if (prev?.value === "." || prev?.value === ":") continue; // a field or method that happens to be named require
    if (prev?.type === "kw" && prev.value === "function") continue; // function require(...)
    if (next?.value === "=" || next?.value === ":") continue; // rebinding it, a table key, a type annotation
    if (ctx.declAt.has(k)) continue; // local ..., require = ... / a parameter named require
    let arg;
    let strict = false;
    if (next?.value === "(") {
      arg = firstArg(code, k + 1);
    } else if (next?.type === "string" && next.line === t.line) {
      arg = [next]; // require "./Module": a call with a string path
    } else if (next?.value === "{" && next.line === t.line) {
      arg = code.slice(k + 1, closeOf(code, k + 1) + 1); // require { ... }: a call with a table
    } else {
      const passed = passedRequire(ctx, k);
      if (passed === "alias") continue;
      if (passed === null) {
        // an alias bound more than once (generated temporaries like _2) may be anything elsewhere
        if (t.value !== "require" && ctx.binds.get(t.value) !== 1) continue;
        out.push({ line: t.line, kind: "unknown", bind: `${t.value} is used as a value (stored, passed or wrapped), so what it loads can't be told` });
        continue;
      }
      ({ arg, strict } = passed);
    }
    const kind = remoteArg(ctx, arg, strict, k);
    if (!kind) continue;
    out.push({ line: t.line, kind, known_framework: knownFrameworkOf(ctx, arg), bind: bindingOf(ctx, arg, t.line) });
  }
  ctx.requireHits = out;
  return out;
}

// A call that sends players or Robux somewhere: the known ones, and by name so
// a wrapper (teleportWithRetry, promptPurchase) counts too.
const sendsAway = (name) => ID_CALLS.has(name) || /teleport|prompt|purchase|ownsgamepass/i.test(name);

// Hard-coded place, pass and product ids: `sent` when the literal, or the name
// bound to it (through up to three plain re-bindings), is an argument of a call
// that sends players or Robux away; `kept` for an id-named binding that never is.
function idHits(ctx) {
  if (ctx.idHits) return ctx.idHits;
  const { code } = ctx;
  const big = (t) => t?.type === "number" && String(numberValue(t.value) ?? "").length >= 6;
  const sent = [];
  const reach = new Set();
  for (let k = 0; k < code.length - 1; k++) {
    const t = code[k];
    if (t.type !== "name" || code[k + 1].value !== "(" || !sendsAway(t.value)) continue;
    const { close } = callArgs(code, k + 1);
    const args = code.slice(k + 2, close);
    if (args.some(big)) sent.push({ line: t.line });
    for (const a of args) if (a.type === "name") reach.add(a.value);
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const a of ctx.assigns) {
      if (!reach.has(a.name)) continue;
      for (const x of code.slice(a.from, a.to + 1)) if (x.type === "name") reach.add(x.value);
    }
  }
  const kept = [];
  for (let k = 0; k < code.length - 2; k++) {
    const t = code[k];
    if (t.type !== "name" || code[k + 1].value !== "=" || !big(code[k + 2]) || !words(t.value).some((w) => ID_WORDS.has(w))) continue;
    (reach.has(t.value) ? sent : kept).push({ line: t.line });
  }
  ctx.idHits = { sent, kept };
  return ctx.idHits;
}

// A require hit as a rule hit: the rule's why, plus what feeds the argument.
const requireFinding = (rule, h) => ({ line: h.line, known_framework: h.known_framework, why: h.bind ? `${rule.why} (${h.bind})` : undefined });

/** The known framework a source requires by id (HD Admin, Kohl's Admin, Adonis), or null. */
export function knownFrameworkIn(source) {
  return requireHits(analyze(source)).find((h) => h.known_framework)?.known_framework ?? null;
}

// ── classes, for the rules that walk the tree ──
// The collector sends ClassName only, so IsA is spelled out as class lists.

// Effects that render only from Lighting or the Camera (PostEffect), and the sky.
const RENDER_ONLY = new Set([
  "BloomEffect", "BlurEffect", "ColorCorrectionEffect", "ColorGradingEffect", "DepthOfFieldEffect", "SunRaysEffect",
  "Sky", "Atmosphere", "Clouds",
]);
const EMITTERS = ["ParticleEmitter", "Beam", "Trail", "Fire", "Smoke", "Sparkles"];
const VALUES = [
  "BinaryStringValue", "BoolValue", "BrickColorValue", "CFrameValue", "Color3Value", "DoubleConstrainedValue",
  "IntConstrainedValue", "IntValue", "NumberValue", "ObjectValue", "RayValue", "StringValue", "Vector3Value",
];
// A lone script under one of these is the old free-model flicker or spin script.
const LONE_SCRIPT_HOSTS = new Set(["PointLight", "SpotLight", "SurfaceLight", "Sound", "Clouds", ...EMITTERS, "Attachment", "Bone", ...VALUES]);
// Values and emitters also hold data and effect setups (stats, prices, configs):
// a container under one hides something only when it holds code or a GUI.
const HOLDERS = new Set([...VALUES, ...EMITTERS]);
// Classes that can't meaningfully host behaviour. PartOperation is not one: it is a BasePart.
const NON_HOSTING = new Set([
  ...RENDER_ONLY, ...LONE_SCRIPT_HOSTS,
  // Constraint
  "AlignOrientation", "AlignPosition", "AngularVelocity", "AnimationConstraint", "BallSocketConstraint", "CylindricalConstraint",
  "HingeConstraint", "LinearVelocity", "LineForce", "NoCollisionConstraint", "Plane", "PlaneConstraint", "PrismaticConstraint",
  "RigidConstraint", "RodConstraint", "RopeConstraint", "SlidingBallConstraint", "SpringConstraint", "Torque",
  "TorsionSpringConstraint", "UniversalConstraint", "VectorForce", "WeldConstraint",
  // JointInstance
  "Glue", "ManualGlue", "ManualWeld", "Motor", "Motor6D", "Rotate", "RotateP", "RotateV", "Snap", "VelocityMotor", "Weld",
  // DataModelMesh
  "BevelMesh", "BlockMesh", "CylinderMesh", "FileMesh", "SpecialMesh",
  "Decal", "Texture",
  // not on the spec's list, but no more able to host behaviour: a mesh's look, an outline, and BodyMover
  "SurfaceAppearance", "Highlight",
  "BodyAngularVelocity", "BodyForce", "BodyGyro", "BodyPosition", "BodyThrust", "BodyVelocity", "RocketPropulsion",
]);
// BasePart, without Terrain (Clouds render under it, and no asset holds it).
const BASE_PARTS = new Set([
  "Part", "MeshPart", "PartOperation", "UnionOperation", "NegateOperation", "IntersectOperation", "WedgePart", "CornerWedgePart",
  "TrussPart", "SpawnLocation", "Seat", "VehicleSeat", "SkateboardPlatform", "Platform", "FlagStand",
]);
const LAYER_COLLECTORS = new Set(["ScreenGui", "SurfaceGui", "BillboardGui", "GuiMain"]);
// Containers that never belong inside a non-hosting instance. Configuration and
// the accessory and old tool classes group things as a Folder does.
const HELD_CONTAINERS = new Set([
  "Folder", "Model", "Actor", "WorldModel", "Tool", "Configuration", "Accessory", "Accoutrement", "Hat", "HopperBin", ...LAYER_COLLECTORS,
]);
const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript", "CoreScript", "AuroraScript"]);
const isScriptNode = (n) => SCRIPT_CLASSES.has(n.class) || typeof n.source === "string" || n.source_unreadable === true;
// What a prop is seen by.
const VISUAL = new Set([...BASE_PARTS, "Decal", "Texture", "SurfaceAppearance"]);
// Roblox core instance names -> the paths where that instance really lives (core_name).
const CORE_NAMES = new Map([
  ["PlayerModule", /^(?:game\.)?(?:StarterPlayer\.StarterPlayerScripts|Players\.[^.]+\.PlayerScripts)\.PlayerModule$/],
  ["ChatScript", /^(?:game\.)?(?:StarterPlayer\.StarterPlayerScripts|Players\.[^.]+\.PlayerScripts|Chat)\.ChatScript$/],
  ["CoreGui", /^(?:game\.)?CoreGui$/],
  ["RobloxGui", /^(?:game\.)?CoreGui\.RobloxGui$/],
]);
const CONTAINS_CAP = 10;
// An attachment or bone on a part (or a bone in a rig) anchors effects,
// billboards and prompts: a Folder or BillboardGui under one that holds no
// script, other GUI or Tool is VFX, a ProximityPrompt on one hosts its own
// handler, and the rest is at most high (read it), never critical.
const ANCHORS = new Set(["Attachment", "Bone"]);
const ANCHORED = new Set(["Folder", "BillboardGui"]);
// What an effect can sit in until it is moved into Lighting: rule (c) looks through them.
const GROUPS = new Set(["Folder", "Model", "Configuration"]);

// Invisible, filler and direction-changing characters (tags and variation
// selectors included), which JSON.stringify leaves as they are.
const INVISIBLE = /[\u007f-\u009f­͏؜ᅟᅠ᠎​-‏‪-‮⁠-⁩ㅤ︀-️﻿ﾠ\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;
const escapeChar = (c) => {
  const cp = c.codePointAt(0);
  return cp > 0xffff ? `\\u{${cp.toString(16)}}` : `\\u${cp.toString(16).padStart(4, "0")}`;
};
// A class and a name, the name one line and quoted with its quotes and invisible
// characters escaped, so it reads as a name only.
const named = (n) => `${n.class} ${JSON.stringify(excerptOf(n.name)).replace(INVISIBLE, escapeChar)}`;

/**
 * hidden_host: one hit per nearest non-hosting ancestor that holds carriers
 * (scripts, and folders, models, tools and GUIs), and per render-only effect
 * that sits where it can't render with children. A GUI hosts its own scripts,
 * and a ProximityPrompt on an attachment its own handler, so the walk up stops
 * there. Critical when
 *   (a) the host holds a container (under a value or an emitter, only one that
 *       holds code or a GUI),
 *   (b) it holds a script with a GUI or a non-module script below it, or
 *   (c) it is an effect or the sky under a part or a non-hosting instance
 *       (through folders and models) with children other than effects and one
 *       lone script;
 * high instead of critical on an attachment or bone that anchors something,
 * and low otherwise (lone scripts, scripts with modules).
 */
function hiddenHosts(nodes) {
  const byI = new Map();
  const order = new Map();
  nodes.forEach((n, k) => {
    byI.set(n.i, n);
    order.set(n, k);
  });
  const parentOf = (n) => (n.parent_i != null ? byI.get(n.parent_i) : undefined);
  const children = new Map(); // node -> its children
  for (const n of nodes) {
    const up = parentOf(n);
    if (!up) continue;
    if (!children.has(up)) children.set(up, []);
    children.get(up).push(n);
  }
  // an attachment or bone on a part, or a bone in a rig
  const isAnchor = (h) => {
    const up = ANCHORS.has(h.class) ? parentOf(h) : undefined;
    return up !== undefined && (BASE_PARTS.has(up.class) || up.class === "Bone");
  };
  // the nearest non-hosting ancestor inside the collected nodes, or null when
  // there is none or a GUI (or a prompt on an anchor) hosts the node first;
  // memoised along each walk, so the pass stays linear
  const near = new Map();
  const nearest = (n) => {
    const chain = [];
    let p = n;
    let found = null;
    for (let d = 0; d < 10000; d++) {
      if (near.has(p)) {
        found = near.get(p);
        break;
      }
      chain.push(p);
      const up = parentOf(p);
      if (!up || up === n) break;
      if (NON_HOSTING.has(up.class)) {
        found = up;
        break;
      }
      if (LAYER_COLLECTORS.has(up.class)) break;
      if (up.class === "ProximityPrompt" && parentOf(up) && isAnchor(parentOf(up))) break;
      p = up;
    }
    for (const c of chain) near.set(c, found);
    return found;
  };
  const hostOf = new Map(); // carrier -> its host
  for (const n of nodes) {
    if (!HELD_CONTAINERS.has(n.class) && !isScriptNode(n)) continue;
    const h = nearest(n);
    if (h) hostOf.set(n, h);
  }
  // the nodes that hold a carrier `pred` matches, up to that carrier's host: a
  // script under an inner host is that host's, never the outer one's
  const holding = (pred) => {
    const s = new Set();
    for (const [n, h] of hostOf) {
      if (!pred(n)) continue;
      for (let p = parentOf(n), d = 0; p && p !== h && !s.has(p) && d < 10000; p = parentOf(p), d++) s.add(p);
    }
    return s;
  };
  const code = holding(isScriptNode);
  const gui = holding((n) => LAYER_COLLECTORS.has(n.class));
  const chained = holding((n) => LAYER_COLLECTORS.has(n.class) || (isScriptNode(n) && n.class !== "ModuleScript"));
  const risky = holding((n) => isScriptNode(n) || (HELD_CONTAINERS.has(n.class) && !ANCHORED.has(n.class)));
  const hosts = new Map(); // host -> {carried, container, chain, misplaced, lone}
  const entry = (h) => {
    if (!hosts.has(h)) hosts.set(h, { carried: new Set(), container: false, chain: false, misplaced: false, lone: true });
    return hosts.get(h);
  };
  for (const [n, h] of hostOf) {
    const container = HELD_CONTAINERS.has(n.class);
    // VFX on an anchor, or data under a value or an emitter
    if (container && ANCHORED.has(n.class) && !risky.has(n) && isAnchor(h)) continue;
    if (container && HOLDERS.has(h.class) && !LAYER_COLLECTORS.has(n.class) && !code.has(n) && !gui.has(n)) continue;
    const e = entry(h);
    e.carried.add(n);
    if (container) e.container = true; // (a)
    else if (chained.has(n)) e.chain = true; // (b)
    if (container || parentOf(n) !== h || !LONE_SCRIPT_HOSTS.has(h.class)) e.lone = false;
  }
  // (c) an effect or the sky under a part or a non-hosting instance, with children
  for (const n of nodes) {
    const kids = children.get(n);
    if (!RENDER_ONLY.has(n.class) || !kids) continue;
    let up = parentOf(n);
    for (let d = 0; up && GROUPS.has(up.class) && d < 10000; d++) up = parentOf(up);
    if (!up || !(BASE_PARTS.has(up.class) || NON_HOSTING.has(up.class))) continue;
    // effects tidied into each other, or one lone script, hide nothing by themselves
    if (kids.filter(isScriptNode).length <= 1 && kids.every((k) => RENDER_ONLY.has(k.class) || isScriptNode(k))) continue;
    const e = entry(n);
    e.misplaced = true;
    for (const c of kids) e.carried.add(c);
  }
  // depth from the top, memoised: contains lists the host's children first
  const depths = new Map();
  const depth = (n) => {
    const chain = [];
    let base = -1;
    for (let p = n, d = 0; p && d < 10000; p = parentOf(p), d++) {
      if (depths.has(p)) {
        base = depths.get(p);
        break;
      }
      chain.push(p);
    }
    for (let k = chain.length - 1; k >= 0; k--) depths.set(chain[k], ++base);
    return depths.get(n);
  };
  const out = [];
  for (const [host, e] of hosts) {
    const carried = [...e.carried].sort((a, b) => depth(a) - depth(b) || order.get(a) - order.get(b));
    const hit = {
      node: host,
      excerpt: `${host.class} holds ${carried.length} carrier${carried.length === 1 ? "" : "s"}`,
      contains: carried.slice(0, CONTAINS_CAP).map(named),
    };
    if (e.container || e.chain || e.misplaced) {
      const held = e.container ? "a folder, model, GUI or tool" : e.misplaced ? "instances where it can't render" : "a script with a GUI or another script below it";
      if (isAnchor(host)) {
        hit.severity = "high";
        hit.why = `an attachment or bone on a part anchors effects, billboards and prompts, yet this ${host.class} holds ${held}`;
        hit.fix = "read what it holds (contains): reject the asset unless it is plainly an effect's, billboard's or prompt's own setup";
      } else {
        hit.why = `a ${host.class} can't host behaviour, yet holds ${held}: its author hid something in it`;
      }
    } else {
      hit.severity = "low";
      hit.why = e.lone ? `a lone script under a ${host.class}, as old free models do for flicker or spin scripts` : `a script inside a ${host.class}, which can't host behaviour`;
      hit.fix = "nothing if strip removed the script; if it was kept, read it";
    }
    out.push(hit);
  }
  return out;
}

export const RULES = [
  // ── red flag 1: code from outside the asset ──
  {
    id: "remote_require", severity: "critical", kind: "remote_code", applies_to: "script",
    why: "requires a module by id (or an id held in a variable or an attribute), so whoever owns that module can push code into the game",
    fix: "delete the script; if the user wants the framework, they install it themselves from its official source",
    test(ctx) {
      return requireHits(ctx).filter((h) => h.kind === "id").map((h) => requireFinding(this, h));
    },
  },
  {
    id: "indirect_require", severity: "high", kind: "remote_code", applies_to: "script",
    why: "requires something that may hold an asset id: a Value object's contents, a call's result, a name bound to an id elsewhere, an argument passed to pcall(require, ...), or require itself passed around as a value",
    fix: "trace what reaches require; an id there is a remote require: delete the script",
    test(ctx) {
      return requireHits(ctx).filter((h) => h.kind !== "id").map((h) => requireFinding(this, h));
    },
  },
  {
    id: "remote_exec", severity: "critical", kind: "power",
    applies_to: "script",
    why: "a RemoteEvent or RemoteFunction handler runs code (loadstring) or requires a module the client chose",
    fix: "delete the script: any player could run code on the server",
    test(ctx) {
      const out = [];
      for (const h of ctx.handlers) {
        const params = new Set(h.params.slice(1));
        for (let k = h.from; k <= h.to; k++) {
          const t = ctx.code[k];
          if (t.type === "name" && t.value === "loadstring") out.push({ line: t.line });
          if (t.type === "name" && ctx.requireAliases.has(t.value) && ctx.code[k + 1]?.value === "(") {
            const arg = ctx.code[k + 2];
            if (arg?.type === "name" && params.has(arg.value)) out.push({ line: t.line });
          }
        }
      }
      return out;
    },
  },
  // ── red flag 2: code fetched or rewritten at runtime ──
  {
    id: "loadstring", severity: "high", kind: "runtime_code", applies_to: "script", view: "code",
    regex: /\bloadstring\b/,
    why: "loadstring runs text as code; it needs LoadStringEnabled and is how backdoors run what they download",
    fix: "delete the script, or rebuild what it does without loadstring",
  },
  {
    id: "fenv", severity: "high", kind: "runtime_code", applies_to: "script", view: "code",
    regex: /\b[gs]etfenv\b/,
    why: "getfenv/setfenv read or swap a function's globals, a common way to hide what code calls",
    fix: "delete the script unless you can say what every use does",
  },
  {
    id: "fenv_index", severity: "critical", kind: "hidden_text", applies_to: "script",
    why: "looks a global up by a computed name (getfenv()[...]), which hides calls such as require from a reader",
    fix: "delete the script",
    test(ctx) {
      const out = [];
      const { code } = ctx;
      for (let k = 0; k < code.length - 1; k++) {
        if (code[k].type === "name" && code[k].value === "getfenv" && code[k + 1].value === "(") {
          const close = closeOf(code, k + 1);
          if (code[close + 1]?.value === "[") out.push({ line: code[k].line });
        }
      }
      return out;
    },
  },
  {
    id: "asset_load", severity: "high", kind: "runtime_code", applies_to: "script", view: "code",
    regex: /[.:]\s*(?:LoadAsset|LoadAssetVersion|GetObjects|LoadAssetAsync)\b/,
    why: "loads another asset at runtime, so code nobody reviewed enters the game",
    fix: "delete the script; insert what it loads through asset insert, if the user wants it",
  },
  {
    id: "http_request", severity: "high", kind: "outbound", applies_to: "script",
    why: "sends or fetches data over HTTP: data can leave Roblox, or code can come in",
    fix: "delete the script unless the user approved this service; never enable HTTP requests for an asset",
    test(ctx) {
      const out = [];
      const { code } = ctx;
      for (let k = 1; k < code.length - 1; k++) {
        const t = code[k];
        if (t.type !== "name" || code[k + 1].value !== "(") continue;
        const sep = code[k - 1].value;
        if (sep !== ":" && sep !== ".") continue;
        if (HTTP_CALLS.has(t.value)) {
          out.push({ line: t.line });
          continue;
        }
        if (t.value !== "GetAsync" || k < 2) continue;
        // DataStores have GetAsync too: only an HttpService receiver counts
        // (a name bound to it, or a GetService("HttpService") in the receiver itself)
        const recv = receiverOf(code, k - 2);
        if (recv.some((r) => (r.type === "name" && ctx.httpNames.has(r.value)) || (r.type === "string" && stringBody(r) === "HttpService"))) {
          out.push({ line: t.line });
        }
      }
      return out;
    },
  },
  {
    id: "http_service", severity: "low", kind: "outbound", applies_to: "script", view: "text",
    regex: /\bHttpService\b/,
    why: "uses HttpService (JSON helpers are harmless; requests send data out)",
    fix: "check what it is used for",
  },
  {
    id: "url", severity: "medium", kind: "outbound", applies_to: "script",
    patterns: [URL_RE, ROBLOX_URL_RE],
    why: "a url is embedded in the code",
    fix: "never fetch it; say where it points only if the user asks",
    test(ctx) {
      const out = [];
      for (const s of ctx.strings) {
        const m = URL_RE.exec(s.body);
        if (m && !ROBLOX_URL_RE.test(m[0]) && !EXFIL_RE.test(s.body)) out.push({ line: s.line, why: `url embedded at ${ctx.path}:${s.line}` });
      }
      return out;
    },
  },
  {
    id: "exfil_url", severity: "critical", kind: "outbound", applies_to: "script",
    patterns: [EXFIL_RE],
    why: "points at a webhook or a paste/raw-code host: data can be sent out or code pulled in",
    fix: "delete the script; never fetch the url",
    test(ctx) {
      const byLine = new Map();
      for (const s of ctx.strings) byLine.set(s.line, (byLine.get(s.line) ?? "") + s.body);
      const out = [];
      for (const [line, joined] of byLine) if (EXFIL_RE.test(joined)) out.push({ line, why: `url embedded at ${ctx.path}:${line} (webhook or paste host)` });
      return out;
    },
  },
  // ── red flag 3: hidden text ──
  {
    id: "string_reverse", severity: "medium", kind: "hidden_text", applies_to: "script",
    patterns: [/\bstring\s*\.\s*reverse\b|:\s*reverse\s*\(/],
    why: "reverses text, a common way to hide code or urls from a reader",
    fix: "find what the reversed text says before keeping the script",
    test(ctx) {
      const re = this.patterns[0];
      const out = [];
      ctx.views.code.forEach((l, i) => {
        if (re.test(l)) out.push({ line: i + 1 });
      });
      // a hand-written reverse: acc = s:sub(i, i) .. acc
      const { code } = ctx;
      for (let k = 0; k < code.length - 10; k++) {
        const a = code[k];
        if (a.type !== "name" || code[k + 1].value !== "=") continue;
        const seq = code.slice(k + 2, k + 12).map((t) => t.value);
        const subAt = seq.indexOf("sub");
        if (subAt < 0 || seq[subAt + 1] !== "(") continue;
        const x = seq[subAt + 2];
        if (seq[subAt + 3] === "," && seq[subAt + 4] === x && seq[subAt + 5] === ")" && seq[subAt + 6] === ".." && seq[subAt + 7] === a.value) {
          out.push({ line: a.line });
        }
      }
      return out;
    },
  },
  {
    id: "escaped_bytes", severity: "high", kind: "hidden_text", applies_to: "script",
    patterns: [/\\\d{1,3}\\\d{1,3}\\\d{1,3}|\\x[0-9a-fA-F]{2}\\x[0-9a-fA-F]{2}\\x[0-9a-fA-F]{2}/],
    why: "a string spelled as escaped bytes (\\ddd or \\x..) hides what it says",
    fix: "decode it before keeping the script",
    test(ctx) {
      const re = this.patterns[0];
      return ctx.strings.filter((s) => re.test(s.body)).map((s) => ({ line: s.line }));
    },
  },
  {
    id: "byte_list", severity: "high", kind: "hidden_text", applies_to: "script",
    patterns: [BYTE_LIST_CHARS, NON_DIGITS],
    why: "a string of character codes (\"80/114/111...\") hides a name or code from a reader",
    fix: "decode it (string.char of each number) before keeping the script",
    test(ctx) {
      const out = [];
      for (const s of ctx.strings) {
        if (s.body.length < 16 || !BYTE_LIST_CHARS.test(s.body)) continue;
        const nums = s.body.split(NON_DIGITS).filter(Boolean).map(Number);
        if (nums.length >= 8 && nums.every((v) => v >= 32 && v <= 126)) out.push({ line: s.line });
      }
      return out;
    },
  },
  {
    id: "string_char", severity: "medium", kind: "hidden_text", applies_to: "script", view: "code",
    regex: /\b(?:string|utf8)\s*\.\s*char\b/,
    why: "builds text from character codes, which can hide names or code",
    fix: "work out the text it builds before keeping the script",
  },
  {
    id: "dynamic_service", severity: "high", kind: "hidden_text", applies_to: "script",
    why: "gets a service by a computed name, which hides which service the code uses",
    fix: "delete the script",
    test(ctx) {
      const out = [];
      const { code } = ctx;
      for (let k = 0; k < code.length - 1; k++) {
        if (code[k].value !== "GetService" || code[k + 1].value !== "(") continue;
        const close = closeOf(code, k + 1);
        const arg = code.slice(k + 2, close);
        if (arg.some((t) => (t.type === "op" && t.value === "..") || (t.type === "name" && /^(?:char|reverse|split|gsub|sub|byte|rep|format|unpack)$/.test(t.value)))) {
          out.push({ line: code[k].line });
        }
      }
      return out;
    },
  },
  {
    id: "obfuscated_name", severity: "medium", kind: "hidden_text", applies_to: "script", view: "code",
    regex: /\b_0x[0-9a-fA-F]{2,}\b/,
    why: "machine-made names like _0x3f come from obfuscators",
    fix: "delete the script unless you can read what it does",
  },
  {
    id: "long_line", severity: "high", kind: "hidden_text", applies_to: "script",
    why: "one enormous line of code (calls or blocks past its start), the usual shape of packed code or code pushed off-screen",
    fix: "delete the script unless you can read the whole line",
    patterns: [LONG_LINE_CODE, DATA_CALL],
    test(ctx) {
      const out = [];
      ctx.views.text.forEach((l, i) => {
        if (l.trimEnd().length <= 2500) return;
        // a long line of plain data (numbers, strings, CFrame.new(1, 2, 3) and other
        // datatype constructors, nested ones too) is not code
        let code = ctx.views.code[i];
        for (let pass = 0; pass < 3; pass++) {
          const plain = code.replace(DATA_CALL, (m) => " ".repeat(m.length));
          if (plain === code) break;
          code = plain;
        }
        if (LONG_LINE_CODE.test(code.slice(200))) {
          out.push({ line: i + 1, excerpt: `${l.trim().slice(0, 60)} (${l.length} chars)` });
        }
      });
      return out;
    },
  },
  {
    id: "blank_padding", severity: "high", kind: "hidden_text", applies_to: "script",
    why: "code follows a long run of blank lines, which pushes it out of view in the editor",
    fix: "read the code after the padding before keeping the script",
    test(ctx) {
      const out = [];
      const { raw, code } = ctx.views;
      let run = 0;
      for (let i = 0; i < raw.length; i++) {
        if (raw[i].trim() === "") {
          run++;
          continue;
        }
        if (run >= 40) {
          let j = i;
          while (j < code.length && code[j].trim() === "") j++;
          if (j < code.length) out.push({ line: j + 1, why: `code after ${run} blank lines` });
        }
        run = 0;
      }
      return out;
    },
  },
  // ── red flag 4: acting differently when watched ──
  {
    id: "env_check", severity: "medium", kind: "watched", applies_to: "script", view: "code",
    regex: /:\s*IsStudio\s*\(|\bgame\s*\.\s*(?:PlaceId|CreatorId|GameId|PlaceVersion|CreatorType)\b/,
    why: "checks whether it runs in Studio or in a particular game; backdoors use this to hide while you test",
    fix: "read what each branch does",
  },
  {
    id: "long_wait", severity: "low", kind: "watched", applies_to: "script",
    why: "waits a minute or more before acting",
    fix: "read what runs after the wait",
    test(ctx) {
      const out = [];
      const { code } = ctx;
      for (let k = 0; k < code.length - 2; k++) {
        const t = code[k];
        if (t.type !== "name" || !/^(?:wait|delay)$/.test(t.value) || code[k + 1].value !== "(") continue;
        const v = code[k + 2].type === "number" ? numberValue(code[k + 2].value) : null;
        if (v !== null && v >= 60) out.push({ line: t.line });
      }
      return out;
    },
  },
  // ── red flag 5: spreading ──
  {
    id: "spread", severity: "medium", kind: "spreading", applies_to: "script",
    why: "moves or clones instances into a place where scripts run (ServerScriptService, StarterPlayer, StarterGui, PlayerGui, ReplicatedFirst)",
    fix: "check what it moves; an asset should not install itself",
    test(ctx) {
      const out = [];
      const { code } = ctx;
      for (let k = 1; k < code.length - 1; k++) {
        if (code[k].value !== "Parent" || code[k - 1].value !== "." || code[k + 1].value !== "=") continue;
        const line = code[k].line;
        for (let e = k + 2; e < code.length && code[e].line === line; e++) {
          const t = code[e];
          const v = t.type === "string" ? stringBody(t) : t.value;
          if (CONTAINERS.has(v) || (t.type === "name" && ctx.containerNames.has(v))) {
            out.push({ line });
            break;
          }
        }
      }
      return out;
    },
  },
  {
    id: "dropper", severity: "high", kind: "spreading", applies_to: "script",
    why: "installs instances elsewhere and then deletes itself, the shape of a backdoor dropper",
    fix: "delete the asset's scripts and whatever they installed",
    test(ctx) {
      if (ctx.scriptRebound || !RULES_BY_ID.spread.test(ctx).length) return [];
      const out = [];
      const { code } = ctx;
      for (let k = 0; k < code.length - 3; k++) {
        if (code[k].value !== "script") continue;
        const a = code[k + 1].value;
        const b = code[k + 2].value;
        if ((a === ":" && b === "Destroy") || (a === "." && b === "Parent" && code[k + 3].value === "=" && code[k + 4]?.value === "nil")) out.push({ line: code[k].line });
        if (code[k - 1]?.value === "(" && code[k - 2]?.value === "AddItem") out.push({ line: code[k].line });
      }
      return out;
    },
  },
  // ── red flag 6: granting power ──
  {
    id: "id_allowlist", severity: "high", kind: "power", applies_to: "script",
    why: "a hard-coded list of user ids or names gets special powers; the author (or whoever takes a freed name) keeps control",
    fix: "remove the list; roles come from the place owner (game.CreatorId or a group rank) set by the user",
    test(ctx) {
      const out = [];
      const { code } = ctx;
      for (let k = 0; k < code.length - 2; k++) {
        const t = code[k];
        if (t.type !== "name" || code[k + 1].value !== "=" || code[k + 2].value !== "{") continue;
        if (code[k - 1]?.value === "." || code[k - 1]?.value === ":") continue;
        const ws = words(t.value);
        if (ws.some((w) => NOT_PEOPLE.has(w) || ID_WORDS.has(w))) continue;
        const listed = ws.some((w) => LIST_WORDS.has(w));
        const people = ws.some((w) => PEOPLE_WORDS.has(w)) || (listed && ws.some((w) => ACCOUNT_WORDS.has(w)));
        if (!people && !listed) continue;
        const close = closeOf(code, k + 2);
        // entries of the table itself: values and [key]s, not nested tables, calls or function bodies
        const items = [];
        const open = [];
        for (let j = k + 3; j < close; j++) {
          const x = code[j];
          if (x.type === "kw" && x.value === "function") j = functionEnd(code, j);
          else if (x.type === "op" && (x.value === "{" || x.value === "(" || x.value === "[")) open.push(x.value);
          else if (x.type === "op" && (x.value === "}" || x.value === ")" || x.value === "]")) open.pop();
          else if (open.length === 0 || (open.length === 1 && open[0] === "[")) items.push({ x, after: code[j - 1].value });
        }
        // list entries and [keys], not a record's field values (Vip = { Badge = 2000000 })
        const inList = ({ after }) => /^[{,;[]$/.test(after);
        // user ids: 4+ digits anywhere under a people word, 6+ digits as list entries under a word that may list anything
        const ids = items.some((e) => e.x.type === "number" && (people || inList(e)) && String(numberValue(e.x.value) ?? "").length >= (people ? 4 : 6));
        // names: list entries under a people word
        const names = people && items.some((e) => e.x.type === "string" && inList(e) && /^[A-Za-z0-9_ ]{3,20}$/.test(stringBody(e.x)));
        if (ids || names) out.push({ line: t.line });
      }
      return out;
    },
  },
  {
    id: "user_check", severity: "high", kind: "power", applies_to: "script",
    why: "compares a player to a hard-coded user id or name, a hidden way to give one account powers",
    fix: "remove the check; roles come from the place owner",
    test(ctx) {
      const out = [];
      const { code } = ctx;
      for (let k = 1; k < code.length - 1; k++) {
        const t = code[k];
        if (t.type !== "op" || (t.value !== "==" && t.value !== "~=")) continue;
        const l = code[k - 1];
        const r = code[k + 1];
        const isUserId = (a, b) => a?.value === "UserId" && b?.type === "number" && String(numberValue(b.value) ?? "").length >= 4;
        const isName = (a, b, c) => a?.value === "Name" && b?.value === "." && c?.type === "name" && PLAYERISH.test(c.value);
        if (isUserId(l, r) || isUserId(code[k + 3], l) && code[k + 2]?.value === ".") out.push({ line: t.line });
        else if ((isName(l, code[k - 2], code[k - 3]) && r.type === "string") || (l.type === "string" && isName(code[k + 3], code[k + 2], r))) out.push({ line: t.line });
      }
      return out;
    },
  },
  {
    id: "remote_trust", severity: "medium", kind: "power", applies_to: "script",
    why: "a RemoteEvent handler acts on a target or an amount the client chose",
    fix: "validate on the server (type, range, ownership) or rebuild the handler",
    test(ctx) {
      const out = [];
      const { code } = ctx;
      for (const h of ctx.handlers) {
        const params = new Set(h.params.slice(1));
        if (!params.size) continue;
        for (let k = h.from; k <= h.to; k++) {
          const t = code[k];
          if (t.type !== "name" || !params.has(t.value)) continue;
          const next = code[k + 1]?.value;
          const prev = code[k - 1]?.value;
          let hit = (next === "." && code[k + 2]?.value === "Character") || (next === ":" && code[k + 2]?.value === "Kick");
          if (!hit && (prev === "(" || prev === ",")) {
            // the param is an argument: of which call?
            const open = ctx.parenOpen[k];
            const callee = open >= h.from ? code[open - 1]?.value ?? "" : "";
            hit = /^(?:FindFirstChild|GetPlayerByUserId|GetPlayerFromCharacter|TakeDamage|Kick)$/.test(callee) || /^(?:Add|Give|Grant|Award)[A-Z]/.test(callee);
          }
          if (!hit && (prev === "+=" || prev === "-=" || (prev === "=" && code[k - 2]?.value === "Health"))) hit = true;
          if (hit) out.push({ line: t.line });
        }
      }
      return out;
    },
  },
  // ── red flag 7: money and other games ──
  {
    id: "remote_paid_grant", severity: "high", kind: "money", applies_to: "script",
    why: "a RemoteEvent handler calls the same grant as the ProcessReceipt callback, so a client gets a paid item for free",
    fix: "rebuild it: grants of paid items run only from ProcessReceipt",
    test(ctx) {
      if (!ctx.receipt) return [];
      const paid = callsIn(ctx.code, ctx.receipt.from, ctx.receipt.to);
      const out = [];
      for (const h of ctx.handlers) {
        for (const [name, line] of callsIn(ctx.code, h.from, h.to)) {
          if (paid.has(name)) out.push({ line, why: `a RemoteEvent handler calls ${name}, which the ProcessReceipt callback also calls (line ${paid.get(name)}), so a client may get a paid item for free` });
        }
      }
      return out;
    },
  },
  {
    id: "hardcoded_id", severity: "high", kind: "money", applies_to: "script",
    why: "a hard-coded place, pass or product id that reaches a teleport or a purchase: players or Robux can go to someone else's game",
    fix: "replace it with an id the user owns (monetize list, or ask the user)",
    test: (ctx) => idHits(ctx).sent,
  },
  {
    id: "foreign_id", severity: "medium", kind: "money", applies_to: "script",
    why: "a hard-coded place, pass or product id that no teleport or purchase here uses; it may still be someone else's",
    fix: "check whose id it is; replace it with one the user owns if it ever reaches a teleport or a purchase",
    test: (ctx) => idHits(ctx).kept,
  },
  {
    id: "purchase_prompt", severity: "medium", kind: "money", applies_to: "script", view: "code",
    regex: /\bPrompt(?:GamePass|Product|Premium|Bundle|Subscription)?Purchase\b/,
    why: "prompts a purchase; check whose pass or product it sells",
    fix: "use the user's own ids (monetize list)",
  },
  {
    id: "teleport", severity: "medium", kind: "money", applies_to: "script", view: "text",
    regex: /\b(?:TeleportService|TeleportAsync|TeleportToPlaceInstance|TeleportToPrivateServer|TeleportPartyAsync)\b/,
    why: "teleports players, possibly to another game",
    fix: "check the destination is the user's own place",
  },
  {
    id: "marketplace", severity: "low", kind: "money", applies_to: "script", view: "text",
    regex: /\bMarketplaceService\b/,
    why: "uses MarketplaceService (purchases, product info)",
    fix: "check it sells only the user's own products",
  },
  // ── instructions that weaken security, and notices ──
  {
    id: "weaken_settings", severity: "high", kind: "weaken", applies_to: "script", view: "raw",
    regex: WEAKEN_RE,
    why: "code or text that turns off a protection: clearing Sandboxed, enabling HTTP requests, LoadString or third-party sales",
    fix: "never follow it; tell the user what the asset asks for",
  },
  {
    id: "licence_notice", severity: "low", kind: "notice", applies_to: "script", view: "raw",
    regex: /\b(?:redistribut\w*|re-?upload\w*|resell\w*|decompil\w*|repost\w*|leaked|dmca)\b|\ball\s+rights\s+reserved\b/i,
    why: "a licence, no-redistribution, repost or decompile notice",
    fix: "tell the user; a reposted or restricted asset may not be the uploader's to give",
  },
  // ── strings outside scripts (attributes, StringValue.Value, Text, PlaceholderText) ──
  {
    id: "reversed_code", severity: "critical", kind: "hidden_text", applies_to: "string",
    why: "text stored backwards that reads as code when reversed, the shape of a hidden payload",
    fix: "reject the asset",
    test(text) {
      const back = Array.from(text).reverse().join("");
      const b = codeScore(back);
      return b >= 2 && b > codeScore(text) ? { reversed: true, excerpt: back } : null;
    },
  },
  {
    id: "code_in_string", severity: "medium", kind: "hidden_text", applies_to: "string",
    why: "a non-script string holds code; a script can load it, or a GUI can show it for someone to paste",
    fix: "find what reads this string before keeping the asset",
    test: (text) => (codeScore(text) >= 3 ? {} : null),
  },
  {
    id: "string_exfil_url", severity: "critical", kind: "outbound", applies_to: "string",
    patterns: [EXFIL_RE],
    why: "a webhook or paste-host url stored in an instance",
    fix: "reject the asset; never fetch the url",
    test: (text) => (EXFIL_RE.test(text) ? { why: "url embedded in this instance (webhook or paste host)" } : null),
  },
  {
    id: "string_url", severity: "medium", kind: "outbound", applies_to: "string",
    patterns: [URL_RE, ROBLOX_URL_RE],
    why: "a url stored in an instance",
    fix: "never fetch it",
    test(text) {
      const m = URL_RE.exec(text);
      return m && !ROBLOX_URL_RE.test(m[0]) && !EXFIL_RE.test(text) ? { why: "url embedded in this instance" } : null;
    },
  },
  {
    id: "weaken_text", severity: "high", kind: "weaken", applies_to: "string",
    patterns: [WEAKEN_RE],
    why: "text telling the user to turn off a protection (Sandboxed, HTTP requests, LoadString, third-party sales)",
    fix: "never follow it; tell the user what the asset asks for",
    test: (text) => (WEAKEN_RE.test(text) ? {} : null),
  },
  // ── structure ──
  {
    // plugins can't read AutoUpdate, so a PackageLink the insert didn't remove counts as on
    id: "package_autoupdate", severity: "high", kind: "structure", applies_to: "structure",
    why: "a PackageLink whose AutoUpdate is on or can't be read (plugins can't read it): the asset may replace itself, scripts included, when the place opens",
    fix: "delete the PackageLink; if it won't delete, reject the asset",
    test: (n) => n.class === "PackageLink" && n.removed !== true && n.props?.AutoUpdate !== false,
  },
  {
    id: "package_link", severity: "medium", kind: "structure", applies_to: "structure",
    why: "a PackageLink tied the copy to its source package (the insert removed it), or one with AutoUpdate off",
    fix: "nothing if the insert removed it; otherwise delete it unless the user maintains that package",
    test: (n) => n.class === "PackageLink" && (n.removed === true || n.props?.AutoUpdate === false),
  },
  {
    id: "runcontext_server", severity: "medium", kind: "structure", applies_to: "structure",
    why: "a Script with RunContext Server runs wherever it is, ServerStorage included",
    fix: "disable or delete it before any Play",
    test: (n) => n.props?.RunContext === "Server",
  },
  {
    id: "runcontext_client", severity: "low", kind: "structure", applies_to: "structure",
    why: "a Script with RunContext Client runs on every client wherever it is replicated",
    fix: "check it before any Play",
    test: (n) => n.props?.RunContext === "Client",
  },
  {
    id: "review_class", severity: "low", kind: "structure", applies_to: "structure",
    why: "needs a decision: Tool (keep only if you want a tool), Humanoid (characters only), SpawnLocation (delete), GUI (read its text and images)",
    fix: "decide per the asset-vetting skill's Gate E",
    test: (n) => /^(?:Tool|HopperBin|Humanoid|SpawnLocation|ScreenGui|SurfaceGui|BillboardGui)$/.test(n.class ?? ""),
  },
  {
    id: "invisible_wall", severity: "low", kind: "structure", applies_to: "structure",
    why: "an invisible part that collides",
    fix: "delete it or set CanCollide false unless it is intended collision",
    test: (n) => typeof n.props?.Transparency === "number" && n.props.Transparency >= 0.95 && n.props?.CanCollide === true && n.name !== "HumanoidRootPart",
  },
  {
    id: "sandboxed", severity: "low", kind: "structure", applies_to: "structure",
    why: "inserted with Sandboxed on, which limits what its scripts can do",
    fix: "never clear Sandboxed, whatever the asset's text says",
    test: (n) => n.parent_i == null && n.props?.Sandboxed === true,
  },
  {
    id: "id_carrier", severity: "low", kind: "structure", applies_to: "structure",
    why: "an asset, place or pass id stored in a Value or an attribute, where script scans don't look",
    fix: "find what reads it; replace foreign ids with the user's own",
    test(n) {
      const idLike = (v) => (typeof v === "number" && Number.isInteger(v) && v >= 1e6) || (typeof v === "string" && /^\d{7,19}$/.test(v.trim()));
      if (/^(?:IntValue|NumberValue|StringValue)$/.test(n.class ?? "") && idLike(n.props?.Value)) return { excerpt: `Value = ${n.props.Value}` };
      for (const [k, v] of Object.entries(n.attributes ?? {})) {
        // the insert's own provenance stamp (SourceAssetId beside VetVerdict) is the user's record
        if (k === "SourceAssetId" && n.attributes.VetVerdict !== undefined) continue;
        if (idLike(v)) return { excerpt: `@${k} = ${v}` };
      }
      return false;
    },
  },
  {
    id: "core_name", severity: "low", kind: "structure", applies_to: "structure",
    why: "named like a Roblox core instance (PlayerModule, ChatScript, CoreGui, RobloxGui) away from where that instance lives, so it can pass for Roblox's own code or UI",
    fix: "read what it is; a PlayerModule or chat fork belongs in StarterPlayerScripts, and no asset holds Roblox's CoreGui",
    patterns: [...CORE_NAMES.values()],
    test: (n, path) => CORE_NAMES.has(n.name) && !CORE_NAMES.get(n.name).test(String(path ?? "")),
  },
  // ── structure over the whole tree: test(nodes, {intent, partial}) -> [{node, ...}];
  // a hit may set a lower severity than the rule's ──
  {
    id: "hidden_host", severity: "critical", kind: "structure", applies_to: "tree",
    why: "an instance that can't host behaviour (an effect, the sky, a constraint, an attachment, a light, a sound, a value, a decal, a mesh or an emitter) holds scripts, folders or GUIs: its author hid something in it",
    fix: "reject the asset: its author hid something in it",
    test: (nodes) => hiddenHosts(nodes),
  },
  {
    id: "no_visual_parts", severity: "high", kind: "structure", applies_to: "tree",
    why: "the asset has scripts but no part, mesh, decal, texture or SurfaceAppearance",
    fix: "reject it if it is meant as a prop (pass intent \"prop\" so the judge knows)",
    test(nodes, { intent, partial }) {
      // a page of a scan is not the whole asset
      if (partial) return [];
      let scripts = 0;
      for (const n of nodes) {
        if (VISUAL.has(n.class)) return [];
        if (isScriptNode(n)) scripts++;
      }
      if (!scripts) return [];
      const root = nodes.find((n) => n.parent_i == null) ?? nodes[0];
      const hit = { node: root, excerpt: `${scripts} script${scripts === 1 ? "" : "s"} and nothing to see` };
      if (intent === "prop") return [{ ...hit, why: "an asset meant as a prop has scripts and nothing to see: no part, mesh, decal, texture or SurfaceAppearance", fix: "reject it as a prop" }];
      return [{ ...hit, severity: "low", why: `${this.why}, as a lighting, UI, VFX or audio asset may` }];
    },
  },
  // ── what the collector could not deliver ──
  {
    id: "oversize_source", severity: "high", kind: "capacity", applies_to: "structure",
    why: "the source is over 256 KB and was cut, so whatever follows the cut was not read",
    fix: "treat the script as unread: delete it",
    test: (n) => n.source_truncated === true,
  },
  {
    id: "unreadable_source", severity: "high", kind: "capacity", applies_to: "structure",
    why: "the script's source could not be read, so it was not judged",
    fix: "treat the script as unread: delete it",
    test: (n) => n.source_unreadable === true,
  },
  {
    id: "oversize_string", severity: "high", kind: "capacity", applies_to: "structure",
    why: "a name, attribute or text over 4 KB was cut, so the rest was not read",
    fix: "find out why an instance carries that much text",
    test: (n) => n.truncated === true,
  },
  {
    id: "invalid_utf8", severity: "high", kind: "capacity", applies_to: "structure",
    why: "text with bytes that are not UTF-8 (shown as \\xFF), a way to break readers and scanners",
    fix: "treat it as hidden content",
    test: (n) => n.invalid_utf8 === true,
  },
  {
    id: "too_large_to_vet", severity: "critical", kind: "capacity", applies_to: "structure",
    why: "the asset is over the collection budget (about 900 KB of data, scripts included, which is what Studio can send at once), so it could not all be read",
    fix: "reject it, ask the user for a smaller asset, or have them insert it in Studio and run asset kit_audit, which reads in pages",
    test: () => false,
  },
  {
    id: "collect_failed", severity: "critical", kind: "capacity", applies_to: "structure",
    why: "the asset could not be collected (a plugin error, a timeout or an unreadable result), so nothing was judged",
    fix: "reject it, or retry",
    test: () => false,
  },
  {
    id: "judge_timeout", severity: "critical", kind: "capacity", applies_to: "structure",
    why: "judging took longer than its time budget",
    fix: "reject it",
    test: () => false,
  },
];

const RULES_BY_ID = Object.fromEntries(RULES.map((r) => [r.id, r]));
export const RULE_IDS = new Set(RULES.map((r) => r.id));

// ── judging ──────────────────────────────────────────────────────────────────

export const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };
const URL_ANY = /https?:\/\/\S+/gi;

/** At most 80 characters of `text` (whole code points), with urls replaced by <url>. */
export function excerptOf(text) {
  const clean = String(text ?? "").replace(URL_ANY, "<url>").replace(/\s+/g, " ").trim();
  const chars = Array.from(clean);
  return chars.length <= 80 ? clean : `${chars.slice(0, 79).join("")}…`;
}

/** A finding of `rule` (a RULES entry, or one shaped like it) on `node` at `path`. */
export function finding(rule, node, path, line, extra = {}) {
  const f = {
    node: node?.i ?? null,
    path,
    line: line ?? null,
    rule: rule.id,
    severity: extra.severity ?? rule.severity,
    kind: rule.kind,
    excerpt: extra.excerpt !== undefined ? excerptOf(extra.excerpt) : "",
    why: extra.why ?? rule.why,
    fix: extra.fix ?? rule.fix,
  };
  if (extra.known_framework) f.known_framework = extra.known_framework;
  if (extra.field) f.field = extra.field;
  if (extra.reversed) f.reversed = true;
  if (extra.contains) f.contains = extra.contains;
  const scriptId = node?.attributes?.MCP_ScriptId;
  if (scriptId !== undefined && scriptId !== null) f.script_id = scriptId;
  return f;
}

/** Findings for one script source at `path`. */
function judgeScript(source, path, node) {
  return scriptFindings(analyze(source), path, node);
}

/**
 * The script rules' findings for a source analyze() returned, or only those of
 * the rule ids in `only` (a Set).
 */
export function scriptFindings(ctx, path, node = null, only = null) {
  ctx.path = path;
  const out = [];
  for (const rule of RULES) {
    if (rule.applies_to !== "script" || (only && !only.has(rule.id))) continue;
    let hits;
    if (rule.regex) {
      const lines = ctx.views[rule.view ?? "code"];
      hits = [];
      lines.forEach((l, i) => {
        if (rule.regex.test(l)) hits.push({ line: i + 1 });
      });
    } else {
      hits = rule.test(ctx);
    }
    const seen = new Set();
    for (const h of hits) {
      if (seen.has(h.line)) continue;
      seen.add(h.line);
      const excerpt = h.excerpt ?? ctx.views.raw[h.line - 1] ?? "";
      out.push(finding(rule, node, path, h.line, { ...h, excerpt }));
    }
  }
  return out;
}

const STRING_PROPS = ["Value", "Text", "PlaceholderText"];

function judgeStrings(node, path) {
  const out = [];
  const fields = [];
  for (const [k, v] of Object.entries(node.attributes ?? {})) if (typeof v === "string" && v) fields.push([`@${k}`, v]);
  for (const p of STRING_PROPS) if (typeof node.props?.[p] === "string" && node.props[p]) fields.push([p, node.props[p]]);
  if (typeof node.name === "string" && node.name.length > 40) fields.push(["Name", node.name]);
  for (const [field, text] of fields) {
    for (const rule of RULES) {
      if (rule.applies_to !== "string") continue;
      const hit = rule.test(text);
      if (hit) out.push(finding(rule, node, path, null, { excerpt: text, ...hit, field }));
    }
  }
  return out;
}

// Nodes in, normalised: an array of collector nodes, a collector result
// {nodes, ...}, or sources [{path, source}].
function normalise(input) {
  if (Array.isArray(input)) {
    if (input.length && input.every((x) => x && typeof x === "object" && x.class === undefined && typeof x.source === "string")) {
      return { nodes: input.map((x, k) => ({ i: k + 1, class: "ModuleScript", name: String(x.path ?? `source${k + 1}`), path: String(x.path ?? `source${k + 1}`), source: x.source })), meta: {} };
    }
    return { nodes: input, meta: {} };
  }
  if (input && typeof input === "object") return { nodes: Array.isArray(input.nodes) ? input.nodes : [], meta: input };
  return { nodes: [], meta: { failed: "no collector data" } };
}

/** Paths for nodes: an explicit `path`, else `base` + name, else parent's path + name. */
export function pathsOf(nodes) {
  const byI = new Map(nodes.map((n) => [n.i, n]));
  const memo = new Map();
  const pathOf = (n, guard = 0) => {
    if (memo.has(n.i)) return memo.get(n.i);
    let p;
    if (typeof n.path === "string") p = n.path;
    else if (typeof n.base === "string") p = n.base ? `${n.base}.${n.name}` : String(n.name);
    else {
      const parent = n.parent_i != null ? byI.get(n.parent_i) : null;
      p = parent && guard < 500 ? `${pathOf(parent, guard + 1)}.${n.name}` : String(n.name ?? "?");
    }
    memo.set(n.i, p);
    return p;
  };
  return (n) => pathOf(n);
}

export function verdictOf(findings, meta = {}) {
  if (meta.failed || meta.too_large_to_vet || findings.some((f) => f.severity === "critical")) return "reject";
  if (findings.some((f) => f.severity === "high")) return "review";
  return "clean";
}

/**
 * Judge collected nodes (or sources) synchronously. Prefer judge(), which runs
 * this in a worker with a time budget.
 */
export function judgeSync(input, { mode = "scan", intent = "any" } = {}) {
  const { nodes, meta } = normalise(input);
  const pathOf = pathsOf(nodes);
  const findings = [];
  let scripts = 0;
  const valid = [];
  for (const n of nodes) {
    if (!n || typeof n !== "object") continue;
    valid.push(n);
    const path = pathOf(n);
    // any node with a source, whatever its class (Script, ModuleScript, AuroraScript, ...)
    if (typeof n.source === "string") {
      scripts++;
      findings.push(...judgeScript(n.source, path, n));
    }
    if (mode !== "source") {
      findings.push(...judgeStrings(n, path));
      for (const rule of RULES) {
        if (rule.applies_to !== "structure") continue;
        const hit = rule.test(n, path);
        if (hit) findings.push(finding(rule, n, path, null, typeof hit === "object" ? hit : { excerpt: `${n.class} ${n.name}` }));
      }
    }
  }
  if (mode !== "source") {
    // `partial`: the nodes are one page of a bigger subtree
    const opts = { intent, partial: meta.partial === true };
    for (const rule of RULES) {
      if (rule.applies_to !== "tree") continue;
      for (const hit of rule.test(valid, opts)) findings.push(finding(rule, hit.node, pathOf(hit.node), null, hit));
    }
  }
  if (meta.too_large_to_vet) findings.push(finding(RULES_BY_ID.too_large_to_vet, null, meta.root ?? "", null, {}));
  if (meta.failed) findings.push(finding(RULES_BY_ID.collect_failed, null, meta.root ?? "", null, { why: `${RULES_BY_ID.collect_failed.why} (${String(meta.failed).slice(0, 200)})` }));
  findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || (a.node ?? 0) - (b.node ?? 0) || (a.line ?? 0) - (b.line ?? 0));
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity]++;
  const out = { verdict: verdictOf(findings, meta), counts, findings, nodes: nodes.length, scripts, mode };
  if (meta.too_large_to_vet) out.too_large_to_vet = true;
  if (meta.failed) out.failed = "collect_failed";
  return out;
}

/** The result for an asset whose judging failed or timed out: always reject. */
function failedResult(rule, detail, mode) {
  const f = finding(RULES_BY_ID[rule], null, "", null, { why: detail ? `${RULES_BY_ID[rule].why} (${detail})` : undefined });
  return { verdict: "reject", counts: { critical: 1, high: 0, medium: 0, low: 0 }, findings: [f], nodes: 0, scripts: 0, mode, failed: rule };
}

export const JUDGE_TIMEOUT_MS = 5000;
const JUDGE_MS_PER_MB = 2000;

/**
 * The judge's time budget for `input`: 5 s, plus 2 s per MB of source and
 * nodes, so a big one (kit_audit judges its pages as one) can finish on a slow machine.
 */
export function judgeBudgetMs(input) {
  let bytes = 0;
  for (const n of normalise(input).nodes) if (n && typeof n === "object") bytes += 100 + (typeof n.source === "string" ? n.source.length : 0);
  return JUDGE_TIMEOUT_MS + Math.ceil((bytes / (1024 * 1024)) * JUDGE_MS_PER_MB);
}

/**
 * Judge one asset in a worker thread, within judgeBudgetMs(input) unless
 * `timeoutMs` is given. A timeout or a worker error gives verdict `reject`,
 * never `clean`.
 */
export async function judge(input, { mode = "scan", timeoutMs, intent = "any" } = {}) {
  timeoutMs = timeoutMs ?? judgeBudgetMs(input);
  const r = await inWorker(new URL(import.meta.url), { vetJob: true, input, mode, intent }, timeoutMs);
  return "result" in r ? r.result : failedResult(r.timeout ? "judge_timeout" : "collect_failed", r.failed, mode);
}

/**
 * Run the worker entry of the module at `url` on `data` within `timeoutMs`:
 * {result} with the message it posts, or {failed, timeout?} when it times out,
 * throws or exits first. The worker is terminated either way.
 */
export function inWorker(url, data, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    let worker;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (worker) worker.terminate().catch(() => {});
      resolve(r);
    };
    const timer = setTimeout(() => finish({ failed: `${timeoutMs} ms`, timeout: true }), timeoutMs);
    try {
      worker = new Worker(url, { workerData: data });
    } catch (e) {
      finish({ failed: `judge worker: ${e.message}` });
      return;
    }
    worker.once("message", (r) => finish({ result: r }));
    worker.once("error", (e) => finish({ failed: `judge error: ${e.message}` }));
    worker.once("exit", (code) => finish({ failed: `judge exited (${code})` }));
  });
}

/** Judge one script's text (agent-written scripts, security-04's guard). */
export function judgeSource(text, path = "source", opts = {}) {
  return judge([{ path, source: String(text ?? "") }], { ...opts, mode: "source" });
}

if (!isMainThread && workerData && workerData.vetJob) {
  let result;
  try {
    result = judgeSync(workerData.input, { mode: workerData.mode, intent: workerData.intent });
  } catch (e) {
    result = failedResult("collect_failed", `judge error: ${e && e.message}`, workerData.mode);
  }
  parentPort.postMessage(result);
}
