# Soft Facet

Use when the reference shows broad planes with narrow soft transitions and a smooth interior. Suitable for a toy helmet, padded furniture, soft limbs or a stylized vehicle. Check the silhouette at gameplay size first.

1. Place cross sections at contour changes. Give the front, chamfer and side separate spans. Add support loops only where a broad plane needs a narrow transition.
2. Group faces along the length of a bevel. For each corner, average adjacent face normals sharing the same vertex and panel, then blend that direction with the original corner normal and normalize. Test low weights on broad forms and higher weights on crisp stems or folded panels. Keep continuity along the bevel.
3. If a painted highlight is part of the design, add a stop on each side of the ridge along existing edges. Interpolate the original surface colors and corner normals at the stops. Blend only the center toward white, tapering at the ends. Keep width independent of intensity. Save the panel identifier on faces when using [model baking](../../model-baking/SKILL.md).
4. Check the silhouette and a lit close-up. If a grid follows the tessellation, inspect both normals and per-corner paint. If the object looks striped, remove competing center lines or lower the mix before adding geometry. Inspect the other side and the entire object again.

5. A creature can mix surfaces: faceted head and body, smooth limbs, eyes and lips, and leaves or pleats that stay smooth along their length and crisp on the ridge. Bake the edge lines while the facets are still sharp, then round them (bevel plus weighted normals). [Soft Facet creatures from a view sheet](../../roblox-creatures/SKILL.md#soft-facet-creatures-from-a-view-sheet) has the scripted kit.

The [Axolotl case](../../roblox-creatures/SKILL.md#axolotl) illustrates the difference between accepting a highlight and accepting the entire model.
