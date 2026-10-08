/**
 * server/lib/luau-lint.mjs
 * `script lint` (gameplay-01): rules for RemoteEvent and RemoteFunction
 * handlers, run in Node over the place's scripts. The plugin only collects
 * (asset_collect with scripts_only: each script's text, where it runs, and the
 * remotes); nothing here runs the code it reads.
 *
 *   runScriptLint(args, { send })     -> script lint's result: pages through one Studio, then lintPlace in a worker
 *   lintPlace(nodes, opts)            -> { found, issues, handlers, unresolved_remotes, summary }
 *   lintText(source, path, opts)      -> one script's issues (the single-file rules)
 *   writeWarnings(sources)            -> the high issues of agent-written text, as warning strings (script write / edit)
 *
 * Built on lib/vet.mjs: its tokenizer and analyze() (bindings, remote handlers,
 * function definitions). Rules are data, {id, severity, confidence?, family,
 * single, hint, short, test(L, place)}: a test returns hits [{line, anchors?,
 * related?}] for one script L, and `place` gives the other scripts (fires,
 * handlers, clone gates, remotes). `single` rules need only the script itself.
 *
 * What counts as a check on a client value (a handler parameter after the
 * player, a value read straight out of one, or a local that passes one on:
 * a copy, arithmetic, `..`, tonumber, math.*, string.*): a type()/typeof()
 * test, an allow-list (`if not ALLOWED[x]`, `x == "literal"` chains, `T[x]`
 * bound to a local that is nil-tested, table.find), a lower and an upper bound
 * (comparisons on x itself, math.clamp, math.max and math.min), a function of
 * this source called first (`if not F(x) then return end`: what its body
 * checks on that parameter, two levels deep, whatever its name), the t
 * library, and a validator or check call from elsewhere. A check counts when
 * it is the condition of an if around the use, or of an early exit (return,
 * continue, break, error, in any branch) or assert before it in a block
 * around it. Equality tests, lookups and comparisons are read for their
 * direction: `x ~= "a"` and `if BLOCKED[x] then return end` guard nothing on
 * the way past, and `not (...)` flips what is inside. Lint is a heuristic,
 * not a proof, and its output only ever says "N issues found".
 */
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { EXPR_BEFORE, analyze, callArgs, closeOf, excerptOf, exprEnd, functionAt, inWorker, numberValue, receiverOf, stringBody, words } from "./vet.mjs";
import { toolTimeoutMs } from "./helpers.mjs";

/** Rule families shipped so far: Part A has remotes; receipts and data come with gameplay-02. */
export const SHIPPED_FAMILIES = ["remotes", "receipts", "data"];
export const MAX_PAGES = 20;
export const MAX_ISSUES = 200;
const MAX_ISSUES_CAP = 1000;
const LIST_CAP = 200;
const RELATED_CAP = 3;
/** The plugin's cap on a write's warnings. */
export const WARNINGS_CAP = 30;
const SKILL = "skills/scripting §4";
/** Where the receipt and data rules point: the scripting skill's data section. */
export const RECEIPT_SKILL = "skills/scripting §5";

const RANK = { high: 0, medium: 1, low: 2 };
const REMOTE_CLASSES = new Set(["RemoteEvent", "UnreliableRemoteEvent", "RemoteFunction"]);
const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript"]);
const ASSIGN_OPS = new Set(["=", "+=", "-=", "*=", "/=", "%=", "^=", "..=", "//="]);
const COMPOUND = new Set(["+=", "-=", "*=", "/=", "%=", "^=", "..=", "//="]);
const ARITH = new Set(["+", "-", "*", "/", "%", "^", "//", "+=", "-=", "*=", "/=", "%=", "^=", "//="]);
const COMPARE = new Set(["<", ">", "<=", ">="]);
const EQUALS = new Set(["==", "~="]);
// Calls a client value may be handed to without being acted on: they test,
// convert or log it, or error on a wrong type (harmless).
const SAFE_CALLS = new Set(["type", "typeof", "tonumber", "tostring", "print", "warn", "assert", "select", "rawequal", "rawlen"]);
const SAFE_LIBS = new Set(["math", "string", "table", "utf8", "bit32", "buffer"]);
const LOOKUPS = new Set(["FindFirstChild", "WaitForChild", "FindFirstChildOfClass", "FindFirstChildWhichIsA"]);
// math.clamp bounds both sides, math.min the top, math.max the bottom.
const BOUNDS = { clamp: { lo: true, hi: true }, min: { hi: true }, max: { lo: true } };
// Methods of strings and of datatypes (Vector3, CFrame, Color3): calling one doesn't make a value an instance.
const PLAIN_METHODS = new Set([
  "lower", "upper", "sub", "gsub", "find", "match", "gmatch", "format", "rep", "len", "byte", "split", "reverse",
  "Dot", "Cross", "Lerp", "Inverse", "ToWorldSpace", "ToObjectSpace", "PointToWorldSpace", "PointToObjectSpace", "VectorToWorldSpace",
  "VectorToObjectSpace", "GetComponents", "ToEulerAnglesXYZ", "ToEulerAnglesYXZ", "ToOrientation", "ToAxisAngle", "FuzzyEq", "Max", "Min",
  "Abs", "Floor", "Ceil", "Sign", "Angle", "ToHSV", "ToHex", "Orthonormalize",
]);
const STRING_METHODS = new Set(["lower", "upper", "sub", "gsub", "format", "rep", "reverse"]);

// Player data: what a chain rooted at the player passes through to reach it, and names that hold it.
const DATA_WORD = /data|stat|profile|save|inventor|currenc|wallet|coin|cash|gem|money|setting|upgrade|pet|item|value/i;
const NOT_DATA = new Set(["Character", "Backpack", "PlayerGui", "PlayerScripts", "StarterGear", "Name", "DisplayName", "UserId", "Team", "TeamColor"]);
const HUMANOID_PROPS = new Set(["WalkSpeed", "JumpPower", "JumpHeight", "Health", "MaxHealth", "HipHeight"]);
// Words in a name (an attribute, a field, a grant function) that say it holds a number.
const NUMERIC_WORDS = new Set([
  "coin", "coins", "cash", "gem", "gems", "money", "gold", "credit", "credits", "point", "points", "score", "xp", "exp", "level", "levels",
  "health", "damage", "speed", "power", "amount", "count", "quantity", "qty", "wins", "kills", "rebirth", "rebirths", "strength",
  "diamond", "diamonds", "stage", "stat", "stats",
]);
const numericName = (name) => words(name).some((w) => NUMERIC_WORDS.has(w));
const GRANT_CALL = /^(?:[Gg]ive|[Gg]rant|[Aa]ward|[Rr]eward|[Aa]dd|[Ii]ncrement|[Ii]ncrease|[Ss]pawn)(?:[A-Z_]|$)/;
// Engine and library calls whose names look like grants but aren't.
const NOT_GRANTS = new Set(["AddTag", "RemoveTag", "AddItem", "Add", "add", "spawn", "Spawn", "Increment", "AddComponent"]);
const THREAD_LIBS = new Set(["task", "coroutine", "debug", "os"]);
const SCHEMA_WORD = /valid|schema|sanitiz/i;
const CHECK_WORD = /[Cc]heck|[Vv]erify|^is[A-Z_]/;
const RATE_WORD = /cool_?down|rate_?limit|throttl|debounce|spam/i;
const ROLE_WORD = /admin|owner|moderat|staff|whitelist|allowlist|allowed|permission|authori[sz]|rank|role|creatorid|developer|vip/i;
// Server calls that answer who a player is: group rank and role, game pass and asset ownership.
const ROLE_CALLS = new Set(["GetRankInGroup", "GetRoleInGroup", "IsInGroup", "UserOwnsGamePassAsync", "PlayerOwnsAsset", "PlayerOwnsAssetAsync", "PlayerHasPass"]);
const OWNERSHIP_CALLS = new Set(["UserOwnsGamePassAsync", "PlayerOwnsAsset", "PlayerOwnsAssetAsync", "PlayerHasPass"]);
const PLAYERISH = /^(?:player|plr|plyr|localplayer|speaker|sender|caller|client)$/i;
const DISTANCE = /^(?:Magnitude|DistanceFromCharacter)$/;
const PURCHASE_SIGNALS = new Map([["PromptProductPurchaseFinished", "product"], ["PromptGamePassPurchaseFinished", "pass"]]);
const CONNECTS = new Set(["Connect", "connect", "Once", "ConnectParallel"]);
// Methods that only read an instance; any other method call acts on it.
const READ_METHODS = new Set([
  "IsA", "FindFirstChild", "FindFirstChildOfClass", "FindFirstChildWhichIsA", "FindFirstAncestor", "FindFirstAncestorOfClass",
  "FindFirstAncestorWhichIsA", "WaitForChild", "GetAttribute", "GetAttributes", "IsDescendantOf", "IsAncestorOf", "GetChildren",
  "GetDescendants", "GetFullName", "GetPivot", "GetBoundingBox", "GetExtentsSize", "DistanceFromCharacter", "GetPropertyChangedSignal",
  "GetRankInGroup", "GetRoleInGroup", "IsInGroup", "GetNetworkOwner", "GetMass", "GetTags", "HasTag", "GetPlayerFromCharacter",
]);
// Calls that act on an instance passed to them (destroy, tag, teleport or equip it).
const ACTS_ON_ARG = new Set([
  "AddItem", "AddTag", "RemoveTag", "Teleport", "TeleportAsync", "TeleportToPlaceInstance", "TeleportToPrivateServer", "TeleportPartyAsync",
  "EquipTool", "Sit", "BanAsync", "UnbanAsync", "BulkMoveTo",
]);
const TIME_CALLS = new Set(["clock", "time", "tick", "GetServerTimeNow", "now", "elapsedTime"]);
// Methods that change the place or a player: a handler that calls one does something worth a role check.
const WRITE_METHODS = new Set([
  "SetAttribute", "Kick", "Destroy", "ClearAllChildren", "BreakJoints", "TakeDamage", "ApplyImpulse", "PivotTo", "MoveTo", "LoadCharacter",
  "Teleport", "TeleportAsync", "BanAsync", "UnbanAsync", "AddTag", "RemoveTag", "SetAsync", "UpdateAsync", "IncrementAsync", "RemoveAsync",
  "FireAllClients", "SetPrimaryPartCFrame", "EquipTool",
]);

const isOp = (t, v) => t?.type === "op" && t.value === v;
const isKw = (t, v) => t?.type === "kw" && t.value === v;
const isName = (t, v) => t?.type === "name" && (v === undefined || t.value === v);
const member = (code, k) => isOp(code[k - 1], ".") || isOp(code[k - 1], ":");

// ── property writes: the ProcessReceipt detector ─────────────────────────────
// security-04's receipt_owner detector, moved here for D1: lib/script-guard.mjs
// imports it (and its helpers) back for the write-time warning and its other
// property checks.

