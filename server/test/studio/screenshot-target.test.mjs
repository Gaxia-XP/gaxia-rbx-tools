import { test } from "node:test";
import assert from "node:assert/strict";
import { studioPlaceName, resolveCaptureTarget, captureWarning } from "../../lib/studio/screenshot-target.mjs";

// ── studioPlaceName ──

test("studioPlaceName: strips the ' #xxxx' studio suffix", () => {
  assert.equal(studioPlaceName("DEV #bfa6"), "DEV");
  assert.equal(studioPlaceName("Tools Development #916e"), "Tools Development");
  assert.equal(studioPlaceName("Unsaved Place #0a1b"), "Unsaved Place");
});

test("studioPlaceName: only the last suffix goes; '#' inside the name stays", () => {
  assert.equal(studioPlaceName("Obby #2 #bfa6"), "Obby #2");
  assert.equal(studioPlaceName("C# Lab #bfa6"), "C# Lab");
});

test("studioPlaceName: a suffix cut by the 80-char label cap is dropped", () => {
  assert.equal(studioPlaceName("Long Place Name #b"), "Long Place Name");
  assert.equal(studioPlaceName("Long Place Name #"), "Long Place Name");
});

test("studioPlaceName: a label without a suffix is the name; empty -> null", () => {
  assert.equal(studioPlaceName("DEV"), "DEV");
  assert.equal(studioPlaceName(""), null);
  assert.equal(studioPlaceName(" #bfa6"), null);
  assert.equal(studioPlaceName(null), null);
  assert.equal(studioPlaceName(42), null);
});

// ── resolveCaptureTarget ──

const STUDIOS = {
  studios: [
    { studioId: "bfa6c8f8-0000", label: "DEV #bfa6" },
    { studioId: "916e0000-0000", label: "Tools Development #916e" },
  ],
};

function fakeBroker({ resolve, list = STUDIOS } = {}) {
  const calls = [];
  return {
    calls,
    resolveSessionTarget: async (t) => {
      calls.push(t);
      return resolve ? resolve(t) : { ok: true, studioId: t === "Tools" ? "916e0000-0000" : "bfa6c8f8-0000", via: t ? "explicit" : "pair" };
    },
    listStudios: async () => list,
  };
}

test("resolveCaptureTarget: an explicit studio_target resolves to its label", async () => {
  const b = fakeBroker();
  assert.deepEqual(await resolveCaptureTarget({ studioTarget: "Tools" }, b), { label: "Tools Development #916e" });
  assert.deepEqual(b.calls, ["Tools"]);
});

test("resolveCaptureTarget: studio_target wins over the session target; blank falls through", async () => {
  const b = fakeBroker();
  await resolveCaptureTarget({ studioTarget: "Tools", sessionTarget: "DEV" }, b);
  await resolveCaptureTarget({ studioTarget: "  ", sessionTarget: "DEV" }, b);
  assert.deepEqual(b.calls, ["Tools", "DEV"]);
});

test("resolveCaptureTarget: no target -> the session's pairing", async () => {
  const b = fakeBroker();
  assert.deepEqual(await resolveCaptureTarget({}, b), { label: "DEV #bfa6" });
  assert.deepEqual(b.calls, [undefined]);
});

test("resolveCaptureTarget: 'all' has no single window -> no label, no warning code, no broker call", async () => {
  const b = fakeBroker();
  assert.deepEqual(await resolveCaptureTarget({ studioTarget: "all" }, b), { label: null });
  assert.deepEqual(await resolveCaptureTarget({ sessionTarget: "all" }, b), { label: null });
  assert.deepEqual(b.calls, []);
});

test("resolveCaptureTarget: an explicit target that doesn't resolve fails like a plugin call", async () => {
  for (const code of ["AMBIGUOUS_TARGET", "UNKNOWN_TARGET", "NO_BROKER"]) {
    const candidates = [{ studioId: "x", label: "DEV #1111" }];
    const b = fakeBroker({ resolve: () => ({ error: code, code, message: "why", candidates }) });
    for (const t of [{ studioTarget: "DEV" }, { sessionTarget: "DEV" }]) {
      const r = await resolveCaptureTarget(t, b);
      assert.equal(r.code, code);
      assert.match(r.error, new RegExp(`target "DEV" didn't resolve \\(${code}\\): why`));
      assert.deepEqual(r.candidates, candidates);
    }
  }
});

