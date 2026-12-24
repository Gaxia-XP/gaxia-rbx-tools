---
name: building
description: Building Roblox worlds and levels - references and moodboard first, blockout, scale and gameplay metrics, layout, detailing with parts, CSG, voxels, and scatter, terrain generation and painting, lighting and atmosphere presets, organization, performance, and screenshot verification. Use for maps, obbies, arenas, towns, interiors, and environments; the roblox-builder agent preloads it.
user-invocable: false
---

# Building Worlds

A world is done when it plays right (reachable, readable paths, correct metrics), looks like the agreed references from the angles players see, and stays inside its performance budget.

## 1. References and moodboard first

- Collect 3–6 images for the look (`design fetch`): games in the same genre, concept art, real places. Or generate a concept (`design generate` "top-down layout of a pirate cove, stylized") or sketch the layout (`design sketch shapes=[…]` as a top-down map with labeled zones). When the user wants to see the place itself before it is built, the session that talks to them renders it first with the `previewing-game-scenes` skill.
- Agree with the user on: **style** (classic stud / blocky, low-poly, cartoon / stylized, pixel / voxel, realistic), **palette** (3–5 main colors + accents), **time of day / mood** (→ an environment preset), **layout** (zones and the path through them).
- Note the choices on the approved references so every later step can point to them.
- Read `references/scene-principles.md` (composition, color and value, naturalness, lighting, genre fit, amateur tells) and the chosen style's guide: `references/style-classic-stud.md`, `references/style-low-poly.md`, `references/style-cartoon.md` or `references/style-pixel.md`. They set grid, edges, palette, materials and the lighting recipe. Realistic has no guide yet; use the principles alone.

## 2. Metrics (default character)

| Thing | Size |
|---|---|
| Character | ~5 studs tall, ~2 wide |
| Jump | ~7 studs up, ~8 across (WalkSpeed 16, JumpPower 50) |
| Door | 4–5 wide, 7–8 tall |
| Ceiling / floor height | 12–16 studs per story |
| Corridor | 8–12 wide |
| Stairs | 1 stud rise, 1–2 studs run per step, or a ramp ≤ 45° |
| Walkable slope | < 89° by default; keep paths under ~40° |

Obbies: first jumps 4–6 studs across, the hardest ~7–8; never beyond 8 without a boost pad or ladder.

## 3. Blockout, then detail

1. **Blockout** with plain gray Parts: floors, walls, the path, key landmarks. One `instance create` per zone with nested children, named by role (`Map.Harbor.Dock`, not `Part`).
2. Check it: `build lint goals=[...]` (walking paths from each SpawnLocation, or from `start`, to each goal: a part to stand on, a model to reach, or an `"x,y,z"` spot; plus hover gaps, floating structures, loose parts, z-fighting and overlaps), `view camera preset=top target=Workspace.Map` for the layout, a screenshot from the player's height at spawn. Pathfinding can't route jumps: check gaps with `inspect` bounds.
3. **Show the user the blockout** before detailing when the layout was not fully specified.
4. **Detail** in passes: shapes (CSG cut-outs, wedges, cylinders), then materials and colors from the palette, then props, then decoration.

## 4. Tools for each job

| Job | Tool |
|---|---|
| Structures and props from parts | `instance create` (nested), `build group`, `build weld` |
| Repeating pieces (fence, columns, windows, seats) | `instance clone pattern=linear|grid|radial` |
| Stacking and snapping (lamp on table, roof on walls) | `build align side=+y …`, `build drop` |
| Rotating and facing | `build pivot rotation|rotate|look_at` |
| Windows, doors, arches | `build csg mode=subtract` |
| Pixel art, voxel props | `build voxels` |
| A prototype-grid look on blocks, walls and floors (part colours stay) | `build texture paths=[…] tile=4`; `tile=8` on surfaces 40+ studs long; `layout=fit` puts tile lines on every block edge |
| Trees, rocks, grass tufts, debris | `build scatter templates=[…] surfaces=["Grass"] spacing max_slope scale_range` |
| Custom meshes, and every production prop or cosmetic players own, equip, or win | the modeling skill (Blender); parts only for a greybox the report calls one (modeling §2) |
| Ground | `terrain generate` (hills, bands, water), `terrain fill` (shapes; `Air` carves), `terrain replace` (paint paths and beaches) |
| Mood | `environment apply preset=…` then overrides |

Materials: pick from Roblox materials (`Wood`, `WoodPlanks`, `Slate`, `Brick`, `Cobblestone`, `Concrete`, `Metal`, `Grass`, `Sand`, `Neon` for glow). Keep 3–5 per zone; the style guides narrow this (classic stud: Plastic or SmoothPlastic, Glass panes, Neon for hazards; low-poly: SmoothPlastic, Neon and Glass only as its guide allows; cartoon: SmoothPlastic plus 1–2 textured).

## 5. Terrain

