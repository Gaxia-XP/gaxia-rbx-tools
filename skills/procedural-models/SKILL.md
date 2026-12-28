---
name: procedural-models
description: "One object in any size, count or colour from the same code, with Roblox's ProceduralModel: market stalls, bridges, fences, stairs, shelves, signs, rows of seats, tycoon buildings that grow. Ready pieces are sculpted once and a generator puts them together again whenever its Size or an option changes. Ships a drop-in kit (assembler, piece maker with soft shadows, checker, a finished market stall and a bridge), a playbook, a guide and pitfalls. Use when something must come in several sizes or variants, when a builder wants to drag an object longer and get more of it instead of a stretched one, when an upgrade makes a building bigger, or when the user says ProceduralModel, procedural, parametric, generator, ปรับขนาดได้ or หลายขนาด."
---

# Procedural models

A **ProceduralModel** is a Model with a `Generator`, a ModuleScript that Roblox runs again whenever the model's `Size` or one of its options changes. Drag a stall wider and it gets more stripes, bays and goods, not wider ones.

**The rule of this skill: let it assemble, never sculpt.** The generator clones, stretches, counts and recolours mesh pieces that were made once. Sculpting inside a generator looks slightly better, takes 20 times as long, and its meshes are gone when the place is opened again.

## Is this the right tool?

| The object | Route |
|---|---|
| One shape in one size, however many copies | A mesh: sculpt it once, upload it, clone it ([mesh-modeling](../mesh-modeling/SKILL.md), [blender-modeling](../blender-modeling/SKILL.md)). Lighter than anything here |
| The same object in several sizes, counts, colours or fillings, or one that grows during play | **A ProceduralModel that assembles ready pieces: this skill** |
| A shape whose curve itself changes during play | Build that mesh at run time. A stretched piece can't follow |
| Characters, vehicles, one hero prop | A mesh, never this |
| A building put together once by hand | A modular kit with `instance clone` and `build align` ([modeling](../modeling/SKILL.md) §3) |
| A greybox | Plain Parts |

## What is in the box

| Part | Where |
|---|---|
| **Template** | the kit `kit/ProceduralKit`, installed at `ReplicatedStorage.ProceduralKit`: `Assembler` (every generator uses it), `Pieces` and `SoftLight` (make the pieces), `Check` (tries many sizes and reports), `StallPieces` + `StallGenerator` (a finished market stall), `BridgePieces` + `BridgeGenerator` (an arched bridge), `FencePieces` + `FenceGenerator` (a plain picket fence, the shortest code to copy) |
| **Assets** | `assets/market-stall-pieces.glb` and `assets/bridge-pieces.glb`: the pieces of each as one file, one named mesh per piece, for a single upload (not tried yet) |
| **Playbook** | [playbook.md](playbook.md): see it, put it in a game, make a new object from scratch |
| **Guide** | [guide.md](guide.md): how a ProceduralModel behaves, planning by numbers, pieces, shadows, budgets, Play |
| **Pitfalls** | [pitfalls.md](pitfalls.md): symptom, cause, fix |
| **Scripts** | `scripts/dump_pieces.lua` (Lune) and `scripts/pieces_glb.py` (Python) make such a `.glb` from any pieces module |

The pieces are sculpted with two modules of the skill mesh-modeling, `Sculpt` and `CodeMesh`. They are not copied here: the caller hands them in. Pieces from Blender, the `mesh` tool or the Creator Store work as well ([guide](guide.md#pieces-from-somewhere-else)).

## Quick start

```luau
local kit = game.ReplicatedStorage.ProceduralKit
local models = game.ServerStorage.CodeModels -- from `script install kit="code-models"`
require(kit.StallPieces).build({ Sculpt = require(models.Sculpt), CodeMesh = require(models.CodeMesh) }) -- once, in Edit mode

local stall = Instance.new("ProceduralModel")
stall.Generator, stall.Size = kit.StallGenerator, Vector3.new(16, 11, 7.5)
stall:PivotTo(CFrame.new(0, 11 / 2, 0)) -- the pivot is the middle of the Size, so the floor is at y = 0
stall.Parent = workspace
stall:SetAttribute("Goods", "Fruit")
```

## Is it worth it?

The same stall, 10 × 10.5 × 7 studs, filled in three ways (Studio on the owner's PC, 2026-12-27). Pictures: `review/three-ways.jpg`, `review/four-stalls.jpg`.

| | plain Parts | sculpted in the generator | **ready pieces (this kit)** |
|---|---|---|---|
| Looks | clean but boxy | best: round, soft shadows in any size | almost the same as sculpted |
| One build | about 60 ms | about 2,000 ms | 50 to 100 ms |
| Six stalls | 0.52 s, +7 MB | 11.8 s, +78 MB | 0.48 s, +7.5 MB |
| Triangles | not counted | 26,358 | 28,104 drawn, from 27 pieces (11,838) |
| Saved with the place | yes | **no, the meshes come back empty** | yes, once the pieces are uploaded |
| Built by the server in Play | players see it | **players get a 1 × 1 × 1 stand-in** | players see it, once uploaded |

Memory is Studio's total before and after, so read it as a rough size.

**The second example is the proof of the playbook.** An agent that had never seen this kit got its files, the four texts, `Sculpt` and a reference picture, and made the bridge from them (`review/bridge.jpg`): 25 pieces, 8 to 60 studs long, 20 minutes. It also found one bug and 15 gaps in the text; all are fixed here.

## Not tested yet

Say this to the user, and check it the first time:

- **A phone.** Every number above comes from a PC.
- **A published game.** Play was tested in Studio only.
- **These pieces as uploads.** Nothing of this kit has been uploaded. Its parts were tried one by one: another model made with the same `CodeMesh` was uploaded and looks the same, in Play too; a generator that places meshes by id survives a save and reaches the client. The two `.glb` files were opened and rendered in Blender, not in Roblox: look at the direction and the colours of the first upload.
- **Closing and opening the place file.** The save was tested by writing the model to memory and loading it back.
- **Hundreds of them.** Six stood in one place. One stall is about 130 MeshParts.
- **Walking over the bridge.** Its slope (36° at 16 studs) and steps (0.27 at most) were measured with rays, not in Play.
