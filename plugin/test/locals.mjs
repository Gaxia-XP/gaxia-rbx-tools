// Live-locals check for the Studio plugin. Luau gives each function at most 200
// local registers, and Studio compiles the plugin as one chunk. Going over makes
// the whole plugin fail to load ("Out of local registers when trying to allocate
// X: exceeded limit 200"), so it vanishes from Studio's plugin list. The CLI
// `luau-compile` accepted chunks that Studio 0.743 rejects (v7.14.1 peaked at
// 216), so this counts the locals in scope at each declaration itself: chunk
// and `do`-block locals, `local function` names, parameters and loop variables.
//
//   node plugin/test/locals.mjs [file] [--limit 200] [--top 5]
//   node plugin/test/locals.mjs --self-test
//
// Exit code 1 when any function's peak is over the limit.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { staleness } from "../build.mjs";

const here = dirname(fileURLToPath(import.meta.url));

// Blank out comments and string literals, keeping newlines so lines still count.
function stripCode(src) {
  const out = [];
  const blank = (s) => s.replace(/[^\n]/g, " ");
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "-" && src[i + 1] === "-") {
      const long = /^\[(=*)\[/.exec(src.slice(i + 2, i + 40));
      let j;
      if (long) {
        j = src.indexOf(`]${long[1]}]`, i + 2);
        j = j < 0 ? n : j + long[1].length + 2;
      } else {
        j = src.indexOf("\n", i);
        if (j < 0) j = n;
      }
      out.push(blank(src.slice(i, j)));
      i = j;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === "\\") j++;
        j++;
      }
      out.push('""' + blank(src.slice(i + 2, j + 1)));
      i = j + 1;
      continue;
    }
    if (c === "[") {
      const long = /^\[(=*)\[/.exec(src.slice(i, i + 40));
      if (long) {
        let j = src.indexOf(`]${long[1]}]`, i);
        j = j < 0 ? n : j + long[1].length + 2;
        out.push('""' + blank(src.slice(i + 2, j)));
        i = j;
        continue;
      }
    }
    out.push(c);
    i++;
  }
  return out.join("");
}

// The names a declaration list binds, ignoring type annotations:
// "a: { [string]: T }, b" -> ["a", "b"].
function boundNames(decl) {
  const names = [];
  let depth = 0;
  let expect = true;
  let inType = false;
  for (const m of decl.matchAll(/[A-Za-z_]\w*|->|\.\.\.|[(){}[\]<>,:]/g)) {
    const t = m[0];
    if ("({[<".includes(t) && t.length === 1) depth++;
    else if (")}]>".includes(t) && t.length === 1) depth--;
    else if (depth === 0 && t === ",") {
      expect = true;
      inType = false;
    } else if (depth === 0 && t === ":") inType = true;
    else if (expect && !inType && depth === 0 && t !== "->" && t !== "...") {
      names.push(t);
      expect = false;
    }
  }
  return names;
}