// a token that ends an expression, so a "[" after it indexes rather than opens
// a table key (a string too: f"X"[k] indexes a call's result)
export const INDEXED = (t) => t && (t.type === "name" || t.type === "string" || isOp(t, ")") || isOp(t, "]"));
const ESCAPES = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", '"': '"', "'": "'", "`": "`", "{": "{", "\n": "\n" };
// keywords a statement can follow: what may precede a target that starts one
const TARGET_AFTER = new Set(["end", "do", "then", "else", "repeat", "break", "true", "false", "nil"]);
// The text a complete string literal token stands for, or null (an
// interpolated piece, or an escape this doesn't decode).
export function literalText(t) {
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
export function staticKey(toks, names = null) {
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
export function stringNames(ctx) {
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

// Where the expression ending at `end` starts: its receiver chain, and the
// callee of a call with a string argument (`game:GetService"HttpService"`).
export function exprStart(code, end) {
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
    || (t.type === "op" && /^(?:\)|\]|\}|;)$/.test(t.value)) || (t.type === "kw" && TARGET_AFTER.has(t.value));
  if (!statement) return "expr";
  return multi ? "multi" : "single";
}

// For an assignment target that starts at `start` and ends before `after`: the
// index of the value's first token, -2 when the value can't be tied to it (a
// multiple assignment), or -1 when it isn't assigned (a read).
export function assignedAt(code, start, after) {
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

// The assignment targets in `code` that name a property: {line, key, at} for
// `x.Prop = v` and `x["Prop"] = v` (literal keys, `..` joins of them and names
// bound to them included), `at` being the value's first token (-2 when it
// can't be told). With `computedOn(receiver)`, a key that can't be read
// (`x[k] = v`) counts too, as key null, when it returns true for x.
export function propertyWrites(ctx, wanted, computedOn = null) {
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


/**
 * The ProcessReceipt assignments of a source, the receipt_owner and D1
 * detector: [{line, at}], `at` the value's first token. `= nil` unbinds the
 * handler (a stop or cleanup), so it owns nothing.
 */
export function receiptWrites(ctx) {
  const { code } = ctx;
  return propertyWrites(ctx, (key) => key === "ProcessReceipt").filter((w) => w.at >= 0 && !(isKw(code[w.at], "nil") && exprEnd(code, w.at) - 1 === w.at));
}

/** A line of text (another script's grep match) assigns ProcessReceipt; comments and strings don't count. */
export function assignsReceipt(text) {
  return receiptWrites(analyze(String(text ?? ""))).length > 0;
}

// ── the rules ────────────────────────────────────────────────────────────────

const hint = (what) => `${what} (${SKILL} validated handler)`;

export const RULES = [
  {
    id: "R1", severity: "medium", family: "remotes", single: true,
    short: "a client value is used with no type check first",
    hint: hint("R1: check the argument's type first: if typeof(x) ~= \"number\" then return end"),
    test: (L) => perValue(L, "R1"),
  },
  {
    id: "R2", severity: "high", family: "remotes", single: true,
    short: "a client number reaches a stat, attribute, loop or data write with no clamp or range check",
    hint: hint("R2: clamp or range-check the number before it reaches a stat, attribute, loop count or data (math.clamp, or min and max tests)"),
    test: (L) => perValue(L, "R2"),
  },
  {
    id: "R3", severity: "high", family: "remotes", single: true,
    short: "client string indexes player data without an allow-list",
    hint: hint("R3: look the key up in an allow-list first: if not ALLOWED[key] then return end"),
    test: (L) => perValue(L, "R3"),
  },
  {
    id: "R4", severity: "high", confidence: "heuristic", family: "remotes", single: true,
    short: "acts on a player or instance the client chose, with no ownership, role or distance check",
    hint: hint("R4: before acting on a target the client sent, check the player may: it owns it, has the role, or is in range"),
    test: (L) => perValue(L, "R4"),
  },
  {
    id: "R5", severity: "high", family: "remotes", also: ["receipts"], single: false,
    short: "a paid grant is reachable without a receipt",
    hint: `R5: a client fires this remote after a purchase prompt, so anyone can fire it for free: grant paid items only from ProcessReceipt (${SKILL})`,
    test: (L, place) => paidRemotes(L, place),
  },
  {
    id: "R6", severity: "medium", confidence: "heuristic", family: "remotes", single: true,
    short: "a handler that grants or spawns has no per-player rate limit",
    hint: hint("R6: add a per-player cooldown: a table keyed by player, checked and set in the handler"),
    test: (L) => unthrottled(L),
  },
  {
    id: "R7", severity: "high", family: "remotes", single: true,
    short: "a remote handler runs loadstring, getfenv/setfenv or requires something the client chose",
    hint: `R7: never run code or require a module the client chose; require modules by path (${SKILL})`,
    test: (L) => codeFromClient(L),
  },
  {
    id: "R8", severity: "medium", confidence: "heuristic", family: "remotes", single: false,
    short: "a privileged action is gated only in client code",
    hint: `R8: check the player's role in the server handler; a check in client code (or a GUI given only to admins) can be skipped (${SKILL})`,
    test: (L, place) => clientGated(L, place),
  },
  {
    id: "R9", severity: "medium", family: "remotes", single: true,
    short: "the server calls InvokeClient",
    hint: `R9: a client can hang the server through InvokeClient; use a RemoteEvent (${SKILL})`,
    test: (L) => invokeClients(L),
  },
];
/**
 * Part B (gameplay-02): the receipt and data rules. D5 is R5 (listed in the
 * receipts family too); D12 was dropped. A hit may lower its severity
 * (`severity`): D1 on a copy that doesn't run, D8 on spawned saves.
 */
export const DATA_RULES = [
  {
    id: "D1", severity: "high", family: "receipts", single: false,
    short: "more than one script assigns ProcessReceipt",
    hint: `D1: only the last ProcessReceipt assigned is kept, so the other scripts' purchases are never granted: keep one owner that handles every product (${RECEIPT_SKILL})`,
    test: (L, place) => secondOwners(L, place),
  },
  {
    id: "D2", severity: "high", family: "receipts", single: true,
    short: "ProcessReceipt or a currency grant in client code",
    hint: `D2: ProcessReceipt only runs on the server, and currency the client adds isn't saved or trusted: grant in the server's ProcessReceipt (${RECEIPT_SKILL})`,
    test: (L, place) => clientReceipts(L, place),
  },
  {
    id: "D3", severity: "medium", confidence: "heuristic", family: "receipts", single: true,
    short: "PurchaseGranted without the PurchaseId checked against saved data and saved first",
    hint: `D3: record the PurchaseId in the player's saved data (UpdateAsync, or profile data), skip it when already there, and save before returning PurchaseGranted (${RECEIPT_SKILL})`,
    test: (L, place) => unrecordedGrants(L, place),
  },
  {
    id: "D4", severity: "high", family: "receipts", single: true,
    short: "a default or fallthrough branch returns PurchaseGranted",
    hint: `D4: return NotProcessedYet for a product no branch handles; PurchaseGranted only after that product's grant ran (${RECEIPT_SKILL})`,
    test: (L, place) => defaultGrants(L, place),
  },
  {
    id: "D6", severity: "medium", family: "data", single: true,
    short: "an OrderedDataStore holds player state",
    hint: `D6: keep player state in a standard DataStore; use an OrderedDataStore only as a leaderboard mirror written from it (${RECEIPT_SKILL})`,
    test: (L) => orderedAsMain(L),
  },
  {
    id: "D7", severity: "medium", confidence: "heuristic", family: "data", single: true,
    short: "a leave or shutdown save with no loaded flag",
    hint: `D7: set a flag once the player's data loaded (or fill their session table only after the load succeeded) and save only when it is set, so defaults never overwrite real data after a failed load (${RECEIPT_SKILL})`,
    test: (L) => unguardedSaves(L),
  },
  {
    id: "D8", severity: "high", family: "data", single: true,
    short: "BindToClose stops before every player is saved",
    hint: `D8: a return or break in BindToClose's player loop skips the players after it: save every player, then return (${RECEIPT_SKILL})`,
    test: (L) => shutdownSaves(L),
  },
  {
    id: "D9", severity: "medium", confidence: "heuristic", family: "data", single: true,
    short: "a DataStore call with no pcall or retry",
    hint: `D9: DataStore calls fail at times: wrap each in pcall and retry, and handle the failure (${RECEIPT_SKILL})`,
    test: (L) => unprotectedStores(L),
  },
  {
    id: "D10", severity: "medium", family: "data", single: true,
    short: "DataStoreService used from a ModuleScript in ReplicatedStorage",
    hint: `D10: ReplicatedStorage is copied to every client: keep data code in ServerScriptService or ServerStorage (${RECEIPT_SKILL})`,
    test: (L) => replicatedData(L),
  },
  {
    id: "D11", severity: "low", confidence: "heuristic", family: "data", single: false,
    short: "player data saved with no session lock",
    hint: `D11: lock each player's data to one server: a ProfileStore-style session, or a lock field written through UpdateAsync (${RECEIPT_SKILL})`,
    test: (L, place) => noSessionLock(L, place),
  },
  {
    id: "D13", severity: "high", family: "receipts", single: false,
    short: "a product is prompted that no ProcessReceipt branch handles",
    hint: `D13: add this product id to the ProcessReceipt handler's dispatch; until then its purchase is never granted (${RECEIPT_SKILL})`,
    test: (L, place) => unhandledPrompts(L, place),
  },
];
const ALL_RULES = [...RULES, ...DATA_RULES];
const SINGLE_RULES = new Set(ALL_RULES.filter((r) => r.single).map((r) => r.id));

// ── structure: blocks, if statements, early exits ───────────────────────────

/**
 * Regions (the whole source, function bodies, loop and do bodies, repeat
 * bodies, if branches) as {from, to, parent}, the innermost one at each token,
 * each if statement {at, end, branches: [{cond: [from, to] | null, from,
 * to, region}]}, and each if-expression {at, end, branches: [{cond, from, to}]}
 * (no regions: its arms are expressions).
 */
function structureOf(code) {
  const n = code.length;
  const regions = [{ from: 0, to: n - 1, parent: -1 }];
  const regionOf = new Int32Array(n);
  const ifs = [];
  const ifexprs = [];
  const stack = [];
  const pending = new Map(); // ")" closing a function's parameters -> its stack entry
  let cur = 0;
  const open = (from) => {
    regions.push({ from, to: n - 1, parent: cur });
    cur = regions.length - 1;
    return cur;
  };
  const close = (to) => {
    regions[cur].to = to;
    cur = Math.max(0, regions[cur].parent);
  };
  for (let k = 0; k < n; k++) {
    regionOf[k] = cur;
    const pend = pending.get(k);
    if (pend) {
      pending.delete(k);
      pend.region = open(k + 1);
      continue;
    }
    const t = code[k];
    if (t.type !== "kw") continue;
    const v = t.value;
    const top = stack[stack.length - 1];
    if (v === "function") {
      let p = k + 1;
      while (p < n && !isOp(code[p], "(")) p++;
      const entry = { kind: "function" };
      stack.push(entry);
      if (p < n) pending.set(closeOf(code, p), entry);
    } else if (v === "if") {
      const prev = code[k - 1];
      if (prev && (EXPR_BEFORE.has(prev.value) || COMPOUND.has(prev.value))) {
        const rec = { at: k, end: k, branches: [{ cond: [k + 1, k], from: -1, to: -1 }] };
        ifexprs.push(rec);
        stack.push({ kind: "ifexpr", rec, inCond: true });
      } else {
        const rec = { at: k, end: n - 1, branches: [{ cond: [k + 1, k], from: -1, to: -1, region: -1 }] };
        ifs.push(rec);
        stack.push({ kind: "if", rec, inCond: true });
      }
    } else if (v === "then") {
      if ((top?.kind === "if" || top?.kind === "ifexpr") && top.inCond) {
        const b = top.rec.branches[top.rec.branches.length - 1];
        b.cond[1] = k - 1;
        b.from = k + 1;
        top.inCond = false;
        if (top.kind === "if") {
          top.region = open(k + 1);
          b.region = top.region;
        }
      }
    } else if (v === "elseif" || v === "else") {
      if (top?.kind === "ifexpr") {
        const rec = top.rec;
        rec.branches[rec.branches.length - 1].to = k - 1;
        if (v === "else") {
          // the else arm runs to the end of the expression
          const to = Math.max(k + 1, exprEnd(code, k + 1) - 1);
          rec.branches.push({ cond: null, from: k + 1, to });
          rec.end = to;
          stack.pop();
        } else {
          rec.branches.push({ cond: [k + 1, k], from: -1, to: -1 });
          top.inCond = true;
        }
      } else if (top?.kind === "if") {
        const rec = top.rec;
        rec.branches[rec.branches.length - 1].to = k - 1;
        if (top.region !== undefined) {
          close(k - 1);
          top.region = undefined;
        }
        if (v === "elseif") {
          rec.branches.push({ cond: [k + 1, k], from: -1, to: -1, region: -1 });
          top.inCond = true;
        } else {
          top.region = open(k + 1);
          rec.branches.push({ cond: null, from: k + 1, to: -1, region: top.region });
        }
      }
    } else if (v === "do") {
      if (top && (top.kind === "while" || top.kind === "for") && top.region === undefined) top.region = open(k + 1);
      else stack.push({ kind: "do", region: open(k + 1) });
    } else if (v === "while" || v === "for") {
      stack.push({ kind: v });
    } else if (v === "repeat") {
      stack.push({ kind: "repeat", region: open(k + 1) });
    } else if (v === "end" || v === "until") {
      while (stack.length && stack[stack.length - 1].kind === "ifexpr") stack.pop();
      const e = stack.pop();
      if (!e) continue;
      if (e.kind === "if") {
        e.rec.branches[e.rec.branches.length - 1].to = k - 1;
        e.rec.end = k;
      }
      if (e.region !== undefined) close(k - 1);
    }
  }
  return { regions, regionOf, ifs, ifexprs };
}

const inRegion = (st, r, u) => r >= 0 && st.regions[r].from <= u && u <= st.regions[r].to;

// Branch b of an if statement exits: return, break, continue or error(...) at its own level.
function branchExits(code, st, b) {
  if (b.from < 0 || b.region < 0) return false;
  for (let k = b.from; k <= b.to; k++) {
    if (st.regionOf[k] !== b.region) continue;
    const t = code[k];
    if (isKw(t, "return") || isKw(t, "break") || (isName(t, "continue") && !member(code, k))
      || (isName(t, "error") && isOp(code[k + 1], "(") && !member(code, k))) return true;
  }
  return false;
}

/**
 * Early exits, as {at, end, cond, pol, home}: they guard a token u when end <
 * u and u is inside home. The condition of every branch that exits when the
 * branches before it exit too (`if a then return elseif b then return end`,
 * pol "neg"), the condition before an else that exits (`if c then ... else
 * return end`, pol "pos"), and assert(...) calls (pol "pos").
 */
function guardsOf(code, st) {
  const out = [];
  for (const rec of st.ifs) {
    const home = st.regionOf[rec.at];
    const exits = rec.branches.map((b) => branchExits(code, st, b));
    for (let i = 0; i < rec.branches.length && exits.slice(0, i).every(Boolean); i++) {
      if (rec.branches[i].cond && exits[i]) out.push({ at: rec.at, end: rec.end, cond: rec.branches[i].cond, pol: "neg", home });
    }
    if (rec.branches.length === 2 && !rec.branches[1].cond && exits[1] && !exits[0]) {
      out.push({ at: rec.at, end: rec.end, cond: rec.branches[0].cond, pol: "pos", home });
    }
  }
  for (let k = 0; k < code.length - 1; k++) {
    if (!isName(code[k], "assert") || !isOp(code[k + 1], "(") || member(code, k)) continue;
    const { close, args } = callArgs(code, k + 1);
    if (args[0]) out.push({ at: k, end: close, cond: args[0], pol: "pos", home: st.regionOf[k] });
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The condition ranges that guard token u inside [lo, hi], as [from, to, pol]:
 * the conditions of the if statements and if-expressions around u (with their
 * earlier branches'), the part of a condition before u when u sits in one,
 * and the early exits before u in a block around it. pol is "pos" where u
 * runs when the condition holds (the branch u is in, an assert) and "neg"
 * where it runs when it fails (an early exit, an earlier branch).
 */
function covering(L, u, lo, hi) {
  const out = [];
  const { st } = L;
  const branches = (rec) => {
    const found = [];
    for (const b of rec.branches) {
      if (b.cond && b.cond[0] <= u && u <= b.cond[1]) {
        if (u > b.cond[0]) found.push([b.cond[0], u - 1, "pos"]);
        return found;
      }
      const here = b.from >= 0 && b.from <= u && u <= b.to;
      if (b.cond) found.push([b.cond[0], b.cond[1], here ? "pos" : "neg"]);
      if (here) return found;
    }
    return null; // past every branch: not around u
  };
  for (const list of [st.ifs, st.ifexprs]) {
    for (const rec of list) {
      if (rec.at > u) break;
      if (rec.at < lo || rec.end < u) continue;
      const found = branches(rec);
      if (found) out.push(...found);
    }
  }
  for (const g of L.guards) {
    if (g.at > u) break;
    if (g.at < lo || g.at > hi || g.end >= u || !inRegion(st, g.home, u)) continue;
    out.push([g.cond[0], g.cond[1], g.pol]);
  }
  return out;
}

// ── per-script context ───────────────────────────────────────────────────────

/** The names of a function's parameters (type annotations skipped), and its body range. */
function fnOf(code, at) {
  if (at < 0 || !isKw(code[at], "function")) return null;
  const fn = functionAt(code, at);
  if (!fn) return null;
  let p = at + 1;
  while (p < code.length && !isOp(code[p], "(")) p++;
  const close = closeOf(code, p);
  const params = [];
  let depth = 0;
  for (let k = p + 1; k < close; k++) {
    const t = code[k];
    if (t.type === "op" && /^[([{<]$/.test(t.value)) depth++;
    else if (t.type === "op" && /^[)\]}>]$/.test(t.value)) depth--;
    else if (depth === 0 && t.type === "name" && (k === p + 1 || isOp(code[k - 1], ","))) params.push(t.value);
  }
  return { params, from: fn.from, to: fn.to, line: fn.line, at };
}

/**
 * `-- lint-allow R3` comments: line -> the rule ids they name, the run of ids
 * right after "lint-allow" (`R3, R1`); a reason after them names none.
 */
function allowsOf(ctx) {
  const out = new Map();
  for (const t of ctx.all) {
    if (t.type !== "comment") continue;
    const at = t.value.indexOf("lint-allow");
    if (at < 0) continue;
    if (!out.has(t.line)) out.set(t.line, new Set());
    for (const word of t.value.slice(at + 10, at + 130).split(/[\s,]+/)) {
      if (word === "") continue;
      if (!/^[A-Z]{1,2}\d{1,2}$/.test(word)) break;
      out.get(t.line).add(word);
    }
  }
  return out;
}

/**
 * The names in a path as the plugin writes it (pathOf): dots between names,
 * ["..."] or ['...'] around a name with a dot or a bracket, and [n] after a
 * name that several siblings share. The [n] is dropped: a require names an
 * instance by name, as FindFirstChild does, so names are what paths are
 * compared by.
 */
function splitPath(p) {
  if (typeof p !== "string" || !p) return [];
  const out = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push(buf.replace(/\[\d+\]$/, ""));
    buf = "";
  };
  for (let i = 0; i < p.length;) {
    const q = p[i + 1];
    if (p[i] === "[" && (q === '"' || q === "'")) {
      const close = p.indexOf(`${q}]`, i + 2);
      if (close < 0) {
        buf += p.slice(i);
        break;
      }
      flush();
      out.push(p.slice(i + 2, close));
      i = close + 2;
      const index = /^\[\d+\]/.exec(p.slice(i));
      if (index) i += index[0].length;
    } else if (p[i] === ".") {
      flush();
      i += 1;
    } else {
      buf += p[i];
      i += 1;
    }
  }
  flush();
  return out;
}

/** The lint context of one collected script. */
function scriptCtx(node) {
  const ctx = analyze(node.source);
  const code = ctx.code;
  const st = structureOf(code);
  const runs = typeof node.runs === "string" ? node.runs
    : node.class === "LocalScript" ? "client" : node.class === "ModuleScript" ? "module" : "server";
  const L = {
    node, ctx, code, st, runs, path: String(node.path ?? "source"), segments: splitPath(node.path),
    guards: guardsOf(code, st), allow: allowsOf(ctx), fns: new Map(), bound: new Map(), memo: new Map(),
    ifAt: new Set(st.ifs.map((r) => r.at)),
  };
  L.assignments = assignmentsOf(L);
  L.assignAt = new Map(L.assignments.map((a) => [a.at, a]));
  L.handlers = handlersOf(L);
  return L;
}

/** A function this source defines under `name` (local or global), with its parameters; null when none. */
function localFn(L, name) {
  if (!L.fns.has(name)) {
    const at = L.ctx.defs.get(name);
    L.fns.set(name, at === undefined ? null : fnOf(L.code, at));
  }
  return L.fns.get(name);
}

/** Functions this source defines as table fields, "T.f" -> {at, method}: `function T.f(`, `function T:f(`, `T.f = function(`. */
function fieldFns(L) {
  if (L.fieldFns) return L.fieldFns;
  const { code } = L;
  const out = new Map();
  for (let k = 0; k < code.length - 4; k++) {
    let key = null;
    let at = -1;
    let method = false;
    if (isKw(code[k], "function") && isName(code[k + 1]) && (isOp(code[k + 2], ".") || isOp(code[k + 2], ":")) && isName(code[k + 3]) && isOp(code[k + 4], "(")) {
      key = `${code[k + 1].value}.${code[k + 3].value}`;
      at = k;
      method = isOp(code[k + 2], ":");
    } else if (isName(code[k]) && !member(code, k) && isOp(code[k + 1], ".") && isName(code[k + 2]) && isOp(code[k + 3], "=") && isKw(code[k + 4], "function")) {
      key = `${code[k].value}.${code[k + 2].value}`;
      at = k + 4;
    }
    if (key && !out.has(key)) out.set(key, { at, method });
  }
  L.fieldFns = out;
  return out;
}

/** The function of this source a call runs, from the name token k of `f(`, `T.f(` or `T:f(` (defined the same way); null otherwise. */
function calleeFn(L, k) {
  const { code } = L;
  if (!member(code, k)) return localFn(L, code[k].value);
  if (!isName(code[k - 2]) || member(code, k - 2)) return null;
  const def = fieldFns(L).get(`${code[k - 2].value}.${code[k].value}`);
  return def && def.method === isOp(code[k - 1], ":") ? fnOf(code, def.at) : null;
}

/** The tokens of the last local binding of `name` in [lo, k), or null. */
function localExpr(L, name, k, lo) {
  let out = null;
  for (const a of L.ctx.assigns) if (!a.field && a.name === name && a.at < k && a.at >= lo && a.to >= a.from && (!out || a.at > out.at)) out = a;
  return out ? L.code.slice(out.from, out.to + 1) : null;
}

// The name at `at` is declared here: `local x =`, `const x =`, or a later name of `local a, b =`.
function isDecl(code, at) {
  let k = at;
  while (k > 1 && isOp(code[k - 1], ",") && isName(code[k - 2])) k -= 2;
  return isKw(code[k - 1], "local") || isName(code[k - 1], "const");
}

/**
 * Tokens that sit in a condition (1) or not (0): if and elseif conditions of
 * statements and expressions, while and until conditions, assert(...)'s.
 */
function condMarks(L) {
  if (L.condMarks) return L.condMarks;
  const { code, st } = L;
  const m = new Uint8Array(code.length);
  const mark = (a, b) => {
    for (let k = Math.max(0, a); k <= b && k < code.length; k++) m[k] = 1;
  };
  for (const list of [st.ifs, st.ifexprs]) for (const rec of list) for (const b of rec.branches) if (b.cond) mark(b.cond[0], b.cond[1]);
  for (const g of L.guards) if (!L.ifAt.has(g.at)) mark(g.cond[0], g.cond[1]);
  for (let k = 0; k < code.length; k++) {
    if (isKw(code[k], "while")) {
      let d = k + 1;
      while (d < code.length && !isKw(code[d], "do")) d++;
      mark(k + 1, d - 1);
    } else if (isKw(code[k], "until")) mark(k + 1, exprEnd(code, k + 1) - 1);
  }
  L.condMarks = m;
  return m;
}

// The source text of tokens [a, b], spaced, memoised.
function textOf(L, a, b) {
  const key = `text:${a}:${b}`;
  let s = L.memo.get(key);
  if (s === undefined) {
    s = L.code.slice(a, b + 1).map((t) => t.value).join(" ");
    L.memo.set(key, s);
  }
  return s;
}

/** The tokens of the one expression `name` is bound to in this source, or null. */
function boundExpr(L, name) {
  if (!L.bound.has(name)) {
    let out = null;
    if (L.ctx.binds.get(name) === 1) {
      const a = L.ctx.assigns.find((x) => !x.field && x.name === name && x.to >= x.from);
      if (a) out = L.code.slice(a.from, a.to + 1);
    }
    L.bound.set(name, out);
  }
  return L.bound.get(name);
}

/** Assignment statements: {op, at, target: [s, e], value: [vs, ve], line}, in source order. */
function assignmentsOf(L) {
  const { code, ctx } = L;
  const out = [];
  for (let k = 1; k < code.length; k++) {
    const t = code[k];
    if (t.type !== "op" || !ASSIGN_OPS.has(t.value) || ctx.inTable[k]) continue;
    const prev = code[k - 1];
    if (!(prev.type === "name" || prev.type === "string" || isOp(prev, "]") || isOp(prev, ")"))) continue;
    const s = k - receiverOf(code, k - 1).length;
    if (isKw(code[s - 1], "for")) continue;
    const ve = Math.max(k + 1, exprEnd(code, k + 1) - 1);
    out.push({ op: t.value, at: k, target: [s, k - 1], value: [k + 1, ve], line: t.line });
  }
  return out;
}

// ── instance paths: which remote an expression names ───────────────────────

/**
 * The instance path an expression names, {segments, rooted}, following names
 * bound once in the source; null when a step can't be read. `rooted`: the
 * path starts at a service (or the script itself, when its path is known).
 */
function pathOfTokens(L, toks, depth = 0) {
  const t0 = toks[0];
  if (!isName(t0) || depth > 4) return null;
  let segs = [];
  let rooted = false;
  if (t0.value === "game") rooted = true;
  else if (t0.value === "workspace" || t0.value === "Workspace") {
    rooted = true;
    segs = ["Workspace"];
  } else if (t0.value === "script") {
    if (!L.segments.length) return null;
    rooted = true;
    segs = [...L.segments];
  } else {
    const bound = boundExpr(L, t0.value);
    const p = bound ? pathOfTokens(L, bound, depth + 1) : null;
    if (p) {
      segs = [...p.segments];
      rooted = p.rooted;
    }
  }
  for (let i = 1; i < toks.length;) {
    const t = toks[i];
    if (isOp(t, "::")) break; // a type cast ends the path
    if (isOp(t, ".") && isName(toks[i + 1])) {
      if (toks[i + 1].value === "Parent") {
        if (!segs.length) return null;
        segs.pop();
      } else segs.push(toks[i + 1].value);
      i += 2;
    } else if (isOp(t, "[") && toks[i + 1]?.type === "string" && isOp(toks[i + 2], "]")) {
      segs.push(stringBody(toks[i + 1]));
      i += 3;
    } else if (isOp(t, ":") && isName(toks[i + 1]) && isOp(toks[i + 2], "(")) {
      const m = toks[i + 1].value;
      const arg = toks[i + 3];
      const close = closeOf(toks, i + 2);
      if ((m === "GetService" || m === "FindService") && arg?.type === "string") {
        segs = [stringBody(arg)];
        rooted = true;
      } else if ((m === "WaitForChild" || m === "FindFirstChild") && arg?.type === "string") {
        segs.push(stringBody(arg));
        if (m === "FindFirstChild" && isKw(toks[i + 5], "true")) rooted = false; // anywhere below
      } else return null;
      i = close + 1;
    } else return null;
  }
  return { segments: segs, rooted };
}

const refText = (ref) => (!ref ? "?" : ref.dynamicUnder ? `${ref.dynamicUnder.segments.join(".") || "?"}.*` : ref.segments.join(".") || "?");

// Two remote references name the same remote: equal paths when both are
// rooted, else the same name.
function sameRemote(a, b) {
  if (!a || !b || !a.segments?.length || !b.segments?.length) return false;
  if (a.rooted && b.rooted) return a.segments.join(".") === b.segments.join(".");
  return a.segments[a.segments.length - 1] === b.segments[b.segments.length - 1];
}

// The loop a name is the variable of at token `at`: the iterated expression's tokens, or null.
function loopIterOf(L, name, at) {
  const { code, ctx } = L;
  let decl = -1;
  for (const [k, n] of ctx.declAt) if (n === name && k < at && k > decl) decl = k;
  if (decl < 0) return null;
  let f = decl;
  while (f > 0 && !isKw(code[f], "for") && decl - f < 12) f--;
  if (!isKw(code[f], "for")) return null;
  let i = decl;
  while (i < code.length && !isKw(code[i], "in") && !isKw(code[i], "do")) i++;
  if (!isKw(code[i], "in")) return null;
  let d = i;
  while (d < code.length && !isKw(code[d], "do")) d++;
  return code.slice(i + 1, d);
}

/** The remote a binding's receiver names: {segments, rooted}, {dynamicUnder}, or null. */
function remoteRefOf(L, recvEnd) {
  const recv = receiverOf(L.code, recvEnd);
  if (recv.length === 1 && isName(recv[0])) {
    const iter = loopIterOf(L, recv[0].value, recvEnd);
    if (iter) {
      const k = iter.findIndex((t) => isName(t) && (t.value === "GetChildren" || t.value === "GetDescendants"));
      if (k >= 2 && isOp(iter[k - 1], ":")) {
        const base = pathOfTokens(L, receiverOf(iter, k - 2));
        return base ? { dynamicUnder: base } : null;
      }
      return null;
    }
  }
  return pathOfTokens(L, recv);
}

// ── handlers and the values they take from the client ──────────────────────

/** The remote handlers of a script: [{event, line, ref, fn, kind, player, lo, hi}]. */
function handlersOf(L) {
  if (L.runs === "client") return [];
  const out = [];
  for (const b of L.ctx.remoteBindings) {
    const at = b.fn ? findFunctionKw(L.code, b.fn.from) : -1;
    let fn = at >= 0 ? fnOf(L.code, at) : fieldHandler(L, b);
    if (fn) fn = forwardedTo(L, fn) ?? fn;
    out.push({
      event: b.event, line: b.line, ref: remoteRefOf(L, b.recvEnd), fn,
      kind: b.event === "OnServerInvoke" ? "function" : "event",
      player: fn?.params[0] ?? null, lo: fn ? fn.from : -1, hi: fn ? fn.to : -1,
    });
  }
  return out;
}

// The `function` keyword of the function whose body starts at `from`.
function findFunctionKw(code, from) {
  let depth = 0;
  for (let k = from - 1; k >= 0; k--) {
    const t = code[k];
    if (isOp(t, ")")) depth++;
    else if (isOp(t, "(")) {
      depth--;
      if (depth === 0) {
        for (let j = k - 1; j >= 0 && k - j < 16; j--) if (isKw(code[j], "function")) return j;
        return -1;
      }
    }
  }
  return -1;
}

// `Connect(Handlers.onBuy)` / `OnServerInvoke = Handlers.onBuy`: a field function this source defines with ".".
function fieldHandler(L, b) {
  const { code } = L;
  const s = isOp(code[b.k + 1], ":") ? b.k + 4 : isOp(code[b.k + 1], "=") ? b.k + 2 : -1;
  if (s < 0 || !isName(code[s]) || !isOp(code[s + 1], ".") || !isName(code[s + 2])) return null;
  const after = code[s + 3];
  if (isOp(after, ".") || isOp(after, ":") || isOp(after, "(") || isOp(after, "[")) return null;
  const def = fieldFns(L).get(`${code[s].value}.${code[s + 2].value}`);
  return def && !def.method ? fnOf(code, def.at) : null;
}

// A handler whose whole body passes its arguments on to a function of this
// source (`function(...) onBuy(...) end`, `function(player, n) Shop:onBuy(player, n) end`): that function.
function forwardedTo(L, fn) {
  const { code } = L;
  const s = isKw(code[fn.from], "return") ? fn.from + 1 : fn.from;
  if (!isName(code[s])) return null;
  const k = (isOp(code[s + 1], ".") || isOp(code[s + 1], ":")) && isName(code[s + 2]) ? s + 2 : s;
  if (!isOp(code[k + 1], "(")) return null;
  const { close, args } = callArgs(code, k + 1);
  if (close !== fn.to - 1) return null;
  const vararg = args.length === 1 && args[0][0] === args[0][1] && isOp(code[args[0][0]], "...");
  const same = args.length >= 1 && args.length <= fn.params.length && args.every(([a, b], i) => a === b && isName(code[a], fn.params[i]));
  if (!vararg && !same) return null;
  const target = calleeFn(L, k);
  return target && target.from !== fn.from ? target : null;
}

// A later name of `local a, b = ...`: it takes the next vararg.
function varargTail(code, at) {
  if (!isOp(code[at - 1], ",")) return false;
  let eq = at + 1;
  while (eq < code.length && eq < at + 60 && code[eq].line === code[at].line && !isOp(code[eq], "=")) eq++;
  return isOp(code[eq], "=") && isOp(code[eq + 1], "...") && isDecl(code, at);
}

/**
 * What a local's initializer [from, to] makes of a client value when it only
 * passes it on: arithmetic, `..`, `or`, a field read, tonumber, tostring,
 * math.*, string.* or a string method around it. {parent, use, kind: "alias"
 * | "number" | "string", wrap (what the calls around it add), viaField}, or
 * null when the initializer does anything else (another call, an index, a
 * comparison, a function, a table).
 */
function derivation(L, from, to, byName) {
  const { code } = L;
  let parent = null;
  let use = -1;
  let num = false;
  let str = false;
  for (let k = from; k <= to; k++) {
    const t = code[k];
    if (t.type === "kw") {
      if (t.value !== "or" && t.value !== "and" && t.value !== "nil" && t.value !== "true" && t.value !== "false") return null;
    } else if (t.type === "string") {
      if (/^[`}]/.test(t.value)) str = true; // interpolation
    } else if (t.type === "op") {
      if (t.value === "..") str = true;
      else if (ARITH.has(t.value)) num = true;
      else if (t.value === ":") {
        if (!(isName(code[k + 1]) && STRING_METHODS.has(code[k + 1].value) && isOp(code[k + 2], "("))) return null;
        str = true;
        k++;
      } else if (t.value !== "." && t.value !== "(" && t.value !== ")" && t.value !== ",") return null;
    } else if (t.type === "name") {
      if (member(code, k)) {
        if (isOp(code[k + 1], "(")) return null; // a module function: Shop.buy(x)
        continue; // a field
      }
      if ((t.value === "math" || t.value === "string") && isOp(code[k + 1], ".") && isName(code[k + 2]) && isOp(code[k + 3], "(")) {
        if (t.value === "math") num = true;
        else str = true;
        k += 2;
      } else if (isOp(code[k + 1], "(")) {
        if (t.value === "tonumber") num = true;
        else if (t.value === "tostring") str = true;
        else return null;
      } else if (!parent) {
        const v = byName(t.value, k);
        if (v) {
          parent = v;
          use = k;
        }
      }
    }
  }
  if (!parent) return null;
  const kind = num ? "number" : str ? "string" : "alias";
  const wrap = wrapperFlags(L, use, from);
  if (kind !== "alias") wrap.type = true;
  return { parent, use, kind, wrap, viaField: isOp(code[use + 1], ".") };
}

// What the calls around token u (out to token `from`) do to its value:
// math.clamp/min/max bound it, math.*, tonumber, tostring and string.* fix its type.
function wrapperFlags(L, u, from) {
  const { code, ctx } = L;
  const f = noFlags();
  for (let e = ctx.parenOpen[u], hop = 0; e >= from && e > 0 && hop < 8; e = ctx.parenOpen[e], hop++) {
    const callee = code[e - 1];
    if (!isName(callee)) continue;
    const lib = isOp(code[e - 2], ".") && isName(code[e - 3]) ? code[e - 3].value : null;
    if (lib === "math") {
      f.type = true;
      merge(f, BOUNDS[callee.value]);
    } else if (lib === "string" || (!lib && !member(code, e - 1) && (callee.value === "tonumber" || callee.value === "tostring"))) f.type = true;
  }
  if (f.lo && f.hi) f.range = true;
  return f;
}

/**
 * The client values of handler H: its parameters after the player, loop
 * variables over them, locals read straight out of them (x.field, x[1]), and
 * locals that pass one on (alias, arithmetic, tonumber(x) or 1, `"k_" .. x`),
 * each {name, from, to, parent?, kind, sanitized, derivedAt?, wrap?}.
 * Memoised on H; H.copyUses holds the tokens of plain copies (`local c = x`).
 */
function valuesOf(L, H) {
  if (H.values) return H.values;
  const { code, ctx } = L;
  const values = [];
  H.copyUses = new Set();
  const add = (name, from, to, parent, kind, extra = null) => {
    if (!name || name === H.player || values.some((v) => v.name === name && v.from === from)) return null;
    const v = { name, from, to, parent, kind, sanitized: [], ...extra };
    values.push(v);
    return v;
  };
  for (const p of H.fn.params.slice(1)) add(p, H.lo, H.hi, null, "param");
  const byName = (name, at) => values.find((v) => v.name === name && v.from <= at && at <= v.to);
  const scopeEnd = (at) => Math.min(L.st.regions[L.st.regionOf[at]]?.to ?? H.hi, H.hi);
  for (let pass = 0, before = -1; pass < 4 && values.length !== before; pass++) {
    before = values.length;
    // for k, x in v / pairs(v) / ipairs(v) do
    for (let k = H.lo; k <= H.hi; k++) {
      if (!isKw(code[k], "for")) continue;
      let i = k + 1;
      const names = [];
      for (; i < code.length && !isKw(code[i], "in") && !isKw(code[i], "do") && !isOp(code[i], "="); i++) if (isName(code[i]) && !isOp(code[i - 1], ":")) names.push(code[i].value);
      if (!isKw(code[i], "in")) continue;
      let d = i;
      while (d < code.length && !isKw(code[d], "do")) d++;
      const iter = code.slice(i + 1, d);
      const src = iter.length === 1 ? iter[0] : iter.length === 4 && /^i?pairs$/.test(iter[0].value) && isOp(iter[1], "(") && isOp(iter[3], ")") ? iter[2] : null;
      const parent = isName(src) ? byName(src.value, k) : null;
      if (!parent) continue;
      const region = L.st.regionOf[d + 1] ?? L.st.regionOf[d];
      const to = L.st.regions[region]?.to ?? H.hi;
      for (const n of names) add(n, d + 1, Math.min(to, H.hi), parent, "element");
    }
    // local x = v.field / v[1] / ... / { ... } / tonumber(v) or 1 / v * 2 / "k_" .. v / v
    for (const a of ctx.assigns) {
      if (a.field || a.at < H.lo || a.at > H.hi) continue;
      if (a.to < a.from) {
        if (varargTail(code, a.at)) add(a.name, a.at + 1, scopeEnd(a.at), null, "param"); // local key, amount = ...
        continue;
      }
      const toks = code.slice(a.from, a.to + 1);
      let parent = null;
      let kind = null;
      let extra = null;
      if (toks.length === 1 && isOp(toks[0], "...")) kind = "param";
      else if (toks.length === 3 && isOp(toks[0], "{") && isOp(toks[1], "...") && isOp(toks[2], "}")) kind = "param";
      else if (isName(toks[0]) && toks.length >= 3 && (isOp(toks[1], ".") || isOp(toks[1], "[")) && !toks.some((t) => isOp(t, "(") || isOp(t, ":"))) {
        // a chain of fields and indexes only, no calls
        parent = byName(toks[0].value, a.at);
        if (parent) kind = "field";
      }
      if (!kind && isDecl(code, a.at)) {
        const d = derivation(L, a.from, a.to, byName);
        if (d && d.parent.name !== a.name) {
          parent = d.parent;
          kind = d.kind;
          extra = { derivedAt: a.at, wrap: d.wrap, viaField: d.viaField };
          if (kind === "alias" && a.from === a.to) H.copyUses.add(d.use);
        }
      }
      if (!kind || a.name === toks[0]?.value) continue;
      add(a.name, a.to + 1, scopeEnd(a.at), parent, kind, extra);
    }
  }
  // reassignments that sanitize (v = math.clamp(v, ...), v = tonumber(v)), and redeclarations that end a value
  for (const v of values) {
    for (const a of ctx.assigns) {
      if (a.field || a.name !== v.name || a.at <= v.from || a.at > v.to || a.to < a.from) continue;
      let use = -1;
      for (let k = a.from; k <= a.to && use < 0; k++) if (isName(code[k], v.name) && !member(code, k)) use = k;
      if (use < 0) {
        v.to = Math.min(v.to, a.at); // rebound to something else
        continue;
      }
      const flags = wrapperFlags(L, use, a.from);
      if (ARITH.has(code[use - 1]?.value) || ARITH.has(code[use + 1]?.value)) flags.type = true;
      if (anyFlag(flags) || flags.lo || flags.hi) v.sanitized.push({ at: a.to, flags });
    }
  }
  H.values = values;
  return values;
}

/** Uses of value v inside its range: token indices, skipping fields, table keys and functions that shadow it. */
function usesOf(L, v) {
  if (v.uses) return v.uses;
  const { code, ctx } = L;
  const shadow = [];
  for (let k = v.from; k <= v.to; k++) {
    if (!isKw(code[k], "function")) continue;
    const fn = fnOf(code, k);
    if (fn && fn.params.includes(v.name)) shadow.push([fn.from, fn.to]);
  }
  const out = [];
  for (let k = v.from; k <= v.to; k++) {
    const t = code[k];
    if (t.type !== "name" || t.value !== v.name || member(code, k)) continue;
    if (ctx.inTable[k] && isOp(code[k + 1], "=")) continue;
    if (shadow.some(([a, b]) => k >= a && k <= b)) continue;
    if (ctx.declAt.has(k)) continue;
    out.push(k);
  }
  v.uses = out;
  return out;
}

// ── player data ──────────────────────────────────────────────────────────────

/** Locals of handler H that hold the player's data (Profiles[player], player.leaderstats, DataService:Get(player)). */
function playerDataNames(L, H) {
  if (H.pd) return H.pd;
  const names = new Set();
  const { code, ctx } = L;
  for (let pass = 0; pass < 2; pass++) {
    for (const a of ctx.assigns) {
      if (a.field || a.to < a.from || a.at < H.lo || a.at > H.hi) continue;
      const toks = code.slice(a.from, a.to + 1);
      if (isPlayerData(L, H, toks, names)) names.add(a.name);
    }
  }
  H.pd = names;
  return names;
}

/** The expression `toks` (a receiver) leads into the player's data. */
function isPlayerData(L, H, toks, pdNames = playerDataNames(L, H)) {
  const t0 = toks[0];
  if (!isName(t0)) return false;
  const player = H.player;
  // an index by the player anywhere in it: Data[player], sessions[player.UserId]
  let depth = 0;
  for (let i = 1; i < toks.length; i++) {
    if (isOp(toks[i], "[")) depth++;
    else if (isOp(toks[i], "]")) depth--;
    else if (depth > 0 && isName(toks[i], player) && !isOp(toks[i - 1], ".")) return true;
  }
  if (pdNames.has(t0.value)) return true;
  if (t0.value !== player) {
    // a call with the player whose name says data: DataService:Get(player), getProfile(player)
    const hasPlayer = toks.some((t, i) => isName(t, player) && i > 0 && !isOp(toks[i - 1], "."));
    return hasPlayer && toks.some((t) => (t.type === "name" || t.type === "string") && DATA_WORD.test(t.type === "string" ? stringBody(t) : t.value));
  }
  // rooted at the player: not through the character, backpack or GUI
  const next = toks[1];
  const first = isOp(next, ".") ? toks[2]?.value : isOp(next, ":") && isName(toks[2]) && isOp(toks[3], "(") && toks[4]?.type === "string" ? stringBody(toks[4]) : null;
  return !(first && NOT_DATA.has(first));
}

// ── checks ───────────────────────────────────────────────────────────────────

const FLAG_KEYS = ["type", "allow", "range", "schema", "lo", "hi"];
const noFlags = () => ({ type: false, allow: false, range: false, schema: false, lo: false, hi: false });
const allFlags = () => ({ type: true, allow: true, range: true, schema: true, lo: true, hi: true });
const anyFlag = (f) => f.type || f.allow || f.range || f.schema;
function merge(f, g) {
  if (!g) return f;
  for (const k of FLAG_KEYS) if (g[k]) f[k] = true;
  if (f.lo && f.hi) f.range = true;
  return f;
}
const boundaryBefore = (t) => !t || t.type === "kw" || isOp(t, "(") || isOp(t, ",") || isOp(t, "=");
const boundaryAfter = (t) => !t || t.type === "kw" || isOp(t, ")") || isOp(t, ",") || isOp(t, "]");
const literal = (t) => t && (t.type === "string" || t.type === "number" || isKw(t, "true") || isKw(t, "false"));
const TRUTH_BEFORE = new Set(["if", "elseif", "not", "and", "or", "while", "until", "return"]);
const TRUTH_AFTER = new Set(["then", "and", "or", "do"]);

// [s, e] stands alone as a truth test: `not a`, `a and`, `if a then`, `(a)`, `a == nil`, `a ~= true`.
function truthTerm(code, s, e) {
  const p = code[s - 1];
  const n = code[e + 1];
  const before = !p || (p.type === "kw" && TRUTH_BEFORE.has(p.value)) || isOp(p, "(") || isOp(p, ",");
  const after = !n || (n.type === "kw" && TRUTH_AFTER.has(n.value)) || isOp(n, ")") || isOp(n, ",")
    || (EQUALS.has(n.value) && (isKw(code[e + 2], "nil") || isKw(code[e + 2], "true") || isKw(code[e + 2], "false")));
  return before && after;
}

/**
 * The polarity of term [s, e] inside a condition that starts at `a` and is
 * read with polarity `pol`: flipped by a `not` right before it, by each `not
 * (` around it, and (`nilTest`) by `== nil`, `== false` or `~= true` after it.
 */
function termPol(L, s, e, a, pol, nilTest) {
  if (pol === "any") return "any";
  const { code, ctx } = L;
  let flip = isKw(code[s - 1], "not");
  if (nilTest && EQUALS.has(code[e + 1]?.value)) {
    const lit = code[e + 2];
    if ((code[e + 1].value === "==" && (isKw(lit, "nil") || isKw(lit, "false"))) || (code[e + 1].value === "~=" && isKw(lit, "true"))) flip = !flip;
  }
  for (let p = ctx.parenOpen[s]; p >= a && p > 0; p = ctx.parenOpen[p]) if (isKw(code[p - 1], "not")) flip = !flip;
  return flip ? (pol === "pos" ? "neg" : "pos") : pol;
}

/**
 * Names bound in handler H to a check on a client value, tested later for
 * truth: alias -> Map(value name -> {flags, lookup}). A lookup keyed by the
 * value (`local price = PRICES[item]`), a typeof test, or a validator's verdict.
 */
function aliasesOf(L, H) {
  if (H.aliases) return H.aliases;
  const out = new Map();
  const set = (alias, of, r) => {
    if (!out.has(alias)) out.set(alias, new Map());
    out.get(alias).set(of, r);
  };
  const { code, ctx } = L;
  const values = valuesOf(L, H);
  for (const a of ctx.assigns) {
    if (a.field || a.at < H.lo || a.at > H.hi || a.to < a.from) continue;
    for (const v of values) {
      if (a.at < v.from || a.at > v.to) continue;
      const r = exprChecks(L, H, a.from, a.to, v.name);
      if (r) set(a.name, v.name, r);
    }
  }
  // `local ok, err = validate(x)`: the first name of a multiple declaration
  for (let k = H.lo; k <= H.hi; k++) {
    if (!isKw(code[k], "local") || !isName(code[k + 1]) || !isOp(code[k + 2], ",")) continue;
    let eq = k + 2;
    while (eq <= H.hi && !isOp(code[eq], "=") && code[eq].line === code[k].line) eq++;
    if (!isOp(code[eq], "=")) continue;
    const end = exprEnd(code, eq + 1) - 1;
    for (const v of values) {
      const r = exprChecks(L, H, eq + 1, end, v.name);
      if (r) set(code[k + 1].value, v.name, r);
    }
  }
  H.aliases = out;
  return out;
}

// What the expression [a, b] bound to a name checks about client value
// `name`: a lookup keyed by it that is the whole expression (T[x],
// folder:FindFirstChild(x); `T[x] or 0` finds every key), a typeof test, or
// a validator call: {flags, lookup}, or null.
function exprChecks(L, H, a, b, name) {
  const { code } = L;
  for (let k = a; k <= b; k++) {
    if (!isName(code[k], name) || member(code, k)) continue;
    const key = keyBase(L, k);
    if (key && key.open - key.base.length === a && closeOf(code, key.open) === b) return { flags: { ...noFlags(), type: true, allow: true }, lookup: true };
    const call = callOf(L, k);
    if (!call) continue;
    if (call.method && LOOKUPS.has(call.name) && call.argIndex === 0 && call.open - 2 - call.recv.length === a && call.close === b) {
      return { flags: { ...noFlags(), type: true, allow: true }, lookup: true };
    }
    if ((call.name === "typeof" || call.name === "type") && !call.method && !call.lib && call.direct && EQUALS.has(code[call.close + 1]?.value) && code[call.close + 2]?.type === "string") {
      return { flags: { ...noFlags(), type: true }, lookup: false };
    }
    if (call.direct) {
      const f = validatorFlags(L, H, call, 0, true);
      if (f) return { flags: f, lookup: false };
    }
  }
  return null;
}

/**
 * The index a token sits in, when it is the key (or part of it) of X[...],
 * maybe inside tonumber()/tostring(): {base: X's tokens, open}. Null otherwise.
 */
function keyBase(L, k) {
  const { code, ctx } = L;
  let e = ctx.enclosing[k];
  for (let hop = 0; hop < 2 && e >= 0 && isOp(code[e], "(") && isName(code[e - 1]) && /^(?:tonumber|tostring|lower|upper)$/.test(code[e - 1].value); hop++) e = ctx.enclosing[e];
  if (e < 1 || !isOp(code[e], "[")) return null;
  const before = code[e - 1];
  if (!(before.type === "name" || before.type === "string" || isOp(before, ")") || isOp(before, "]"))) return null;
  return { base: receiverOf(code, e - 1), open: e };
}

/**
 * The call a token is an argument of: {name, method, lib, recv, argIndex,
 * arg: [from, to], direct, open, close} where `direct` means the argument is
 * the token alone. Null when the token is in no call's argument list.
 */
function callOf(L, k) {
  const { code, ctx } = L;
  const open = ctx.enclosing[k];
  if (open < 1 || !isOp(code[open], "(")) return null;
  const callee = code[open - 1];
  if (!isName(callee)) return null;
  const key = `call:${open}`;
  let info = L.memo.get(key);
  if (!info) {
    info = callArgs(code, open);
    L.memo.set(key, info);
  }
  const argIndex = info.args.findIndex(([a, b]) => a <= k && k <= b);
  if (argIndex < 0) return null;
  const [a, b] = info.args[argIndex];
  // inside a function passed as the argument, not the argument itself
  for (let j = a; j < k; j++) if (isKw(code[j], "function")) return null;
  const method = isOp(code[open - 2], ":");
  const lib = isOp(code[open - 2], ".") && isName(code[open - 3]) ? code[open - 3].value : null;
  return {
    name: callee.value, method, lib, argIndex, arg: [a, b], direct: a === k && b === k, open, close: info.close,
    recv: method || lib ? receiverOf(code, open - 3) : [],
  };
}

// The call stands alone as a truth test in a condition: `if not validate(x) then`, `assert(t.string(x))`.
function condTerm(L, call) {
  const s = call.lib ? call.open - 3 : call.method ? call.open - 2 - call.recv.length : call.open - 1;
  return condMarks(L)[s] === 1 && truthTerm(L.code, s, call.close);
}

// `name` is the t library: `t`, or a local bound to require(<...>.t).
function tLib(L, name) {
  const bound = boundExpr(L, name);
  if (name === "t" && (!bound || L.ctx.requireAliases.has(bound[0]?.value))) return true;
  if (!bound || !L.ctx.requireAliases.has(bound[0]?.value) || !isOp(bound[bound.length - 1], ")")) return false;
  const last = bound[bound.length - 2];
  return (isName(last, "t") && isOp(bound[bound.length - 3], ".")) || (last?.type === "string" && /(?:^|\/)t$/.test(stringBody(last)));
}

// `name` is bound to a t validator: `local check = t.tuple(t.string, t.number)`.
function tValidator(L, name) {
  const bound = boundExpr(L, name);
  return Boolean(bound && isName(bound[0]) && isOp(bound[1], ".") && isName(bound[2]) && isOp(bound[3], "(") && tLib(L, bound[0].value));
}

/**
 * The flags a validator call gives the client value at argument
 * call.argIndex. A function this source defines (f, T.f, T:f): what its body
 * checks on that parameter (two levels deep), whatever it is named. The t library
 * (t.string(x), a local bound to t.tuple(...)), and a call from elsewhere
 * whose name says it validates or checks (validate, schema, sanitize,
 * CheckOwnsPet, isValid): every flag. Another library call or method standing
 * as a condition (`asTerm`): the type flag.
 */
function validatorFlags(L, H, call, depth, asTerm = false) {
  const fn = calleeFn(L, call.open - 1);
  if (fn) {
    if (depth > 1) return null;
    const p = fn.params[call.argIndex];
    if (!p) return null;
    const f = helperChecks(L, H, fn, p, depth + 1);
    return anyFlag(f) ? f : null;
  }
  if (!call.method && !call.lib && tValidator(L, call.name)) return allFlags();
  if (call.lib && tLib(L, call.lib)) return allFlags();
  if (SCHEMA_WORD.test(call.name) || CHECK_WORD.test(call.name) || (call.lib && SCHEMA_WORD.test(call.lib))) return allFlags();
  if (asTerm && (call.method || call.lib)) return { ...noFlags(), type: true };
  return null;
}

// What a helper's body checks on parameter p when it says yes: the
// conditions of its `if c then return false end` exits (they failed), of
// `if c then return x end` branches and `return c` (they held), and its asserts.
function helperChecks(L, H, fn, p, depth) {
  const { code, st } = L;
  const h = { ...H, lo: fn.from, hi: fn.to };
  const f = noFlags();
  const falsy = (k) => !code[k] || isOp(code[k], ";") || ["false", "nil", "end", "else", "elseif", "until"].some((w) => isKw(code[k], w));
  for (const rec of st.ifs) {
    if (rec.at < fn.from || rec.at > fn.to) continue;
    for (const b of rec.branches) {
      if (!b.cond || b.from < 0) continue;
      let pol = null;
      for (let k = b.from; k <= b.to && !pol; k++) {
        if (st.regionOf[k] !== b.region) continue;
        if (isKw(code[k], "return")) pol = falsy(k + 1) ? "neg" : "pos";
        else if (isName(code[k], "error") && isOp(code[k + 1], "(") && !member(code, k)) pol = "neg";
      }
      if (pol) merge(f, checksIn(L, h, b.cond[0], b.cond[1], p, depth, pol));
    }
  }
  for (let k = fn.from; k < fn.to; k++) {
    if (isKw(code[k], "return") && !falsy(k + 1) && !isKw(code[k + 1], "true") && !condMarks(L)[k]) {
      const inIf = st.ifs.some((rec) => rec.at >= fn.from && rec.branches.some((b) => b.from <= k && k <= b.to && st.regionOf[k] === b.region));
      if (!inIf) merge(f, checksIn(L, h, k + 1, Math.max(k + 1, exprEnd(code, k + 1) - 1), p, depth, "pos"));
    } else if (isName(code[k], "assert") && isOp(code[k + 1], "(") && !member(code, k)) {
      const arg = callArgs(code, k + 1).args[0];
      if (arg) merge(f, checksIn(L, h, arg[0], arg[1], p, depth, "pos"));
    }
  }
  if (f.schema) Object.assign(f, allFlags());
  return f;
}

// Token k sits inside type(...) or typeof(...), two parentheses out at most.
function typedHere(L, k) {
  const { code, ctx } = L;
  for (let e = ctx.parenOpen[k], hop = 0; e > 0 && hop < 2; e = ctx.parenOpen[e], hop++) {
    if (isName(code[e - 1], "typeof") || isName(code[e - 1], "type")) return true;
  }
  return false;
}

/**
 * What the tokens [a, b] (a condition read with polarity `pol`, or a
 * helper's body at depth 1) check about client value `name`. Equality,
 * lookups and table.find count in the direction that holds past the
 * condition; a comparison bounds the value below or above.
 */
function checksIn(L, H, a, b, name, depth = 0, pol = "any") {
  const { code } = L;
  const f = noFlags();
  const aliases = depth === 0 ? aliasesOf(L, H) : null;
  for (let k = a; k <= b; k++) {
    const t = code[k];
    if (!isName(t) || member(code, k)) continue;
    if (t.value !== name) {
      const al = aliases?.get(t.value)?.get(name);
      if (al && truthTerm(code, k, k) && (!al.lookup || termPol(L, k, k, a, pol, true) !== "neg")) merge(f, al.flags);
      continue;
    }
    const prev = code[k - 1];
    const next = code[k + 1];
    // type(x) / typeof(x)
    if (isOp(prev, "(") && isName(code[k - 2]) && (code[k - 2].value === "type" || code[k - 2].value === "typeof") && isOp(next, ")")) f.type = true;
    // a helper's typeof(x[key]) / typeof(x.field): a table schema
    if (depth > 0 && (isOp(next, ".") || isOp(next, "[") || isOp(next, "::")) && typedHere(L, k)) f.schema = true;
    // x == "a" where the code past it runs on a match, x ~= "a" where it runs on a miss
    const eq = EQUALS.has(next?.value) && literal(code[k + 2]) ? [k, k + 2, next.value] : EQUALS.has(prev?.value) && literal(code[k - 2]) ? [k - 2, k, prev.value] : null;
    if (eq) {
      const p = termPol(L, eq[0], eq[1], a, pol, false);
      if (p === "any" || (p === "pos") === (eq[2] === "==")) f.allow = f.type = true;
    }
    // x < 1, 100 >= x: a bound on x itself, below or above by the operator, the side and the polarity
    const left = COMPARE.has(next?.value) && boundaryBefore(prev);
    if (left || (COMPARE.has(prev?.value) && boundaryAfter(next))) {
      const op = left ? next.value : prev.value;
      let upper = left === (op === "<" || op === "<=");
      if (termPol(L, k, k, a, pol, false) === "neg") upper = !upper;
      if (upper) f.hi = true;
      else f.lo = true;
      f.type = true;
    }
    // x:IsA("Part")
    if (isOp(next, ":") && isName(code[k + 2], "IsA")) f.type = true;
    // ALLOWED[x], data.Pets[x]: found, where the code past it runs (a lookup inside [a, b], not the use being judged)
    const key = keyBase(L, k);
    const ks = key ? key.open - key.base.length : -1;
    const ke = key ? closeOf(code, key.open) : -1;
    if (key && ks >= a && ke <= b && termPol(L, ks, ke, a, pol, true) !== "neg") f.allow = f.type = true;
    const call = callOf(L, k);
    if (!call) continue;
    if ((call.lib === "table" && call.name === "find" && call.argIndex === 1) || (call.method && LOOKUPS.has(call.name) && call.argIndex === 0 && call.direct)) {
      const s = call.lib ? call.open - 3 : call.open - 2 - call.recv.length;
      if (s >= a && call.close <= b && termPol(L, s, call.close, a, pol, true) !== "neg") f.allow = f.type = true;
    } else if (call.lib === "math" && BOUNDS[call.name]) {
      merge(f, BOUNDS[call.name]);
      f.type = true;
    } else if (call.direct && !SAFE_CALLS.has(call.name) && !(call.lib && SAFE_LIBS.has(call.lib))) {
      merge(f, validatorFlags(L, H, call, depth, depth === 0 && condTerm(L, call)));
    }
  }
  if (f.schema) Object.assign(f, allFlags());
  if (f.lo && f.hi) f.range = true;
  return f;
}

/** The flags that hold for client value v at token u in handler H. */
function flagsAt(L, H, v, u) {
  const key = `flags:${H.lo}:${v.name}:${v.from}:${u}`;
  if (L.memo.has(key)) return L.memo.get(key);
  const f = noFlags();
  L.memo.set(key, f); // a cycle reads no flags
  const cover = covering(L, u, H.lo, H.hi);
  for (const [a, b, pol] of cover) merge(f, checksIn(L, H, a, b, v.name, 0, pol));
  for (const s of v.sanitized) if (s.at < u) merge(f, s.flags);
  if (v.parent && (v.kind === "field" || v.kind === "element")) {
    const pf = flagsAt(L, H, v.parent, v.from);
    if (pf.schema) merge(f, pf);
    // a field of a typed instance is typed; an element of a table isn't
    else if (pf.type && v.kind === "field" && !typesOf(L, H, v.parent).has("table")) f.type = true;
  }
  if (v.derivedAt !== undefined) {
    const pf = flagsAt(L, H, v.parent, v.derivedAt);
    if (!v.viaField || pf.schema) merge(f, pf);
    merge(f, v.wrap);
  }
  if (v.kind === "number" && cover.some(([a, b]) => nilTested(L.code, a, b, v.name))) f.type = true;
  return f;
}

// `x` tested for nil in [a, b]: `not x`, `x == nil`, `x ~= nil`, or `x` alone.
function nilTested(code, a, b, name) {
  for (let k = a; k <= b; k++) if (isName(code[k], name) && !member(code, k)) return true;
  return false;
}

// ── what a use does ──────────────────────────────────────────────────────────

/** The use at u needs no type check: it only tests, converts, logs or looks the value up. */
function safeUse(L, H, u) {
  const { code } = L;
  const prev = code[u - 1];
  const next = code[u + 1];
  // a comparison of the value itself
  if (((EQUALS.has(next?.value) || COMPARE.has(next?.value)) && boundaryBefore(prev)) || ((EQUALS.has(prev?.value) || COMPARE.has(prev?.value)) && boundaryAfter(next))) return true;
  if (isOp(next, "..") || isOp(prev, "..")) return true;
  // truthiness: `if x then`, `x and`, `not x`, `= x and 24 or 16`
  if ((isKw(prev, "if") || isKw(prev, "elseif") || isKw(prev, "not") || isKw(prev, "and") || isKw(prev, "or") || isKw(prev, "while"))
    && (isKw(next, "then") || isKw(next, "and") || isKw(next, "or") || isOp(next, ")") || isKw(next, "do"))) return true;
  if ((isOp(prev, "=") || isKw(prev, "return") || isOp(prev, ",") || isOp(prev, "(")) && isKw(next, "and")) return true;
  if (isOp(next, ":") && isName(code[u + 2], "IsA")) return true;
  const key = keyBase(L, u);
  if (key && !isPlayerData(L, H, key.base)) return true;
  const call = callOf(L, u);
  if (call) {
    if (SAFE_CALLS.has(call.name) && !call.method && !call.lib) return true;
    if (call.lib && SAFE_LIBS.has(call.lib)) return true;
    if (call.method && LOOKUPS.has(call.name) && call.argIndex === 0 && !isPlayerData(L, H, call.recv)) return true;
  }
  return false;
}

// The innermost assignment (at or after token `lo`) whose value holds token u, or the one whose target starts at u.
function assignmentAt(L, u, side, lo = -1) {
  let out = null;
  for (const a of L.assignments) {
    if (a.target[0] > u) break;
    if (side === "value" && a.at >= lo && a.value[0] <= u && u <= a.value[1]) out = a;
    if (side === "target" && a.target[0] === u) return a;
  }
  return out;
}

// The target of assignment `a` is a stat, attribute, data or Humanoid property.
function statTarget(L, H, a) {
  const { code } = L;
  const toks = code.slice(a.target[0], a.target[1] + 1);
  if (toks.length < 3) return false;
  const last = toks[toks.length - 1];
  if (isName(last, "Value") && isOp(toks[toks.length - 2], ".")) return true;
  if (toks.some((t) => isName(t) && /leaderstats/i.test(t.value))) return true;
  if (isName(last) && HUMANOID_PROPS.has(last.value) && toks.some((t) => isName(t) && /humanoid/i.test(t.value))) return true;
  if (isPlayerData(L, H, toks, playerDataNames(L, H))) return true;
  return isName(toks[0]) && DATA_WORD.test(toks[0].value) && !/^(?:value|values)$/i.test(toks[0].value);
}

// The target of assignment `a` holds a number: leaderstats, a Humanoid's
// number, or a stat whose name says number (coins.Value, data.Gems).
function numericTarget(L, H, a) {
  const toks = L.code.slice(a.target[0], a.target[1] + 1);
  if (toks.length < 3) return false;
  const last = toks[toks.length - 1];
  if (toks.some((t) => isName(t) && /leaderstats/i.test(t.value))) return true;
  if (isName(last) && HUMANOID_PROPS.has(last.value) && toks.some((t) => isName(t) && /humanoid/i.test(t.value))) return true;
  const named = isName(last, "Value") ? toks[toks.length - 3] : last;
  return isName(named) && numericName(named.value) && statTarget(L, H, a);
}

// The expression [s, e] carries its value into the slot [from, to] (an
// argument, an assignment's value, a loop bound): it is the slot, an
// arithmetic operand, or a default's value (`x or 0`, `a and x`). Not a test
// of it (`x == true`, `if x then 1 else 0`, `not x`).
function flowsInto(code, s, e, from, to) {
  if (from === s && to === e) return true;
  const prev = s > from ? code[s - 1] : null;
  const next = e < to ? code[e + 1] : null;
  if (ARITH.has(prev?.value) || ARITH.has(next?.value)) return true;
  if (isKw(next, "or")) return !isKw(prev, "not");
  return (isKw(prev, "and") || isKw(prev, "or")) && !isKw(next, "and");
}

// The expression that carries token u's value on: u, or the math.* and
// tonumber calls it flows into (`math.max(n, 0)`, `tonumber(n)`): [s, e].
function carried(L, u) {
  const { code, ctx } = L;
  let s = u;
  let e = u;
  for (let hop = 0; hop < 4; hop++) {
    const p = ctx.parenOpen[s];
    if (p < 1) break;
    const lib = isOp(code[p - 2], ".") && isName(code[p - 3], "math") && !member(code, p - 3);
    if (!isName(code[p - 1]) || !(lib || (isName(code[p - 1], "tonumber") && !member(code, p - 1)))) break;
    const arg = callArgs(code, p).args.find(([a, b]) => a <= s && e <= b);
    if (!arg || !flowsInto(code, s, e, arg[0], arg[1])) break;
    s = lib ? p - 3 : p - 1;
    e = closeOf(code, p);
  }
  return [s, e];
}

// The bound of a numeric for loop that holds u (`for i = 1, n do`): [from, to], or null.
function loopBound(L, H, u) {
  const { code } = L;
  for (let k = u; k >= H.lo && u - k < 40; k--) {
    if (isKw(code[k], "do") || isKw(code[k], "then") || isKw(code[k], "end")) return null;
    if (!(isKw(code[k], "for") && isName(code[k + 1]) && isOp(code[k + 2], "="))) continue;
    let from = k + 3;
    let depth = 0;
    for (let j = k + 3; j < code.length; j++) {
      const t = code[j];
      if (isOp(t, "(") || isOp(t, "[") || isOp(t, "{")) depth++;
      else if (isOp(t, ")") || isOp(t, "]") || isOp(t, "}")) depth--;
      else if (depth === 0 && (isOp(t, ",") || isKw(t, "do"))) {
        if (u >= from && u < j) return [from, j - 1];
        if (isKw(t, "do")) return null;
        from = j + 1;
      }
    }
    return null;
  }
  return null;
}

// u is compared in the condition of a while loop whose body clones, spawns or grants (`while i < n do`).
function whileBound(L, H, u) {
  const { code } = L;
  if (!COMPARE.has(code[u - 1]?.value) && !COMPARE.has(code[u + 1]?.value)) return false;
  for (let k = u; k >= H.lo && u - k < 40; k--) {
    if (isKw(code[k], "do") || isKw(code[k], "then") || isKw(code[k], "end")) return false;
    if (!isKw(code[k], "while")) continue;
    let d = u;
    while (d < H.hi && !isKw(code[d], "do")) d++;
    const body = L.st.regions[L.st.regionOf[d + 1]];
    return Boolean(body) && grantAt(L, H, d + 1, Math.min(body.to, H.hi)) >= 0;
  }
  return false;
}

/** The use at u feeds a numeric sink: a stat or data write, SetAttribute's value, a loop count, TakeDamage, a grant call. */
function numericSink(L, H, u) {
  const { code } = L;
  const [s, e] = carried(L, u);
  const asg = assignmentAt(L, s, "value", H.lo);
  if (asg && statTarget(L, H, asg) && flowsInto(code, s, e, asg.value[0], asg.value[1])) return true;
  const bound = loopBound(L, H, s);
  if (bound && flowsInto(code, s, e, bound[0], bound[1])) return true;
  if (whileBound(L, H, u)) return true;
  const call = callOf(L, s);
  if (!call || !flowsInto(code, s, e, call.arg[0], call.arg[1])) return false;
  if (call.method && call.name === "SetAttribute" && call.argIndex === 1) return true;
  if (call.method && call.name === "TakeDamage") return true;
  if (call.lib === "table" && call.name === "create") return true;
  if (call.lib === "string" && call.name === "rep" && call.argIndex === 1) return true;
  return grantCall(L, H, call.open - 1);
}

// The use at u says the value is a number: a loop bound, TakeDamage,
// table.create, string.rep's count, an attribute, grant or stat whose name
// says number, leaderstats or a Humanoid's number.
function numberEvidence(L, H, u) {
  const { code } = L;
  const [s, e] = carried(L, u);
  const asg = assignmentAt(L, s, "value", H.lo);
  if (asg && numericTarget(L, H, asg) && flowsInto(code, s, e, asg.value[0], asg.value[1])) return true;
  const bound = loopBound(L, H, s);
  if (bound && flowsInto(code, s, e, bound[0], bound[1])) return true;
  if (whileBound(L, H, u)) return true;
  const call = callOf(L, s);
  if (!call || !flowsInto(code, s, e, call.arg[0], call.arg[1])) return false;
  if (call.method && call.name === "SetAttribute" && call.argIndex === 1) {
    const attr = code[call.open + 1];
    return attr?.type === "string" && numericName(stringBody(attr));
  }
  if (call.method && call.name === "TakeDamage") return true;
  if (call.lib === "table" && call.name === "create") return true;
  if (call.lib === "string" && call.name === "rep" && call.argIndex === 1) return true;
  return numericName(call.name) && grantCall(L, H, call.open - 1);
}

// The bounds the math.clamp/min/max calls around the use at u put on it: {lo, hi}.
function sanitizedHere(L, u) {
  const { code, ctx } = L;
  const f = { lo: false, hi: false };
  for (let e = ctx.parenOpen[u], hop = 0; e > 2 && hop < 4; e = ctx.parenOpen[e], hop++) {
    const b = isName(code[e - 1]) && isOp(code[e - 2], ".") && isName(code[e - 3], "math") ? BOUNDS[code[e - 1].value] : null;
    if (b?.lo) f.lo = true;
    if (b?.hi) f.hi = true;
  }
  return f;
}

// Value v is a number: tonumber'd or derived by arithmetic, type-checked as one, or used in arithmetic, a comparison or a numeric sink.
function numeric(L, H, v) {
  if (v.numeric !== undefined) return v.numeric;
  v.numeric = false; // a cycle says no
  const { code } = L;
  let out = v.kind === "number";
  const types = out ? null : typesOf(L, H, v);
  if (types?.has("number")) out = true;
  else if (types && !types.size) {
    if (v.kind === "alias" && v.parent && numeric(L, H, v.parent)) out = true;
    for (const u of out ? [] : usesOf(L, v)) {
      const prev = code[u - 1];
      const next = code[u + 1];
      if (isOp(prev, "#")) continue; // a length
      if (ARITH.has(prev?.value) || ARITH.has(next?.value) || COMPARE.has(prev?.value) || COMPARE.has(next?.value)
        || numberEvidence(L, H, u) || callOf(L, u)?.lib === "math") {
        out = true;
        break;
      }
    }
  }
  v.numeric = out;
  return out;
}

// The type names handler H tests each name against (typeof(x) == "Instance"): name -> Set. One pass per handler.
function typeMap(L, H) {
  if (H.typeMap) return H.typeMap;
  const { code } = L;
  const out = new Map();
  for (let k = Math.max(2, H.lo); k <= H.hi; k++) {
    if (!isName(code[k]) || !isOp(code[k - 1], "(") || !isName(code[k - 2]) || !/^(?:type|typeof)$/.test(code[k - 2].value) || !isOp(code[k + 1], ")")) continue;
    if (!EQUALS.has(code[k + 2]?.value) || code[k + 3]?.type !== "string") continue;
    if (!out.has(code[k].value)) out.set(code[k].value, new Set());
    out.get(code[k].value).add(stringBody(code[k + 3]));
  }
  H.typeMap = out;
  return out;
}

// The type names handler H tests value v against (an alias's too).
function typesOf(L, H, v) {
  const own = typeMap(L, H).get(v.name) ?? new Set();
  if (v.kind !== "alias" || !v.parent) return own;
  return new Set([...own, ...typesOf(L, H, v.parent)]);
}

// ── R4: acting on what the client chose ─────────────────────────────────────

// The use at u acts on the instance: a method that isn't a read, a property
// write, or passing it (or a chain to an instance from it, not to a value like
// target.UserId) to a call that may act on it: Debris:AddItem, TeleportAsync,
// a module's function, or a helper of this source whose body acts on that
// parameter (one level). Not to a lookup, a read-named call (GetX, isX,
// FireClient), a library or datatype constructor. A test in a condition doesn't act.
function actsOn(L, u, fnLo, depth = 0) {
  const { code } = L;
  if (condMarks(L)[u]) return false;
  // the chain starting at u: x.Character.Humanoid ...
  let e = u;
  while (isOp(code[e + 1], ".") && isName(code[e + 2])) e += 2;
  if (isOp(code[e + 1], ":") && isName(code[e + 2]) && isOp(code[e + 3], "(")) return !READ_METHODS.has(code[e + 2].value) && !PLAIN_METHODS.has(code[e + 2].value);
  const asg = assignmentAt(L, u, "target");
  if (asg && asg.target[1] > u) return true;
  const call = callOf(L, u);
  if (!call || call.arg[0] !== u || call.arg[1] !== e) return false; // part of a bigger expression
  if (e > u && VALUE_FIELD.test(code[e].value)) return false; // target.UserId, part.Position: a value
  if (ACTS_ON_ARG.has(call.name)) return true;
  if (READ_METHODS.has(call.name) || LOOKUPS.has(call.name) || READ_CALL.test(call.name)) return false;
  if (!call.method && !call.lib && (SAFE_CALLS.has(call.name) || call.name === "pcall")) return false;
  if (call.lib && (SAFE_LIBS.has(call.lib) || THREAD_LIBS.has(call.lib) || DATATYPES.has(call.lib))) return false;
  const fn = calleeFn(L, call.open - 1);
  if (fn) {
    const p = fn.params[call.argIndex];
    return Boolean(p && depth === 0 && fn.from !== fnLo && helperActs(L, fn, p));
  }
  return true; // a module's or another script's function may act on it
}

// A helper's body acts on parameter p (actsOn, one level).
function helperActs(L, fn, p) {
  const { code } = L;
  for (let k = fn.from; k < fn.to; k++) if (isName(code[k], p) && !member(code, k) && actsOn(L, k, fn.from, 1)) return true;
  return false;
}

// The player and the locals of handler H that hold the player's own character or parts (`local character = player.Character`).
function playerSide(L, H) {
  if (H.mine) return H.mine;
  const mine = new Set([H.player]);
  for (let pass = 0; pass < 2; pass++) {
    for (const a of L.ctx.assigns) {
      if (a.field || a.at < H.lo || a.at > H.hi || a.to < a.from) continue;
      if (isName(L.code[a.from]) && mine.has(L.code[a.from].value)) mine.add(a.name);
    }
  }
  H.mine = mine;
  return mine;
}

// The operand next to the comparison at k, inside [a, b], going left (dir -1) or right (+1): [from, to].
function operandOf(code, k, dir, a, b) {
  let depth = 0;
  let j = k + dir;
  for (; dir < 0 ? j >= a : j <= b; j += dir) {
    const t = code[j];
    const opens = dir < 0 ? isOp(t, ")") || isOp(t, "]") : isOp(t, "(") || isOp(t, "[");
    const closes = dir < 0 ? isOp(t, "(") || isOp(t, "[") : isOp(t, ")") || isOp(t, "]");
    if (opens) depth++;
    else if (closes) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (isOp(t, ",") || EQUALS.has(t.value) || COMPARE.has(t.value) || (t.type === "kw" && !literal(t) && !isKw(t, "nil")))) break;
  }
  return dir < 0 ? [j + 1, k - 1] : [k + 1, j - 1];
}

// The equality at k compares the target's owner or ancestry with the player
// (`plot.Owner.Value == player`, `GetPlayerFromCharacter(model) ~= player`,
// `part.Parent == character`); `target == player` alone is a self-target test, not ownership.
function ownerTest(L, H, k, a, b, names) {
  const { code } = L;
  const mine = playerSide(L, H);
  const [l0, l1] = operandOf(code, k, -1, a, b);
  const [r0, r1] = operandOf(code, k, 1, a, b);
  if (l0 === l1 && r0 === r1) return false;
  const side = (s, e) => {
    let player = false;
    let target = false;
    for (let j = s; j <= e; j++) {
      const t = code[j];
      if (t.type === "string" && /owner/i.test(stringBody(t))) target = true;
      if (!isName(t)) continue;
      if (!member(code, j) && mine.has(t.value)) player = true;
      if ((!member(code, j) && names.has(t.value)) || /owner/i.test(t.value) || t.value === "GetPlayerFromCharacter") target = true;
    }
    return { player, target };
  };
  const l = side(l0, l1);
  const r = side(r0, r1);
  return (l.player && r.target) || (r.player && l.target);
}

/**
 * Ownership, role or distance tested in [a, b] for a target (`names`: it and
 * what it was read from): a distance (Magnitude, DistanceFromCharacter, a
 * local bound to one, a helper that measures one), the target's owner or
 * ancestry compared with the player, IsDescendantOf/IsAncestorOf with the
 * player's character, or a role check.
 */
function ownsIn(L, H, a, b, names) {
  const { code } = L;
  for (let k = a; k <= b; k++) {
    const t = code[k];
    if (t.type === "op" && EQUALS.has(t.value) && ownerTest(L, H, k, a, b, names)) return true;
    if (!isName(t)) continue;
    if (DISTANCE.test(t.value)) return true;
    if (member(code, k)) {
      if ((t.value === "IsDescendantOf" || t.value === "IsAncestorOf") && isOp(code[k + 1], "(")) {
        const mine = playerSide(L, H);
        const { close } = callArgs(code, k + 1);
        const recv = receiverOf(code, k - 2);
        for (let j = k + 2; j < close; j++) if (isName(code[j]) && !member(code, j) && mine.has(code[j].value)) return true;
        if (isName(recv[0]) && mine.has(recv[0].value)) return true;
      }
      continue;
    }
    // local distance = (a - b).Magnitude; if distance > RANGE then return end
    const bound = localExpr(L, t.value, k, H.lo);
    if (bound && bound.some((x) => isName(x) && DISTANCE.test(x.value))) return true;
    // a helper that measures: if not inReach(character, seat) then
    if (isOp(code[k + 1], "(")) {
      const fn = localFn(L, t.value);
      if (fn) for (let j = fn.from; j < fn.to; j++) if (isName(code[j]) && DISTANCE.test(code[j].value)) return true;
    }
  }
  return roleIn(L, a, b, new Set([H.player]));
}

// Fields that hold a value, not an instance: passing one on doesn't act on the instance.
const VALUE_FIELD = /^(?:UserId|Name|DisplayName|ClassName|Position|CFrame|Size|Orientation|Rotation|Velocity|AssemblyLinearVelocity|Magnitude|Unit|X|Y|Z|Value|Health|MaxHealth|WalkSpeed|TeamColor|AccountAge|MembershipType)$/;
// Calls named for reading or telling: they don't act on what they are given.
const READ_CALL = /^(?:[Gg]et|[Ff]ind|[Ii]s[A-Z_]|[Hh]as|[Cc]an[A-Z_]|[Cc]heck|[Vv]erify|[Ll]og|[Pp]rint|[Ww]arn|FireClient|FireAllClients|InvokeClient)/;
// Datatype libraries: their constructors read what they are given.
const DATATYPES = new Set(["CFrame", "Vector3", "Vector2", "Color3", "UDim", "UDim2", "TweenInfo", "Ray", "Region3", "NumberRange", "BrickColor"]);
// Fields that say a value is an instance (a player, a character, a part).
const INSTANCE_FIELD = /^(?:Character|Parent|Humanoid|HumanoidRootPart|PrimaryPart|CFrame|Position|Anchored|Velocity|AssemblyLinearVelocity|Backpack|PlayerGui|UserId|Team|Health)$/;

// Client value v is used as an instance: a method call on it (not a string or datatype method), or one of the instance fields.
function instanceUse(L, v) {
  const { code } = L;
  return usesOf(L, v).some((u) => (isOp(code[u + 1], ":") && isName(code[u + 2]) && isOp(code[u + 3], "(") && !PLAIN_METHODS.has(code[u + 2].value))
    || (isOp(code[u + 1], ".") && isName(code[u + 2]) && INSTANCE_FIELD.test(code[u + 2].value)));
}

// The names a value goes by: its own and those it was copied from.
function namesOf(v) {
  const out = new Set();
  for (let x = v; x; x = x.kind === "alias" ? x.parent : null) out.add(x.name);
  return out;
}

/**
 * Instance targets in handler H the client chose: values used as instances
 * (and not typed as anything but an Instance), players and parts looked up by
 * a client value, and what is read off either (target.Character, :FindFirstChild).
 */
function targetsOf(L, H) {
  if (H.targets) return H.targets;
  const { code, ctx } = L;
  const values = valuesOf(L, H);
  const out = [];
  for (const v of values) {
    if (v.kind === "number" || v.kind === "string") continue;
    const types = typesOf(L, H, v);
    if (types.size && !types.has("Instance")) continue; // a string, a number, a CFrame, a Vector3
    if (types.has("Instance") || instanceUse(L, v)) out.push({ v, names: namesOf(v) });
  }
  // local target = Players:FindFirstChild(name) / Players:GetPlayerByUserId(id) / workspace[name]
  for (const a of ctx.assigns) {
    if (a.field || a.at < H.lo || a.at > H.hi || a.to < a.from) continue;
    const toks = code.slice(a.from, a.to + 1);
    const chosen = toks.some((t, i) => isName(t) && /^(?:GetPlayerByUserId|GetPlayerFromCharacter)$/.test(t.value) && isOp(toks[i + 1], "("))
      || (toks.some((t) => (isName(t) && /^(?:Players|workspace|Workspace)$/.test(t.value)) || (t.type === "string" && stringBody(t) === "Players"))
        && toks.some((t, i) => (isName(t) && LOOKUPS.has(t.value) && isOp(toks[i - 1], ":")) || isOp(t, "[")));
    if (!chosen) continue;
    const src = values.find((v) => v.from <= a.at && a.at <= v.to && toks.some((t) => isName(t, v.name)));
    if (!src) continue;
    const region = L.st.regionOf[a.at];
    const v = { name: a.name, from: a.to + 1, to: Math.min(L.st.regions[region]?.to ?? H.hi, H.hi), parent: src, kind: "chosen", sanitized: [] };
    out.push({ v, names: new Set([a.name, ...namesOf(src)]) });
  }
  // local character = target.Character; local root = character:FindFirstChild("HumanoidRootPart")
  for (let pass = 0; pass < 2; pass++) {
    for (const a of ctx.assigns) {
      if (a.field || a.at < H.lo || a.at > H.hi || a.to < a.from || out.some((o) => o.v.name === a.name)) continue;
      const toks = code.slice(a.from, a.to + 1);
      const src = isName(toks[0]) ? out.find((o) => o.v.name === toks[0].value && o.v.from <= a.at && a.at <= o.v.to) : null;
      if (!src) continue;
      const reads = toks.every((t, i) => !isOp(t, "(") || (isName(toks[i - 1]) && isOp(toks[i - 2], ":") && READ_METHODS.has(toks[i - 1].value)));
      if (!reads) continue;
      const region = L.st.regionOf[a.at];
      const v = { name: a.name, from: a.to + 1, to: Math.min(L.st.regions[region]?.to ?? H.hi, H.hi), parent: src.v, kind: "chosen", sanitized: [] };
      out.push({ v, names: new Set([...src.names, a.name]) });
    }
  }
  H.targets = out;
  return out;
}

// ── the per-value rules: R1, R2, R3, R4 ─────────────────────────────────────

function perValue(L, rule) {
  const out = [];
  for (const H of L.handlers) {
    if (!H.fn) continue;
    const anchors = [H.fn.line];
    if (rule === "R4") {
      for (const { v, names } of targetsOf(L, H)) {
        for (const u of usesOf(L, v)) {
          if (!actsOn(L, u, H.lo)) continue;
          if (covering(L, u, H.lo, H.hi).some(([a, b]) => ownsIn(L, H, a, b, names))) continue;
          out.push({ line: L.code[u].line, anchors });
          break;
        }
      }
      continue;
    }
    for (const v of valuesOf(L, H)) {
      if (rule === "R2" && !numeric(L, H, v)) continue;
      for (const u of usesOf(L, v)) {
        let hit = false;
        if (rule === "R1") {
          if (H.copyUses.has(u) || safeUse(L, H, u) || anyFlag(checksIn(L, H, u, u, v.name))) continue;
          const f = flagsAt(L, H, v, u);
          hit = !(f.type || f.allow || f.range);
        } else if (rule === "R2") {
          if (!numericSink(L, H, u)) continue;
          const s = sanitizedHere(L, u);
          const f = flagsAt(L, H, v, u);
          hit = !(f.range || f.allow || ((f.lo || s.lo) && (f.hi || s.hi)));
        } else if (rule === "R3") {
          if (!playerDataKey(L, H, u) || existenceRead(L, H, u)) continue;
          const f = flagsAt(L, H, v, u);
          hit = !(f.allow || f.range);
        }
        if (hit) {
          out.push({ line: L.code[u].line, anchors });
          break;
        }
      }
    }
  }
  return out;
}

// The use at u is a key into player data: Data[x], data:FindFirstChild(x), player:SetAttribute(x, ...).
function playerDataKey(L, H, u) {
  playerDataNames(L, H);
  const key = keyBase(L, u);
  if (key && isPlayerData(L, H, key.base)) return true;
  const call = callOf(L, u);
  return Boolean(call && call.method && call.argIndex === 0 && (LOOKUPS.has(call.name) || call.name === "SetAttribute") && isPlayerData(L, H, call.recv));
}

/**
 * The use at u reads player data only to test the key is there (the player
 * owns the thing): a lookup inside a condition (`if not owned:FindFirstChild(name)
 * then return end`), or one bound whole to a local that a condition later
 * tests and that nothing writes through (`local pet = data.Pets[id]; if not
 * pet then return end`). A write keyed by the value, or a SetAttribute, isn't.
 */
function existenceRead(L, H, u) {
  const { code } = L;
  let s;
  let e;
  const key = keyBase(L, u);
  if (key) {
    s = key.open - key.base.length;
    e = closeOf(code, key.open);
  } else {
    const call = callOf(L, u);
    if (!call || !LOOKUPS.has(call.name)) return false;
    s = call.open - 2 - call.recv.length;
    e = call.close;
  }
  // written through: Data[key] = v, data.Pets[id].Level += 1
  for (const a of L.assignments) {
    if (a.target[0] > s) break;
    if (a.target[0] <= s && e <= a.target[1]) return false;
  }
  const marks = condMarks(L);
  if (marks[s]) return true;
  const a = L.ctx.assigns.find((x) => !x.field && x.from === s && x.to === e && isDecl(code, x.at));
  if (!a) return false;
  let tested = false;
  for (let k = a.to + 1; k <= H.hi; k++) {
    if (!isName(code[k], a.name) || member(code, k)) continue;
    if (marks[k] && truthTerm(code, k, k)) {
      tested = true;
      continue;
    }
    let c = k;
    while (isOp(code[c + 1], ".") && isName(code[c + 2])) c += 2;
    if (isOp(code[c + 1], ":") && isName(code[c + 2]) && !READ_METHODS.has(code[c + 2].value) && !PLAIN_METHODS.has(code[c + 2].value)) return false;
    const w = assignmentAt(L, k, "target");
    if (w && w.target[1] > k) return false;
  }
  return tested;
}

// ── R6: grants without a rate limit ─────────────────────────────────────────

// The call whose name token is k grants: a give/grant/award/add-named call,
// not an engine or library one (task.spawn, AddTag, Debris:AddItem, a
// queue's Add), made on or with the player or the player's data.
function grantCall(L, H, k) {
  const { code } = L;
  const name = code[k]?.value;
  if (!isName(code[k]) || !GRANT_CALL.test(name) || NOT_GRANTS.has(name)) return false;
  // add and increment name what they add: AddCoins, incrementStat (not addToQueue)
  const added = /^(?:[Aa]dd|[Ii]ncrement|[Ii]ncrease)(.*)$/.exec(name)?.[1];
  if (added !== undefined && !DATA_WORD.test(added) && !numericName(added)) return false;
  const lib = isOp(code[k - 1], ".") && isName(code[k - 2]) ? code[k - 2].value : null;
  if (lib && (SAFE_LIBS.has(lib) || THREAD_LIBS.has(lib))) return false;
  const pd = playerDataNames(L, H);
  if (isOp(code[k - 1], ":") || lib) {
    const recv = receiverOf(code, k - 2);
    if (isPlayerData(L, H, recv, pd)) return true;
  }
  if (!isOp(code[k + 1], "(")) return false;
  const { args } = callArgs(code, k + 1);
  for (const [a, b] of args) {
    for (let j = a; j <= b; j++) if (isName(code[j]) && !member(code, j) && (code[j].value === H.player || pd.has(code[j].value))) return true;
  }
  return false;
}

// Assignment `a` credits one field of the data another assignment debits: a transfer (bank to wallet), not a grant.
function transfer(L, H, a) {
  const root = L.code[a.target[0]].value;
  return L.assignments.some((b) => b !== a && b.op === "-=" && b.at >= H.lo && b.at <= H.hi && L.code[b.target[0]].value === root);
}

// The first grant or spawn in [lo, hi]: a += on a stat, a grant call, Clone, Instance.new, IncrementAsync.
function grantAt(L, H, lo = H.lo, hi = H.hi) {
  const { code } = L;
  for (let k = lo; k <= hi; k++) {
    const t = code[k];
    if (t.type === "op" && (t.value === "+=" || t.value === "=")) {
      const a = L.assignAt.get(k);
      if (a && statTarget(L, H, a) && !transfer(L, H, a)) {
        if (t.value === "+=") return k;
        // x = x + n
        const n = a.target[1] - a.target[0] + 1;
        if (textOf(L, a.target[0], a.target[1]) === textOf(L, a.value[0], a.value[0] + n - 1) && isOp(code[a.value[0] + n], "+")) return k;
      }
      continue;
    }
    if (!isName(t) || !isOp(code[k + 1], "(") || isKw(code[k - 1], "function")) continue;
    if (t.value === "Clone" && isOp(code[k - 1], ":")) return k;
    if (t.value === "new" && isOp(code[k - 1], ".") && isName(code[k - 2], "Instance")) return k;
    if (t.value === "IncrementAsync") return k;
    if (grantCall(L, H, k)) return k;
  }
  return -1;
}

// Conditions in [lo, hi]: if conditions, early exits and asserts.
function conditionsIn(L, lo, hi) {
  const out = [];
  for (const rec of L.st.ifs) {
    if (rec.at < lo || rec.at > hi) continue;
    for (const b of rec.branches) if (b.cond) out.push(b.cond);
  }
  for (const g of L.guards) if (g.at >= lo && g.at <= hi && !L.ifAt.has(g.at)) out.push(g.cond);
  return out;
}

// The value [a, b] is a time: os.clock(), os.time(), tick(), workspace:GetServerTimeNow(), or a local bound to one.
function timeValue(L, a, b, lo) {
  const { code } = L;
  for (let k = a; k <= b; k++) {
    if (isName(code[k]) && TIME_CALLS.has(code[k].value) && isOp(code[k + 1], "(")) return true;
    if (a === b && isName(code[k])) {
      const bound = localExpr(L, code[k].value, k, lo);
      if (bound && bound.some((t, i) => isName(t) && TIME_CALLS.has(t.value) && isOp(bound[i + 1], "("))) return true;
    }
  }
  return false;
}

/**
 * [lo, hi] limits how often `player` gets through: per-player state it tests
 * and sets (lastUse[player], a time in the player's data, an attribute read
 * into a local and set again), a cooldown-named check, or one level of a
 * helper that does.
 */
function rateLimited(L, lo, hi, player, depth = 0, H = null) {
  const { code } = L;
  const conds = conditionsIn(L, lo, hi);
  const condTexts = conds.map(([a, b]) => ` ${textOf(L, a, b)} `);
  const tested = (s) => condTexts.some((c) => c.includes(` ${s} `));
  const pd = H ? playerDataNames(L, H) : new Set();
  const locals = L.ctx.assigns.filter((b) => !b.field && b.at >= lo && b.at <= hi && b.to >= b.from);
  for (const a of L.assignments) {
    if (a.at < lo || a.at > hi || a.target[1] <= a.target[0]) continue;
    const toks = code.slice(a.target[0], a.target[1] + 1);
    const keyed = toks.some((t) => isName(t, player));
    const inData = isName(toks[0]) && pd.has(toks[0].value) && timeValue(L, a.value[0], a.value[1], lo);
    if (!keyed && !inData) continue;
    const target = textOf(L, a.target[0], a.target[1]);
    if (tested(target)) return true;
    // local last = lastUse[player]; if last and now - last < 1 then return end
    for (const b of locals) if (textOf(L, b.from, b.to).startsWith(target) && tested(b.name)) return true;
  }
  // local last = player:GetAttribute("LastDash") or 0; if os.clock() - last < 2 then return end; player:SetAttribute("LastDash", ...)
  const setsAttr = (attr) => {
    for (let j = lo; j <= hi; j++) if (isName(code[j], "SetAttribute") && code[j + 2]?.type === "string" && stringBody(code[j + 2]) === attr) return true;
    return false;
  };
  for (const b of locals) {
    for (let k = b.from; k < b.to; k++) {
      if (isName(code[k], "GetAttribute") && code[k + 2]?.type === "string" && tested(b.name) && setsAttr(stringBody(code[k + 2]))) return true;
    }
  }
  for (const [a, b] of conds) {
    for (let k = a; k <= b; k++) {
      const t = code[k];
      if (isName(t) && RATE_WORD.test(t.value)) return true;
      if (isName(t, "GetAttribute") && code[k + 2]?.type === "string" && setsAttr(stringBody(code[k + 2]))) return true;
      if (depth === 0 && isName(t) && isOp(code[k + 1], "(") && !member(code, k)) {
        const fn = localFn(L, t.value);
        if (!fn) continue;
        const { args } = callArgs(code, k + 1);
        const i = args.findIndex(([x, y]) => x === y && isName(code[x], player));
        if (i >= 0 && fn.params[i] && rateLimited(L, fn.from, fn.to, fn.params[i], 1)) return true;
      }
    }
  }
  return false;
}

function unthrottled(L) {
  const out = [];
  for (const H of L.handlers) {
    if (!H.fn || !H.player) continue;
    const g = grantAt(L, H);
    if (g < 0 || rateLimited(L, H.lo, H.hi, H.player, 0, H)) continue;
    out.push({ line: L.code[g].line, anchors: [H.fn.line] });
  }
  return out;
}

// ── R7: code the client chose ────────────────────────────────────────────────

// require(ServerStorage.Abilities[name]) with every client value in it allow-listed first: a module the server picks from its own list.
function serverModule(L, H, [a, b], values) {
  const { code } = L;
  let open = a;
  while (open <= b && !isOp(code[open], "[")) open++;
  const p = open <= b ? pathOfTokens(L, code.slice(a, open)) : null;
  if (!p?.rooted || (p.segments[0] !== "ServerStorage" && p.segments[0] !== "ServerScriptService")) return false;
  for (let k = a; k <= b; k++) {
    const v = isName(code[k]) && !member(code, k) ? values.find((x) => x.name === code[k].value && x.from <= k && k <= x.to) : null;
    if (v && !flagsAt(L, H, v, k).allow) return false;
  }
  return true;
}

// A helper's body runs code (loadstring, getfenv, setfenv) or requires its parameter p.
function helperRuns(L, fn, p) {
  const { code, ctx } = L;
  for (let k = fn.from; k < fn.to; k++) {
    if (!isName(code[k]) || member(code, k)) continue;
    if (code[k].value === "loadstring" || code[k].value === "getfenv" || code[k].value === "setfenv") return true;
    if (ctx.requireAliases.has(code[k].value) && isOp(code[k + 1], "(") && isName(code[k + 2], p)) return true;
  }
  return false;
}

function codeFromClient(L) {
  const { code, ctx } = L;
  const out = [];
  for (const H of L.handlers) {
    if (!H.fn) continue;
    const values = valuesOf(L, H);
    const names = new Set(values.map((v) => v.name));
    const mentions = ([a, b]) => {
      for (let j = a; j <= b; j++) if (isName(code[j]) && !member(code, j) && names.has(code[j].value)) return true;
      return false;
    };
    for (let k = H.lo; k <= H.hi; k++) {
      const t = code[k];
      if (!isName(t) || member(code, k) || (ctx.inTable[k] && isOp(code[k + 1], "="))) continue;
      let hit = t.value === "loadstring" || t.value === "getfenv" || t.value === "setfenv";
      if (!hit && isOp(code[k + 1], "(")) {
        const { args } = callArgs(code, k + 1);
        if (ctx.requireAliases.has(t.value)) {
          const arg = args[0];
          const first = arg ? code[arg[0]] : null;
          hit = first?.type === "number" || isName(first, "tonumber") || Boolean(arg && mentions(arg) && !serverModule(L, H, arg, values));
        } else {
          // a helper of this source that runs or requires what it is given: run(code)
          const fn = localFn(L, t.value);
          if (fn && fn.from !== H.lo) hit = args.some((arg, i) => fn.params[i] && mentions(arg) && helperRuns(L, fn, fn.params[i]));
        }
      }
      if (hit) out.push({ line: t.line, anchors: [H.fn.line] });
    }
  }
  return out;
}

// ── R9: InvokeClient on the server ───────────────────────────────────────────

function invokeClients(L) {
  if (L.runs === "client") return [];
  const { code } = L;
  const out = [];
  for (let k = 1; k < code.length - 1; k++) {
    if (isName(code[k], "InvokeClient") && isOp(code[k - 1], ":") && isOp(code[k + 1], "(")) out.push({ line: code[k].line });
  }
  return out;
}

// ── the place: fires, purchase signals, role gates ──────────────────────────

// A table bound once to a literal list of numbers (user ids): {123456, 1234567} or {[123456] = true}.
function idList(L, name) {
  let toks = boundExpr(L, name);
  if (!toks) return false;
  if (isName(toks[0], "table") && isName(toks[2], "freeze") && isOp(toks[3], "(") && isOp(toks[toks.length - 1], ")")) toks = toks.slice(4, -1);
  if (!isOp(toks[0], "{") || !isOp(toks[toks.length - 1], "}")) return false;
  let numbers = 0;
  for (const t of toks.slice(1, -1)) {
    if (t.type === "number") numbers++;
    else if (!(t.type === "string" || isOp(t, ",") || isOp(t, ";") || isOp(t, "[") || isOp(t, "]") || isOp(t, "=") || isKw(t, "true") || isKw(t, "false"))) return false;
  }
  return numbers > 0;
}

// At token k: a membership test of someone's UserId in a list of ids, `table.find(DEVS, player.UserId)` or `MODS[player.UserId]`.
function idListTest(L, k) {
  const { code } = L;
  // [from, to] ends in .UserId: player.UserId, Players.LocalPlayer.UserId
  const userId = ([from, to]) => to - from >= 2 && isName(code[to], "UserId") && isOp(code[to - 1], ".");
  if (isName(code[k], "find") && isOp(code[k - 1], ".") && isName(code[k - 2], "table") && isOp(code[k + 1], "(") && isName(code[k + 2]) && isOp(code[k + 3], ",")) {
    const arg = callArgs(code, k + 1).args[1];
    return Boolean(arg && userId(arg) && idList(L, code[k + 2].value));
  }
  if (!isName(code[k]) || member(code, k) || !isOp(code[k + 1], "[")) return false;
  const close = closeOf(code, k + 1);
  return userId([k + 2, close - 1]) && idList(L, code[k].value);
}

/**
 * Role tested in [a, b]: a role word with the player or a UserId, a group,
 * game pass or asset ownership call, a UserId compared with a number or
 * looked up in a list of ids, or one level of a local bound to one.
 */
function roleIn(L, a, b, players, depth = 0) {
  const { code } = L;
  let role = false;
  let who = false;
  for (let k = a; k <= b; k++) {
    const t = code[k];
    if (t.type === "string" && ROLE_WORD.test(stringBody(t))) role = true;
    if (!isName(t)) continue;
    if (ROLE_CALLS.has(t.value)) return true;
    if (t.value === "UserId" && EQUALS.has(code[k + 1]?.value) && (code[k + 2]?.type === "number" || isName(code[k + 4], "CreatorId"))) return true;
    if (idListTest(L, k)) return true;
    if (ROLE_WORD.test(t.value)) role = true;
    if (t.value === "UserId" || t.value === "LocalPlayer" || players.has(t.value) || PLAYERISH.test(t.value)) who = true;
    if (depth === 0 && !member(code, k)) {
      // local isAdmin = table.find(ADMINS, player.UserId)
      const bound = L.ctx.assigns.find((x) => !x.field && x.name === t.value && x.to >= x.from && x.at < k);
      if (bound && (ROLE_WORD.test(t.value) || bound.to - bound.from < 40) && roleIn(L, bound.from, bound.to, players, 1)) return true;
      // if not hasAccess(player) then return end: a helper whose body tests a role
      const fn = isOp(code[k + 1], "(") ? localFn(L, t.value) : null;
      if (fn && !(fn.from <= a && b <= fn.to) && roleIn(L, fn.from, fn.to, new Set(fn.params), 1)) return true;
    }
  }
  return role && who;
}

// The purchase-finished signal ending at token k (X.PromptProductPurchaseFinished, or a name bound to it): "product", "pass" or null.
function purchaseSignal(L, k) {
  const name = L.code[k].value;
  if (PURCHASE_SIGNALS.has(name)) return PURCHASE_SIGNALS.get(name);
  if (member(L.code, k)) return null;
  const bound = boundExpr(L, name);
  const last = bound?.[bound.length - 1];
  return isName(last) && PURCHASE_SIGNALS.has(last.value) ? PURCHASE_SIGNALS.get(last.value) : null;
}

// The functions connected to a purchase-finished signal, and the functions of this source they call (three levels): [{from, to, kind}].
function purchaseRanges(L) {
  const { code } = L;
  const out = [];
  for (let k = 0; k < code.length - 4; k++) {
    if (!isName(code[k]) || !isOp(code[k + 1], ":") || !CONNECTS.has(code[k + 2].value) || !isOp(code[k + 3], "(")) continue;
    const kind = purchaseSignal(L, k);
    if (!kind) continue;
    const h = code[k + 4];
    let fn = null;
    if (isKw(h, "function")) fn = fnOf(code, k + 4);
    else if (isName(h) && isOp(code[k + 5], ".") && isName(code[k + 6])) {
      const def = fieldFns(L).get(`${h.value}.${code[k + 6].value}`);
      fn = def ? fnOf(code, def.at) : null;
    } else if (isName(h)) fn = localFn(L, h.value);
    const seen = new Set();
    const queue = fn ? [[fn, 0]] : [];
    while (queue.length) {
      const [f, depth] = queue.shift();
      if (seen.has(f.from)) continue;
      seen.add(f.from);
      out.push({ from: f.from, to: f.to, kind });
      if (depth >= 3) continue;
      for (let j = f.from; j <= f.to; j++) {
        if (!isName(code[j]) || !isOp(code[j + 1], "(")) continue;
        const inner = calleeFn(L, j);
        if (inner) queue.push([inner, depth + 1]);
      }
    }
  }
  return out;
}

/** What one script contributes to the place: remote fires and clone gates. */
function placeParts(L) {
  const { code } = L;
  const fires = [];
  const gates = [];
  const purchases = purchaseRanges(L);
  const n = code.length;
  const gated = (k) => covering(L, k, 0, n - 1).some(([a, b]) => roleIn(L, a, b, new Set()));
  for (let k = 2; k < n - 1; k++) {
    const t = code[k];
    if (!isName(t) || !isOp(code[k - 1], ":") || !isOp(code[k + 1], "(")) continue;
    if (t.value === "FireServer" || t.value === "InvokeServer") {
      const ref = pathOfTokens(L, receiverOf(code, k - 2));
      const purchase = purchases.find((p) => k >= p.from && k <= p.to)?.kind ?? false;
      fires.push({ L, ref, line: t.line, purchase, roleGated: gated(k) });
    } else if (t.value === "Clone" && gated(k)) {
      const p = pathOfTokens(L, receiverOf(code, k - 2));
      const chain = p ? (p.rooted ? p.segments.slice(1) : p.segments) : [];
      if (chain.length) gates.push(chain);
    }
  }
  return { fires, gates };
}

// `chain` appears as consecutive segments of `segs`.
function hasChain(segs, chain) {
  for (let i = 0; i + chain.length <= segs.length; i++) if (chain.every((c, j) => segs[i + j] === c)) return true;
  return false;
}

/** The place as the cross-script rules see it. */
function placeOf(scripts, remotes) {
  constBudget = CONST_BUDGET;
  const fires = [];
  const gates = [];
  for (const L of scripts) {
    const p = placeParts(L);
    fires.push(...p.fires);
    gates.push(...p.gates);
  }
  const handlers = scripts.flatMap((L) => L.handlers.map((H) => ({ L, H })));
  return { scripts, remotes, fires, gates, handlers };
}

const relatedOf = (fires) => fires.slice(0, RELATED_CAP).map((f) => ({ script: f.L.path, line: f.line }));

// Handler H grants something: a grant or spawn, a stat or data write, or an attribute set to something other than false or nil.
function grantsIn(L, H) {
  if (grantAt(L, H) >= 0) return true;
  if (L.assignments.some((a) => a.at >= H.lo && a.at <= H.hi && statTarget(L, H, a))) return true;
  const { code } = L;
  for (let k = H.lo; k <= H.hi; k++) {
    if (!isName(code[k], "SetAttribute") || !isOp(code[k - 1], ":") || !isOp(code[k + 1], "(")) continue;
    const value = callArgs(code, k + 1).args[1];
    if (!value || value[0] !== value[1] || !(isKw(code[value[0]], "false") || isKw(code[value[0]], "nil"))) return true;
  }
  return false;
}

const STATEMENT_AFTER = new Set(["then", "do", "else", "end", "repeat", "return"]);

// Handler H changes something worth a role check: a grant, a write to a
// field (not per-player bookkeeping like lastUse[player]), a method that
// changes the place, or a call made for what it does (a statement, or what
// a RemoteFunction returns), not a read, a log, a reply or a library call. A
// handler that only reads and returns doesn't.
function writesIn(L, H) {
  if (grantAt(L, H) >= 0) return true;
  const { code } = L;
  for (const a of L.assignments) {
    if (a.at < H.lo || a.at > H.hi || a.target[1] <= a.target[0]) continue;
    // cooldown bookkeeping: lastUse[player] = os.clock(), debounce[player] = true
    const keyed = isOp(code[a.target[1]], "]") && isName(code[a.target[1] - 1], H.player);
    if (keyed && (timeValue(L, a.value[0], a.value[1], H.lo) || RATE_WORD.test(code[a.target[0]].value))) continue;
    return true;
  }
  for (let k = H.lo; k <= H.hi; k++) {
    const t = code[k];
    if (!isName(t) || !isOp(code[k + 1], "(") || isKw(code[k - 1], "function")) continue;
    if (WRITE_METHODS.has(t.value) && isOp(code[k - 1], ":")) return true;
    const dotted = isOp(code[k - 1], ".") || isOp(code[k - 1], ":");
    const recv = dotted ? receiverOf(code, k - 2) : [];
    const lib = dotted && recv.length === 1 && isName(recv[0]) ? recv[0].value : null;
    if (READ_METHODS.has(t.value) || LOOKUPS.has(t.value) || READ_CALL.test(t.value) || SAFE_CALLS.has(t.value)) continue;
    if (["pcall", "xpcall", "error", "require", "wait", "delay"].includes(t.value) || (lib && (SAFE_LIBS.has(lib) || THREAD_LIBS.has(lib)))) continue;
    const prev = code[k - (dotted ? recv.length + 1 : 0) - 1];
    if (!prev || (prev.type === "kw" && STATEMENT_AFTER.has(prev.value)) || isOp(prev, ")") || isOp(prev, "]") || isOp(prev, ";")
      || isName(prev) || prev.type === "string" || prev.type === "number") return true;
  }
  return false;
}

const PASS_HINT = `R5: a client fires this remote after a game pass prompt, so anyone can fire it without buying: check UserOwnsGamePassAsync in the handler before granting (${SKILL})`;

/** R5: a client fires the remote from a purchase-finished handler, and the handler grants without checking ownership itself. */
function paidRemotes(L, place) {
  const out = [];
  const hintOf = (fires) => (fires.every((f) => f.purchase === "pass") ? PASS_HINT : undefined);
  const owner = place.receiptFamily ? receiptRelated(place) : [];
  for (const H of L.handlers) {
    const fires = place.fires.filter((f) => f.purchase && sameRemote(H.ref, f.ref));
    if (!fires.length) continue;
    if (H.fn && (!grantsIn(L, H) || roleCallIn(L, H.lo, H.hi, OWNERSHIP_CALLS))) continue;
    out.push({ line: H.line, anchors: H.fn ? [H.fn.line] : [], related: [...relatedOf(fires), ...owner], hint: hintOf(fires) });
  }
  // fired after a purchase, and handled nowhere this lint can see
  for (const f of place.fires) {
    if (f.L !== L || !f.purchase || place.handlers.some(({ H }) => sameRemote(H.ref, f.ref))) continue;
    out.push({ line: f.line, hint: hintOf([f]), ...(owner.length ? { related: owner } : {}) });
  }
  return out;
}

// [a, b] calls one of `calls` (UserOwnsGamePassAsync, ...).
function roleCallIn(L, a, b, calls) {
  for (let k = a; k <= b; k++) if (isName(L.code[k]) && calls.has(L.code[k].value)) return true;
  return false;
}

/** R8: the client fires only after a role check (or from a GUI given out after one); the server handler tests no role and changes something. */
function clientGated(L, place) {
  const out = [];
  for (const H of L.handlers) {
    if (!H.fn || !H.ref || H.ref.dynamicUnder) continue;
    const fires = place.fires.filter((f) => sameRemote(H.ref, f.ref) && (f.roleGated || place.gates.some((g) => hasChain(f.L.segments, g))));
    if (!fires.length) continue;
    if (roleIn(L, H.lo, H.hi, new Set([H.player])) || !writesIn(L, H)) continue;
    out.push({ line: H.line, anchors: [H.fn.line], related: relatedOf(fires) });
  }
  return out;
}

// ── Part B (gameplay-02): receipts and data ─────────────────────────────────
//
// Where a script runs comes from the feed (`runs`); a module's context from
// the scripts that require it, by static path (script.Parent.X,
// game.ReplicatedStorage.X, game:GetService("X").Y, a loop over a folder's
// children, Knit's AddServices), matched against the collected paths: server,
// client, shared (both), inert (only inert requirers) or unknown (none found).
// D2 is never raised on unknown. A ProcessReceipt handler is followed through
// one hop of delegation (`return self:X(r)`, `return M.X(r)` with M a module
// required by path, a local function), and through a `return F(...)` that
// passes the receipt on; D3, D4 and D13 read those bodies.

const LIVE = new Set(["server", "shared"]);
// A handler that may run: a server one, or one whose context this lint can't tell.
const MAY_RUN = new Set(["server", "shared", "unknown"]);
const DS_WRITES = new Set(["SetAsync", "UpdateAsync", "IncrementAsync", "RemoveAsync"]);
const DS_OPS = new Set(["GetAsync", "SetAsync", "UpdateAsync", "IncrementAsync", "RemoveAsync", "GetSortedAsync"]);
// a library's save, any case (ProfileService's Save, Lapis's document:save())
const SAVE_CALL = /^(?:save|saveasync|forcesave|savedata|saveprofile)$/i;
const CURRENCY = /^(?:coins?|cash|gems?|money|gold|diamonds?|credits?|bucks|currenc(?:y|ies)\d*|robux|tokens?)$/;
const currencyName = (name) => words(name).some((w) => CURRENCY.test(w));
const LOADED_WORD = /load|ready|succe|^ok$|fail|valid|init|safe/i;
// Names on the way to a PurchaseId record that say it is kept with saved data.
const PERSIST_WORD = /profile|data|meta|save|session|store|persist|record|history/i;
const LOCK_FIELD = /lock|session|jobid/i;
// ProfileStore / ProfileService style libraries: session-locked data that saves itself.
const SESSION_NAMES = new Set(["ProfileStore", "ProfileService", "StartSessionAsync", "LoadProfileAsync", "EndSession"]);
const PROTECT_CALL = /^(?:pcall|xpcall)$|retr(?:y|ies)|backoff|attempt|^try|safe/i;
const KNIT_LOADER = /^Add(?:Services|Controllers)(Deep)?$/;
const SPAWN_CALLS = { task: new Set(["spawn", "defer", "delay"]), coroutine: new Set(["wrap", "resume", "create"]) };
const WAIT_CALLS = new Set(["wait", "Wait", "await", "expect", "awaitStatus", "all"]);
const PLAYER_LOOP = /player|plr|^p$/i;
// A loop over saved data keyed by player (`for userId, data in Cache do`): a player loop when its body saves.
const DATA_LOOP = /userid|profile|session|data|cache/i;
const KNOWN_CONTEXTS = new Set(["server", "client", "inert"]);
// Services whose scripts never reach a client: a module there is never client code.
const SERVER_ONLY = new Set(["ServerScriptService", "ServerStorage"]);
// Containers whose scripts run on (or are copied to) the client: [service, child?].
const CLIENT_ROOTS = [["StarterPlayer", "StarterPlayerScripts"], ["StarterPlayer", "StarterCharacterScripts"], ["StarterGui"], ["StarterPack"], ["ReplicatedFirst"]];

const D1_INERT_HINT = `D1: this copy doesn't run (a template folder or a disabled script); if it is ever enabled, it replaces the running ProcessReceipt: delete it or keep one owner (${RECEIPT_SKILL})`;
const D1_UNKNOWN_HINT = `D1: no script this lint read requires this module; if it runs, it and another script both assign ProcessReceipt and only the last one is kept: keep one owner (${RECEIPT_SKILL})`;
const D2_GRANT_HINT = `D2: currency added on the client isn't saved and any client can add it: grant from the server (ProcessReceipt, or a validated remote) (${RECEIPT_SKILL})`;
const D3_MEMORY_HINT = `D3: the PurchaseId is kept only in memory, so a receipt retried after a crash or on another server is granted again: record it in the player's saved data and save before returning PurchaseGranted (${RECEIPT_SKILL})`;
const D3_SAVE_HINT = `D3: the PurchaseId is recorded but nothing is saved before PurchaseGranted: save first (UpdateAsync, or the profile's save) (${RECEIPT_SKILL})`;
const D3_CHECK_HINT = `D3: the PurchaseId is recorded but never checked, so a receipt retried after a timeout is granted again: return PurchaseGranted without granting when it is already recorded (${RECEIPT_SKILL})`;
const D8_SPAWN_HINT = `D8: the saves started here aren't waited for, so the server can close first: count them and wait until every one is done (${RECEIPT_SKILL})`;
const D9_RMW_HINT = `D9: GetAsync then SetAsync of a changed value loses updates made in between: use UpdateAsync (${RECEIPT_SKILL})`;
export const RECEIPT_PARTIAL_NOTE = "No server script that assigns ProcessReceipt was read, and the scan didn't cover the whole place (scope, paths, a page limit or skipped scripts), so the prompted products are listed under receipt_map.unresolved, not as unhandled: lint the server scripts too.";
const D13_NONE_HINT = `D13: this product is prompted but no server script this lint read assigns ProcessReceipt, so its purchase is never granted: handle it in the server's ProcessReceipt (${RECEIPT_SKILL})`;

const whereOf = (L, line) => (L.ordinal !== undefined ? { script: L.path, ordinal: L.ordinal, line } : { script: L.path, line });
const isModule = (L) => L.node.class === "ModuleScript" || L.runs === "module";
// A LocalScript or a Script with RunContext Client: its ProcessReceipt never replaces the server's (that is D2).
const clientClass = (L) => L.node.class === "LocalScript" || /^client$/i.test(String(L.node.run_context ?? ""));
const serviceSegs = (segs) => (segs[0] === "game" ? segs.slice(1) : segs);

/** A script path under a client container (StarterPlayerScripts, StarterCharacterScripts, StarterGui, StarterPack, ReplicatedFirst). */
export function clientPath(path) {
  const segs = serviceSegs(splitPath(typeof path === "string" ? path.trim() : ""));
  return CLIENT_ROOTS.some((root) => segs.length > root.length && root.every((s, i) => segs[i] === s));
}

// ── the require graph and each script's context ──

/** The modules a script requires by a path this lint can read: [{segments, rooted, kind: one | children | descendants, line}]. */
function requiresOf(L) {
  if (L.requires) return L.requires;
  const { code, ctx } = L;
  const out = [];
  for (let k = 0; k < code.length - 1; k++) {
    const t = code[k];
    if (!isName(t) || !isOp(code[k + 1], "(")) continue;
    let kind = null;
    if (!member(code, k) && ctx.requireAliases.has(t.value)) kind = "one";
    else if (isOp(code[k - 1], ".") && KNIT_LOADER.test(t.value)) kind = KNIT_LOADER.exec(t.value)[1] ? "descendants" : "children";
    if (!kind) continue;
    const arg = callArgs(code, k + 1).args[0];
    if (!arg) continue;
    const toks = code.slice(arg[0], arg[1] + 1);
    if (kind === "one" && toks.length === 1 && isName(toks[0])) {
      // require(m) in `for _, m in folder:GetChildren() do`: every module under the folder
      const iter = loopIterOf(L, toks[0].value, k);
      if (iter) {
        const j = iter.findIndex((x) => isName(x) && (x.value === "GetChildren" || x.value === "GetDescendants"));
        const base = j >= 2 && isOp(iter[j - 1], ":") ? pathOfTokens(L, receiverOf(iter, j - 2)) : null;
        if (base) out.push({ segments: base.segments, rooted: base.rooted, kind: iter[j].value === "GetChildren" ? "children" : "descendants", line: t.line });
        continue;
      }
    }
    const p = pathOfTokens(L, toks);
    if (p) out.push({ segments: p.segments, rooted: p.rooted, kind, line: t.line });
  }
  L.requires = out;
  return out;
}

/** The place's modules by their names joined with dots, as a require names them (no quotes, no [n]). */
function modulesOf(place) {
  if (!place.modules) {
    const byPath = new Map();
    for (const L of place.scripts) {
      if (!isModule(L)) continue;
      const key = L.segments.join(".");
      if (!byPath.has(key)) byPath.set(key, []);
      byPath.get(key).push(L);
    }
    place.modules = byPath;
  }
  return place.modules;
}

/**
 * The modules a require names: the module at a rooted path, the one module
 * whose path ends with an unrooted one, or every module under a folder.
 */
function resolveRequire(place, req) {
  const byPath = modulesOf(place);
  const joined = req.segments.join(".");
  if (!joined) return [];
  if (req.kind === "one") {
    if (req.rooted) return byPath.get(joined) ?? [];
    const hits = [...byPath.keys()].filter((p) => p === joined || p.endsWith(`.${joined}`));
    return hits.length === 1 ? byPath.get(hits[0]) : [];
  }
  if (!req.rooted) return [];
  const out = [];
  for (const [p, list] of byPath) {
    if (p.startsWith(`${joined}.`) && (req.kind === "descendants" || !p.slice(joined.length + 1).includes("."))) out.push(...list);
  }
  return out;
}

/**
 * Each script's context: server, client or inert from where it runs; a
 * module's from the scripts that require it (shared when both sides do,
 * unknown when no requirer is found). A module is client code only when every
 * requirer is: one whose own context is unknown (loaded through something
 * this lint can't follow) could be the server, and so could a requirer the
 * lint never read (a scoped, stopped or skipped scan: place.partial). A module
 * under ServerScriptService or ServerStorage never reaches a client. Memoised
 * on the place.
 */
function contextsOf(place) {
  if (place.contexts) return place.contexts;
  const requirers = new Map();
  for (const L of place.scripts) {
    for (const req of requiresOf(L)) {
      for (const M of resolveRequire(place, req)) {
        if (M === L) continue;
        if (!requirers.has(M)) requirers.set(M, new Set());
        requirers.get(M).add(L);
      }
    }
  }
  const fixed = (L) => (KNOWN_CONTEXTS.has(L.runs) ? L.runs : null);
  const out = new Map(place.scripts.map((L) => [L, fixed(L) ?? "unknown"]));
  for (let pass = 0; pass < 10; pass++) {
    let changed = false;
    for (const L of place.scripts) {
      if (fixed(L)) continue;
      const seen = new Set();
      let unknown = false;
      for (const R of requirers.get(L) ?? []) {
        const c = out.get(R);
        if (c === "shared") seen.add("server").add("client");
        else if (c === "unknown") unknown = true;
        else seen.add(c);
      }
      let next = seen.has("server") && seen.has("client") ? "shared" : seen.has("server") ? "server"
        : unknown ? "unknown" : seen.has("client") ? "client" : seen.has("inert") ? "inert" : "unknown";
      if (next === "client" && (place.partial || SERVER_ONLY.has(serviceSegs(L.segments)[0]))) next = "unknown";
      if (next !== out.get(L)) {
        out.set(L, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  place.contexts = out;
  return out;
}

const contextOf = (place, L) => contextsOf(place).get(L) ?? "unknown";

// ── constants: ids in code and config modules ──

const CONST_DEPTH = 10;
const CONST_BUDGET = 200_000;
let constCutoffs = 0; // how many times constAt stopped at CONST_DEPTH or ran out of budget
let constBudget = CONST_BUDGET; // constAt evaluations left for this place (placeOf resets it)

// The range a name is bound to once in L: [from, to], or null.
function boundRange(L, name) {
  if (L.ctx.binds.get(name) !== 1) return null;
  const a = L.ctx.assigns.find((x) => !x.field && x.name === name && x.to >= x.from);
  return a ? [a.from, a.to] : null;
}

// The range the name read at token `at` is bound to: its nearest binding before
// `at` in a block around it, when that is an assignment with a value. [from, to], or null.
function boundRangeAt(L, name, at) {
  const { ctx, st } = L;
  let decl = -1;
  for (const [k, n] of ctx.declAt) if (n === name && decl < k && k < at && inRegion(st, st.regionOf[k], at)) decl = k;
  const a = decl < 0 ? null : ctx.assigns.find((x) => x.at === decl && !x.field && x.to >= x.from);
  return a ? [a.from, a.to] : null;
}

// What a module returns at its top level: the name (`return Shop`), or the expression's range (`return table.freeze({...})`).
function returnedOf(L) {
  const { code, st } = L;
  for (let k = code.length - 2; k >= 0; k--) {
    if (!isKw(code[k], "return") || st.regionOf[k] !== 0) continue;
    const end = exprEnd(code, k + 1) - 1;
    if (end === k + 1 && isName(code[k + 1])) return { name: code[k + 1].value };
    return end > k ? { range: [k + 1, end] } : null;
  }
  return null;
}

/**
 * The constant the tokens [s, e] of L stand for: a number, a string, or a
 * table of them (a Map; `partial` when a key couldn't be read), following
 * names bound once, fields, table.freeze, tonumber, and modules required by
 * path. null when it can't be read.
 */
function constAt(L, s, e, place, depth = 0) {
  const { code } = L;
  if (s > e) return null;
  const key = `const:${s}:${e}`;
  if (L.memo.has(key)) return L.memo.get(key);
  if (depth > CONST_DEPTH || constBudget <= 0) {
    constCutoffs++;
    return null;
  }
  constBudget--;
  L.memo.set(key, null); // a cycle reads nothing
  const cutoffs = constCutoffs;
  let out = null;
  const t = code[s];
  const wraps = (name) => isName(t, name) && isOp(code[s + 1], "(") && closeOf(code, s + 1) === e;
  if (s === e) {
    if (t.type === "number") out = numberValue(t.value);
    else if (t.type === "string" && /^["']/.test(t.value)) out = stringBody(t);
    else if (isName(t)) {
      const r = boundRange(L, t.value);
      out = r ? constAt(L, r[0], r[1], place, depth + 1) : null;
    }
  } else if (isOp(t, "(") && closeOf(code, s) === e) out = constAt(L, s + 1, e - 1, place, depth + 1);
  else if (isOp(t, "{") && closeOf(code, s) === e) out = tableAt(L, s, e, place, depth);
  else if (wraps("tonumber")) {
    const v = constAt(L, s + 2, e - 1, place, depth + 1);
    out = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null;
  } else if (isName(t, "table") && isOp(code[s + 1], ".") && isName(code[s + 2], "freeze") && isOp(code[s + 3], "(") && closeOf(code, s + 3) === e) {
    out = constAt(L, s + 4, e - 1, place, depth + 1);
  } else if (place && isName(t) && L.ctx.requireAliases.has(t.value) && isOp(code[s + 1], "(") && closeOf(code, s + 1) === e) {
    const p = pathOfTokens(L, code.slice(s + 2, e));
    const M = p ? resolveRequire(place, { ...p, kind: "one" })[0] : null;
    out = M ? moduleConst(M, place, depth + 1) : null;
  } else if (isName(t)) {
    // a chain: X.a.b, X["a"], X[1]
    let cur = constAt(L, s, s, place, depth + 1);
    for (let i = s + 1; i <= e && cur !== null;) {
      if (!(cur instanceof Map)) cur = null;
      else if (isOp(code[i], ".") && isName(code[i + 1])) {
        cur = cur.get(code[i + 1].value) ?? null;
        i += 2;
      } else if (isOp(code[i], "[")) {
        const c = closeOf(code, i);
        const k = constAt(L, i + 1, c - 1, place, depth + 1);
        cur = k === null || k instanceof Map ? null : cur.get(String(k)) ?? null;
        i = c + 1;
      } else cur = null;
    }
    out = cur;
  }
  // a value cut short by the depth limit is read again from a shallower start, not remembered
  if (constCutoffs === cutoffs) L.memo.set(key, out);
  else L.memo.delete(key);
  return out;
}

// What a module returns, as a constant (its table, with the fields set on it at the top level).
function moduleConst(M, place, depth) {
  const ret = returnedOf(M);
  if (!ret) return null;
  if (ret.range) return constAt(M, ret.range[0], ret.range[1], place, depth);
  const r = boundRange(M, ret.name);
  return r ? constAt(M, r[0], r[1], place, depth) : null;
}

/**
 * The table constructor [s, e] of L as a Map (keys as strings; a function
 * value is null), plus the fields the source sets on the name it is bound to
 * (`T.X = 1`, `T[123456] = fn`, `function T.f()`).
 */
function tableAt(L, s, e, place, depth) {
  const { code } = L;
  const out = new Map();
  const add = (k, v) => {
    if (out.size < 2000) out.set(String(k), v);
  };
  let n = 0;
  let i = s + 1;
  while (i < e) {
    // one entry, up to a "," or ";" at this depth (a function value is skipped whole)
    let j = i;
    let d = 0;
    let eq = -1;
    for (; j < e; j++) {
      const x = code[j];
      if (isKw(x, "function")) {
        j = fnOf(code, j)?.to ?? j;
        continue;
      }
      if (isOp(x, "(") || isOp(x, "[") || isOp(x, "{")) d++;
      else if (isOp(x, ")") || isOp(x, "]") || isOp(x, "}")) d--;
      else if (d === 0 && isOp(x, "=") && eq < 0) eq = j;
      else if (d === 0 && (isOp(x, ",") || isOp(x, ";"))) break;
    }
    const valueOf = (a) => (isKw(code[a], "function") ? null : constAt(L, a, j - 1, place, depth + 1));
    if (eq > i && isOp(code[i], "[")) {
      const k = constAt(L, i + 1, closeOf(code, i) - 1, place, depth + 1);
      if (k === null || k instanceof Map) out.partial = true;
      else add(k, valueOf(eq + 1));
    } else if (eq === i + 1 && isName(code[i])) add(code[i].value, valueOf(eq + 1));
    else if (j > i) add(++n, valueOf(i));
    i = j + 1;
  }
  // fields set on the bound name later in the source
  const bound = L.ctx.assigns.find((a) => !a.field && a.from === s && a.to === e);
  if (bound) {
    const name = bound.name;
    for (const a of L.assignments) {
      const [ts, te] = a.target;
      if (!isName(code[ts], name) || member(code, ts) || a.op !== "=") continue;
      if (te === ts + 2 && isOp(code[ts + 1], ".") && isName(code[te])) add(code[te].value, isKw(code[a.value[0]], "function") ? null : constAt(L, a.value[0], a.value[1], place, depth + 1));
      else if (isOp(code[ts + 1], "[") && closeOf(code, ts + 1) === te) {
        const k = constAt(L, ts + 2, te - 1, place, depth + 1);
        if (k === null || k instanceof Map) out.partial = true;
        else add(k, isKw(code[a.value[0]], "function") ? null : constAt(L, a.value[0], a.value[1], place, depth + 1));
      }
    }
    for (const [key] of fieldFns(L)) if (key.startsWith(`${name}.`)) add(key.slice(name.length + 1), null);
  }
  return out;
}

// A constant that is a product id: a whole number, or a string of digits.
const idOf = (v) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null);

// ── ProcessReceipt: owners, handlers, what they check ──

/** Every ProcessReceipt assignment in the place (an unbind, `= nil`, isn't one): [{L, line, at, context}]. */
function receiptOwners(place) {
  if (!place.receiptOwners) {
    const out = [];
    for (const L of place.scripts) for (const w of receiptWrites(L.ctx)) out.push({ L, line: w.line, at: w.at, context: contextOf(place, L) });
    place.receiptOwners = out;
  }
  return place.receiptOwners;
}

// An owner that may replace the server's ProcessReceipt: a server one, or one whose context can't be told; never client code.
const mayRun = (o) => MAY_RUN.has(o.context) && !clientClass(o.L);

// The scripts a name of L is bound to by require(<path>).
function requiredBy(L, name, place) {
  const r = boundRange(L, name);
  if (!r) return [];
  const { code } = L;
  const [s, e] = r;
  if (!isName(code[s]) || !L.ctx.requireAliases.has(code[s].value) || !isOp(code[s + 1], "(") || closeOf(code, s + 1) !== e) return [];
  const p = pathOfTokens(L, code.slice(s + 2, e));
  return p ? resolveRequire(place, { ...p, kind: "one" }) : [];
}

// The function T.name (or T:name, or self:name) of L, else of the module T is required from: {L, fn} or null.
function fieldFnIn(L, table, name, place) {
  const defs = fieldFns(L);
  if (table === "self") {
    // a method of this source (`function Service:X(`) before a field set to a function (`MarketplaceService.X = function(`)
    const hits = [...defs].filter(([key]) => key.endsWith(`.${name}`)).sort((a, b) => Number(b[1].method) - Number(a[1].method));
    return hits.length ? { L, fn: fnOf(L.code, hits[0][1].at) } : null;
  }
  const def = defs.get(`${table}.${name}`);
  if (def) return { L, fn: fnOf(L.code, def.at) };
  for (const M of requiredBy(L, table, place)) {
    const ret = returnedOf(M);
    const d = ret?.name ? fieldFns(M).get(`${ret.name}.${name}`) : null;
    if (d) return { L: M, fn: fnOf(M.code, d.at) };
  }
  return null;
}

// The function a call at name token k runs (f(...), T.f(...), T:f(...), self:f(...)), here or in a required module.
function callTarget(L, k, place) {
  const { code } = L;
  if (!member(code, k)) {
    const fn = localFn(L, code[k].value);
    return fn ? { L, fn } : null;
  }
  if (!isName(code[k - 2]) || member(code, k - 2)) return null;
  const r = fieldFnIn(L, code[k - 2].value, code[k].value, place);
  return r?.fn ? r : null;
}

// The function a ProcessReceipt assignment's value at token `at` names: {L, fn} or null.
function receiptFnAt(L, at, place) {
  const { code } = L;
  const t = code[at];
  if (isKw(t, "function")) {
    const fn = fnOf(code, at);
    return fn ? { L, fn } : null;
  }
  if (!isName(t)) return null;
  const end = exprEnd(code, at) - 1;
  if (end === at) {
    const fn = localFn(L, t.value);
    if (fn) return { L, fn };
    const r = boundRange(L, t.value);
    if (r && r[1] === r[0] + 2 && isName(code[r[0]]) && (isOp(code[r[0] + 1], ".") || isOp(code[r[0] + 1], ":")) && isName(code[r[1]])) {
      return fieldFnIn(L, code[r[0]].value, code[r[1]].value, place);
    }
    return null;
  }
  if (end === at + 2 && isOp(code[at + 1], ".") && isName(code[at + 2])) return fieldFnIn(L, t.value, code[at + 2].value, place);
  return null;
}

// One hop of delegation: a body that is only `return self:X(r)`, `return M.X(r)` or `return f(r)`: the function it hands the receipt to.
function delegateOf(h, place) {
  const { L, fn } = h;
  const { code } = L;
  const start = bodyStart(code, fn);
  if (!isKw(code[start], "return") || !isName(code[start + 1])) return null;
  let k = start + 1;
  if ((isOp(code[k + 1], ".") || isOp(code[k + 1], ":")) && isName(code[k + 2])) k += 2;
  if (!isOp(code[k + 1], "(") || closeOf(code, k + 1) !== fn.to - 1) return null;
  const target = callTarget(L, k, place);
  return target?.fn && !(target.L === L && target.fn.from === fn.from) ? target : null;
}

// The first token of fn's body, past a return type annotation (`): Enum.ProductPurchaseDecision`).
function bodyStart(code, fn) {
  if (!isOp(code[fn.from], ":")) return fn.from;
  let k = fn.from + 1;
  // a type has no keyword but nil, and no "=": reaching one means the body began earlier (`const x = ...`)
  while (k < fn.to && (code[k].type !== "kw" || isKw(code[k], "nil"))) {
    if (isOp(code[k], "=")) return fn.from;
    k++;
  }
  return k;
}

// The tokens in fn where it hands out PurchaseGranted (the enum, or `return GRANTED` bound to it).
function grantSites(L, fn) {
  const { code } = L;
  const out = [];
  if (!L.grantAliases) {
    // local GRANTED = Enum.ProductPurchaseDecision.PurchaseGranted
    L.grantAliases = new Set(L.ctx.assigns.filter((a) => !a.field && a.to > a.from && isName(code[a.to], "PurchaseGranted") && isOp(code[a.to - 1], ".") && L.ctx.binds.get(a.name) === 1).map((a) => a.name));
  }
  for (let k = fn.from; k <= fn.to; k++) {
    const t = code[k];
    if (!isName(t)) continue;
    if (t.value === "PurchaseGranted" && isOp(code[k - 1], ".")) {
      const start = k - receiverOf(code, k).length + 1;
      if (EQUALS.has(code[k + 1]?.value) || EQUALS.has(code[start - 1]?.value)) continue;
      out.push(k);
    } else if (L.grantAliases.has(t.value) && !member(code, k) && isKw(code[k - 1], "return")) out.push(k);
  }
  return out;
}

const receiptParam = (fn) => (fn.params[0] === "self" ? fn.params[1] : fn.params[0]);

/**
 * The receipt's names in fn: `receipts` (the parameter, locals bound to it),
 * `products` (locals bound to its ProductId), `purchases` (locals bound to
 * its PurchaseId or a key built from it), and `lookups`: locals bound to
 * something computed from the product (a handler table lookup, a pcall
 * around the dispatch, a call in `calls`: one given the receipt whose callee
 * tests the product), which a test for truth or nil reads as "the product
 * was found".
 */
function receiptNames(L, fn, receipts, products = new Set(), purchases = new Set(), calls = new Set()) {
  const { code } = L;
  const P = { L, fn, receipts, products, purchases, lookups: new Set(), calls };
  // in source order: `local success, result = pcall(handler, ...)` comes after `local handler = T[id]`
  const assigns = L.ctx.assigns.filter((a) => !a.field && a.at >= fn.from && a.at <= fn.to).sort((a, b) => a.at - b.at);
  const closure = (a) => code.slice(a.from, a.to + 1).some((t) => isKw(t, "function"));
  for (let pass = 0; pass < 2; pass++) {
    for (const a of assigns) {
      if (a.to < a.from) continue;
      if (a.from === a.to && isName(code[a.from]) && receipts.has(code[a.from].value)) receipts.add(a.name);
      else if (fieldRef(P, a.from, a.to, "ProductId")) products.add(a.name);
      else if (fieldRef(P, a.from, a.to, "PurchaseId") || (!closure(a) && hasRef(P, a.from, a.to, "PurchaseId"))) purchases.add(a.name);
    }
  }
  // to a fixed point: a lookup may be bound from one bound before it
  for (let changed = true, round = 0; changed && round < 4; round++) {
    changed = false;
    for (let i = 0; i < assigns.length; i++) {
      const a = assigns[i];
      if (P.lookups.has(a.name)) continue;
      // `local ok, result = pcall(...)`: the later names take the call's other results
      let [from, to] = [a.from, a.to];
      if (a.to < a.from) {
        const prev = assigns.slice(0, i).reverse().find((b) => b.line === a.line && b.to >= b.from);
        if (!prev) continue;
        [from, to] = [prev.from, prev.to];
      }
      if (products.has(a.name) || purchases.has(a.name) || !hasRef(P, from, to, "ProductId")) continue;
      // `T[id] or fallback`: a default handles every product, so it finds nothing
      if (orFallback(code, from, to)) continue;
      P.lookups.add(a.name);
      changed = true;
    }
  }
  return P;
}

// [from, to] ends in `or <something other than nil or false>` at its top level.
function orFallback(code, from, to) {
  let d = 0;
  for (let k = from; k <= to; k++) {
    const t = code[k];
    if (isKw(t, "function")) {
      k = fnOf(code, k)?.to ?? k;
      continue;
    }
    if (isOp(t, "(") || isOp(t, "[") || isOp(t, "{")) d++;
    else if (isOp(t, ")") || isOp(t, "]") || isOp(t, "}")) d--;
    else if (d === 0 && isKw(t, "or") && !isKw(code[k + 1], "nil") && !isKw(code[k + 1], "false")) return true;
  }
  return false;
}

// [a, b] is the receipt's field (r.ProductId, r["ProductId"], tonumber(r.ProductId)), or a name bound to it.
function fieldRef(P, a, b, field) {
  const { code } = P.L;
  let s = a;
  let e = b;
  if (isName(code[s]) && /^(?:tonumber|tostring)$/.test(code[s].value) && isOp(code[s + 1], "(") && closeOf(code, s + 1) === e) {
    s += 2;
    e -= 1;
  }
  const names = field === "ProductId" ? P.products : P.purchases;
  if (s === e) return isName(code[s]) && names.has(code[s].value);
  if (!isName(code[s]) || !P.receipts.has(code[s].value) || member(code, s)) return false;
  if (e === s + 2) return isOp(code[s + 1], ".") && isName(code[e], field);
  return e === s + 3 && isOp(code[s + 1], "[") && code[s + 2].type === "string" && stringBody(code[s + 2]) === field && isOp(code[e], "]");
}

// [a, b] mentions the receipt's field (or a local bound to it, or, for ProductId, a lookup name).
function hasRef(P, a, b, field) {
  const { code } = P.L;
  const names = field === "ProductId" ? P.products : P.purchases;
  for (let k = a; k <= b; k++) {
    const t = code[k];
    if (field === "ProductId" && P.calls?.has(k)) return true;
    if (isName(t) && !member(code, k)) {
      if (names.has(t.value) && !P.L.ctx.declAt.has(k)) return true;
      if (field === "ProductId" && P.lookups.has(t.value)) return true;
      if (P.receipts.has(t.value) && ((isOp(code[k + 1], ".") && isName(code[k + 2], field)) || (isOp(code[k + 1], "[") && code[k + 2]?.type === "string" && stringBody(code[k + 2]) === field))) return true;
    }
  }
  return false;
}

// The parts of [a, b] split at `or` / `and` at its top level: [[from, to]].
function splitTop(code, a, b, word) {
  const out = [];
  let d = 0;
  let from = a;
  for (let k = a; k <= b; k++) {
    const t = code[k];
    if (isKw(t, "function")) {
      k = fnOf(code, k)?.to ?? k;
      continue;
    }
    if (isOp(t, "(") || isOp(t, "[") || isOp(t, "{")) d++;
    else if (isOp(t, ")") || isOp(t, "]") || isOp(t, "}")) d--;
    else if (d === 0 && isKw(t, word)) {
      out.push([from, k - 1]);
      from = k + 1;
    }
  }
  out.push([from, b]);
  return out;
}

const flip = (pol) => (pol === "pos" ? "neg" : "pos");

/**
 * The condition [a, b], read with polarity `pol` ("pos": the code runs when it
 * holds, "neg": when it fails), says the receipt's product matched something:
 * an id (`id == X`, or `id ~= X` failing), a table or child lookup that found
 * it, a call given it, or a local computed from it tested for truth.
 */
function productMatched(P, a, b, pol) {
  const { code } = P.L;
  while (a < b && isOp(code[a], "(") && closeOf(code, a) === b) {
    a++;
    b--;
  }
  if (a > b) return false;
  const ors = splitTop(code, a, b, "or");
  if (ors.length > 1) return pol === "pos" ? ors.every(([x, y]) => productMatched(P, x, y, "pos")) : ors.some(([x, y]) => productMatched(P, x, y, "neg"));
  const ands = splitTop(code, a, b, "and");
  if (ands.length > 1) return pol === "pos" ? ands.some(([x, y]) => productMatched(P, x, y, "pos")) : ands.every(([x, y]) => productMatched(P, x, y, "neg"));
  if (isKw(code[a], "not")) return productMatched(P, a + 1, b, flip(pol));
  if (!hasRef(P, a, b, "ProductId")) return false;
  // a comparison at the top level
  let d = 0;
  for (let k = a; k <= b; k++) {
    const t = code[k];
    if (isOp(t, "(") || isOp(t, "[") || isOp(t, "{")) d++;
    else if (isOp(t, ")") || isOp(t, "]") || isOp(t, "}")) d--;
    else if (d === 0 && EQUALS.has(t.value) && t.type === "op") {
      const nil = isKw(code[k + 1], "nil") && k + 1 === b ? true : isKw(code[k - 1], "nil") && k - 1 === a;
      // x == nil: found when the test fails (==) or holds (~=)
      if (nil) return (t.value === "==") === (pol === "neg");
      return (t.value === "==") === (pol === "pos");
    } else if (d === 0 && t.type === "op" && COMPARE.has(t.value)) return false;
  }
  // a lookup, a call or a local computed from the product, tested for truth
  return pol === "pos";
}

// The condition [a, b] read with polarity pol says this receipt was seen before: it tests the PurchaseId and holds.
const purchaseSeen = (P, a, b, pol) => pol === "pos" && hasRef(P, a, b, "PurchaseId");

/**
 * The call at name token k as the receipt could be handed to it: {target:
 * {L, fn} | null, args, callee: [from, to], start}, where `pcall(F, ...)` and
 * `xpcall(F, h, ...)` call F. null for a call that only tests, converts or
 * logs (print, tostring, ...).
 */
function receiptCallAt(L, k, place) {
  const { code } = L;
  const name = code[k].value;
  if (!member(code, k) && SAFE_CALLS.has(name)) return null;
  const { args } = callArgs(code, k + 1);
  const start = k - receiverOf(code, k).length + 1;
  if (member(code, k) || (name !== "pcall" && name !== "xpcall")) return { target: callTarget(L, k, place), args, callee: [start, k], start };
  const f = args[0];
  if (!f) return null;
  let target = null;
  if (f[0] === f[1] && isName(code[f[0]])) {
    const fn = localFn(L, code[f[0]].value);
    target = fn ? { L, fn } : null;
  } else if (f[1] === f[0] + 2 && isName(code[f[0]]) && isOp(code[f[0] + 1], ".") && isName(code[f[1]])) {
    target = fieldFnIn(L, code[f[0]].value, code[f[1]].value, place);
  }
  return { target: target?.fn ? target : null, args: args.slice(name === "pcall" ? 1 : 2), callee: f, start };
}

// The value of the call whose expression starts at `start` (name token k) is used: bound, tested or combined, not a statement on its own.
function resultUsed(L, start, k) {
  const p = L.code[start - 1];
  return condMarks(L)[k] === 1 || isOp(p, "=") || isOp(p, "(") || isOp(p, ",") || (p?.type === "op" && EQUALS.has(p.value))
    || isKw(p, "return") || isKw(p, "not") || isKw(p, "and") || isKw(p, "or");
}

/**
 * The bodies one ProcessReceipt handler runs: its own, and those of the
 * functions it hands the receipt to (here or in a required module): any
 * `return F(...)` given the receipt, its product or its PurchaseId, and any
 * other call given the whole receipt (`local ok = Products.grant(receipt)`),
 * each with the conditions that guard that call (`outer`). A call given the
 * whole receipt whose callee tests the product is a lookup of the handler's
 * (`if not ok then return NotProcessedYet end` tests the product); one whose
 * callee this lint can't read, and whose result is used, is too, and marks
 * the handler `unfollowed` (its dispatch can't be read). Memoised on the handler.
 */
function receiptParts(H, place) {
  if (H.parts) return H.parts;
  const { code } = H.L;
  const calls = new Set();
  const rootNames = () => ({ ...receiptNames(H.L, H.fn, new Set([receiptParam(H.fn)].filter(Boolean)), new Set(), new Set(), calls), outer: [] });
  const root = rootNames();
  const parts = [root];
  H.unfollowed = false;
  for (let k = H.fn.from; k < H.fn.to && parts.length < 8; k++) {
    if (!isName(code[k]) || !isOp(code[k + 1], "(") || isKw(code[k - 1], "function")) continue;
    const call = receiptCallAt(H.L, k, place);
    if (!call) continue;
    const { target } = call;
    if (target && target.L === H.L && target.fn.from === H.fn.from) continue;
    const returned = isKw(code[call.start - 1], "return");
    const receipts = new Set();
    const products = new Set();
    const purchases = new Set();
    let whole = false;
    call.args.forEach(([a, b], i) => {
      const isReceipt = a === b && isName(code[a]) && root.receipts.has(code[a].value);
      whole ||= isReceipt;
      const p = target?.fn.params[i];
      if (!p) return;
      if (isReceipt) receipts.add(p);
      else if (fieldRef(root, a, b, "ProductId")) products.add(p);
      else if (fieldRef(root, a, b, "PurchaseId")) purchases.add(p);
    });
    if (!returned && !whole) continue;
    if (!target) {
      // not the table dispatch itself (`handler(receipt)`, pcall(handler, ...)): a function this lint can't read whose result decides
      if (!returned && resultUsed(H.L, call.start, k) && !hasRef(root, call.callee[0], call.callee[1], "ProductId")) {
        calls.add(k);
        H.unfollowed = true;
      }
      continue;
    }
    if (!receipts.size && !products.size && !purchases.size) continue;
    const part = { ...receiptNames(target.L, target.fn, receipts, products, purchases), outer: covering(H.L, k, H.fn.from, H.fn.to) };
    parts.push(part);
    if (!returned && dispatches(part)) calls.add(k);
  }
  // the locals bound to those calls are lookups too
  if (calls.size) parts[0] = rootNames();
  H.parts = parts;
  return parts;
}

// The conditions inside fn (if statements and expressions, early exits) that test the product: some do, so it dispatches by product.
function dispatches(P) {
  return condRanges(P.L, P.fn.from, P.fn.to).some(([a, b]) => hasRef(P, a, b, "ProductId"));
}

/**
 * Token k of part P is reached only through a branch that matched the
 * product: an if statement before it, in a block around it, whose `else`
 * exits and whose other branches each test the product (`if id == A then
 * ... elseif id == B then ... else return NotProcessedYet end`).
 */
function matchedBefore(P, k) {
  const { L } = P;
  const { code, st } = L;
  for (const rec of st.ifs) {
    if (rec.at < P.fn.from) continue;
    if (rec.at > k) break;
    if (rec.end >= k || !inRegion(st, st.regionOf[rec.at], k)) continue;
    const last = rec.branches[rec.branches.length - 1];
    if (last.cond || !branchExits(code, st, last)) continue;
    const open = rec.branches.filter((b) => b.cond && !branchExits(code, st, b));
    if (open.length && open.every((b) => productMatched(P, b.cond[0], b.cond[1], "pos"))) return true;
  }
  return false;
}

/** D4: PurchaseGranted handed out where no product test holds (a default or fallthrough), in any part of handler H. */
function fallthroughGrants(H, place) {
  const parts = receiptParts(H, place);
  if (!parts.some(dispatches)) return [];
  const out = [];
  const root = parts[0];
  for (const P of parts) {
    for (const k of grantSites(P.L, P.fn)) {
      const checked = covering(P.L, k, P.fn.from, P.fn.to).some(([a, b, pol]) => productMatched(P, a, b, pol) || purchaseSeen(P, a, b, pol))
        || matchedBefore(P, k)
        || P.outer.some(([a, b, pol]) => productMatched(root, a, b, pol) || purchaseSeen(root, a, b, pol));
      if (!checked) out.push({ L: P.L, line: P.L.code[k].line, fnLine: P.fn.line });
    }
  }
  return out;
}

// A handler that never grants: every return hands out NotProcessedYet (a placeholder until data loads).
function refusesAll(H) {
  const { code } = H.L;
  const inner = nestedIn(H.L, H.fn.from, H.fn.to).fns;
  let returns = 0;
  for (let k = H.fn.from; k <= H.fn.to; k++) {
    if (!isKw(code[k], "return") || inAny(inner, k)) continue;
    const end = exprEnd(code, k + 1) - 1;
    if (!(end === k + 5 && isName(code[k + 1], "Enum") && isName(code[k + 3], "ProductPurchaseDecision") && isName(code[end], "NotProcessedYet"))) return false;
    returns++;
  }
  return returns > 0;
}

// `-- lint-allow` lines of a receipt hit in L: the function it is in, the handler's first line and its assignment (when in L).
function receiptAnchors(H, L, fnLine) {
  const out = new Set();
  if (fnLine !== undefined) out.add(fnLine);
  if (H.L === L) out.add(H.fn.line);
  if (H.owner?.L === L) out.add(H.owner.line);
  return [...out];
}

/**
 * Handler H's evidence of which products it handles: the ids compared with
 * the product or keyed in the tables it looks the product up in, {ids:
 * [{id, L, line}], dynamic} where dynamic means some of it couldn't be read
 * (an id from a Value, a registry filled at runtime, a validator call), or
 * the handler doesn't dispatch by product at all.
 */
function dispatchOf(H, place) {
  if (H.dispatch) return H.dispatch;
  const ids = [];
  let dynamic = false;
  let any = false;
  const parts = receiptParts(H, place);
  const fromTable = (P, s, e, line, values = false) => {
    const t = constAt(P.L, s, e, place);
    if (!(t instanceof Map)) {
      dynamic = true;
      return;
    }
    if (t.partial) dynamic = true;
    for (const [k, v] of t) {
      const id = idOf(values ? v : k);
      if (id !== null) ids.push({ id, L: P.L, line });
      else if (!values) dynamic = true;
    }
  };
  for (const P of parts) {
    const { code } = P.L;
    const { from, to } = P.fn;
    // comparisons with the product and tables indexed by it, anywhere in the body
    for (let k = from; k <= to; k++) {
      const t = code[k];
      if (t.type === "op" && EQUALS.has(t.value)) {
        const l = operandOf(code, k, -1, from, to);
        const r = operandOf(code, k, 1, from, to);
        const lp = fieldRef(P, l[0], l[1], "ProductId");
        const rp = fieldRef(P, r[0], r[1], "ProductId");
        if (lp === rp) continue;
        const [s, e] = lp ? r : l;
        if (s === e && (isKw(code[s], "nil") || isKw(code[s], "true") || isKw(code[s], "false"))) continue;
        any = true;
        const id = idOf(constAt(P.L, s, e, place));
        if (id !== null) ids.push({ id, L: P.L, line: t.line });
        else dynamic = true;
      } else if (isOp(t, "[") && (isName(code[k - 1]) || isOp(code[k - 1], "]") || isOp(code[k - 1], ")"))) {
        const c = closeOf(code, k);
        if (!fieldRef(P, k + 1, c - 1, "ProductId")) continue;
        any = true;
        fromTable(P, k - receiverOf(code, k - 1).length, k - 1, t.line);
      }
    }
    // calls given the product, in a condition or a lookup: table.find(IDS, id) reads, a validator doesn't
    const ranges = conditionsIn(P.L, from, to);
    for (const a of P.L.ctx.assigns) if (!a.field && P.lookups.has(a.name) && a.at >= from && a.at <= to && a.to >= a.from) ranges.push([a.from, a.to]);
    for (const [a, b] of ranges) {
      for (let k = a + 1; k <= b; k++) {
        if (!isOp(code[k], "(") || !isName(code[k - 1])) continue;
        const { args } = callArgs(code, k);
        if (!args.some(([x, y]) => fieldRef(P, x, y, "ProductId"))) continue;
        const name = code[k - 1].value;
        if (SAFE_CALLS.has(name) && !member(code, k - 1)) continue; // tostring(id), print(id)
        any = true;
        if (name === "find" && isName(code[k - 3], "table") && args[0]) fromTable(P, args[0][0], args[0][1], code[k].line, true);
        else dynamic = true;
      }
    }
  }
  if (!any || H.unfollowed) dynamic = true;
  H.dispatch = { ids, dynamic };
  return H.dispatch;
}

/**
 * Every ProcessReceipt handler of the place, {L, fn, owner, context}: the
 * function each assignment names (through one hop of delegation), and
 * receipt-named functions that hand out PurchaseGranted whose assignment this
 * lint couldn't follow. Each function once: a function a handler hands the
 * receipt to is read as its part (with the handler's guards), and one that
 * code this lint reads calls is a delegate whose guards are in its caller,
 * so neither is a handler of its own.
 */
function receiptHandlers(place) {
  if (place.receiptHandlers) return place.receiptHandlers;
  const out = [];
  const seen = new Map();
  const mark = (L, fn) => {
    if (!seen.has(L)) seen.set(L, new Set());
    const had = seen.get(L).has(fn.from);
    seen.get(L).add(fn.from);
    return !had;
  };
  const add = (h, owner, context) => {
    if (mark(h.L, h.fn)) out.push({ L: h.L, fn: h.fn, owner, context });
  };
  for (const o of receiptOwners(place)) {
    let h = receiptFnAt(o.L, o.at, place);
    if (h?.fn) h = delegateOf(h, place) ?? h;
    o.handler = h?.fn ? h : null;
    if (o.handler) add(o.handler, o, o.context);
  }
  for (const H of out) for (const P of receiptParts(H, place).slice(1)) mark(P.L, P.fn);
  for (const L of place.scripts) {
    const named = [...L.ctx.defs].concat([...fieldFns(L)].map(([key, d]) => [key, d.at]));
    for (const [name, at] of named) {
      if (!/receipt/i.test(name)) continue;
      const fn = fnOf(L.code, at);
      if (!fn || seen.get(L)?.has(fn.from) || !grantSites(L, fn).length || calledInPlace(place, L, fn)) continue;
      add({ L, fn }, null, contextOf(place, L));
    }
  }
  place.receiptHandlers = out;
  return out;
}

// Some script this lint reads calls fn of L by a receipt-named name (`Ledger.recordReceipt(receipt, ...)`).
function calledInPlace(place, L, fn) {
  if (!place.receiptCalls) {
    const calls = new Map();
    for (const S of place.scripts) {
      const { code } = S;
      for (let k = 1; k < code.length - 1; k++) {
        if (!isName(code[k]) || !isOp(code[k + 1], "(") || isKw(code[k - 1], "function") || !/receipt/i.test(code[k].value)) continue;
        const target = callTarget(S, k, place);
        if (!target?.fn || (target.L === S && target.fn.from <= k && k <= target.fn.to)) continue; // a call of itself
        if (!calls.has(target.L)) calls.set(target.L, new Set());
        calls.get(target.L).add(target.fn.from);
      }
    }
    place.receiptCalls = calls;
  }
  return place.receiptCalls.get(L)?.has(fn.from) ?? false;
}

// The condition ranges in [lo, hi]: if statements and expressions, early exits and asserts.
function condRanges(L, lo, hi) {
  const out = conditionsIn(L, lo, hi);
  for (const rec of L.st.ifexprs) if (rec.at >= lo && rec.at <= hi) for (const b of rec.branches) if (b.cond) out.push(b.cond);
  return out;
}

/**
 * The arguments of a data store call at its name token k: `X:Op(a, b)`,
 * `pcall(X.Op, X, a, b)`, `xpcall(X.Op, h, X, a, b)` or `X.Op(X, a, b)` all
 * give [a, b]; null when k isn't such a call.
 */
function dsArgs(L, k) {
  const { code, ctx } = L;
  if (isOp(code[k - 1], ":") && isOp(code[k + 1], "(")) return callArgs(code, k + 1).args;
  if (!isOp(code[k - 1], ".")) return null;
  if (isOp(code[k + 1], "(")) return callArgs(code, k + 1).args.slice(1);
  const e = ctx.parenOpen[k];
  if (!(e > 0) || !isName(code[e - 1]) || member(code, e - 1) || !/^x?pcall$/.test(code[e - 1].value)) return null;
  const args = callArgs(code, e).args;
  if (!args[0] || args[0][1] !== k) return null;
  return args.slice(code[e - 1].value === "pcall" ? 2 : 3);
}

// [a, b] reads the PurchaseId: the receipt's field, or a local holding it (or a key or lookup built from it), not a write's result.
function readsPurchase(P, a, b) {
  const { code, ctx } = P.L;
  for (let k = a; k <= b; k++) {
    const t = code[k];
    if (!isName(t) || member(code, k)) continue;
    if (P.receipts.has(t.value) && isOp(code[k + 1], ".") && isName(code[k + 2], "PurchaseId")) return true;
    if (!P.purchases.has(t.value) || ctx.declAt.has(k)) continue;
    const bound = ctx.assigns.find((x) => !x.field && x.name === t.value && x.to >= x.from && x.at >= P.fn.from && x.at <= P.fn.to);
    const written = bound && code.slice(bound.from, bound.to + 1).some((x) => isName(x) && (DS_WRITES.has(x.value) || x.value === "pcall" || x.value === "xpcall"));
    if (!written) return true;
  }
  return false;
}

// [a, b] (a function given as an argument) mentions the receipt or its PurchaseId.
const mentionsReceipt = (P, a, b) => hasRef(P, a, b, "PurchaseId") || P.L.code.slice(a, b + 1).some((t) => isName(t) && P.receipts.has(t.value));

/**
 * D3's evidence for handler H: is the PurchaseId checked against saved data
 * and saved before PurchaseGranted? {checked, persisted, saved, memory: {L,
 * line} | null}: checked when a condition reads it, or a GetAsync (or an
 * UpdateAsync whose transform reads the stored value) is given it. Read in
 * its parts and the functions they call here (two levels): those given the
 * receipt, its PurchaseId, or a function that mentions them (a data
 * wrapper's transform), and save-named ones.
 */
function receiptRecord(H, place) {
  const scopes = receiptParts(H, place).map((P) => ({ P, depth: 0 }));
  const out = { checked: false, persisted: false, saved: false, memory: null };
  const seen = new Set();
  for (let i = 0; i < scopes.length && i < 24; i++) {
    const { P, depth } = scopes[i];
    const key = `${P.L.path}#${P.L.ordinal ?? ""}:${P.fn.from}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { code } = P.L;
    if (!out.checked && condRanges(P.L, P.fn.from, P.fn.to).some(([a, b]) => readsPurchase(P, a, b))) out.checked = true;
    for (let k = P.fn.from; k <= P.fn.to; k++) {
      const t = code[k];
      if (!isName(t)) continue;
      const ds = DS_OPS.has(t.value) ? dsArgs(P.L, k) : null;
      if (ds) {
        if (ds.some(([a, b]) => hasRef(P, a, b, "PurchaseId"))) {
          out.persisted = true;
          if (t.value === "GetAsync" || (t.value === "UpdateAsync" && readsOld(P.L, k))) out.checked = true;
        }
        if (DS_WRITES.has(t.value)) out.saved = true;
      } else if (isOp(code[k + 1], "(") && member(code, k) && SAVE_CALL.test(t.value)) out.saved = true;
      if (isOp(code[k + 1], "(") && !isKw(code[k - 1], "function") && depth < 2) {
        // a function of the place given the receipt or its PurchaseId: read its body too
        const call = receiptCallAt(P.L, k, place);
        const target = call?.target;
        if (target) {
          const receipts = new Set();
          const purchases = new Set();
          let closure = false;
          call.args.forEach(([a, b], j) => {
            if (isKw(code[a], "function") && mentionsReceipt(P, a, b)) closure = true;
            const p = target.fn.params[j];
            if (!p) return;
            if (a === b && isName(code[a]) && P.receipts.has(code[a].value)) receipts.add(p);
            else if (fieldRef(P, a, b, "PurchaseId")) purchases.add(p);
          });
          if (receipts.size || purchases.size || closure || /^save/i.test(t.value)) {
            scopes.push({ P: { ...receiptNames(target.L, target.fn, receipts, new Set(), purchases), outer: [] }, depth: depth + 1 });
          }
        }
      }
      // where the PurchaseId is kept: a table keyed by it, table.insert/find on a list, a data call given it
      if (!fieldRef(P, k, k, "PurchaseId") && !(P.receipts.has(t.value) && isName(code[k + 2], "PurchaseId") && isOp(code[k + 1], "."))) continue;
      if (member(code, k)) continue;
      const kept = keptIn(P, k, place);
      if (kept === "persisted") out.persisted = true;
      else if (kept && !out.memory) out.memory = kept;
    }
  }
  return out;
}

// Where the PurchaseId at token k is kept: "persisted" (saved data, or a data
// call), {L, line} of an in-memory table bound to `{}` that is never saved,
// or null (neither). A name is followed through its one binding, two hops
// (`seen = log:Get({})`, `log = DataStore2("receipts", player)`).
function keptIn(P, k, place) {
  const { L } = P;
  const { code, ctx } = L;
  const classify = (recv, depth = 0) => {
    const root = recv[0];
    if (!isName(root)) return null;
    const a = ctx.assigns.find((x) => !x.field && x.name === root.value && x.to >= x.from);
    if (a && ctx.binds.get(root.value) === 1 && isOp(code[a.from], "{") && closeOf(code, a.from) === a.to && a.to - a.from < 2) {
      // a session cache (`sessionData[player].Purchases[id]`, `Profiles[player].Data...`) whose entries are saved
      return savedTable(L, root.value) ? "persisted" : { L, line: a.line };
    }
    if (recv.some((x) => (isName(x) || x.type === "string") && PERSIST_WORD.test(x.type === "string" ? stringBody(x) : x.value))) return "persisted";
    if (a && depth < 2 && ctx.binds.get(root.value) === 1) return classify(code.slice(a.from, a.to + 1), depth + 1);
    return null;
  };
  let e = ctx.enclosing[k];
  if (e > 0 && isOp(code[e], "[") && (isName(code[e - 1]) || isOp(code[e - 1], "]"))) return classify(receiverOf(code, e - 1));
  e = ctx.parenOpen[k];
  if (e > 1 && isName(code[e - 1])) {
    const name = code[e - 1].value;
    const lib = isOp(code[e - 2], ".") && isName(code[e - 3]) ? code[e - 3].value : null;
    if (lib === "table" && (name === "insert" || name === "find")) {
      const first = callArgs(code, e).args[0];
      return first ? classify(code.slice(first[0], first[1] + 1)) : null;
    }
    // pcall(store.SetAsync, store, key, ...)
    const first = /^x?pcall$/.test(name) && !member(code, e - 1) ? callArgs(code, e).args[0] : null;
    if (first && isOp(code[first[1] - 1], ".") && DS_OPS.has(code[first[1]]?.value)) return "persisted";
    if (DS_OPS.has(name) || (member(code, e - 1) && callTarget(L, e - 1, place) === null && PERSIST_WORD.test(`${name} ${receiverOf(code, e - 3).map((x) => x.value).join(" ")}`))) return "persisted";
  }
  return null;
}

/**
 * An entry of the table `name` reaches saved data: it sits in a data store
 * write's arguments (its transform's body included), or a Save call is made
 * on it (`T[player]:Save()`); through one local bound to an entry too
 * (`local data = T[player]` ... `store:SetAsync(key, data)`).
 */
function savedTable(L, name, depth = 0) {
  const memoKey = `savedTable:${name}`;
  if (depth === 0 && L.memo.has(memoKey)) return L.memo.get(memoKey);
  const { code, ctx } = L;
  let out = false;
  for (let k = 0; k < code.length && !out; k++) {
    if (!isName(code[k], name) || member(code, k) || ctx.declAt.has(k)) continue;
    for (let j = k + 1; j < code.length;) {
      if (isOp(code[j], "[")) j = closeOf(code, j) + 1;
      else if ((isOp(code[j], ".") || isOp(code[j], ":")) && isName(code[j + 1])) {
        if (isOp(code[j], ":") && SAVE_CALL.test(code[j + 1].value) && isOp(code[j + 2], "(")) out = true;
        j += 2;
      } else break;
    }
    for (let e = ctx.parenOpen[k]; e > 0 && !out; e = ctx.parenOpen[e]) {
      if (isName(code[e - 1]) && member(code, e - 1) && (DS_WRITES.has(code[e - 1].value) || SAVE_CALL.test(code[e - 1].value))) out = true;
    }
    if (!out && depth === 0) {
      const a = ctx.assigns.find((x) => !x.field && x.from === k && x.to >= x.from && x.name !== name);
      if (a && savedTable(L, a.name, 1)) out = true;
    }
  }
  if (depth === 0) L.memo.set(memoKey, out);
  return out;
}

// The place uses a session-locked data library, or writes a lock field through UpdateAsync.
function sessionLocked(place) {
  if (place.sessionLocked === undefined) {
    place.sessionLocked = place.scripts.some((L) => L.code.some((t) => isName(t) && SESSION_NAMES.has(t.value)) || lockWrites(L));
  }
  return place.sessionLocked;
}

// An UpdateAsync whose transform writes a lock field (`data.SessionLock = ...`, `old.LockedBy = game.JobId`).
function lockWrites(L) {
  const { code } = L;
  for (let k = 2; k < code.length - 2; k++) {
    if (!isName(code[k], "UpdateAsync") || !isOp(code[k + 1], "(")) continue;
    const t = callArgs(code, k + 1).args[1];
    if (!t || !isKw(code[t[0]], "function")) continue;
    const fn = fnOf(code, t[0]);
    if (!fn) continue;
    for (const a of L.assignments) {
      if (a.at < fn.from || a.at > fn.to) continue;
      const last = code[a.target[1]];
      if ((isName(last) && LOCK_FIELD.test(last.value)) || (last?.type === "string" && LOCK_FIELD.test(stringBody(last)))) return true;
      for (let j = a.value[0]; j <= a.value[1]; j++) if (isName(code[j], "JobId")) return true;
    }
  }
  return false;
}

// ── the prompts and the map ──

/** Every PromptProductPurchase in the place: [{L, line, id}] (id null when it can't be read). */
function promptsOf(place) {
  if (!place.prompts) {
    const out = [];
    for (const L of place.scripts) {
      const { code } = L;
      for (let k = 2; k < code.length - 1; k++) {
        if (!isName(code[k], "PromptProductPurchase") || !isOp(code[k - 1], ":") || !isOp(code[k + 1], "(")) continue;
        const arg = callArgs(code, k + 1).args[1];
        out.push({ L, line: code[k].line, id: arg ? idOf(constAt(L, arg[0], arg[1], place)) : null });
      }
    }
    place.prompts = out;
  }
  return place.prompts;
}

/**
 * receipt_map: the handlers (every ProcessReceipt assignment; `context`
 * when it isn't a server one), the products prompted and handled (by ids
 * this lint can read), and the prompted ids no handler that may run handles.
 * When a handler's dispatch can't be read, `dynamic` and those ids go under
 * `unresolved` instead; so they do, with `partial`, when no running owner was
 * read and the scan didn't read the whole place (the owner may be in what it
 * left out). A handler that only ever returns NotProcessedYet (a placeholder)
 * handles nothing. Memoised on the place.
 */
function receiptMap(place) {
  if (place.receiptMap) return place.receiptMap;
  const owners = receiptOwners(place);
  const handlers = receiptHandlers(place);
  const running = handlers.filter((h) => MAY_RUN.has(h.context) && !clientClass(h.L) && !refusesAll(h));
  const runningOwners = owners.filter(mayRun);
  const handled = [];
  let dynamic = runningOwners.some((o) => !o.handler);
  for (const h of running) {
    const d = dispatchOf(h, place);
    if (d.dynamic) dynamic = true;
    for (const x of d.ids) if (!handled.some((y) => y.id === x.id && y.L === x.L && y.line === x.line)) handled.push(x);
  }
  const blind = !runningOwners.length && place.partial === true;
  const prompted = promptsOf(place).filter((p) => p.id !== null);
  const handledIds = new Set(handled.map((x) => x.id));
  const missing = [...new Set(prompted.map((p) => p.id))].filter((id) => !handledIds.has(id));
  const map = {
    handlers: owners.map((o) => ({ ...whereOf(o.L, o.line), ...(o.context === "server" ? {} : { context: o.context }) })),
    prompted: prompted.map((p) => ({ id: p.id, ...whereOf(p.L, p.line) })),
    handled: handled.map((x) => ({ id: x.id, ...whereOf(x.L, x.line) })),
    unhandled: dynamic || blind ? [] : missing,
  };
  if (dynamic) map.dynamic = true;
  if (blind) map.partial = true;
  if ((dynamic || blind) && missing.length) map.unresolved = missing;
  place.receiptMap = map;
  place.runningOwners = runningOwners;
  return map;
}

// ── data stores ──

/**
 * The data stores a script opens: [{name, kind, line, k, target, sites: [{op, k, line}]}],
 * the ops being the calls made on the variable it is bound to (or on the call itself).
 */
function storesOf(L) {
  if (L.stores) return L.stores;
  const { code } = L;
  const out = [];
  for (let k = 2; k < code.length - 1; k++) {
    const t = code[k];
    if (!isName(t) || !isOp(code[k - 1], ":") || !isOp(code[k + 1], "(")) continue;
    const kind = t.value === "GetDataStore" ? "standard" : t.value === "GetOrderedDataStore" ? "ordered" : null;
    if (!kind) continue;
    const { close, args } = callArgs(code, k + 1);
    const arg = args[0];
    const v = arg ? constAt(L, arg[0], arg[1], null) : null;
    const name = typeof v === "string" ? v : arg ? excerptOf(textOf(L, arg[0], arg[1])) : "?";
    const start = k - receiverOf(code, k - 2).length - 1;
    const asg = assignmentAt(L, k, "value");
    let target = null;
    if (asg && asg.value[0] === start && asg.value[1] === close) {
      // `local store: DataStore = ...`: the name before the type
      const [s, e] = asg.target;
      target = (isKw(code[s - 1], "local") || isName(code[s - 1], "const")) && isOp(code[s + 1], ":") ? code[s].value : textOf(L, s, e);
    }
    out.push({ name, kind, line: t.line, k, close, target, sites: [] });
  }
  if (out.length) {
    for (let k = 2; k < code.length - 1; k++) {
      const t = code[k];
      if (!isName(t) || !DS_OPS.has(t.value) || !(isOp(code[k - 1], ":") || isOp(code[k - 1], "."))) continue;
      const recv = receiverOf(code, k - 2);
      const recvStart = k - 1 - recv.length;
      const text = textOf(L, recvStart, k - 2);
      const store = out.find((s) => (s.target !== null && s.target === text) || (s.k > recvStart && s.close === k - 2));
      if (store) store.sites.push({ op: t.value, k, line: t.line });
    }
  }
  L.stores = out;
  return out;
}

// The transform of the UpdateAsync at k, with its stored-value parameter: {fn, p}, or null.
function transformOf(L, k) {
  const { code } = L;
  const t = dsArgs(L, k)?.[1];
  if (!t) return null;
  const fn = isKw(code[t[0]], "function") ? fnOf(code, t[0]) : t[0] === t[1] && isName(code[t[0]]) ? localFn(L, code[t[0]].value) : null;
  const p = fn?.params[0];
  return p ? { fn, p } : null;
}

// The UpdateAsync at k reads the stored value: its transform uses its first parameter.
function readsOld(L, k) {
  const tr = transformOf(L, k);
  if (!tr) return false;
  const { code } = L;
  for (let j = tr.fn.from; j < tr.fn.to; j++) if (isName(code[j], tr.p) && !member(code, j)) return true;
  return false;
}

// The UpdateAsync at k adds to the stored value (`return (old or 0) + n`), not just compares with it (`math.max(old or 0, best)`).
function accumulates(L, k) {
  const tr = transformOf(L, k);
  if (!tr) return false;
  const { code } = L;
  const inner = nestedIn(L, tr.fn.from, tr.fn.to).fns;
  // names bound in the transform to arithmetic on the stored value: `local new = (old or 0) + n`
  const sums = new Set([tr.p]);
  const arith = (a, b) => {
    let math = false;
    let old = false;
    for (let j = a; j <= b; j++) {
      if (code[j].type === "op" && (code[j].value === "+" || code[j].value === "-" || code[j].value === "*")) math = true;
      if (isName(code[j]) && !member(code, j) && sums.has(code[j].value)) old = true;
    }
    return math && old;
  };
  for (const a of L.ctx.assigns) if (!a.field && a.at > tr.fn.from && a.at < tr.fn.to && a.to >= a.from && arith(a.from, a.to)) sums.add(a.name);
  for (let j = tr.fn.from; j < tr.fn.to; j++) {
    if (!isKw(code[j], "return") || inAny(inner, j)) continue;
    const end = exprEnd(code, j + 1) - 1;
    if (end < j + 1) continue;
    if (arith(j + 1, end) || (end === j + 1 && isName(code[end]) && sums.has(code[end].value) && code[end].value !== tr.p)) return true;
  }
  return false;
}

// The GetAsync at k is only compared with (`if old == nil or t < old then best:SetAsync(...)`): its result names are used only next to a comparison.
function comparedOnly(L, k) {
  const { code, ctx } = L;
  const names = [];
  for (const a of ctx.assigns) {
    if (a.field) continue;
    const first = a.to >= a.from ? a : ctx.assigns.find((b) => !b.field && b.line === a.line && b.at < a.at && b.to >= b.from);
    if (!first || k < first.from || k > first.to) continue;
    // `local ok, old = pcall(...)`: ok is the call's success, old the value
    if (a.to >= a.from && /^x?pcall$/.test(code[a.from]?.value ?? "")) continue;
    names.push(a.name);
  }
  if (!names.length) return false;
  for (let j = 0; j < code.length; j++) {
    if (!isName(code[j]) || !names.includes(code[j].value) || member(code, j) || ctx.declAt.has(j)) continue;
    const near = [code[j - 1], code[j + 1]];
    if (!near.some((t) => t?.type === "op" && (COMPARE.has(t.value) || EQUALS.has(t.value)))) return false;
  }
  return true;
}

/**
 * D6: an OrderedDataStore the script reads player state back from: a
 * GetAsync used as a value (not just compared before a SetAsync), or one it
 * keeps a count in: an IncrementAsync, or an UpdateAsync that adds to the
 * stored value (not a keep-the-best mirror). A count is low when the script
 * also writes a standard store, which may hold the same state (the ordered
 * one a mirror kept from it).
 */
function orderedAsMain(L) {
  const out = [];
  const stores = storesOf(L);
  const written = stores.some((s) => s.kind === "standard" && s.sites.some((x) => DS_WRITES.has(x.op)));
  for (const s of stores) {
    if (s.kind !== "ordered") continue;
    const read = s.sites.find((x) => x.op === "GetAsync" && !comparedOnly(L, x.k));
    const count = s.sites.find((x) => x.op === "IncrementAsync" || (x.op === "UpdateAsync" && accumulates(L, x.k)));
    if (read) out.push({ line: s.line, related: [whereOf(L, read.line)] });
    else if (count) out.push({ line: s.line, related: [whereOf(L, count.line)], ...(written ? { severity: "low" } : {}) });
  }
  return out;
}

// The function ranges a script's saves run on: PlayerRemoving and BindToClose
// handlers, and the functions of this source they call (with the conditions
// around that call). [{from, to, cover}].
function savePaths(L) {
  if (L.savePaths) return L.savePaths;
  const { code } = L;
  const out = [];
  const handlerAt = (k) => {
    if (isKw(code[k], "function")) return fnOf(code, k);
    if (isName(code[k]) && !isOp(code[k + 1], ".") && !isOp(code[k + 1], ":")) return localFn(L, code[k].value);
    return null;
  };
  for (let k = 2; k < code.length - 4; k++) {
    let fn = null;
    if (isName(code[k], "PlayerRemoving") && isOp(code[k + 1], ":") && CONNECTS.has(code[k + 2]?.value) && isOp(code[k + 3], "(")) fn = handlerAt(k + 4);
    else if (isName(code[k], "BindToClose") && isOp(code[k - 1], ":") && isOp(code[k + 1], "(")) fn = handlerAt(k + 2);
    if (!fn) continue;
    out.push({ from: fn.from, to: fn.to, cover: [] });
    for (let j = fn.from; j < fn.to; j++) {
      if (!isName(code[j]) || !isOp(code[j + 1], "(") || isKw(code[j - 1], "function")) continue;
      const callee = calleeFn(L, j);
      if (callee && callee.from !== fn.from) out.push({ from: callee.from, to: callee.to, cover: covering(L, j, fn.from, fn.to) });
    }
  }
  L.savePaths = out;
  return out;
}

// A loaded flag tested in [a, b]: a name, field or attribute that says loaded, ready, ok or failed.
function loadFlagIn(L, a, b, depth = 0) {
  const { code } = L;
  for (let k = a; k <= b; k++) {
    const t = code[k];
    if (isName(t) && words(t.value).some((w) => LOADED_WORD.test(w))) return true;
    if (t.type === "string" && words(stringBody(t)).some((w) => LOADED_WORD.test(w))) return true;
    if (isName(t) && !member(code, k) && filledOnLoad(L, t.value)) return true;
    // `local data = loaded[player]` ... `if not data`: the binding the name reads says it
    const r = depth === 0 && isName(t) && !member(code, k) ? boundRangeAt(L, t.value, k) ?? boundRange(L, t.value) : null;
    if (r && loadFlagIn(L, r[0], r[1], 1)) return true;
  }
  return false;
}

/**
 * `name` (a session table or a flag) is set only once a load succeeded: every
 * write to it but a clear (`= nil`, `= false`, the first `= {}`) runs under a
 * test of a load's pcall result (`local ok, saved = pcall(... GetAsync ...)`,
 * then `if not ok then player:Kick() return end`, or `if ok then ... end`).
 */
function filledOnLoad(L, name) {
  const memoKey = `filledOnLoad:${name}`;
  if (L.memo.has(memoKey)) return L.memo.get(memoKey);
  const { code, ctx } = L;
  if (!L.loadOks) {
    // the success names of pcall'd loads
    L.loadOks = new Set(ctx.assigns.filter((a) => !a.field && a.to > a.from && /^x?pcall$/.test(code[a.from].value) && isName(code[a.from]) && !member(code, a.from)
      && code.slice(a.from, a.to + 1).some((t) => isName(t) && (t.value === "GetAsync" || t.value === "UpdateAsync"))).map((a) => a.name));
  }
  let writes = 0;
  let out = L.loadOks.size > 0;
  for (const a of L.assignments) {
    if (!out) break;
    const [s, e] = a.target;
    if (!isName(code[s], name) || member(code, s) || a.op !== "=") continue;
    const v = code[a.value[0]];
    const cleared = a.value[0] === a.value[1] && (isKw(v, "nil") || isKw(v, "false"));
    const fresh = s === e && isOp(v, "{") && closeOf(code, a.value[0]) === a.value[1] && a.value[1] - a.value[0] < 2;
    if (cleared || fresh) continue;
    writes++;
    const guarded = covering(L, a.at, 0, code.length - 1).some(([c0, c1]) => code.slice(c0, c1 + 1).some((t) => isName(t) && L.loadOks.has(t.value)));
    if (!guarded) out = false;
  }
  out = out && writes > 0;
  L.memo.set(memoKey, out);
  return out;
}

/** D7: a save on the leave or shutdown path of a script that loads, with no loaded flag tested before it. */
function unguardedSaves(L) {
  const stores = storesOf(L).filter((s) => s.kind === "standard");
  // it loads: a GetAsync, or an UpdateAsync whose transform reads what was stored
  if (!stores.some((s) => s.sites.some((x) => x.op === "GetAsync" || (x.op === "UpdateAsync" && readsOld(L, x.k))))) return [];
  const paths = savePaths(L);
  if (!paths.length) return [];
  const out = [];
  for (const s of stores) {
    for (const x of s.sites) {
      if (x.op !== "SetAsync" && x.op !== "UpdateAsync") continue;
      const path = paths.find((p) => p.from <= x.k && x.k <= p.to);
      if (!path) continue;
      const conds = [...covering(L, x.k, path.from, path.to), ...path.cover];
      if (conds.some(([a, b]) => loadFlagIn(L, a, b))) continue;
      out.push({ line: x.line });
    }
  }
  return out;
}

/** The BindToClose callbacks of a script: [{fn, line}]. */
function closeHandlers(L) {
  const { code } = L;
  const out = [];
  for (let k = 2; k < code.length - 2; k++) {
    if (!isName(code[k], "BindToClose") || !isOp(code[k - 1], ":") || !isOp(code[k + 1], "(")) continue;
    const h = code[k + 2];
    const fn = isKw(h, "function") ? fnOf(code, k + 2) : isName(h) ? localFn(L, h.value) : null;
    if (fn) out.push({ fn, line: code[k].line });
  }
  return out;
}

// The body of the loop whose `for` is at k: [from, to], or null.
function loopBody(L, k) {
  const { code, st } = L;
  let d = k + 1;
  while (d < code.length && !isKw(code[d], "do")) d++;
  const r = st.regions[st.regionOf[d + 1]];
  return r && d < code.length ? { from: d + 1, to: r.to, head: [k + 1, d - 1] } : null;
}

// The ranges in [from, to] that a `return` or `break` there doesn't leave
// [from, to] from: nested function bodies (both) and nested loops (break).
function nestedIn(L, from, to) {
  const { code } = L;
  const fns = [];
  const loops = [];
  for (let k = from; k <= to; k++) {
    if (isKw(code[k], "function")) {
      const fn = fnOf(code, k);
      if (fn) fns.push([fn.from, fn.to]);
    } else if (isKw(code[k], "for") || isKw(code[k], "while")) {
      const b = loopBody(L, k);
      if (b) loops.push([b.from, b.to]);
    } else if (isKw(code[k], "repeat")) {
      const r = L.st.regions[L.st.regionOf[k + 1]];
      if (r) loops.push([r.from, r.to]);
    }
  }
  return { fns, loops };
}

const inAny = (ranges, k) => ranges.some(([a, b]) => a <= k && k <= b);

/** D8: return or break in BindToClose's player loop (high); saves spawned in BindToClose with nothing waiting for them (medium). */
function shutdownSaves(L) {
  const { code } = L;
  const out = [];
  for (const { fn } of closeHandlers(L)) {
    const inner = nestedIn(L, fn.from, fn.to);
    const loops = []; // the player loops found, so a loop inside one isn't read twice
    for (let k = fn.from; k < fn.to; k++) {
      if (!isKw(code[k], "for") || inAny(inner.fns, k) || inAny(loops, k)) continue;
      const body = loopBody(L, k);
      if (!body) continue;
      if (!playerLoop(L, code.slice(body.head[0], body.head[1] + 1), body)) continue;
      loops.push([body.from, body.to]);
      const nested = nestedIn(L, body.from, body.to);
      for (let j = body.from; j <= body.to; j++) {
        if (inAny(nested.fns, j)) continue;
        if (isKw(code[j], "return") || (isKw(code[j], "break") && !inAny(nested.loops, j))) out.push({ line: code[j].line });
      }
    }
    // saves started on another thread: task.spawn(save, p), coroutine.wrap(function() ... end)()
    const spawns = [];
    const spawned = new Set(); // the local functions started, which aren't what waits
    for (let k = fn.from; k < fn.to; k++) {
      const t = code[k];
      if (!isName(t) || !isOp(code[k + 1], "(")) continue;
      const lib = isOp(code[k - 1], ".") && isName(code[k - 2]) ? code[k - 2].value : null;
      if (!(lib && SPAWN_CALLS[lib]?.has(t.value)) && !(t.value === "spawn" && !member(code, k))) continue;
      const arg = callArgs(code, k + 1).args[0];
      if (!arg) continue;
      const body = isKw(code[arg[0]], "function") ? fnOf(code, arg[0]) : arg[0] === arg[1] && isName(code[arg[0]]) ? localFn(L, code[arg[0]].value) : null;
      // a save named by itself or as a field (`task.spawn(save, p)`, `task.spawn(DataManager.Save, p)`)
      const last = code[arg[1]];
      const named = isName(last) && /save/i.test(last.value) && (arg[0] === arg[1] || (arg[1] === arg[0] + 2 && isName(code[arg[0]]) && isOp(code[arg[0] + 1], ".")));
      if (named || (body && savesIn(L, body.from, body.to))) {
        spawns.push(k);
        if (arg[0] === arg[1] && isName(last)) spawned.add(last.value);
      }
    }
    if (spawns.length && !waitsAfter(L, spawns[0], fn.to, inner.fns, spawned)) out.push({ line: code[spawns[0]].line, severity: "medium", hint: D8_SPAWN_HINT });
  }
  return out;
}

// [from, to] saves: a data store write, a Save call, or a call of a save-named function.
function savesIn(L, from, to) {
  const { code } = L;
  for (let k = from; k <= to; k++) {
    const t = code[k];
    if (!isName(t) || !isOp(code[k + 1], "(")) continue;
    if (DS_WRITES.has(t.value) || SAVE_CALL.test(t.value) || /^save/i.test(t.value)) return true;
  }
  return false;
}

// Something after token k (up to `to`, outside the functions in `skip`, the
// spawned ones) waits: a promise's await or Promise.all, an event's :Wait(),
// or a wait in a loop that starts after k (polling a counter).
function waitsAfter(L, k, to, skip, spawned = new Set(), depth = 0) {
  const { code } = L;
  for (let j = k; j < to; j++) {
    const t = code[j];
    if (!isName(t) || !isOp(code[j + 1], "(") || inAny(skip, j)) continue;
    if (!WAIT_CALLS.has(t.value)) {
      // a local function called after the spawns that waits (`waitForSaves()`): one hop
      if (depth > 0 || member(code, j) || isKw(code[j - 1], "function") || spawned.has(t.value)) continue;
      const fn = localFn(L, t.value);
      if (fn && !(fn.from <= k && k <= fn.to) && waitsAfter(L, fn.from, fn.to, [], spawned, 1)) return true;
      continue;
    }
    if (!member(code, j) && t.value !== "wait") continue;
    if (t.value === "wait" ? inLoop(L, j, k) : t.value !== "Wait" || isOp(code[j - 1], ":")) return true;
  }
  return false;
}

/**
 * A BindToClose loop over every player: a generic for whose head names the
 * players (GetPlayers, a player-named variable or table), or one over saved
 * data keyed by player (`for userId, data in Cache do`) whose body saves. A
 * numeric for counts, so a name in its bounds doesn't make it one, unless
 * it counts players (`for i = 1, #players do`).
 */
function playerLoop(L, head, body) {
  const at = head.findIndex((t) => isKw(t, "in"));
  if (at < 0) return head.some((t, i) => isOp(t, "#") && isName(head[i + 1]) && (PLAYER_LOOP.test(head[i + 1].value) || isName(head[i + 3], "GetPlayers")));
  if (head.some((t) => isName(t) && (t.value === "GetPlayers" || PLAYER_LOOP.test(t.value)))) return true;
  return head.some((t) => isName(t) && DATA_LOOP.test(t.value)) && savesIn(L, body.from, body.to);
}

// Token j sits in a loop that starts after token k.
function inLoop(L, j, k) {
  const { code } = L;
  for (let i = k; i < j; i++) {
    if (isKw(code[i], "while") || isKw(code[i], "for")) {
      const b = loopBody(L, i);
      if (b && b.from <= j && j <= b.to) return true;
    } else if (isKw(code[i], "repeat")) {
      const r = L.st.regions[L.st.regionOf[i + 1]];
      if (r && r.from <= j && j <= r.to) return true;
    }
  }
  return false;
}

// The innermost function of this source around k, local or a table's field: {name, field}, or null.
function enclosingFnName(L, k) {
  const { code } = L;
  let best = null;
  for (const [name, at] of L.ctx.defs) {
    const fn = fnOf(code, at);
    if (fn && fn.from <= k && k <= fn.to && (!best || fn.from > best.from)) best = { name, field: false, from: fn.from };
  }
  for (const [key, d] of fieldFns(L)) {
    const fn = fnOf(code, d.at);
    if (fn && fn.from <= k && k <= fn.to && (!best || fn.from > best.from)) best = { name: key.slice(key.indexOf(".") + 1), field: true, from: fn.from };
  }
  return best;
}

// The call at name token k runs a function of this source that pcalls a function it is given (`withRetries(label, callback)`).
function pcallsParam(L, k) {
  const fn = calleeFn(L, k);
  if (!fn?.params.length) return false;
  const { code } = L;
  for (let j = fn.from; j < fn.to; j++) {
    if (!isName(code[j]) || !/^x?pcall$/.test(code[j].value) || member(code, j) || !isOp(code[j + 1], "(")) continue;
    const first = callArgs(code, j + 1).args[0];
    if (first && first[0] === first[1] && isName(code[first[0]]) && fn.params.includes(code[first[0]].value)) return true;
  }
  return false;
}

// The call at name token k protects what it runs: pcall, xpcall, a retry helper by name, or a function of this source that pcalls its callback.
const protects = (L, k) => PROTECT_CALL.test(L.code[k].value) || pcallsParam(L, k);

/**
 * The call at k runs under pcall, xpcall, a retry helper or a promise, or in
 * a function only called through one: `pcall(load, p)`, `pcall(T.load, p)`,
 * `pcall(self.read, self, p)`.
 */
function protectedAt(L, k) {
  const { code, ctx } = L;
  for (let e = ctx.enclosing[k]; e > 0; e = ctx.enclosing[e]) {
    if (!isOp(code[e], "(") || !isName(code[e - 1])) continue;
    if (protects(L, e - 1)) return true;
    if (isOp(code[e - 2], ".") && isName(code[e - 3], "Promise")) return true;
  }
  const fn = enclosingFnName(L, k);
  if (!fn) return false;
  for (let j = 1; j < code.length - 1; j++) {
    if (!isName(code[j], fn.name) || (member(code, j) && !fn.field)) continue;
    const e = ctx.parenOpen[j];
    if (!(e > 0) || !isName(code[e - 1]) || !protects(L, e - 1)) continue;
    // the function is the protecting call's first argument
    const first = callArgs(code, e).args[0];
    if (first && first[1] === j && (first[0] === j || (fn.field && first[1] === first[0] + 2 && isOp(code[j - 1], ".")))) return true;
  }
  return false;
}

// The locals bound to a GetAsync of store s, including the value of `local ok, v = pcall(...)` (not its ok).
function readsOf(L, s) {
  const { code, ctx } = L;
  const reads = new Set();
  for (const a of ctx.assigns) {
    if (a.field) continue;
    let range = [a.from, a.to];
    if (a.to < a.from) {
      const first = ctx.assigns.filter((b) => !b.field && b.line === a.line && b.at < a.at && b.to >= b.from).pop();
      if (!first) continue;
      range = [first.from, first.to];
    } else if (/^x?pcall$/.test(code[a.from].value) && isName(code[a.from])) continue;
    if (s.sites.some((x) => x.op === "GetAsync" && x.k >= range[0] && x.k <= range[1])) reads.add(a.name);
  }
  return reads;
}

/** D9: data store calls with no pcall or retry, and SetAsync used to read, change and write a number back. */
function unprotectedStores(L) {
  const { code } = L;
  const out = [];
  for (const s of storesOf(L)) {
    const reads = readsOf(L, s);
    for (const x of s.sites) {
      if (x.op === "SetAsync") {
        const v = dsArgs(L, x.k)?.[1];
        let arith = false;
        let old = false;
        for (let j = v ? v[0] : 1; v && j <= v[1]; j++) {
          if (isOp(code[j], "+") || isOp(code[j], "-")) arith = true;
          if ((isName(code[j]) && !member(code, j) && reads.has(code[j].value)) || isName(code[j], "GetAsync")) old = true;
        }
        // or the value read is changed before it is written back (`coins = coins + n`, `data.Coins += n`)
        if (!(arith && old) && v && v[0] === v[1] && isName(code[v[0]]) && reads.has(code[v[0]].value)) {
          const name = code[v[0]].value;
          const get = s.sites.filter((g) => g.op === "GetAsync" && g.k < x.k).pop();
          arith = old = !!get && L.assignments.some((a) => a.at > get.k && a.at < x.k && isName(code[a.target[0]], name) && !member(code, a.target[0])
            && (ARITH.has(a.op) || (a.op === "=" && code.slice(a.value[0], a.value[1] + 1).some((t) => isOp(t, "+") || isOp(t, "-")))));
        }
        if (arith && old) {
          out.push({ line: x.line, hint: D9_RMW_HINT });
          continue;
        }
      }
      if (!isOp(code[x.k - 1], ":") || protectedAt(L, x.k)) continue;
      out.push({ line: x.line });
    }
  }
  return out;
}

/** D10: a ModuleScript under ReplicatedStorage that uses DataStoreService. */
function replicatedData(L) {
  if (!isModule(L)) return [];
  const segs = L.segments[0] === "game" ? L.segments.slice(1) : L.segments;
  if (segs[0] !== "ReplicatedStorage") return [];
  const { code } = L;
  for (let k = 0; k < code.length; k++) {
    const t = code[k];
    if ((t.type === "string" && stringBody(t) === "DataStoreService") || (isName(t, "DataStoreService") && isOp(code[k - 1], "."))) return [{ line: t.line }];
  }
  return [];
}

/** D11: a script that saves player data in a place with no session lock anywhere. */
function noSessionLock(L, place) {
  if (sessionLocked(place)) return [];
  const store = storesOf(L).find((s) => s.kind === "standard" && s.sites.some((x) => DS_WRITES.has(x.op)));
  if (!store || !L.code.some((t) => isName(t) && (t.value === "UserId" || t.value === "PlayerAdded" || t.value === "PlayerRemoving"))) return [];
  return [{ line: store.line }];
}

// ── the receipt rules ──

/**
 * D1: more than one running script assigns ProcessReceipt (scripts, not
 * assignments: one script that sets it in two places, or unbinds it with nil,
 * is one owner); copies that don't run are named apart, not high. Client code
 * (a LocalScript, a client Script) never replaces the server's: that is D2.
 */
function secondOwners(L, place) {
  const owners = receiptOwners(place).filter((o) => o.context !== "client" && !clientClass(o.L));
  if (new Set(owners.map((o) => o.L)).size < 2) return [];
  const live = new Set(owners.filter((o) => LIVE.has(o.context)).map((o) => o.L));
  const out = [];
  for (const o of owners) {
    if (o.L !== L) continue;
    const others = owners.filter((x) => x.L !== L).sort((a, b) => Number(LIVE.has(b.context)) - Number(LIVE.has(a.context)));
    const related = others.slice(0, RELATED_CAP).map((x) => whereOf(x.L, x.line));
    if (LIVE.has(o.context)) {
      if (live.size > 1) out.push({ line: o.line, related });
    } else {
      out.push({ line: o.line, related, severity: o.context === "inert" ? "low" : "medium", hint: o.context === "inert" ? D1_INERT_HINT : D1_UNKNOWN_HINT });
    }
  }
  return out;
}

// Currency added on the client: `coins.Value += 10`, `x.Gems.Value = x.Gems.Value + n`, SetAttribute("Coins", ... + n).
// Not a value this script made itself (`Instance.new("NumberValue")`, a display), nor a lerp toward a target (`x = x + (t - x) * a`).
function currencyGrants(L) {
  const { code } = L;
  const out = [];
  for (const a of L.assignments) {
    const n = a.target[1] - a.target[0] + 1;
    if (n < 3 || !isName(code[a.target[1]], "Value") || !isOp(code[a.target[1] - 1], ".")) continue;
    let named = false;
    for (let j = a.target[0]; j <= a.target[1]; j++) if ((isName(code[j]) && currencyName(code[j].value)) || (code[j].type === "string" && currencyName(stringBody(code[j])))) named = true;
    if (!named) continue;
    const root = code[a.target[0]];
    const made = isName(root) ? boundExpr(L, root.value) : null;
    if (made && isName(made[0], "Instance") && isOp(made[1], ".") && isName(made[2], "new")) continue;
    const target = textOf(L, a.target[0], a.target[1]);
    const adds = a.op === "+=" || (a.op === "=" && target === textOf(L, a.value[0], a.value[0] + n - 1) && isOp(code[a.value[0] + n], "+"));
    if (!adds) continue;
    const added = a.op === "+=" ? [a.value[0], a.value[1]] : [a.value[0] + n + 1, a.value[1]];
    if (added[1] >= added[0] && textOf(L, added[0], added[1]).includes(target)) continue;
    out.push({ k: a.at, line: a.line });
  }
  for (let k = 2; k < code.length - 2; k++) {
    if (!isName(code[k], "SetAttribute") || !isOp(code[k - 1], ":") || !isOp(code[k + 1], "(")) continue;
    const [name, value] = callArgs(code, k + 1).args;
    if (!name || name[0] !== name[1] || code[name[0]].type !== "string" || !currencyName(stringBody(code[name[0]])) || !value) continue;
    for (let j = value[0]; j <= value[1]; j++) {
      if (isOp(code[j], "+")) {
        out.push({ k, line: code[k].line });
        break;
      }
    }
  }
  return out;
}

/** D2: ProcessReceipt or a currency grant in client context (a LocalScript, a client Script, a module only the client requires). */
function clientReceipts(L, place) {
  if (contextOf(place, L) !== "client") return [];
  const out = [];
  const inHandler = [];
  for (const w of receiptWrites(L.ctx)) {
    out.push({ line: w.line });
    const h = receiptFnAt(L, w.at, place);
    if (h?.fn && h.L === L) inHandler.push([h.fn.from, h.fn.to]);
  }
  for (const g of currencyGrants(L)) if (!inAny(inHandler, g.k)) out.push({ line: g.line, hint: D2_GRANT_HINT });
  return out;
}

/** D3: PurchaseGranted without the PurchaseId checked against saved data and saved first. */
function unrecordedGrants(L, place) {
  const out = [];
  for (const H of receiptHandlers(place)) {
    const parts = receiptParts(H, place);
    const sites = parts.flatMap((P) => grantSites(P.L, P.fn).map((k) => ({ L: P.L, k, fnLine: P.fn.line })));
    const last = sites.filter((s) => s.L === H.L).pop() ?? sites[sites.length - 1];
    if (!last || last.L !== L) continue;
    const r = receiptRecord(H, place);
    if (r.persisted && r.checked && (r.saved || sessionLocked(place))) continue;
    const hit = { line: L.code[last.k].line, anchors: receiptAnchors(H, L, last.fnLine) };
    if (r.memory && !r.persisted) {
      hit.hint = D3_MEMORY_HINT;
      hit.related = [whereOf(r.memory.L, r.memory.line)];
    } else if (r.persisted && !r.checked) hit.hint = D3_CHECK_HINT;
    else if (r.persisted) hit.hint = D3_SAVE_HINT;
    out.push(hit);
  }
  return out;
}

/** D4: a default or fallthrough branch of a ProcessReceipt handler returns PurchaseGranted. */
function defaultGrants(L, place) {
  const out = [];
  for (const H of receiptHandlers(place)) {
    for (const hit of fallthroughGrants(H, place)) {
      if (hit.L !== L) continue;
      out.push({ line: hit.line, anchors: receiptAnchors(H, L, hit.fnLine), ...(H.owner && H.owner.L !== L ? { related: [whereOf(H.owner.L, H.owner.line)] } : {}) });
    }
  }
  return out;
}

/** D13: a product prompted here that no ProcessReceipt branch handles (ids read statically, dispatch static). */
function unhandledPrompts(L, place) {
  const map = receiptMap(place);
  if (!map.unhandled.length) return [];
  const missing = new Set(map.unhandled);
  const related = place.runningOwners.slice(0, RELATED_CAP).map((o) => whereOf(o.L, o.line));
  return promptsOf(place).filter((p) => p.L === L && missing.has(p.id)).map((p) => ({
    line: p.line, ...(related.length ? { related } : {}), ...(related.length ? {} : { hint: D13_NONE_HINT }),
  }));
}

/** The first running ProcessReceipt owner, as R5's related entry in the receipts family: where the grant belongs. */
function receiptRelated(place) {
  const o = receiptOwners(place).find((x) => LIVE.has(x.context) && !clientClass(x.L));
  return o ? [whereOf(o.L, o.line)] : [];
}

/** The place's data stores, for the result: [{name, kind, script, line, ops}]. */
function datastoresOf(scripts) {
  const out = [];
  for (const L of scripts) {
    for (const s of storesOf(L)) out.push({ name: s.name, kind: s.kind, ...whereOf(L, s.line), ops: [...new Set(s.sites.map((x) => x.op))] });
  }
  return out;
}

// ── running the rules ────────────────────────────────────────────────────────

function issueOf(rule, L, hit) {
  const out = { rule: rule.id, severity: hit.severity ?? rule.severity };
  if (rule.confidence) out.confidence = rule.confidence;
  out.script = L.path;
  if (L.node.script_id !== undefined && L.node.script_id !== null) out.script_id = L.node.script_id;
  if (L.ordinal !== undefined) out.ordinal = L.ordinal;
  out.line = hit.line;
  out.snippet = excerptOf(L.ctx.views.raw[hit.line - 1] ?? "");
  out.hint = hit.hint ?? rule.hint;
  if (hit.related?.length) out.related = hit.related;
  return out;
}

// `-- lint-allow R3` on the issue's line or on its handler's first line.
const allowed = (L, id, hit) => [hit.line, ...(hit.anchors ?? [])].some((line) => L.allow.get(line)?.has(id));

/**
 * The issues of rules `rules` (ids) over the scripts: {issues, suppressed,
 * owner}, deduplicated per rule, script and line; owner maps each issue to its script.
 */
function runRules(scripts, place, rules) {
  const issues = [];
  const owner = new Map();
  let suppressed = 0;
  for (const L of scripts) {
    for (const rule of ALL_RULES) {
      if (!rules.has(rule.id)) continue;
      const seen = new Set();
      for (const hit of rule.test(L, place)) {
        if (seen.has(hit.line)) continue;
        seen.add(hit.line);
        if (allowed(L, rule.id, hit)) {
          suppressed++;
          continue;
        }
        const issue = issueOf(rule, L, hit);
        owner.set(issue, L);
        issues.push(issue);
      }
    }
  }
  issues.sort((a, b) => RANK[a.severity] - RANK[b.severity] || (a.script < b.script ? -1 : a.script > b.script ? 1 : 0)
    || (a.ordinal ?? 0) - (b.ordinal ?? 0) || a.line - b.line);
  return { issues, suppressed, owner };
}

const inFamilies = (r, families) => families.includes(r.family) || (r.also ?? []).some((f) => families.includes(f));
const ruleIdsOf = (families, only = null) => new Set(ALL_RULES.filter((r) => inFamilies(r, families) && (!only || only.has(r.id))).map((r) => r.id));

/** The lint context of each node with a source; skipped: [{script, reason}] for the rest. */
function readNodes(nodes) {
  const scripts = [];
  const remotes = [];
  const skipped = [];
  for (const n of nodes) {
    if (!n || typeof n !== "object") continue;
    if (REMOTE_CLASSES.has(n.class)) {
      remotes.push(n);
      continue;
    }
    if (typeof n.source !== "string") {
      if (SCRIPT_CLASSES.has(n.class) || n.source_unreadable) skipped.push({ script: String(n.path ?? "?"), reason: "unreadable" });
      continue;
    }
    if (n.source_truncated) skipped.push({ script: String(n.path ?? "?"), reason: "too_large" });
    try {
      scripts.push(scriptCtx(n));
    } catch (e) {
      skipped.push({ script: String(n.path ?? "?"), reason: "lint_error" });
    }
  }
  // scripts that share a path: the plugin's ordinals when they tell them all
  // apart, else 1..n in feed order (its ordinal counts same-parent siblings only)
  const byPath = new Map();
  for (const L of scripts) {
    if (!byPath.has(L.path)) byPath.set(L.path, []);
    byPath.get(L.path).push(L);
  }
  for (const group of byPath.values()) {
    const given = group.map((L) => L.node.ordinal);
    const distinct = given.every((o) => Number.isInteger(o)) && new Set(given).size === given.length;
    group.forEach((L, i) => {
      if (group.length > 1 && !distinct) L.ordinal = i + 1;
      else if (Number.isInteger(L.node.ordinal)) L.ordinal = L.node.ordinal;
    });
  }
  return { scripts, remotes, skipped };
}

/**
 * Lint collected nodes (asset_collect scripts_only, or [{path, class, runs?,
 * source}]) as one place. opts: rules (families), min_severity, max_issues,
 * partial (the nodes aren't the whole place: a scoped or stopped scan; so are
 * they when a script was skipped), which keeps a module whose only requirers
 * read are client code from being called client code, and the receipt rules
 * from calling a prompted product unhandled when no ProcessReceipt was read.
 */
export function lintPlace(nodes, { rules = SHIPPED_FAMILIES, min_severity: minSeverity = "low", max_issues: maxIssues = MAX_ISSUES, partial = false } = {}) {
  const { scripts, remotes, skipped } = readNodes(Array.isArray(nodes) ? nodes : []);
  const place = placeOf(scripts, remotes);
  place.partial = partial === true || skipped.length > 0;
  place.receiptFamily = rules.includes("receipts");
  const { issues: all, suppressed, owner } = runRules(scripts, place, ruleIdsOf(rules));
  const floor = RANK[minSeverity] ?? RANK.low;
  const kept = all.filter((i) => RANK[i.severity] <= floor);
  const cap = Math.max(1, Math.min(MAX_ISSUES_CAP, Math.floor(Number(maxIssues) || MAX_ISSUES)));
  const issues = kept.slice(0, cap);

  const handlers = [];
  for (const { L, H } of place.handlers) {
    const node = remotes.find((r) => H.ref && !H.ref.dynamicUnder && sameRemote(H.ref, { segments: splitPath(r.path), rooted: true }));
    const kind = node?.class === "UnreliableRemoteEvent" ? "unreliable_event" : H.kind;
    const end = H.fn ? L.code[H.fn.to]?.line ?? H.line : H.line;
    const start = Math.min(H.line, H.fn?.line ?? H.line);
    const count = all.filter((i) => owner.get(i) === L && (i.line === H.line || (i.line >= start && i.line <= end))).length;
    const entry = { remote: refText(H.ref), kind, script: L.path, line: H.line, params: H.fn ? H.fn.params : [], issue_count: count };
    if (L.ordinal !== undefined) entry.ordinal = L.ordinal;
    if (!H.fn) entry.note = "the handler is a function from elsewhere (a module or a field), so it wasn't linted";
    handlers.push(entry);
  }

  const unresolved = [];
  for (const r of remotes) {
    const ref = { segments: splitPath(r.path), rooted: true };
    const handled = place.handlers.some(({ H }) => H.ref && (H.ref.dynamicUnder
      ? H.ref.dynamicUnder.segments.length && hasChain(ref.segments, H.ref.dynamicUnder.segments)
      : sameRemote(H.ref, ref)));
    if (!handled) unresolved.push(String(r.path));
  }

  const counts = { high: 0, medium: 0, low: 0 };
  for (const i of kept) counts[i.severity]++;
  const out = {
    found: `${kept.length} issue${kept.length === 1 ? "" : "s"} found`,
    issues,
    handlers: handlers.slice(0, LIST_CAP),
    unresolved_remotes: unresolved.slice(0, LIST_CAP),
    summary: {
      scripts_scanned: scripts.length, handlers: handlers.length, ...counts, suppressed, truncated: false, skipped: skipped.length,
    },
  };
  if (kept.length > issues.length) out.issues_omitted = kept.length - issues.length;
  if (handlers.length > LIST_CAP) out.handlers_omitted = handlers.length - LIST_CAP;
  if (unresolved.length > LIST_CAP) out.unresolved_omitted = unresolved.length - LIST_CAP;
  if (skipped.length) out.skipped = skipped.slice(0, LIST_CAP);
  if (place.receiptFamily) {
    const map = receiptMap(place);
    out.receipt_map = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, LIST_CAP) : v]));
  }
  if (rules.includes("data")) {
    const stores = datastoresOf(scripts);
    out.datastores = stores.slice(0, LIST_CAP);
    if (stores.length > LIST_CAP) out.datastores_omitted = stores.length - LIST_CAP;
  }
  return out;
}

/** One script's issues under the single-file rules (or the ids in `only`). runs: server | client | module. */
export function lintText(source, path = "source", { runs = "server", only = null } = {}) {
  const { scripts } = readNodes([{ path, class: runs === "client" ? "LocalScript" : runs === "module" ? "ModuleScript" : "Script", runs, source: String(source ?? "") }]);
  if (!scripts.length) return [];
  const place = placeOf(scripts, []);
  const ids = new Set([...ruleIdsOf(SHIPPED_FAMILIES, only)].filter((id) => SINGLE_RULES.has(id)));
  return runRules(scripts, place, ids).issues;
}

/** The rules script write and edit run on the text they write. */
export const WRITE_RULES = new Set(["R1", "R2", "R3", "R4", "R6", "R7", "R9"]);
/** And the receipt and data rules they add when that text touches ProcessReceipt, DataStoreService or BindToClose (D1 is receipt_owner's). */
export const WRITE_DATA_RULES = new Set(["D2", "D4", "D8", "D10"]);
const WRITE_DATA_TRIGGER = /ProcessReceipt|DataStoreService|BindToClose/;
const RULES_BY_ID = Object.fromEntries(ALL_RULES.map((r) => [r.id, r]));
const skillOf = (rule) => (rule.family === "remotes" ? SKILL : RECEIPT_SKILL);

/**
 * Where an agent-written source {path, type?, run_context?} runs: a
 * LocalScript or a client RunContext is client code, a ModuleScript a module;
 * with no class given (an existing script overwritten by path), a script
 * under a client container (StarterPlayerScripts, StarterGui, ...) is client
 * code, since a server Script there doesn't run.
 */
export function writeRuns(s) {
  if (s.type === "LocalScript" || /^client$/i.test(String(s.run_context ?? ""))) return "client";
  if (s.type === "ModuleScript") return "module";
  if (typeof s.type === "string" && s.type) return "server";
  return clientPath(s.path) ? "client" : "server";
}

/**
 * The high issues of agent-written sources [{path, source, type?, run_context?}] as warning
 * strings: "<path> R3 line 12: client string indexes player data without an
 * allow-list (skills/scripting §4)", "<path> D8 line 40: ... (skills/scripting §5)".
 * [{path, text}] so the caller can drop
 * those of items that weren't written.
 */
export function writeWarnings(sources) {
  const out = [];
  for (const s of sources) {
    const runs = writeRuns(s);
    const only = WRITE_DATA_TRIGGER.test(String(s.source ?? "")) ? new Set([...WRITE_RULES, ...WRITE_DATA_RULES]) : WRITE_RULES;
    for (const i of lintText(s.source, s.path, { runs, only })) {
      if (i.severity !== "high") continue;
      const rule = RULES_BY_ID[i.rule];
      out.push({ path: s.path, text: `${s.path} ${i.rule} line ${i.line}: ${rule.short} (${skillOf(rule)})` });
    }
  }
  return out;
}

// ── the action ───────────────────────────────────────────────────────────────

const COLLECT = "asset_collect";
const LINT_TIMEOUT_MS = 5000;
const LINT_MS_PER_MB = 2000;

/** The worker's time budget: 5 s plus 2 s per MB of source. */
export function lintBudgetMs(nodes) {
  let bytes = 0;
  for (const n of nodes) if (n && typeof n.source === "string") bytes += n.source.length;
  return LINT_TIMEOUT_MS + Math.ceil((bytes / (1024 * 1024)) * LINT_MS_PER_MB);
}

const OUTDATED = "The Studio plugin predates script lint's feed (asset_collect scripts_only): update it (roblox-mcp:setup) and reload it in Studio.";
const OLD_PLUGIN = /^(?:path is required|path not found|unknown command)/;

/**
 * script lint {rules?, scope?, paths?, min_severity?, max_issues?}. deps:
 * send(command, payload, timeoutMs) to one pinned Studio; lintMs (tests) for
 * the worker's budget; maxPages (tests).
 */
export async function runScriptLint(a, { send, lintMs, maxPages = MAX_PAGES }) {
  const rules = Array.isArray(a.rules) && a.rules.length ? a.rules : SHIPPED_FAMILIES;
  const roots = Array.isArray(a.paths) && a.paths.length ? a.paths : typeof a.scope === "string" && a.scope ? [a.scope] : null;
  const nodes = [];
  const missing = new Set();
  let next = null;
  let pages = 0;
  let truncated = false;
  let total = 0;
  for (;;) {
    if (pages >= maxPages) {
      truncated = true;
      break;
    }
    const payload = { scripts_only: true, ...(roots ? { roots } : {}), ...(next ? { cursor: next.cursor, mark: next.mark } : {}) };
    const r = await send(COLLECT, payload, toolTimeoutMs(COLLECT, payload));
    pages++;
    if (!r || typeof r !== "object" || r.error || !Array.isArray(r.nodes) || r.scripts_only !== true) {
      const why = r && typeof r === "object" && r.error ? String(r.error) : "Studio returned no script data";
      const out = { error: `script lint: ${why}` };
      // an older plugin reads the feed as a plain collect: it asks for a path, or answers without scripts_only
      if (OLD_PLUGIN.test(why) || (r && typeof r === "object" && !r.error && r.scripts_only !== true)) out.hint = OUTDATED;
      else if (r && typeof r === "object" && typeof r.hint === "string") out.hint = r.hint;
      if (pages > 1) out.note = `the scan failed on page ${pages}; nothing was linted`;
      return out;
    }
    nodes.push(...r.nodes);
    total = Number(r.total) || total;
    for (const m of Array.isArray(r.missing) ? r.missing : []) missing.add(String(m));
    if (!r.cursor) break;
    next = { cursor: r.cursor, mark: r.mark };
  }
  if (roots && missing.size >= roots.length) return { error: `script lint: not found: ${[...missing].slice(0, LIST_CAP).join(", ")}` };
  // a scoped or stopped scan isn't the whole place: the receipt rules don't call a product unhandled then
  const opts = { rules, min_severity: a.min_severity, max_issues: a.max_issues, partial: roots !== null || truncated };
  const res = await inWorker(new URL(import.meta.url), { lintJob: true, nodes, opts }, lintMs ?? lintBudgetMs(nodes));
  if (!("result" in res) || !res.result || res.result.failed) {
    const why = res.timeout ? `the lint timed out (${res.failed})` : res.result?.failed ?? res.failed ?? "the lint returned nothing";
    return { error: `script lint: ${why}`, hint: "Lint a narrower scope (scope or paths)." };
  }
  const out = res.result;
  out.summary.truncated = truncated;
  const notes = [];
  if (truncated) {
    notes.push(`Not every script was read: the scan stopped after ${maxPages} pages (${nodes.length} of ${total} scripts and remotes), so issues may be missing. Lint narrower scopes (scope or paths) for the rest.`);
  }
  if (out.summary.skipped) notes.push(`${out.summary.skipped} script${out.summary.skipped === 1 ? "" : "s"} couldn't be read in full (skipped lists them), so their issues may be missing.`);
  if (missing.size) {
    out.missing = [...missing].slice(0, LIST_CAP);
    notes.push(`${missing.size} path${missing.size === 1 ? "" : "s"} didn't resolve (missing).`);
  }
  if (out.receipt_map?.partial) notes.push(RECEIPT_PARTIAL_NOTE);
  const unshipped = rules.filter((f) => !SHIPPED_FAMILIES.includes(f));
  if (unshipped.length) notes.push(`No ${unshipped.join(" or ")} rules in this version yet.`);
  if (notes.length) out.note = notes.join(" ");
  return out;
}

/**
 * monetize check's receipt_map: script lint's receipts family over the same
 * feed, {receipt_map} (truncated when the scan stopped early) or {error, hint?}.
 */
export async function receiptMapFor({ send, lintMs, maxPages }) {
  const r = await runScriptLint({ rules: ["receipts"], max_issues: 1 }, { send, lintMs, maxPages });
  if (r.error || !r.receipt_map) return { error: r.error ?? "script lint returned no receipt_map", ...(r.hint ? { hint: r.hint } : {}) };
  return { receipt_map: r.receipt_map, ...(r.summary?.truncated ? { truncated: true } : {}), ...(r.receipt_map.partial ? { partial: true } : {}) };
}

if (!isMainThread && workerData && workerData.lintJob) {
  let result;
  try {
    result = lintPlace(workerData.nodes, workerData.opts);
  } catch (e) {
    result = { failed: `lint error: ${e && e.message}` };
  }
  parentPort.postMessage(result);
}

// script write and edit's lint (lib/script-guard.mjs): the warnings, or [] when the lint fails
if (!isMainThread && workerData && workerData.writeLintJob) {
  let result = [];
  try {
    result = writeWarnings(workerData.sources);
  } catch {
    // a lint failure never blocks a write: it only loses the warnings
  }
  parentPort.postMessage(result);
}
