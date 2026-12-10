# Fixing UGC upload-validation failures

Load when a UGC avatar item (an accessory, layered clothing, a body part or a bundle) fails, or must pass, Roblox's upload validation, or the user pastes a validation failure list. How to make the item, its limits and its fees are in `ugc-items.md`.

## 1. Get the real failure list

- gaxia-rbx-tools has no validator, and you can't rebuild one: never guess failures from the item or add checks of your own.
- The failure list comes from Roblox: Studio's upload flow for the item, or Studio Assistant's validation command, which the user runs and pastes. Explain each failure in plain words (creators are often artists, not scripters): what is wrong, and whether you can fix it, it needs their OK, or it needs their 3D, paint or animation program.
- An `error` instead of a result, or a fail that lists no failures, means the check didn't finish. If it points at the item's layout or asset type, fix that; if it looks transient, ask for one more run; otherwise report it and stop.
- A validation run is slow (minutes). Batch all the fixes into one round before asking for the next run.

## 2. Rules

1. **Work on a copy.** Clone the item into a Folder named `<Name>_fixed` next to the original and fix only the clone (`Workspace.Hat_fixed.Hat`, not the Folder). Keep the clone's name unless a failure is about the name: validation reads it. If a `_fixed` copy already exists, ask whether to continue on it or start again.
2. **Snapshot it:** `explore snapshot deep:true root=<the copy> snapshot=<Name>_fixed` before the first change. `explore diff` against it is your change log (instance, property, old, new), and `instance restore` undoes any of it.
3. **The asset type comes from the item** (the accessory's type, the bundle's parts). If you can't tell, ask. Changing the type so a check stops firing is not a fix.
4. **Keep the item what it is.** Without the user's word, nothing visible goes away or gets hidden (parts, textures, SurfaceAppearances, maps), and no mesh, cage, texture or animation id is swapped for another asset. A pass bought by turning it into a different item is a fail.
5. **Warnings don't block upload.** Use them as clues to the failures; don't change things just to silence them.
6. **No uploads, no publishing** of any kind: meshes, images, animations, packages or the item itself. Uploads cost the user's Robux (`ugc-items.md`).

## 3. Sort every failure

| Kind | What it covers | What you do |
|---|---|---|
| Safe | changes nobody can see: names, schema values, reparenting, removing things that don't render, flags | `instance set` in one batch; it goes in the change log |
| Needs OK | anything that could change the look on an avatar: appearance properties, sizes or positions of visible parts, attachments, body scales, any rendered piece added or taken away | list the changes and get one OK per round, unless the user already approved it |
| Not in Studio | mesh geometry, UVs, skinning, cages, FACS data, texture pixels, animation keyframes, data Studio generates (texture packs, hidden-surface-removal data) | explain how to fix it in their 3D, paint or animation program |

Why the last row can't be done here: scripts can't write `MeshId`, and EditableMesh and EditableImage edits live only in memory, so they can neither be saved nor validated.

## 4. Studio facts

- Validation wants every part **unanchored** (`Anchored = false`).
- A `CollisionFidelity` you set lands a moment later: wait about 0.1 s before reading it back.
- A hand-built Accessory Handle keeps the default Color (163, 162, 165) and `Massless = false` (`ugc-items.md` → Accessory handles).

## 5. The loop

1. Failure list in, sorted (§3).
2. Ask once for all the needs-OK changes of this round (one change per round if the user wants to go step by step).
3. Apply the safe and approved changes in one batch.
4. Ask for one validation run of the copy. New failures after a fix are normal: back to 1.
5. Stop when the copy passes, when the only failures left need another program, or when a round makes no progress.

## 6. Report

- The result, and where the copy is.
- What you fixed, and the change log (`explore diff`).
- What still needs the user's OK.
- Failures Studio can't fix, with the fix to make in their modelling program.