// A Luau `if` that is an expression (`x = if a then b else c`) opens no block.
const EXPR_BEFORE = /(\breturn|[=(,{[]|\.\.|\band|\bor|\bnot|[-+*/%^<>])\s*$/;

export function countLocals(src) {
  const code = stripCode(src.replace(/\r\n/g, "\n"));
  const lineAt = (() => {
    const starts = [0];
    for (let i = 0; i < code.length; i++) if (code[i] === "\n") starts.push(i + 1);
    return (pos) => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= pos) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
  })();

  // Each block: kind, the line it opened on, the function's name, locals bound directly in it.
  const chunk = { kind: "function", line: 1, name: "<chunk>", count: 0, peak: 0, peakLine: 1, peakName: "" };
  const stack = [chunk];
  const functions = [chunk];
  const ifKinds = [];
  let pendingLoops = [];
  let exprIfs = 0;

  const fnOf = () => {
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k].kind === "function") return stack[k];
    return chunk;
  };
  const live = () => {
    let s = 0;
    for (let k = stack.length - 1; k >= 0; k--) {
      s += stack[k].count;
      if (stack[k].kind === "function") break;
    }
    return s;
  };
  const declare = (count, pos, name) => {
    stack[stack.length - 1].count += count;
    const f = fnOf();
    const l = live();
    if (l > f.peak) {
      f.peak = l;
      f.peakLine = lineAt(pos);
      f.peakName = name;
    }
  };

  const tok = /\b(function|do|then|repeat|end|until|local|while|for|if|elseif|else)\b/g;
  for (const m of code.matchAll(tok)) {
    const k = m[1];
    const pos = m.index;
    // `a.end` or `a:do` are field names, not keywords.
    if (pos > 0 && (code[pos - 1] === "." || code[pos - 1] === ":") && code[pos - 2] !== ".") continue;
    switch (k) {
      case "while":
        pendingLoops.push(0);
        break;
      case "for": {
        // Numeric (`for i = ...`) binds 1; generic (`for a, b in ...`) binds its list.
        const head = code.slice(m.index + 3, code.indexOf("\n", m.index) < 0 ? undefined : code.indexOf("\n", m.index));
        const inAt = head.search(/\bin\b|=/);
        pendingLoops.push(inAt < 0 ? 1 : Math.max(1, boundNames(head.slice(0, inAt)).length));
        break;
      }
      case "do":
        if (pendingLoops.length) {
          stack.push({ kind: "loop", line: lineAt(pos), count: 0 });
          const vars = pendingLoops.pop();
          if (vars) declare(vars, pos, "(loop variables)");
        } else stack.push({ kind: "do", line: lineAt(pos), count: 0 });
        break;
      case "if":
        ifKinds.push(EXPR_BEFORE.test(code.slice(Math.max(0, pos - 20), pos)));
        break;
      case "then":
        if (ifKinds.length && ifKinds.pop()) exprIfs++;
        else stack.push({ kind: "if", line: lineAt(pos), count: 0 });
        break;
      case "elseif":
        if (exprIfs > 0 && stack[stack.length - 1].kind !== "if") {
          exprIfs--;
          ifKinds.push(true);
        } else {
          stack.pop();
          ifKinds.push(false);
        }
        break;
      case "else":
        if (exprIfs > 0 && stack[stack.length - 1].kind !== "if") exprIfs--;
        else stack[stack.length - 1].count = 0;
        break;
      case "repeat":
        stack.push({ kind: "repeat", line: lineAt(pos), count: 0 });
        break;
      case "end":
      case "until":
        if (stack.length > 1) stack.pop();
        break;
      case "function": {
        const isLocal = /\blocal\s*$/.test(code.slice(Math.max(0, pos - 12), pos));
        const rest = code.slice(m.index + 8);
        const head = /^\s*([\w.:]*)\s*(<[^>]*>)?\s*\(/.exec(rest);
        const name = head ? head[1] : "";
        if (isLocal) declare(1, pos, name);
        const fn = { kind: "function", line: lineAt(pos), name: name || "<anonymous>", count: 0, peak: 0, peakLine: lineAt(pos), peakName: "" };
        stack.push(fn);
        functions.push(fn);
        if (head) {
          // Parameters, up to the `)` that closes the list.
          let depth = 1;
          let j = head[0].length;
          while (j < rest.length && depth > 0) {
            if (rest[j] === "(") depth++;
            else if (rest[j] === ")") depth--;
            j++;
          }
          const params = boundNames(rest.slice(head[0].length, j - 1)).length + (name.includes(":") ? 1 : 0);
          if (params) declare(params, pos, "(parameters)");
        }
        break;
      }
      case "local": {
        const lineEnd = code.indexOf("\n", m.index);
        const rest = code.slice(m.index + 5, lineEnd < 0 ? undefined : lineEnd);
        if (/^\s*function\b/.test(rest)) break;
        const decl = /^\s*([^=]*)/.exec(rest)[1];
        const names = boundNames(decl);
        declare(Math.max(1, names.length), pos, names.join(", "));
        break;
      }
    }
  }
  return { functions, balanced: stack.length === 1 };
}

function selfTest() {
  const decls = (n, prefix = "v") => Array.from({ length: n }, (_, i) => `local ${prefix}${i} = ${i}`).join("\n");
  const cases = [
    ["200 chunk locals", decls(200), 200],
    ["201 chunk locals", decls(201), 201],
    ["do block releases its locals", `${decls(150)}\ndo\n${decls(40, "d")}\nend\n${decls(20, "w")}`, 190],
    ["typed declarations bind one name each", `local a: { [string]: number }, b: (x: number) -> () = {}, nil\nlocal f: (a: Color3, b: Color3) -> number`, 3],
    ["if-expressions open no block", `local a = if x then 1 else 2\nlocal b = 3\nif a then\nlocal c, e = 1, 2\nend\nlocal d = return_ or if a then b else c`, 4],
    ["forward-declared function in a block", `local f: () -> ()\ndo\nlocal h = 1\nfunction f() return h end\nend\nlocal g = 1`, 2],
    ["comments and strings are ignored", `local a = "local b = 1 end do"\n-- local c\n--[[ local d\nend ]]\nlocal e = [[ do ]]`, 2],
  ];
  let failed = 0;
  for (const [label, src, want] of cases) {
    const { functions, balanced } = countLocals(src);
    const got = functions[0].peak;
    const ok = got === want && balanced;
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}: peak ${got}, want ${want}${balanced ? "" : " (unbalanced blocks)"}`);
  }
  const params = countLocals(`local function f(a: number, b: { string }, ...)\nlocal c = 1\nend`).functions[1].peak;
  console.log(`${params === 3 ? "ok  " : "FAIL"} parameters count: peak ${params}, want 3`);
  if (params !== 3) failed++;
  const loop = countLocals(`for k, v in pairs(t) do\nlocal x = 1\nend\nfor i = 1, 3 do\nend`).functions[0].peak;
  console.log(`${loop === 3 ? "ok  " : "FAIL"} loop variables count: peak ${loop}, want 3`);
  if (loop !== 3) failed++;
  return failed;
}

const args = process.argv.slice(2);
if (args.includes("--self-test")) {
  process.exit(selfTest() ? 1 : 0);
}
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : dflt;
};
const limit = opt("--limit", 200);
const top = opt("--top", 5);
const given = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
const stale = given ? null : staleness();
if (stale) {
  console.error(stale);
  process.exit(1);
}
const file = given ?? join(here, "..", "GaxiaRbxTools.lua");
const { functions, balanced } = countLocals(readFileSync(file, "utf8"));
if (!balanced) {
  console.error("locals: block structure didn't balance; the counter misread the file");
  process.exit(1);
}
const sorted = [...functions].sort((a, b) => b.peak - a.peak);
const over = sorted.filter((f) => f.peak > limit);
for (const f of sorted.slice(0, top)) {
  console.log(`${String(f.peak).padStart(4)} live locals in ${f.name} (line ${f.line}), peak at line ${f.peakLine}${f.peakName ? ` (${f.peakName})` : ""}`);
}
if (over.length) {
  console.error(`locals: ${over.length} function(s) over Luau's ${limit}-local limit; Studio won't load the plugin. Move helpers used by one function into a do-block (see CLAUDE.md).`);
  process.exit(1);
}
console.log(`locals: peak ${sorted[0].peak} of ${limit} (${limit - sorted[0].peak} to spare)`);
