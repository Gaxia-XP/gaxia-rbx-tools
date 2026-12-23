# Backlog: code we still write by hand that should be a Gaxia package

The owner's list (2026-12-23) of game code that Gaxia Packages (`Gaxia-XP/gaxia-packages`) doesn't cover and that other games would reuse. It is a wish list: nothing here exists yet, so never call these names in a game. What exists is in the `gaxia-packages` skill, `playbooks/api/INDEX.md`.

## When to add an entry
Add one as soon as both are true:
1. **Gaxia has no such thing.** You searched `INDEX.md` for the job, not only for your name for it (drag → `Pointer`, ghost → `Placement`, wave → `Round`), and compared the place's bundle (attribute `GaxiaBundle` on `ReplicatedStorage.__GaxPkgs`) with the bundled one: an older place misses packages that exist by now.
2. **Another game could use it as it is.** The game's own rules and numbers stay outside, behind arguments or callbacks.

The job is already listed: raise **Games** and add what the new game needed. Gaxia has the package but it lacks a feature: use the second table. One row per job: what it does, the smallest API that would have served, where it was written by hand, and what went wrong there (that is what the package must get right). Building one is a separate task in `gaxia-packages`, with the owner's OK; when it ships in a bundle, move its row to **Done** with the bundle id.

**Order**: more games first, then more bugs met while writing it by hand.

## Missing packages

| Job | Smallest API | Games | Written by hand in | What the package must get right |
|---|---|---|---|---|
| **Path walkers**: many simple enemies on lanes, no Humanoid or physics | `Walkers.server.new(onArrive)`, `:spawn(kind, path, speed)`, `:reroute(id, path)`, `:at(id, now)`; a client half that draws them from the same path and server time | 1 | tower defence: `Lane` (53 lines), the enemy half of `LaneGame` and `EnemyView` (413) | position is a function of `GetServerTimeNow()`, so nothing is sent per frame; pooled models, one `BulkMoveTo`; turns eased; a pooled model starts clean (walk speed, yaw); a join snapshot |
| **Lane routes around obstacles** | `Routes.field(boxes, radius, goalX, minZ, maxZ)`, `Routes.find(field, x, z)` → path, blocking box | 1 | tower defence: `Routes` (197) | shortest way over grown corners, one field per body size, rebuilt only when an obstacle changes. A walker already closer than its radius to a new obstacle must still be stopped; a changed route must be compared by its length too, not only by its last corners. `AI` walks one Humanoid model at a time over PathfindingService; this is for crowds that are only numbers |
| **Timed hits**: damage at the contact, for shots and melee | `Hits.release(attackerId, targetId, damage, flight, now)`, `:step(now)`, `:incoming(targetId)`; client `Shots.fly(template, from, targetId, seconds)` with the hit effect on the target | 1 | tower defence: `LaneGame`, `EnemyView`, `ShotFx` (197). The server half exists as example code in `audio-vfx/references/projectile-hits.md` | one flight time read by both sides; the shot carries its damage; `incoming` stops overkill; the client homes the shot and the burst rides the target; bursts of several bullets |
| **Merge board**: units on cells, dragged in 3D | `MergeBoard.new({ cells, canMerge, onMerge, onMove })` on the server; `MergeDrag.start(...)` on the client | 1 | tower defence: `BoardController` (226), part of `LaneGame` (796) | server decides move / merge / swap / trash; a refused drop returns the model; a press while the last drop is with the server waits; a cancelled drag (pinch, round end) never becomes a move; full-board state |
| **Plot assignment** without a character | `Plots.claim(player)`, `.release(player)`, `.of(player)` | 1 | tower defence: `PlotService` (277). The Gaxia playbook `waves-per-plot` writes it out by hand as well | free plot, a queue when full, release on leave, `ReplicationFocus` so the lane streams with no character |
| **Portraits**: a model in a ViewportFrame | `Portrait.show(viewport, model, { yaw, fit = "body" \| "bounds" })` | 1 | tower defence: `Hud`, `GroundController` | frame a character by its body (a long weapon shrinks it otherwise) and a prop by its bounds; rebuild only when the model changes; ignore a late load after another model was asked for |
| **Animation names on the client** | `Anim` on the client, plus `Anim.UseFiles(folder)`: until a name has a published id, Studio plays the KeyframeSequence of that name | 1 | tower defence: `Animations` (71) | `GaxiaServer.Anim` is server only and needs published ids, so clips can't be tried before the upload |

## Packages that exist but fell short

| Package | Missing | Games | Met in |
|---|---|---|---|
| `Placement` | free positions (no grid), and state that lasts one round instead of the save file: `Placement.Rules.CheckFree(area, pieces, footprint, x, z)`, a ghost that takes any position | 1 | tower defence: `Ground` (81), `GroundController` (403) |
| `Pointer` | a drag that starts on a GUI card and drops in the world; a "is a HUD panel under this point" test; the last position at the release, not the last frame's; a tap shorter than one frame | 1 | tower defence: a tap on a shop card bought the item, a quick drag dropped the piece studs away from the pointer |
| `Camera` rig | pan by keys and by on-screen arrows that are held down, next to `Pan(screenDelta)` | 1 | tower defence: `CameraController` (147) |

`Pointer`, the grid ghost and the camera rig came with bundle `1.0.0+e218eb1` (2026-12-22); the tower defence place still has `7cde707`, so they weren't there. `Round` was, and the wave loop was written by hand all the same: search the index first. Update the bundle at the start of a feature (`script install_gaxia` reports it; replacing needs the owner's yes) instead of after it.

## Done
(none yet)