test("resolveCaptureTarget: no explicit target and nothing resolves -> fall back with a code", async () => {
  for (const code of ["NO_TARGET", "PAIR_TARGET_GONE", "NO_BROKER"]) {
    const b = fakeBroker({ resolve: () => ({ error: code, code }) });
    assert.deepEqual(await resolveCaptureTarget({}, b), { label: null, code });
  }
  const throwing = { resolveSessionTarget: async () => { throw new Error("socket hang up"); }, listStudios: async () => STUDIOS };
  assert.deepEqual(await resolveCaptureTarget({}, throwing), { label: null, code: "NO_BROKER" });
});

test("resolveCaptureTarget: a slow broker doesn't hold up the capture", async () => {
  const slow = { resolveSessionTarget: () => new Promise(() => {}), listStudios: async () => STUDIOS };
  const t0 = Date.now();
  assert.deepEqual(await resolveCaptureTarget({}, slow, { timeoutMs: 50 }), { label: null, code: "NO_BROKER" });
  assert.ok(Date.now() - t0 < 1000);
  const r = await resolveCaptureTarget({ studioTarget: "DEV" }, slow, { timeoutMs: 50 });
  assert.equal(r.code, "NO_BROKER");
  assert.ok(r.error);
});

test("resolveCaptureTarget: inline mode (no studio list) -> no label, no warning code", async () => {
  const b = fakeBroker({
    resolve: () => ({ ok: true, studioId: "inline", via: "inline" }),
    list: { error: "list_studios requires broker mode (ROBLOX_MCP_MODE=broker)", code: "INLINE_MODE" },
  });
  assert.deepEqual(await resolveCaptureTarget({}, b), { label: null });
});

test("resolveCaptureTarget: a resolved studio missing from the list", async () => {
  const b = fakeBroker({ resolve: () => ({ ok: true, studioId: "gone" }) });
  assert.deepEqual(await resolveCaptureTarget({}, b), { label: null, code: "UNKNOWN_TARGET" });
  assert.equal((await resolveCaptureTarget({ studioTarget: "gone" }, b)).code, "UNKNOWN_TARGET");
});

test("resolveCaptureTarget: a failed studio listing is NO_BROKER, not a missing studio", async () => {
  for (const list of [{}, { error: "unauthorized" }]) {
    const b = fakeBroker({ list });
    assert.deepEqual(await resolveCaptureTarget({}, b), { label: null, code: "NO_BROKER" });
    const r = await resolveCaptureTarget({ studioTarget: "DEV" }, b);
    assert.equal(r.code, "NO_BROKER");
    assert.match(r.error, /didn't resolve \(NO_BROKER\)/);
  }
});

// ── captureWarning ──

test("captureWarning: silent without a target, or with one exact match", () => {
  assert.equal(captureWarning({ label: null, title: "Unknown - Roblox Studio", matches: 0, match: "none" }), null);
  assert.equal(captureWarning({ label: "DEV #bfa6", title: "DEV - Roblox Studio", matches: 1, match: "exact" }), null);
});

test("captureWarning: names the fallback window when nothing matched", () => {
  const w = captureWarning({ label: "DEV #bfa6", title: "Unknown - Roblox Studio", matches: 0, match: "none" });
  assert.match(w, /no window found for studio "DEV #bfa6"/);
  assert.match(w, /captured "Unknown - Roblox Studio"/);
});

test("captureWarning: a failed implicit target names its code", () => {
  const w = captureWarning({ label: null, code: "NO_TARGET", title: "Unknown - Roblox Studio", matches: 0, match: "none" });
  assert.match(w, /no single target Studio \(NO_TARGET\); captured "Unknown - Roblox Studio"/);
});

test("captureWarning: flags several windows in the matched tier, and prefix-only matches", () => {
  assert.match(captureWarning({ label: "DEV #bfa6", title: "DEV - Roblox Studio", matches: 2, match: "exact" }), /2 windows match/);
  assert.match(captureWarning({ label: "DEV #bfa6", title: "DEV (1) - Roblox Studio", matches: 1, match: "prefix" }), /starts with its place name/);
});
