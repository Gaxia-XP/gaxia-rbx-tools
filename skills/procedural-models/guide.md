# Guide

How the kit works, with the numbers behind the playbook. Seen in Studio on 2026-12-27 unless marked "docs".

## How a ProceduralModel behaves

- `Generator` is a ModuleScript that returns `{ Attributes = { … }, OnGenerate = function(params, target) }`. `params` has `Size`, `Attributes` (the model's values, or your defaults) and `Pause()`. Everything you parent to `target` becomes the result, in a folder `Generated` inside the model.
- **What builds it again:** `Size`, an attribute the generator lists, the generator's own source, and another `Generator`. Moving it, `ScaleTo` and unlisted attributes don't. `ForceGeneration()` does nothing while no value has changed: set `Generator` to nil and back instead.
- **What it may make:** Parts, MeshParts from asset ids, clones, unions, lights, SurfaceGuis, scripts, EditableMesh parts. It may `require` modules and read the place.
- **Saving:** the result is saved with the model. Opening the place or pressing Play uses the saved result and builds nothing, so a finished model costs players no code at all.
- **In Play:** whoever changes a value builds. A change on the server reaches every player. A change in a LocalScript is seen by that player only.
- **Many changes at once:** 60 changes of width within a second, as when someone drags a handle, ended in one clean result.
- **Limits (docs):** not inside Actors, no Packages yet, sandboxed when it comes from the Creator Store. EditableMesh in a published game needs "Allow Mesh / Image APIs"; uploaded pieces don't.

## Planning by numbers

1. Turn the Size into names: `W, H, D`. Clamp to the smallest size that works with `params.Size:Max(…)`.
2. Fix what people expect at a fixed size: a counter at 2.4 to 3.6 studs, a railing at 3, a step at 1. Clamp a share of the size: `math.clamp(H * 0.31, 2.4, 3.6)`.
3. Count what repeats with `Assembler.fit(length, each, least, odd)`. It rounds, so with two things or more none is stretched past a quarter.
4. Derive the rest from those numbers, in one block at the top of `OnGenerate`. A number typed twice drifts apart at some size.
5. Try the plan on paper for the smallest and the largest size before you write a loop.

Supports follow their own count: the stall adds a post for every 10 studs, while its stripes stay 0.8 wide.

## Pieces

- **Attributes.** `At` = where the piece's middle sits, seen from its origin. `Triangles` = its count. `Assembler.put` uses both; `Pieces` writes them.
- **Three kinds.** Repeated ones carry the look: spend triangles there (100 to 900 each). Stretched ones must be plain along the stretched axis: a bar has two rings of points and rounded edges. Fixed ones are never stretched.
- **Mirrored sides:** turn the piece half a turn with `CFrame.Angles(0, math.pi, 0)` instead of a negative size, which Roblox doesn't allow.
- **Budget.** Thirty different pieces or fewer, about 150 parts and 30,000 triangles per object at its usual size. The stall at 10 studs: about 130 parts, 28,000 triangles. The bridge at 16 studs: about 130 parts, 42,000 triangles, more than we wanted; its beams, posts and ropes are the place to save. Copies of one mesh in one material are cheap to draw, so 27 pieces repeated beat 130 different meshes.

### Pieces from somewhere else
Any MeshPart works: from Blender, from the `mesh` tool (after `mesh publish`), from the Creator Store after vetting. Put them in the folder, anchored, without collision, unrotated, and set two attributes: `At` (Vector3, the part's middle seen from the origin you want to place it by) and `Triangles` (number). Union and Part pieces don't: `Assembler` takes MeshParts.

## Soft shadows without a bake

`SoftLight` works out, for every point of a piece, how much of the sky the boxes around it hide: 32 rays, up to 5 studs. That stands in for a Blender bake because in a repeating object each piece has the same neighbours.

- Give each piece the few boxes that matter: the ground under a post, the lid over a cabinet door, the crate around the fruit.
- The shadow is painted for the piece's own size. Up to a stretch of about 1.3 nobody notices.
- `maker.ground` paints the shadow on the floor, darkest under the object and gone at the rim. The stall stretches it to its footprint: `put("Ground", CF(), V3(W / 10, 1, D / 7))`. The bridge has one at each end.

## Speed and memory

| | Measured |
|---|---|
| Making 27 pieces, once | 0.4 s |
| One stall, code only | 8 to 41 ms |
| One stall, until the model is ready | 50 to 100 ms (30 studs wide, 370 pieces: 46 to 197 ms) |
| One bridge, 60 studs long, 390 pieces | 88 ms |
| Six stalls | 0.48 s, +7.5 MB of Studio's memory |
| 10 → 20 studs wide on the server in Play | 55 ms, all 255 pieces reached the client |

Merging the result into unions (Parts only) gave 8 parts instead of 229, and a file of 265 KB instead of 13. It isn't worth it.
