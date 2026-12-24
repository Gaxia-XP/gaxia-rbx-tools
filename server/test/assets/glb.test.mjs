import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGlb } from "../../lib/assets/glb.mjs";
import { makeTriangleGlb } from "../helpers/make-glb.mjs";

test("parseGlb extracts vertices and triangles from a 1-triangle glb", () => {
  const out = parseGlb(makeTriangleGlb());
  assert.equal(out.vertices.length, 3);
  assert.deepEqual(out.vertices[1], [1, 0, 0]);
  assert.equal(out.triangles.length, 1);
  assert.deepEqual(out.triangles[0], [0, 1, 2]);
});

test("parseGlb rejects a non-glTF buffer", () => {
  assert.throws(() => parseGlb(Buffer.from([1, 2, 3, 4])), /not a GLB/);
});
