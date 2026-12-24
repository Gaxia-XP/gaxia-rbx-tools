import assert from "node:assert/strict";
import test from "node:test";
import { makeMeshRequest } from "../../../skills/mesh-modeling/scripts/mesh-request.mjs";

const part = {
  name: "Plate", origin: [1, 2, 3],
  v: [[0, 0, 0], [1000, 0, 0], [0, 1000, 0], [0, 0, 1000]].map(p => [...p, 255, 80, 0]),
  t: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]],
};
const paint = { Plate: "ff000000ff000000ff".repeat(4) };
const request = (p, colors = paint, smooth = 65, edit = false) =>
  makeMeshRequest(p, colors, "Workspace.Preview", [10, 20, 30], smooth, edit);

test("a preview preserves its pivot offset, local scale and corner order", () => {
  const legacy = request(part);
  assert.equal(legacy.action, "create");
  assert.deepEqual(legacy.position, [9, 23, 32]);
  assert.equal(legacy.material, "Neon");
  assert.equal(legacy.properties.CanCollide, false);
  const [{ code }] = legacy.ops;
  assert.ok(code.includes("0,2,1;0,1,3;0,3,2;1,2,3"));
  assert.ok(code.includes(paint.Plate));
  assert.ok(code.includes("-tonumber(a)/1000,tonumber(c)/1000,tonumber(b)/1000"));
  const fine = request({ ...part, units: 1000000 }, paint, 0, true);
  assert.equal(fine.action, "edit");
  assert.equal(fine.path, "Workspace.Preview.Plate");
  assert.equal(fine.position, undefined);
  assert.ok(fine.ops[0].code.includes("tonumber(a)/1000000"));
});

test("invalid geometry, Luau fragments and mismatched paint are rejected locally", () => {
  for (const change of [
    { units: 0 }, { origin: [1, 2, NaN] }, { name: "Bad.Path" },
    { v: [["0]]", 0, 0, 255, 0, 0], ...part.v.slice(1)] },
    { t: [[0, 2, 4], ...part.t.slice(1)] }, { t: Array(20001).fill([0, 1, 2]) },
  ]) assert.throws(() => request({ ...part, ...change }));
  assert.throws(() => request(part, { Plate: "ff00ff" }));
  assert.throws(() => request(part, paint, "0 print()"));
});
