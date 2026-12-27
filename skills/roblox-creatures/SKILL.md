---
name: roblox-creatures
description: "Creature case studies and ready-made creature templates. A finished, owner-approved animated ice dragon to reuse or turn into another dragon, wyvern, drake or boss (skinned mesh, rig, 16 clips, particle effects, sounds, controller kit, build scripts, playbook, pitfalls), a scripted Blender kit that builds a Soft Facet creature from a six-view sheet, and studies of armored fish, pleated fins, fleshy feet and gill fans. Use when a game needs an animated creature or monster, a dragon, wings, flight, a breath attack or a tail swipe, or for Riftjaw, Peony Betta, Axolotl or similar anatomy. Thai triggers: มังกร, ปั้นมังกร, สัตว์ประหลาด, มอนสเตอร์, บอส, ท่าบิน, พ่นไฟ, พ่นน้ำแข็ง."
---

# Creature case studies

Identify the anatomy in the request and pick the closest example below. For a new animal, decide its counts, proportions and posture from its own reference. Transfer only the relevant technique. If the user asks for a concept first, use reference-design and finish at the concept. For a revision, start with the approved views and compare the whole asset again after each local change.

Use only the relevant anatomy. For a Soft Facet creature from a six-view sheet, start with [the scripted kit](#soft-facet-creatures-from-a-view-sheet). For the shared workflow see [reference design](../reference-design/SKILL.md), [modeling](../modeling/SKILL.md), [baking](../model-baking/SKILL.md) and [reference matching](../reference-matching/SKILL.md). When the working project has a `Creature-Workflow` archive, consult its index, approved views, per-creature history and exact version scripts. Keep the archive intact. Work in a new version and record source roles, decisions, settings, images and outstanding differences. The examples below are historical study models, sometimes above production budgets.

## Animated creature: the ice dragon template

`ice-dragon/` is a complete game creature that the owner passed: a low-poly dragon with a skinned mesh, 64 bones, 16 clips, effects, sounds and a controller. For a dragon, a wyvern, a winged or four-legged monster, or any creature with a breath, claw or tail attack, **start from it instead of an empty file**.

- [Playbook](ice-dragon/playbook.md): see it in Studio without an upload, put it in a game, make another creature from it. Read this first.
- [Do, don't and pitfalls](ice-dragon/dos-and-donts.md): read it before you pose or change anything.
- [Guide](ice-dragon/guide.md): how each step works, with the numbers.

```
python skills/roblox-creatures/ice-dragon/source/make.py new <your folder> EmberDragon
```

Its style is faceted low poly with light edge lines. For soft bodies use the Soft Facet kit below; it has no rig or clips, and this template shows how to add them.

## Riftjaw

Check the V-shaped open mouth, layered jaw, eye spacing, fin count and longer upper tail lobe before armor detail. Use [hard surfaces](../modeling/references/style-hard-surface.md). V2 used 17 hull sections, a separate silver mandible and four nested bands from dark red to warm yellow with half widths 16, 12, 8.3 and 5.4 in drawing units. The plates stayed angular. Only the fissure material emitted light (.55). Test that the red edge and orange core survive the target lighting.

One warped plate baked almost black. Compare triangle and polygon normals and take a second probe toward the triangle center rather than lifting the brightness of all armor. Historical light samples in the original project can be replayed only for the original geometry and lighting. The shared single-material baker cannot reproduce multiple emissive materials directly.

## Peony Betta

Use [stylized forms](../modeling/references/style-stylized.md). The refined body used 24 samples per ring with signed powers of sine and cosine (exponent .66), plus one subdivision level on the body and mouth. Check both smooth normals and same-vertex color continuity for checkerboard cheeks.

Give the pleated fan two sides and real thickness. For normalized distance r from the root, sink the base by 11 × max(0, 1 − r/.27)² drawing units and attenuate the wave by min(1, r/.30)^1.6. The test used 77 drawing units per stud. Blend the five nearest body colors weighted by 1/(.001 + distance²), fading the body contribution across successive rows as 1, .99, .60, .12, 0. Adapt lengths and weights to the actual rows. Check both roots, the tucked underside and the tail overlap.

## Axolotl

Use [Soft Facet](../modeling/references/style-soft-facet.md). Establish a broad rounded-square head, paired square eyes, a smiling mouth, three gill branches per side, four toes on each front foot and five on each hind foot for this design. Use the front for expression, side for the lifted tail and belly, top for stance, and underside for the webs and attachment depth.

Give each gill a pale structural stem and overlapping colored leaf layers. Vary depth between rows. Sweeping the whole fan backward made the far gill disappear at three-quarter view. Keep a wide center plane on each toe and fade the highlights at both ends. V7's full white ridge was judged too bright. V8 used half the white mix and the owner liked the edge treatment but flagged the overall shape. V9 revisited the jaw, stance, belly, tail and fan depth. Treat it as a study awaiting review, not a new default. Recheck all six views after local edits.

A separate 2026-12-20 build from a six-view sheet (`scripts/axolotl.py`) was judged close to that sheet. It used five toes on every foot because that sheet showed five: count the toes on the sheet in hand. Lobe faces turned mostly forward (normal .30, .95) kept the far gill readable at three-quarter view.

## Soft Facet creatures from a view sheet

`scripts/` builds a creature in headless Blender from coordinates measured on a sheet, bakes the edge lines and renders the six sheet views. The 2026-12-20 axolotl (17.8k triangles) and peony betta (6.1k) were judged close to their sheets. Earlier tries that missed:
- **Image-to-3D (Pixal3D in ComfyUI)**: right silhouette but doubled fins and noisy surfaces. Its multi-view mode doubled parts where the AI-drawn views disagreed.
- **Faceted everything**: limbs and toes read as crystals, and edge lines across leaves and fin pleats read as shards.
- **Smooth everything**: read as a soft vinyl toy, not the sheet.

Steps:
1. Zoom each view with a pixel grid and read the numbers from it. Take lengths and heights from the side view and widths from the top and front views. The front view is often drawn larger: compare it with the others by height, never by pixels.
2. Write `<creature>.py` against `kit.py`. Give each surface kind its own part: faceted head and body (`oval` lofts; the head from the front-view outline, 16 points, scaled per station), plain smooth parts (limbs, toes, lips, eyes and mouth; `tube(..., sub=1)`, `plate`) and leaves or pleats (`petal`, `fan`, `blade`). Lay square skin marks with `mark` and a `Skin`, never as raised geometry.
3. Run `python scripts/run.py <creature>.py <out>`. It bakes each part with the preset named in `export(bake=...)`. After the bake, `render.py` paints the marks, then rounds the faceted parts with a 2-segment bevel and weighted normals, or shades leaves and pleats smooth up to an angle (`export(soft=...)`). It writes `<out>/<name>_softfacet.glb` and `<out>/renders/`.
4. Compare all six renders with the sheet, close-ups included (see [reference matching](../reference-matching/SKILL.md)). Fix the numbers and rerun. One run takes about a minute.

Bake the lines before rounding. A rounded edge splits into small bends that `bake_edge_style.py` cannot see. The body preset is fainter than the obby lobby preset in roblox-dev's `soft-facet.md`, because these sheets show faint edges. A pleat or leaf needs one constant thin line along its ridge (`--max-width 0.045`). With wider lines the width changes from face to face and draws ticks.

Not covered yet: a rig, a Studio import or upload, and Roblox lighting. The renders use an EEVEE preview light.
