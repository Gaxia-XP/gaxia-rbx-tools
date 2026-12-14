// walk-bench.mjs gate D: which fields of a course's m2b record a followed run's report misses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { m2bMisses } from "../bench/walk-bench.mjs";

const hazardRound = { reached: true, clean: false, deaths: 1, learned: "Beam" };

test("gate D: a report with every field matches", () => {
  const r = { reached: true, clean: false, deaths: [{ at: [0, 0, 0] }], learned: [{ part: "PF_Bench.hazard_round.Beam", did: "killed" }], summary: "Reached ..." };
  assert.deepEqual(m2bMisses(r, hazardRound), []);
});

test("gate D: each field that differs is named", () => {
  const r = { reached: true, clean: true, deaths: [], learned: [], summary: "" };
  assert.deepEqual(m2bMisses(r, hazardRound), ["clean true", "deaths 0", "Beam not learned"]);
  assert.deepEqual(m2bMisses(null, hazardRound), ["no report"]);
});

test("gate D: re-plans, tries, goals and the summary's words", () => {
  const r = { reached: false, replans: [{ reason: "numbers changed: WalkSpeed 16 -> 10" }], retries: [], summary: "Not reached: 9.56 studs across." };
  assert.deepEqual(m2bMisses(r, { reached: false, replan: "numbers changed", says: "studs across", tries: 0 }), []);
  assert.deepEqual(m2bMisses({ reached: false, retries: [{ move: "A -> B", tries: 2 }] }, { tries: 3 }), ["tries 2"]);
  assert.deepEqual(m2bMisses({ reached: true, goals: [{ reached: true }, { reached: true }, { reached: false }] }, { goals: 3 }), ["goals 2"]);
  assert.deepEqual(m2bMisses({ reached: false, summary: "x" }, { says: "closes the route" }), ['summary without "closes the route"']);
});