- `terrain generate min max base_height amplitude feature_size seed` makes rolling hills in one call; `bands` choose materials by height; `water_level` fills lakes.
- Then shape: `terrain fill` balls and blocks for mountains, `Air` shapes for caves and rivers; `terrain replace` to paint paths (Grass → Ground/Pavement) and shores (→ Sand).
- Scatter after terrain: templates in `ServerStorage.Assets`, `surfaces: ["Grass", "LeafyGrass"]`, `max_slope: 30`, `spacing` ≥ the object's width.

## 6. Lighting and atmosphere

- Start from the agreed mood: `environment apply preset=day|morning|sunset|night|overcast|foggy|horror|space|underwater|cartoon`, then override (`lighting {ClockTime}`, `atmosphere {Density, Color}`, `effects {bloom, color_correction}`).
- Night and interiors need local lights (PointLight/SpotLight in lamps) and emissive `Neon` accents.
- A custom sky needs verified skybox image ids (`sky {skybox: id}`); don't invent them.
- `environment inspect` shows the current setup.

## 7. Organization

```
Workspace/Map/<Zone>/{Structures, Props, Decor}
Workspace/Gameplay/{Spawns, Checkpoints, Collectibles, Hazards, Triggers}
ServerStorage/Assets/{Props, Templates}
```

- Unique PascalCase names for anything scripts or other agents address; tags and attributes from the plan's Contracts on gameplay objects.
- Everything static is `Anchored`. Decoration the player never touches: `CanCollide false`, `CanQuery false`, `CanTouch false`. Invisible walls: `Transparency 1` on a part in `Map.Boundaries`.

## 8. Performance budget

- Parts: aim under ~5,000 in a small map, ~20,000 in a large one. Merge repeated detail (unions, meshes, voxels) and prefer fewer bigger parts.
- Unanchored parts cost physics; keep them to what must move.
- Big maps: enable `Workspace.StreamingEnabled` and keep gameplay-critical objects close to where they're used (the scripting skill's `references/streaming.md` has the conversion checklist).
- Draw calls, triangles, scene memory, "lag on phone", a pass before launch: `references/scene-health.md`.
- Lights with shadows and particle emitters add up; see the audio-vfx skill budgets.
- `build lint` counts every part in Workspace against these budgets (even when `paths` checks one zone) and flags spots where more than 4 shadow-casting lights reach, including the middle of a ring of lights.
- `floating` names anchored structures (parts joined by touch or a constraint) that never reach the ground: a surface lies below, they don't rest on it, and they touch no terrain. Lowest gap first, with the move down. A structure named like sky decor or flying things (cloud, bird, balloon, ...) or an obby course (stage, platform, checkpoint, ...) is left out and listed in `notes`. Anything else that floats on purpose gets the attribute `FloatsOnPurpose = true` on its part, model or folder (`hover_gap` honours it too).
- Overlaps, in three issues. `hidden_part`: a visible part about 90% inside opaque block parts, so it only costs budget (parts with lights, effects, sounds, prompts, scripts, joints or tags, PrimaryParts, spawns and seats are left out). `poke_through`: a part through a slab (wall, floor, tabletop) that sticks out a little (up to 1 stud) on the far side where it shows, e.g. a table leg through the top; an even pass-through, like a post through a deck, or a chimney well above a roof, is meant. `clipping`: parts of two models that look different going sideways at least 0.2 studs into each other (the outermost model below a folder; loose parts, same-look overlaps such as kit walls or canopies, and sinking into what's below don't count), with the move that takes the smaller model out. Parts at Transparency 0.9 or more (barriers, touch triggers) never count, and only nearly opaque block parts (0.2 or less, not glass, no SpecialMesh) hide anything. The attribute `OverlapsOnPurpose = true` on a part or its model skips it.
- It lists up to 60 issues, taking each kind in turn; `truncated` says how many more there are, and `counts` counts them all. Fix those, then lint again.

## 9. Verify

- Numbers first: `build lint` (with `goals`) for the whole scene, `explore inspect` bounds for sizes and gaps, `explore raycast` for "is there ground here", `explore route` for one route (it plans the jumps).
- Then pixels: `view camera preset=isometric target=<zone>` + `view screenshot`, one from the top, and one at player height from the spawn. Compare with the references (`design show`).
- Grade the look with `references/review-rubric.md` (10 criteria, 1–5, from those three screenshots plus lint and `environment inspect`), and fix every criterion at 3 or below before reporting.
- `view clear` before reporting.

## 10. Done checklist

- [ ] Layout and look trace to agreed references.
- [ ] Metrics respected (jumps, doors, corridors); paths reachable.
- [ ] Organized, uniquely named, anchored; decor non-collidable.
- [ ] Lighting preset applied and tuned.
- [ ] Within the part budget; screenshots from the key angles taken.
- [ ] `build lint` (with `goals`) reports nothing, or only issues that are on purpose.
- [ ] Rubric verdict good (≥ 4.0), or the remaining fixes reported to the user.
