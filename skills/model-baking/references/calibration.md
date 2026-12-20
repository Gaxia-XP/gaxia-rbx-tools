# Color transfer and calibration

## Measure the destination

If in-place testing is in scope, use a temporary white Neon mesh with gray chips at 0, 8, 16, … and red and purple checks. Capture at the intended distance and lighting. Sample the center of each chip over a small patch away from edges and bloom. Remove only the calibration geometry you created. Record exposure, lighting, material and date. Never overwrite place lighting to match a sample.

The helper expects one JSON array of nondecreasing 8-bit outputs, beginning at zero, at input steps of eight from 0 through at most 248. Stop at the last useful value before saturation. The bundled example reaches output 251 at input 176. Only use a common curve when the grays remain neutral and color checks agree. A channel-dependent cast or substantial bloom requires a different material or a separate calibration. Keep a base-color version.

## What the helper does

Freeze the final loop triangles. For each triangle corner create two Cycles probes, moving .20 and .32 toward the face center and .0015 and .005 Blender units out along the triangle normal. Keep the source split normals. Disable probe shadows and indirect visibility while the real meshes occlude light. Bake COMBINED into float vertex colors at 96 samples, without denoising or adaptive sampling.

Average valid linear samples per loop, rejecting all-black readings and flooring at .36 × base. Mix .8 × sampled light with .2 × face mean scaled by (base + .01) / (face mean base + .01). Convert to sRGB and invert the measured curve by linear interpolation. Store the result on CORNER. Smooth within the same vertex, normal and optional integer FACE attribute `Panel`. Diffuse once with neighbor weight max(0, dot(n1,n2))⁸ and strength .13, reduced to .025 on near-white ridges. These are starting values from a stylized preview.

## Diagnose before rebaking

| Symptom | Check |
|---|---|
| Whole model gray or only one part | Check the transfer route, selection, COLOR_0 and active Paint layer. The no-key asset importer only reads first-mesh geometry. |
| One dark plate | Check flipped normals, probe position and intersecting shells on that plate. Try real triangle probes at .26 and .012 for a large warped plate before changing the whole rig. |
| Smooth cheeks show a grid | Inspect corner colors at a shared vertex along with normals. Keep deliberate split bands. |
| White stripe replaces orange | Check the brightest unclipped chip, emissive contribution and bloom. Measure another color before increasing saturation. |
| Scattered colors or collapsed tips | Check triangle order, per-part origins and local coordinate precision. Regenerate both files together from the source. Increasing a rounded integer after export cannot recover lost detail. |

Use [reference matching](../../reference-matching/SKILL.md) on the whole object after the fix.
