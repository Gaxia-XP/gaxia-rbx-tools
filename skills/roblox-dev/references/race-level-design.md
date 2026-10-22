# Race course and map building (TalesRunner-style)

## What the owner wants from a course
- **Hard and gameplay-first.** Every segment is a real skill test: timing, routing, traps. The first course was rejected as "for babies".
- **A race, not an obby.**
  - Track 16–24 studs wide so players can overtake.
  - Boost and jump pads, slides, ziplines, forks and shortcuts, item-box spots.
  - Traps cost time through knockback. No instant death and no kill floors on the main route.
- **3D and non-linear routes**: curves, sky and underwater sections. Orient the start slots toward CP1.
- **Map first.** When the phase is "map only", build no systems and no UI. Leave movers anchored at their home positions and keep only the tag/attribute contract.

- **Balance every fork: the safe route about 2–3 s slower, the fast route with real risk.** A slow route that costs 10+ s is dead content, and a fast route with no risk makes the choice trivial. Time both lines from the same start with a server-owned Humanoid walking `MoveTo` waypoints at race speed (launch pads with the same velocity formula as the pad script), and put a hazard the runner must beat on the fast line (e.g. a spinner bar on each landing cap, with the landing target on the near side of it).

## Physics-derived numbers
- WalkSpeed 20 and JumpPower 50 give a ~6.4-stud apex and a ~10-stud flat jump.
- Precision gaps are 5–6 studs. Check every spec number against this; one spec had a 9.1-stud teacup gap.
- Check that ziplines and launch arcs clear the walls.

## Colour and material language
| Function | Colour |
|---|---|
| Safe track | #FFF0CC |
| Track sides | #E9894A |
| Hazard | #F2262F |
| Moving | #1F7BFF |
| Blink | #FFB300 |
| Checkpoint | #00E07A, Neon |
| Helper pads | #FF2BD6 |
| ItemBox | #C9B6FF |

- Decor never uses function colours. Use pastels (pink, lavender, mint, purple).
- Use SmoothPlastic everywhere; Neon only on checkpoints.

## Environment style
- **No Terrain for decor**; build low-poly Models. The only exception is swim water.
- Don't make Models imitate terrain. Use bold, simple shapes:
  - flat, saturated plateaus;
  - terraced cliffs;
  - beam waterfalls;
  - simple trees.
- Follow the reference place/folder when one is given (e.g. `Workspace.ref`, `C:\dev\Roblox\assets-ref`).
- **Lighting baseline**: Brightness 3, ClockTime 14.5, EnvironmentSpecularScale 0, EnvironmentDiffuseScale 0.4, Atmosphere Density 0.2, ColorCorrection Saturation +0.2.
- **Budget**:
  - under 3000 parts in total, decor 1500 or fewer;
  - decor is Anchored with CanCollide, CanTouch and CanQuery all false.

## Mobile performance pass
Part counts are rarely the problem: tales-runner had 2,254 parts and 62 unique meshes, and still carried about 2.3M triangles. Measure triangles first.
- **Triangles per mesh:** read the exported `.glb` files. Indices count ÷ 3 per primitive gives the count, and a small `py -I` script with `struct` and `json` is enough. Multiply by the instance count per MeshId (group Workspace MeshParts by `MeshId`). Fix the biggest product first. Decor budget: a bush or tuft repeated 20+ times should be ≤ 2k triangles. 13k-triangle rose bushes × 40 cost more than every building combined.
- **RenderFidelity:** `Precise` turns off LOD, which is common on Creator Store grass and rocks. Set decor to `Automatic`, and set heavy repeated decor to `Performance` until it is re-exported at low poly. **Exception: Soft Facet meshes** (baked atlas textures, a few hundred tris) stay `Precise`, because LOD speckles their textures (`soft-facet.md`).
- **CastShadow off** for grass, tiny mushrooms, lily pads, reeds, water sheets, invisible emitter anchors (Transparency ≥ 0.3), and anything under ~4 studs. Keep it on for trees, buildings and the course.
- **Particles:** add up `Rate × mean Lifetime` per emitter. Big translucent mist with 4 s lifetimes at rate 71 kept ~280 live particles per waterfall; rate 30 looked the same.
- **Off-course ground can be non-colliding** when a KillZone sits above the valley floor. Then the backdrop costs no collision, and players can't take shortcuts across it. Check this before you "fix" a cliff you can walk through.
- Take a deep `explore snapshot` of `Workspace.Map` before the pass, so `instance restore` can undo it.
- `Workspace.StreamingTargetRadius` and the other streaming radii throw "not a valid member" in plugin `script run`. Read them in the Properties panel.

## Route safety
- **Corridor** = track width + 12 studs. Nothing above Y 15 inside it, and 40 studs of forward visibility.
- **Verify with a ray grid.** Overhanging decor once blocked falls into the KillZone.
- **KillZone**: assert its Orientation is (0,0,0) after edits. A rotated one made a 375-stud-tall box.

## Map ↔ systems contract
Tags and attributes:
- `Checkpoint` + `CheckpointIndex`
- `BoostPad`
- `JumpPad` + `TargetPosition`, `FlightTime`
- `Bumper` + `BouncePower`
- `Crusher`, `Pendulum`, `Pusher`, `Mover`

Write the contract into the course doc so scripts can be added later without touching the map.

**Spinners**: anchored Base, unanchored Rotor and a HingeConstraint in Motor mode. A script must set AngularVelocity and MotorMaxTorque; without it the spinner stays still.

## Housekeeping
- Never delete replaced work. Archive it to `ServerStorage.Assets.Unused.Old<Name>` or `ServerStorage.Archive`.
- Run one builder per Studio. Two builders fought over the camera and Terrain.
- Before locking a game name, check trademarks and existing Roblox titles. "Tales Runner", "Star Runner" and "Fable" all had conflicts.
