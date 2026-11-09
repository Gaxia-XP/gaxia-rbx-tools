# Pathfinding M0: measured facts

The open facts from the design's §11 (`docs/superpowers/specs/2026-11-09-super-pathfinding-design.md`), measured in the scratch place PF-Bench (`C:\dev\pf-bench\PF-Bench.rbxl`, built with rojo 7.7.0 from `pathfinding-probes/pf-bench.project.json`: a 2048 x 16 x 2048 Baseplate and a SpawnLocation).

- The probe track is `pathfinding-probes/track.luau` (`script run`). It builds `Workspace.PF_Probe`: a runway, 33 gap pairs (8.0 to 16.0 studs edge to edge, 100 studs up), steps, ledges, wedges, a truss, rung ladders, a Terrain water pool with exit ledges, and a ProximityPrompt.
- Each probe's code is in `pathfinding-probes/`, so any number here can be measured again.
- Studio: version-67c8b1dedbb74fed. Dev PC: GAXIA.

## Facts

| Id | Fact | Value | How measured | Consequence |
|---|---|---|---|---|
| F0 | `vector` interop: `typeof(vector.create(1,2,3))`, `.x` and `.X`, Raycast with `vector` arguments | In a ModuleScript: `vector` is a table with all of create, magnitude, normalize, cross, dot, floor, ceil, abs, sign, clamp, max, min, angle, lerp, zero, one. `typeof(vector.create(1,2,3))` is `Vector3`, and it equals `Vector3.new(1,2,3)`. `.x` and `.X` both read. Raycast takes `vector` arguments, `vector.magnitude` takes a Vector3, `v * v` is per component, `CFrame.new(v)` works. **`script run`'s sandbox has no `vector` global** (it is nil there). | `engine.luau`, F0 part run inside a ModuleScript under CoreGui | No conversion at the boundary. Core code must run as required modules; pasting it into `script run` fails on `vector`. |
| F0c | A ModuleScript loader: `require` between ModuleScripts made from `Source`, under CoreGui and with Parent nil | Both work: `require(A).v == 2` with the Folder under CoreGui and with its Parent nil. | `engine.luau` | The embedded core loads from ModuleScripts under CoreGui (Task 11). |
| F1 | Does a death during `playtest run` hang the run (seen 2026-10-03)? | | `life.luau` | |
| F2 | `Humanoid:Move` from the client with the default controls off: steady speed, time to 95 %, magnitude 0.5 | | `move.luau` | |
| F3 | Jumps with the controls off (`Jump = true`, `ChangeState(Jumping)`), take-off speed, apex; air steering and braking | | `move.luau` | |
| F4 | Largest step walked without a jump, steepest wedge walked, the body's collision box (R15, R6) | | `limits.luau`, `r6.luau` | |
| F5 | Climbing: TrussPart, rung spacings, climb speed | | `climbswim.luau` | |
| F6 | Swimming: speed, rising, climbing out onto ledges 1, 2 and 3 studs above the water | | `climbswim.luau` | |
| F7a | Does `ProximityPrompt:InputHoldBegin()` / `InputHoldEnd()` from client code fire the prompt? | | `prompt.luau` | |
| F8a | Report size: what arrives from a 50,000-character return, and from a 50,000-character RemoteEvent | | `prompt.luau` | |
| F9 | A ControllerManager character: does `Humanoid:Move` drive it? | | `limits.luau` (time-box 20 min) | |
| F10 | Query costs (Raycast, Blockcast, GetPartBoundsInBox, GetPartsInPart, ReadVoxels), box-query precision on turned shapes, and query behaviour (CanQuery, CollisionGroup, Terrain) | **Costs**, µs per call, median of 100 batches (mean): Raycast 100 down 1.54 (1.66); Blockcast 2 x 4.5 x 2, 1 down: miss 1.02 (1.98), hit 2.41 (3.50); GetPartBoundsInBox 2 x 4.5 x 2: empty 0.52 (0.62), on the floor 1.02 (1.35); GetPartsInPart, template at Parent nil: empty 0.60 (1.10), on the floor 3.01 (3.68); ReadVoxels 4 x 8 x 4: 1.24 (1.34). **Precision**, 100 boxes around each 8-stud shape: GetPartBoundsInBox tests the part's turned box, so it agrees with GetPartsInPart on a block turned 45° (0 of 100) but over-reports by the box's corners around a wedge (23), a ball (17) and a cylinder (2). GetPartsInPart never found a part GetPartBoundsInBox missed. **Behaviour:** CanQuery = false is ignored while CanCollide is true: it reads back false, but Raycast hits the part and GetPartBoundsInBox finds it. A part in a group not collidable with Default is skipped by both when the params' CollisionGroup is Default. Neither overlap call returns `workspace.Terrain`, even inside solid terrain; Raycast hits Terrain (once, right after a FillBlock in the same run, it hit the Baseplate below instead; a frame later it always hits). A Blockcast that starts inside terrain passes through it. Raycast with IgnoreWater off hits a water surface as Terrain with Material Water (y 20 on the pool); with IgnoreWater on it hits the floor under it. | `engine.luau` (the Terrain lines from a second run with a frame's wait) | See Choices. Queries can't miss a collidable part through CanQuery, so `unseen` (Review Focus 4) has nothing to list in Roblox. Terrain needs ReadVoxels for clearance. |
| F11 | The real limits: `overhang` (largest flat gap cleared minus the centre's travel) at WalkSpeed 16 and 24, `ledgeBonus` (highest ledge landed minus the rise) | | `limits.luau` | |

## Choices

By the plan's rules (Task 2, Step 3):

- **clear method:** `GetPartsInPart`. Its median is 2.95x GetPartBoundsInBox's on the floor (3.01 against 1.02 µs) and 1.15x in empty air, under the 4x line. It is also exact on wedges, balls and cylinders, where GetPartBoundsInBox over-reports.
- **template parent:** nil (GetPartsInPart accepts a template part with Parent nil).
- **loader parent:** CoreGui.
- **cell:** 1. (one Raycast + one clear) x 40,000 = (1.54 + 3.01) µs x 40,000 = 0.18 s, under 4 s.
- **convert vectors:** no.

## Consequences for M1

(Filled in Task 4.)

## For M2

(Filled in Task 4.)
