// The vetting judge runs its regexes over untrusted text, so none may backtrack
// catastrophically. This checks every rule regex, every predicate pattern and
// every regex literal in lib/luau/vet.mjs and lib/luau/script-guard.mjs (the capability
// tripwire, which runs over agent-written code) for nested or overlapping
// quantifiers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULES } from "../../lib/luau/vet.mjs";
import { PATTERNS as LURE_PATTERNS } from "../../lib/luau/lures.mjs";

// ── a small parser for the regex subset vet.mjs uses ──

function parseRegex(src) {
  let i = 0;
  const parseAlts = () => {
    const alts = [[]];
    while (i < src.length && src[i] !== ")") {
      if (src[i] === "|") {
        i++;
        alts.push([]);
        continue;
      }
      const atom = parseAtom();
      if (atom) alts[alts.length - 1].push(atom);
    }
    return alts;
  };
  const parseAtom = () => {
    const start = i;
    let atom;
    const c = src[i];
    if (c === "^" || c === "$") {
      i++;
      return { kind: "anchor", src: c, min: 1, max: 1 };
    }
    if (c === "\\") {
      const n = src[i + 1];
      if (n === "b" || n === "B") {
        i += 2;
        return { kind: "anchor", src: src.slice(start, i), min: 1, max: 1 };
      }
      if (n === "x") i += 4;
      else if (n === "u") i += src[i + 2] === "{" ? src.indexOf("}", i) + 1 : 6;
      else i += 2;
      atom = { kind: "char", src: src.slice(start, i) };
    } else if (c === "[") {
      i++;
      if (src[i] === "^") i++;
      if (src[i] === "]") i++;
      while (i < src.length && src[i] !== "]") i += src[i] === "\\" ? 2 : 1;
      i++;
      atom = { kind: "char", src: src.slice(start, i) };
    } else if (c === "(") {
      i++;
      let lookaround = false;
      if (src[i] === "?") {
        if (src[i + 1] === ":") i += 2;
        else if (src[i + 1] === "=" || src[i + 1] === "!") {
          i += 2;
          lookaround = true;
        } else if (src[i + 1] === "<" && (src[i + 2] === "=" || src[i + 2] === "!")) {
          i += 3;
          lookaround = true;
        } else if (src[i + 1] === "<") i = src.indexOf(">", i) + 1;
      }
      const alts = parseAlts();
      i++; // ")"
      atom = { kind: lookaround ? "anchor" : "group", src: src.slice(start, i), alts };
    } else {
      i++;
      atom = { kind: "char", src: c };
    }
    // quantifier
    let min = 1;
    let max = 1;
    const q = src[i];
    if (q === "*" || q === "+" || q === "?") {
      i++;
      min = q === "+" ? 1 : 0;
      max = q === "?" ? 1 : Infinity;
    } else if (q === "{") {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i));
      if (m) {
        i += m[0].length;
        min = Number(m[1]);
        max = m[2] === undefined ? min : m[3] === "" ? Infinity : Number(m[3]);
      }
    }
    if (src[i] === "?" && (q === "*" || q === "+" || q === "?" || q === "{")) i++; // lazy
    return { ...atom, min, max };
  };
  const alts = parseAlts();
  return { kind: "group", src, alts, min: 1, max: 1 };
}

const PROBES = [];
for (let c = 9; c < 127; c++) PROBES.push(String.fromCharCode(c));
PROBES.push("é", "一", " ");

/** Probe characters the atom can start with (a group: what its alternatives can start with). */
function firstChars(atom, flags) {
  if (atom.kind === "anchor") return new Set();
  if (atom.kind === "char") {
    const re = new RegExp(`^(?:${atom.src})$`, flags.replace(/[gy]/g, ""));
    return new Set(PROBES.filter((p) => re.test(p)));
  }
  const out = new Set();
  for (const seq of atom.alts) {
    for (const a of seq) {
      for (const c of firstChars(a, flags)) out.add(c);
      if (a.kind !== "anchor" && a.min > 0) break;
    }
  }
  return out;
}

/** Every probe character the atom can match anywhere. */
function anyChars(atom, flags) {
  if (atom.kind !== "group") return firstChars(atom, flags);
  const out = new Set();
  for (const seq of atom.alts) for (const a of seq) for (const c of anyChars(a, flags)) out.add(c);
  return out;
}

const overlaps = (a, b) => [...a].some((c) => b.has(c));
const repeats = (a) => a.max > 1;

function hasRepeat(atom) {
  if (atom.kind !== "group") return repeats(atom);
  return atom.alts.some((seq) => seq.some((a) => repeats(a) || hasRepeat(a)));
}

