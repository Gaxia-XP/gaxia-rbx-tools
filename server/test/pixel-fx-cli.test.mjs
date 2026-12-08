import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pixelfxPaths, loadFx, searchEffects } from "../../skills/pixel-fx/scripts/lib/pixelfx.mjs";

const paths = pixelfxPaths();
const ready = existsSync(paths.root);
const opts = { skip: !ready && "no pixelfx checkout; run setup" };

test("loadFx loads a library effect", opts, async () => {
  const r = await loadFx(paths, "impacts/crit-hit");
  assert.deepEqual([...r.fx.meta.size], [216, 136]);
  assert.equal(r.custom, false); assert.equal(r.id, "impacts/crit-hit"); assert.equal(r.body, false);
});
test("searchEffects finds frozen with a body", opts, async () => {
  const hits = await searchEffects(paths, ["frozen"]);
  assert.equal(hits.find((h) => h.id === "status/frozen")?.body, true);
  const crit = await searchEffects(paths, ["crit-hit"]);
  assert.equal(crit.find((h) => h.id === "impacts/crit-hit")?.body, false);
  assert.equal(crit.find((h) => h.id === "impacts/crit-hit")?.frames, 28);
});
test("every status effect needs a body; library-wide count", opts, async () => {
  const all = await searchEffects(paths, []);
  const status = all.filter((h) => h.id.startsWith("status/"));
  assert.ok(status.length > 0); assert.ok(status.every((h) => h.body));
  console.log(`body effects: ${all.filter((h) => h.body).length} of ${all.length}`);
});
test("unknown library id is a usage error", opts, async () => {
  await assert.rejects(() => loadFx(paths, "impacts/nope"), (e) => e.usage === true);
});
