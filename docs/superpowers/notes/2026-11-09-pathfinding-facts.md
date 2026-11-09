# Pathfinding M0: measured facts

The open facts from the design's §11 (`docs/superpowers/specs/2026-11-09-super-pathfinding-design.md`), measured in the scratch place PF-Bench (`C:\dev\pf-bench\PF-Bench.rbxl`, built with rojo 7.7.0 from `pathfinding-probes/pf-bench.project.json`: a 2048 x 16 x 2048 Baseplate and a SpawnLocation).

- The probe track is `pathfinding-probes/track.luau` (`script run`). It builds `Workspace.PF_Probe`: a runway, 33 gap pairs (8.0 to 16.0 studs edge to edge, 100 studs up), steps, ledges, wedges, a truss, rung ladders, a Terrain water pool with exit ledges, and a ProximityPrompt.
- Each probe's code is in `pathfinding-probes/`, so any number here can be measured again.
- Studio: version-67c8b1dedbb74fed. Dev PC: GAXIA.

## Facts

| Id | Fact | Value | How measured | Consequence |
|---|---|---|---|---|
| F0 | `vector` interop: `typeof(vector.create(1,2,3))`, `.x` and `.X`, Raycast with `vector` arguments | | `engine.luau` | |
| F0c | A ModuleScript loader: `require` between ModuleScripts made from `Source`, under CoreGui and with Parent nil | | `engine.luau` | |
| F1 | Does a death during `playtest run` hang the run (seen 2026-10-03)? | | `life.luau` | |
| F2 | `Humanoid:Move` from the client with the default controls off: steady speed, time to 95 %, magnitude 0.5 | | `move.luau` | |
| F3 | Jumps with the controls off (`Jump = true`, `ChangeState(Jumping)`), take-off speed, apex; air steering and braking | | `move.luau` | |
| F4 | Largest step walked without a jump, steepest wedge walked, the body's collision box (R15, R6) | | `limits.luau`, `r6.luau` | |
| F5 | Climbing: TrussPart, rung spacings, climb speed | | `climbswim.luau` | |
| F6 | Swimming: speed, rising, climbing out onto ledges 1, 2 and 3 studs above the water | | `climbswim.luau` | |
| F7a | Does `ProximityPrompt:InputHoldBegin()` / `InputHoldEnd()` from client code fire the prompt? | | `prompt.luau` | |
| F8a | Report size: what arrives from a 50,000-character return, and from a 50,000-character RemoteEvent | | `prompt.luau` | |
| F9 | A ControllerManager character: does `Humanoid:Move` drive it? | | `limits.luau` (time-box 20 min) | |
| F10 | Query costs (Raycast, Blockcast, GetPartBoundsInBox, GetPartsInPart, ReadVoxels), box-query precision on turned shapes, and query behaviour (CanQuery, CollisionGroup, Terrain) | | `engine.luau` | |
| F11 | The real limits: `overhang` (largest flat gap cleared minus the centre's travel) at WalkSpeed 16 and 24, `ledgeBonus` (highest ledge landed minus the rise) | | `limits.luau` | |

## Choices

(Filled in Task 2 from F0, F0c and F10.)

## Consequences for M1

(Filled in Task 4.)

## For M2

(Filled in Task 4.)