function hasUnbounded(atom) {
  if (atom.kind !== "group") return atom.max === Infinity;
  return atom.alts.some((seq) => seq.some((a) => a.max === Infinity || hasUnbounded(a)));
}

/** Problems that make a regex backtrack badly: [] when it is safe. */
function unsafeReasons(re) {
  const flags = re.flags;
  const problems = [];
  const walk = (atom) => {
    if (atom.kind !== "group") return;
    if (atom.max === Infinity && atom.alts.some((seq) => seq.some(hasRepeat))) problems.push(`nested quantifier in ${atom.src}`);
    else if (atom.max > 1 && atom.alts.some((seq) => seq.some(hasUnbounded))) problems.push(`nested quantifier in ${atom.src}`);
    if (atom.max === Infinity && atom.alts.length > 1) {
      const starts = atom.alts.map((seq) => firstChars({ kind: "group", alts: [seq] }, flags));
      for (let a = 0; a < starts.length; a++) {
        for (let b = a + 1; b < starts.length; b++) if (overlaps(starts[a], starts[b])) problems.push(`overlapping alternatives under a repeat in ${atom.src}`);
      }
    }
    for (const seq of atom.alts) {
      // two unbounded atoms with only optional atoms between them must not share characters
      for (let a = 0; a < seq.length; a++) {
        if (seq[a].max !== Infinity) continue;
        for (let b = a + 1; b < seq.length; b++) {
          if (seq[b].max === Infinity && overlaps(anyChars(seq[a], flags), anyChars(seq[b], flags))) {
            problems.push(`overlapping quantifiers ${seq[a].src} and ${seq[b].src}`);
          }
          if (seq[b].kind !== "anchor" && seq[b].min > 0) break;
        }
      }
      for (const a of seq) walk(a);
    }
  };
  walk(parseRegex(re.source));
  return problems;
}

// ── regex literals in a JS source file ──

const REGEX_BEFORE = new Set([..."(,=:[!&|?{};+-*%<>~^"]);
const REGEX_AFTER_WORDS = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw"]);

