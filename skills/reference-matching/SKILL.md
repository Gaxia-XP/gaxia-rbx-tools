---
name: reference-matching
description: "Compare a visual asset, Blender render or Studio screenshot with a reference, diagnose why it looks different and check revisions (เทียบเรฟ, ไม่เหมือน, ดูภาพรวม). Works on individual images and multi-view sheets in any style."
---

# Reference matching

For team work follow [independent visual review](../orchestrator/SKILL.md#independent-visual-review). The `roblox-visual-reviewer` always stays read-only. Only the creator applies authorized changes.

Use the supplied target, previous version if available, and current **actual** result. Label concept, Blender render and Studio capture explicitly. Compare the same pose, angle, crop, lens and exposure where possible. If they differ, flag the confound before attributing a difference to geometry. Normalize by the subject's length or width in each view.

## Inspect in order

1. **Silhouette** at thumbnail size. Compare outer contour, negative space, and what overlaps or disappears on the far side.
2. **Proportion** using two or three landmarks. For a vehicle compare wheelbase to total length and roof height to wheel diameter. For a creature use eye spacing to head width, body to tail and stance width.
3. **Form** across views. Check thickness, curvature, attachment depth and support. A handle can match from the front yet disappear edge-on.
4. **Color and lighting** with framing held fixed. Compare the source render with the same mesh in Studio before changing geometry. Use [model baking](../model-baking/SKILL.md) for a transfer issue.
5. **Surface** at normal viewing distance. Check materials, seams and scale, placement and direction of patterns.
6. **Detail** close up. Inspect the few edges, highlights or joints that explain the remaining mismatch.

Show the whole asset and the most revealing second angle first. Identify the most consequential differences, the evidence for each and the smallest useful next correction. For authorized revisions the creator keeps the old result and changes one cause at a time where feasible. Repeat steps 1–5 after detail edits. A locally approved edge treatment leaves the complete silhouette open to review. Flag contradictions between views and use the same mesh in all model renders.

## Optional offline comparison

Run [compare.py](scripts/compare.py) with local PNGs in the same layout. Use the main session when the agent lacks shell access. The first argument is the reference, the second is the candidate. The file embeds the images locally and refuses to overwrite the output. Inspect it visually. It does no alignment or automatic scoring.

```sh
python scripts/compare.py target.png render.png --out review.html
python scripts/compare.py target-sheet.png v3.png --previous v2.png --sheet --out faces.html
```

Use `--sheet` only for the [standard 3 × 2 order](../reference-design/references/turnaround.md). For different layouts compare corresponding views individually. The commands run from this skill's folder.
