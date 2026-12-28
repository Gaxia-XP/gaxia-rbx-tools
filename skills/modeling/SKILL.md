---
name: modeling
description: Design-first 3D modeling for Roblox across styles (low-poly, pixel/voxel, stylized, modular kits, semi-realistic), choosing between Studio parts, the Studio `mesh` tool (EditableMesh sculpting), and Blender meshes, and the Blender → Studio pipeline (scale, orientation, colors, collision, verification). A reference or concept must be agreed before modeling. Use for props, characters, vehicles, and buildings; the builder agents preload it.
user-invocable: false
---

# Modeling for Roblox

A model is done when it matches an agreed reference, sits at the right size in studs, stays inside its triangle/part budget, and looks right in a Studio screenshot next to that reference.

## 1. Design gate: the design is clear before the first primitive

For concept options, frames from a clip or consistent model sheets use [reference-design](../reference-design/SKILL.md). Reuse the approved views and note which one controls each dimension. A supplied design or an explicit delegation of design judgment follows the [orchestrator gate](../orchestrator/SKILL.md#design-gate).

Don't start modeling from a vague idea. First get a reference, then agree on it:

1. **Find** 2–4 references with `design fetch` (the user's links, the Creator Store, Sketchfab/ArtStation/Pinterest pages, screenshots of games in the same style).
2. **Generate** a concept with `design generate` (if it fails, because no image program is ready or all are at their limits: a subagent sketches a labelled stand-in and reports it; the main session follows [orchestrator, Design images](../orchestrator/SKILL.md#design-images)). Ask for the view you'll model from: *"low-poly treasure chest, front view, orthographic, plain white background, flat colors"*. A front + side pair is ideal.
3. **Sketch** when neither fits: `design sketch shapes=[…]` for a silhouette with proportions, `design sketch pixels=[…]` for pixel art (which becomes voxels directly).

Show it and **get the user's OK** (or their pick between options). Then pin down, in the note of the approved reference:

- **Style** (§3), **size** in studs (a character is ~5 tall, a door 4×7–8, a ceiling 12+), **palette** (3–6 colors, as hex), **budget** (§4), and **where it's seen** (close-up hero prop vs. background filler).

When you work from a brief with no user in the loop, follow the brief's reference and list any choice you made yourself.

## 2. Pick the route

| Need | Route |
|---|---|
| Blocky, architectural, or quick props; things the user will tweak in Studio | Parts: one `instance create` with nested children; `build csg` for cut-outs; `build group` + `build weld` to finish |
| Pixel art sprites, small voxel props (up to a few hundred merged parts) | `build voxels` in Studio (grid or layers, palette, voxel size) |
| Organic or curved props (rocks, trees, crystals, mushrooms, stylized heads), bent/twisted/tapered shapes, vertex-colored low-poly, parts that should become one mesh | the `mesh` tool in Studio (§5) |
| A soft body (a sitting animal, a cushion), a curvy vehicle, colour versions of one model, a hero prop with soft shadows painted in | sculpted in code, baked and uploaded: [code-models](../mesh-modeling/code-models/playbook.md) |
| UV textures, skinned meshes, hero models that need hand-made topology, or a model the user wants as a Blender file | Blender (`blender_*` tools), then `asset import` |
| One object in many sizes, counts or colours (stalls, fences, bridges, shelves, buildings that grow) | a ProceduralModel that assembles ready mesh pieces: [procedural-models](../procedural-models/SKILL.md) |
| Big or detailed voxel models | `blender_model voxels`: one mesh, outer faces only, palette texture (one MeshPart) |
| Common real-world props (a chair, a car) the user doesn't need custom | a free Creator Store model, chosen and cleaned with the `asset-vetting` gates |

**Production props and cosmetics are modeled in Blender** (`blender-builder`, the `blender-modeling` skill): anything players own, equip, or get as a reward (chairs, thrones, pets, skins) and hero props in the game's showcase spots. Never assemble them from Studio primitive Parts (blocks, balls, cylinders) as a shortcut: a stack of primitives reads as a placeholder next to published meshes, and the owner rejects it. Part-built models are fine for a greybox, placeholder, or prototype only, and the report calls them that. If no Blender answers, follow the `blender-modeling` skill's Workflow step 1; don't fall back to parts.

## 3. Style techniques

Choose by surface and viewing distance. Read [Soft Facet](references/style-soft-facet.md) for wide planes with soft transitions, [stylized forms](references/style-stylized.md) for continuous surfaces and attachment roots, or [hard surfaces](references/style-hard-surface.md) for shells, armor and recessed panels. A single asset can mix them. For fins, legs and gill fans see [creature cases](../roblox-creatures/SKILL.md).

**Low-poly**
- Silhouette first: block the big masses, check the outline from the front and side before any detail.
- Round things get 8–16 segments. Facets are the style, so shade **flat** (`blender_model shade mode=flat`, or `lowpoly`, which also decimates: `ratio` 0.3–0.6, or `planar_angle` 5–15° to merge flat areas).
- Color by face region, not texture painting: `blender_material set color=… faces=top|sides|bottom|{normal}|{above}|{below}`, then `blender_material palette` bakes every color into one tiny texture so Roblox gets one MeshPart.
- Fake detail with color steps and a few bevelled edges, not geometry. Avoid long thin triangles.

**Pixel / voxel**
- Design it as pixel art first (`design sketch pixels`, 5–32 px per side, 3–16 colors by model type (references/style-pixel.md §2), a darker outline color for upright sprites only); the same rows then feed `build voxels` or `blender_model voxels` unchanged.
- Upright sprites (`grid`) for items (signs are building's); `layers` (horizontal slices, bottom up, top row = back) for 3D objects.
- Voxel size sets the scale: a 6×20 sword at 0.25 studs is 5 studs long.
- SmoothPlastic, no image textures except a voxel mesh's flat palette texture, hard edges. Keep the palette consistent across a set.
- The full rules (voxel sizes, ramps, outlines, characters and accessories, item recipes, route budgets) are in [references/style-pixel.md](references/style-pixel.md); read it before any pixel or voxel model.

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

Textures: 1024 px max (Roblox takes images up to 4096×4096, but its docs give 1024×1024 as the most for a mesh's texture map); 256–512 is plenty for props. Each extra material on a mesh becomes an extra MeshPart.

## 5. Modeling in Studio with `mesh`

One MeshPart built and sculpted in Studio, no Blender round-trip. Tool mechanics (coordinates, `where`, saving, publishing) are in `studio-tools` §11. **Build every `mesh` prop with the `mesh-modeling` skill**: its rules, build sheet, patterns, tested blueprints, and preview checklist are what keep pieces from floating, facing the wrong way, or hiding.

1. **Silhouette** from primitives: `mesh create shape=… size=…` with enough `segments`/`detail`/`sides` to bend, plus `add` ops for the other masses (each with its own `position`, `rotation`, `color`).
2. **Form** with deformers (`taper`, `bend`, `twist`, `noise`, `flatten`), then `stroke` brushes for local shapes (`symmetry: "x"` for faces and bodies).
3. **Detail** last: `subdivide` (quads; each level is 4× the triangles on quads, and 6× on triangles such as cone tips and cap centers) once the silhouette is right; `extrude`/`inset` with `where: {side: …}` for panels, windows, and trims.
4. **Color** from the approved palette: `paint` faces for low-poly regions, `gradient` + `cavity` + `color_noise` for organic ones. Shade `smooth: "flat"` for low-poly and crystals; keep the default auto-smooth for organic shapes.
5. **Check** `mesh info path=…` (triangles against §4, open edges) and screenshot next to the reference. Fix with more `mesh edit` calls; Ctrl+Z / `instance undo` steps back one call.
6. **Ship**: mesh-tool parts show as boxes in playtests and live games until `mesh publish`, which uploads an asset: ask the user first.

Recipes that work (tune sizes and colors to the reference):

| Prop | `mesh create` |
|---|---|
| Boulder | `shape: "sphere", size: [7, 4.5, 6], detail: 10`; ops `noise {amount: 0.7, scale: 3.5, octaves: 4}`, `flatten {axis: "y", value: -1.6, where: {below: -1.6}}`, `smooth {iterations: 2, factor: 0.4}`, `gradient {axis: "y", stops: ["#4d4c52", "#8f8b83"]}`, `cavity {strength: 0.7}`, `color_noise {amount: 0.06}` |
| Tree | `shape: "cylinder", size: [1.4, 9, 1.4], sides: 10, segments: [1, 10, 1]`; ops `taper {axis: "y", factor: 0.45}`, `bend {axis: "y", toward: "x", angle: 18}`, `paint {color: "#6b4a2b"}`, two `add {shape: "sphere", size: …, position: …, color: "#3f8f3a"}` for the canopy, `noise {amount: 0.45, scale: 2, where: {above: 3.5}}` |
| Crystal cluster | `shape: "cone", size: [1.6, 5, 1.6], sides: 6, top_scale: 0.15, smooth: "flat"`; ops three `add {shape: "cylinder", sides: 6, top_scale: 0.1, position: …, rotation: …}`, `gradient {axis: "y", stops: ["#3a2c7a", "#58d6ff", "#e9fbff"]}` |
| Twisted column | `shape: "box", size: [1.6, 8, 1.6], segments: [1, 16, 1], bevel: 0.25`; ops `twist {axis: "y", angle: 120}` |
| Head | `shape: "sphere", size: [3.2, 3.8, 3.4], detail: 14`; ops `stroke {brush: "draw", invert: true, symmetry: "x"}` for eye sockets, `grab` for the jaw, `crease` for the mouth, `inflate` for cheeks, `paint {mode: "verts"}` for skin and eyes |

## 6. Blender → Studio pipeline

For a local file or render request stop at the requested artifact. Keep separate pivots and original Paint attributes for a [vertex-painted bake](../model-baking/SKILL.md). That preview uses the checked package via mesh operations and skips the join, palette conversion and asset import in the standard route below. Confirm authorization before any upload.

Conventions: 1 Blender unit = 1 stud, Z up, the model's front faces −Y in Blender (its Front view). In Studio, characters face −Z; check the facing after import and turn it if needed (step 7). Put the origin at the bottom center (`blender_scene origin to=bottom`) so the model sits on whatever it's dropped onto.

1. `blender_view reference image=<approved concept path> view=front height=<studs>` and model against it; `blender_view render ortho=true view=front` to compare silhouettes.
2. `blender_scene apply_transform` on every object; `blender_scene join` the parts that are one asset.
3. `blender_export check` — fix every issue (triangles, unapplied transforms, too many materials, missing UVs).
4. `blender_export export format=glb path=<name>.glb` → absolute path.
5. `asset import file=<path>`:
   - With Open Cloud configured, materials and textures come through.
   - Without it, the EditableMesh route brings **geometry only** (first mesh, no colors or textures) as a `mesh` part: color it with `mesh edit` ops (`paint`, `gradient`), or ask the user for Open Cloud keys when textures matter. Like every `mesh` part, it needs `mesh publish` before it shows in playtests (§5).
6. In Studio: `instance set` Anchored/Position (or `build drop`), `CollisionFidelity` (`Box` for small decor, `Hull` for props you bump into, `Default`/`PreciseConvexDecomposition` for things you walk on), `CanCollide false` + `CanQuery false` on pure decoration.
7. `view camera preset=front target=<model>` → `view screenshot`, next to `design show <reference>`. Wrong way round? `build pivot rotate=[0, 180, 0]`.

## 7. Done checklist

- [ ] Recheck the full silhouette and proportions after local edits with [reference-matching](../reference-matching/SKILL.md). Report remaining differences separately from technical checks.

- [ ] Traces to an approved reference; the report names it.
- [ ] Size matches the plan in studs (`explore inspect` bounds).
- [ ] Inside the budget (`blender_export check`, or part count from `explore inspect`).
- [ ] One MeshPart per asset where possible (palette bake), sensible collision, decor not collidable.
- [ ] `mesh` parts published with the user's OK, or the report says they show as boxes in playtests until then.
- [ ] Screenshot from the front and one other angle looks like the reference.