function regexLiterals(js) {
  const found = [];
  let prev = ""; // last significant character, or a keyword
  let i = 0;
  while (i < js.length) {
    const c = js[i];
    if (c === "/" && js[i + 1] === "/") {
      i = js.indexOf("\n", i);
      if (i < 0) break;
      continue;
    }
    if (c === "/" && js[i + 1] === "*") {
      i = js.indexOf("*/", i) + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < js.length && js[i] !== c) i += js[i] === "\\" ? 2 : 1;
      i++;
      prev = c;
      continue;
    }
    if (c === "`") {
      i++;
      let depth = 0;
      while (i < js.length && !(js[i] === "`" && depth === 0)) {
        if (js[i] === "\\") i++;
        else if (js[i] === "$" && js[i + 1] === "{") {
          depth++;
          i++;
        } else if (js[i] === "}" && depth > 0) depth--;
        i++;
      }
      i++;
      prev = "`";
      continue;
    }
    if (c === "/" && (prev === "" || REGEX_BEFORE.has(prev) || REGEX_AFTER_WORDS.has(prev))) {
      let j = i + 1;
      let inClass = false;
      while (j < js.length && (inClass || js[j] !== "/")) {
        if (js[j] === "\\") j++;
        else if (js[j] === "[") inClass = true;
        else if (js[j] === "]") inClass = false;
        j++;
      }
      const body = js.slice(i + 1, j);
      let k = j + 1;
      while (/[a-z]/.test(js[k] ?? "")) k++;
      found.push({ body, flags: js.slice(j + 1, k), line: js.slice(0, i).split("\n").length });
      i = k;
      prev = "/";
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (/[\w$]/.test(js[j] ?? "")) j++;
      prev = js.slice(i, j);
      i = j;
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return found;
}

// ── tests ──

test("the safe-regex check rejects nested and overlapping quantifiers", () => {
  const bad = [/(a+)+$/, /(?:\w+\s?)*$/, /(a|a)*b/, /(?:x|xy)+z/, /\s*\s*=/, /.*.*=/, /\d+\.?\d+$/, /(?:a*){2,5}/];
  for (const re of bad) assert.notDeepEqual(unsafeReasons(re), [], `${re} should be unsafe`);
  const good = [/\bloadstring\b/, /\s*=\s*false/, /^[\d\s,;]+$/, /(?:ab)+c/, /\\x[0-9a-f]{2}\\x[0-9a-f]{2}/, /https?:\/\/[^\s"]+/, /(?:cat|dog)+/];
  for (const re of good) assert.deepEqual(unsafeReasons(re), [], `${re} should be safe`);
});

test("every rule regex and predicate pattern is safe", () => {
  let n = 0;
  for (const rule of RULES) {
    for (const re of [rule.regex, ...(rule.patterns ?? [])].filter(Boolean)) {
      n++;
      assert.ok(re instanceof RegExp, `${rule.id}: not a RegExp`);
      assert.deepEqual(unsafeReasons(re), [], `${rule.id}: ${re}`);
    }
  }
  assert.ok(n >= 20, `only ${n} rule regexes found`);
});

test("every regex literal in lib/luau/script-guard.mjs is safe", () => {
  const js = readFileSync(new URL("../../lib/luau/script-guard.mjs", import.meta.url), "utf8");
  const literals = regexLiterals(js);
  assert.ok(literals.length >= 8, `only ${literals.length} regex literals found: the scanner is broken`);
  for (const { body, flags, line } of literals) {
    let re;
    assert.doesNotThrow(() => (re = new RegExp(body, flags)), `script-guard.mjs:${line}: /${body}/${flags} is not a regex (scanner misread)`);
    assert.deepEqual(unsafeReasons(re), [], `script-guard.mjs:${line}: /${body}/${flags}`);
  }
});

test("every regex literal in lib/luau/vet.mjs is safe", () => {
  const js = readFileSync(new URL("../../lib/luau/vet.mjs", import.meta.url), "utf8");
  const literals = regexLiterals(js);
  assert.ok(literals.length >= 40, `only ${literals.length} regex literals found: the scanner is broken`);
  for (const { body, flags, line } of literals) {
    let re;
    assert.doesNotThrow(() => (re = new RegExp(body, flags)), `vet.mjs:${line}: /${body}/${flags} is not a regex (scanner misread)`);
    assert.deepEqual(unsafeReasons(re), [], `vet.mjs:${line}: /${body}/${flags}`);
  }
});

test("every regex literal in lib/assets/kit-audit.mjs is safe", () => {
  const js = readFileSync(new URL("../../lib/assets/kit-audit.mjs", import.meta.url), "utf8");
  const literals = regexLiterals(js);
  assert.ok(literals.length >= 15, `only ${literals.length} regex literals found: the scanner is broken`);
  for (const { body, flags, line } of literals) {
    let re;
    assert.doesNotThrow(() => (re = new RegExp(body, flags)), `kit-audit.mjs:${line}: /${body}/${flags} is not a regex (scanner misread)`);
    assert.deepEqual(unsafeReasons(re), [], `kit-audit.mjs:${line}: /${body}/${flags}`);
  }
});

test("every regex literal in lib/luau/luau-lint.mjs is safe", () => {
  const js = readFileSync(new URL("../../lib/luau/luau-lint.mjs", import.meta.url), "utf8");
  const literals = regexLiterals(js);
  assert.ok(literals.length >= 15, `only ${literals.length} regex literals found: the scanner is broken`);
  for (const { body, flags, line } of literals) {
    let re;
    assert.doesNotThrow(() => (re = new RegExp(body, flags)), `luau-lint.mjs:${line}: /${body}/${flags} is not a regex (scanner misread)`);
    assert.deepEqual(unsafeReasons(re), [], `luau-lint.mjs:${line}: /${body}/${flags}`);
  }
});

test("every regex literal in lib/luau/lures.mjs is safe", () => {
  const js = readFileSync(new URL("../../lib/luau/lures.mjs", import.meta.url), "utf8");
  const literals = regexLiterals(js);
  assert.ok(literals.length >= 10, `only ${literals.length} regex literals found: the scanner is broken`);
  for (const { body, flags, line } of literals) {
    let re;
    assert.doesNotThrow(() => (re = new RegExp(body, flags)), `lures.mjs:${line}: /${body}/${flags} is not a regex (scanner misread)`);
    assert.deepEqual(unsafeReasons(re), [], `lures.mjs:${line}: /${body}/${flags}`);
  }
});

// lures.mjs composes most of its rules from parts with new RegExp(), which the
// literal scan above can't see; it exports the composed ones.
test("every composed lure pattern is safe", () => {
  assert.ok(LURE_PATTERNS.length >= 10, `only ${LURE_PATTERNS.length} lure patterns exported`);
  for (const re of LURE_PATTERNS) {
    assert.ok(re instanceof RegExp, String(re));
    assert.deepEqual(unsafeReasons(re), [], `lures.mjs: ${re}`);
  }
});
