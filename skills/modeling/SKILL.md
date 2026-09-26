---
name: modeling
description: Design-first 3D modeling for Roblox across styles (low-poly, pixel/voxel, stylized, modular kits, semi-realistic), choosing between Studio parts and Blender meshes, and the Blender → Studio pipeline (scale, orientation, colors, collision, verification). A reference or concept must be agreed before modeling. Use for props, characters, vehicles, and buildings; the builder agents preload it.
user-invocable: false
---

# Modeling for Roblox

A model is done when it matches an agreed reference, sits at the right size in studs, stays inside its triangle/part budget, and looks right in a Studio screenshot next to that reference.

## 1. Design gate: the design is clear before the first primitive

Don't start modeling from a vague idea. First get a reference, then agree on it:

1. **Find** 2–4 references with `design fetch` (the user's links, the Creator Store, Sketchfab/ArtStation/Pinterest pages, screenshots of games in the same style).
2. **Generate** a concept with `design generate` when a provider is set. Ask for the view you'll model from: *"low-poly treasure chest, front view, orthographic, plain white background, flat colors"*. A front + side pair is ideal.
3. **Sketch** when neither fits: `design sketch shapes=[…]` for a silhouette with proportions, `design sketch pixels=[…]` for pixel art (which becomes voxels directly).

Show it and **get the user's OK** (or their pick between options). Then pin down, in the note of the approved reference:

- **Style** (§3), **size** in studs (a character is ~5 tall, a door 4×7–8, a ceiling 12+), **palette** (3–6 colors, as hex), **budget** (§4), and **where it's seen** (close-up hero prop vs. background filler).

When you work from a brief with no user in the loop, follow the brief's reference and list any choice you made yourself.

## 2. Pick the route

| Need | Route |
|---|---|
| Blocky, architectural, or quick props; things the user will tweak in Studio | Parts: one `instance create` with nested children; `build csg` for cut-outs; `build group` + `build weld` to finish |
| Pixel art sprites, small voxel props (up to a few hundred merged parts) | `build voxels` in Studio (grid or layers, palette, voxel size) |
| Organic or curved shapes, smooth bevels, many parts that should be one mesh, UVs/textures, skinned meshes | Blender (`blender_*` tools), then `asset import` |
| Big or detailed voxel models | `blender_model voxels`: one mesh, outer faces only, palette texture (one MeshPart) |
| Common real-world props (a chair, a car) the user doesn't need custom | a free Creator Store model: `asset search`, show the user the candidates, `asset insert` the pick, then check its scripts |

## 3. Style techniques

**Low-poly**
- Silhouette first: block the big masses, check the outline from the front and side before any detail.
- Round things get 8–16 segments. Facets are the style, so shade **flat** (`blender_model shade mode=flat`, or `lowpoly`, which also decimates: `ratio` 0.3–0.6, or `planar_angle` 5–15° to merge flat areas).
- Color by face region, not texture painting: `blender_material set color=… faces=top|sides|bottom|{normal}|{above}|{below}`, then `blender_material palette` bakes every color into one tiny texture so Roblox gets one MeshPart.
- Fake detail with color steps and a few bevelled edges, not geometry. Avoid long thin triangles.

**Pixel / voxel**
- Design it as pixel art first (`design sketch pixels`, 8–32 px per side, 4–16 colors, a darker outline color); the same rows then feed `build voxels` or `blender_model voxels` unchanged.
- Upright sprites (`grid`) for items and signs; `layers` (horizontal slices, bottom up, top row = back) for 3D objects.
- Voxel size sets the scale: a 16×16 sword at 0.25 studs is 4 studs long.
- SmoothPlastic, no textures, hard edges. Keep the palette consistent across a set.

**Stylized / cartoon**
- Exaggerate proportions (big heads, chunky hands, thick legs), soft shapes.
- Bevel hard edges (`blender_model modifier type=BEVEL settings={width: 0.05–0.15, segments: 2–3}`), shade `auto` (30°).
- Saturated palette, strong value contrast between parts.

**Modular kits (buildings, dungeons)**
- Work on a grid (4 or 8 studs), fixed wall heights (12–16), pivots at the bottom corner of each piece.
- Build one of each piece (wall, window wall, door wall, corner, floor, stairs), then `instance clone` and `build align` them into place.

**Semi-realistic**
- PBR textures at ≤ 1024 px (`blender_material texture`, SurfaceAppearance in Studio), more triangles, careful with performance. Usually better to agree on a store asset than to model from scratch.

## 4. Budgets

| Asset | Triangles (mesh) | Parts (Studio) |
|---|---|---|
| Small prop (cup, coin, sign) | 50–500 | 1–15 |
| Medium prop (chair, chest, tree) | 300–2,000 | 10–60 |
| Hero / vehicle / character | 2,000–10,000 | 50–300 |
| Hard limit | 20,000 per MeshPart | — |

Textures: 1024 px max (Roblox downsizes anything bigger); 256–512 is plenty for props. Each extra material on a mesh becomes an extra MeshPart.

## 5. Blender → Studio pipeline

Conventions: 1 Blender unit = 1 stud, Z up, the model's front faces −Y in Blender (its Front view). In Studio, characters face −Z; check the facing after import and turn it if needed (step 7). Put the origin at the bottom center (`blender_scene origin to=bottom`) so the model sits on whatever it's dropped onto.

1. `blender_view reference image=<approved concept path> view=front height=<studs>` and model against it; `blender_view render ortho=true view=front` to compare silhouettes.
2. `blender_scene apply_transform` on every object; `blender_scene join` the parts that are one asset.
3. `blender_export check` — fix every issue (triangles, unapplied transforms, too many materials, missing UVs).
4. `blender_export export format=glb path=<name>.glb` → absolute path.
5. `asset import file=<path>`:
   - With Open Cloud configured, materials and textures come through.
   - Without it, the EditableMesh route brings **geometry only** (first mesh, no colors or textures): recolor in Studio (`instance set Color`) or ask the user for Open Cloud keys when colors matter.
6. In Studio: `instance set` Anchored/Position (or `build drop`), `CollisionFidelity` (`Box` for small decor, `Hull` for props you bump into, `Default`/`PreciseConvexDecomposition` for things you walk on), `CanCollide false` + `CanQuery false` on pure decoration.
7. `view camera preset=front target=<model>` → `view screenshot`, next to `design show <reference>`. Wrong way round? `build pivot rotate=[0, 180, 0]`.

## 6. Done checklist

- [ ] Traces to an approved reference; the report names it.
- [ ] Size matches the plan in studs (`explore inspect` bounds).
- [ ] Inside the budget (`blender_export check`, or part count from `explore inspect`).
- [ ] One MeshPart per asset where possible (palette bake), sensible collision, decor not collidable.
- [ ] Screenshot from the front and one other angle looks like the reference.
