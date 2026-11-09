# Super Pathfinding M0–M1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Measure the Roblox character facts the design leaves open (M0). Then build the pathfinding core and the plan-only `explore route` action, which answers on the real collision shapes with the character's real numbers (M1).

**Architecture:**
- The core is plain Luau in `plugin/pathfinder/`. It uses the `vector` library and talks to the place only through a `World` interface, so it is unit-tested under the `luau` CLI against a `FakeWorld`.
- A Roblox adapter (`RobloxWorld.luau`) and a new plugin section embed the core's sources in the single-file plugin and serve the `route_plan` command.
- A server action `explore route` sends that command.
- A Studio proving-ground bench drives a dev copy of the plugin through a branch server on port 8791.

**Tech Stack:** Luau (luau CLI 0.742, luau-lsp 1.70.0, selene 0.31.0, the versions CI pins); Roblox Studio plugin APIs; Node (server, `node --test`, the `@modelcontextprotocol/sdk` client); PowerShell.

**Spec:** `docs/superpowers/specs/2026-11-09-super-pathfinding-design.md` (approved 2026-11-09). Read it first: this plan argues from it.

**Scope:** M0 and M1 only. M2–M6 get their own plans once this lands, written from M0's facts and M1's bench.

## Global Constraints

**Jump bands** (spec §8.2):
- The real limit (100 %) is the centre's travel plus the measured overhang, edge to edge. The overhang grows with WalkSpeed (R15: 2.58 at 16, 4.50 at 24; F11).
- The Crew line is 80 % of the centre's travel: 6.9 studs flat at the defaults.
- safe ≤ Crew line < hard ≤ real limit < impossible.
- Heights: the Crew line is 80 % of the rise; the real limit is rise + the measured ledge bonus.

**Values:**
- Defaults: WalkSpeed 16, JumpHeight 7.2, JumpPower 50 (when UseJumpPower), gravity 196.2, MaxSlopeAngle 89. The character walks up 65° at most, whatever MaxSlopeAngle says (F4).
- Hazard rules (Crew's, spec §8.3): a name containing kill, lava, spike, hazard or laser (any case); an ancestor folder whose whole name is a kill brick(s) / kill part(s) / hazard(s) / lava / laser(s) / spike(s) form; the attribute `GaxiaHazard`; a child Script whose source has `.Touched` plus `Health = 0`, `:TakeDamage(` or `:BreakJoints(`.
- Course rule (owner): stay on the course; leave it only when there is no other way, and say where and why.
  - The course is the top-level Folder or Model under Workspace that holds the goal; `course` (a path or a list of paths) overrides it; `"Workspace"` means everything.
  - Terrain is outside the course unless named.
  - **This plan's reading of "plus the start's floor":** walking from the start to the course is never "leaving" it. Only moves after the route first stands on the course count.
- Time: ≤ 2 s per proving-ground course; ≤ 10 s for a map of about 5,000 parts.

**Repo rules:**
- Plugin and core sources are ASCII only (`sync-plugin.ps1` refuses anything else). Write `->`, not `→`, in Luau strings.
- 200 live locals per function, and the plugin's peak is already 193. New plugin code lives in its own `do … end` block with at most 5 locals at the block's top.
- selene must pass. The type-check baseline must not grow.
- Schemas stay Gemini-safe. All tool schemas stay under 66,000 characters (59,996 today), and each tool description stays under 4,000 (explore's is 1,361).

**Safety:**
- Studio work happens only in the new scratch place **PF-Bench**, never the owner's open places. Every MCP call passes PF-Bench's `studio_target`.
- The branch server runs on port 8791 with a throwaway token. Never restart the shared broker on 8765.
- The dev plugin copy is installed only after the owner's OK, because it loads into every open Studio window.

**Git:** commit locally on `feat/super-pathfinding` at the end of each task. Approving this plan approves those commits. No push, PR, merge, release or sync to the main plugin install without the owner's word.

**No paid APIs.**

## Review Focus

1. **A long plan on a big map must not freeze Studio.** The core calls `world:yield()` at least every 64 columns and every 256 search pops, and stops at its deadline with "Stopped after … s". Tests: Task 8 (yield count) and Task 10 (time budget).
2. **A start or goal with no floor, or a goal that is a trigger.** A CanCollide-off finish volume counts as reached when the body overlaps it. A floating goal says "Nothing walkable touches the goal …". A start inside a wall says "No floor at the start …". Tests: Task 10.
3. **Water among the course.** M1 doesn't swim, so a column ends at the water's surface (no floors on the lake bed), and the answer names the water as not judged. Tests: Task 8 and Task 10.
4. **Slopes between 65° and MaxSlopeAngle.** MaxSlopeAngle defaults to 89, but the character can't walk up 70° (F4), so the walkable limit is the smaller of the two, and a 70° ramp is not a floor. Tests: Task 5 (Mover), Task 8 (a 70° ramp has no spots), Task 10 (a ramp course), and the bench course `steep_ramp` in Task 13. (This item replaced "collidable parts with CanQuery off", which can't happen: Roblox ignores CanQuery while CanCollide is on, F10. The bench keeps a `canquery_bridge` course to show it.)
5. **The place's own character settings:** CharacterWalkSpeed, UseJumpPower / JumpPower, and a StarterCharacter (R6 or scaled). They are read and echoed in `mover`. Tests: Task 5 (Mover) and the bench course `starterplayer_speed` in Task 13.

---

## File map

| Path | Responsibility |
|---|---|
| `docs/superpowers/notes/2026-11-09-pathfinding-facts.md` | M0 facts: numbers, how measured, consequences |
| `docs/superpowers/notes/pathfinding-probes/*.luau` | M0 probe code (throwaway, kept to re-measure) |
| `plugin/pathfinder/Physics.luau` | jump math and bands |
| `plugin/pathfinder/Mover.luau` | the character model (settings → numbers) |
| `plugin/pathfinder/Geometry.luau` | oriented boxes: overlap, ray, construction |
| `plugin/pathfinder/World.luau` | the `World` interface (types only) |
| `plugin/pathfinder/Hazards.luau`, `Course.luau` | hazard rules; course membership |
| `plugin/pathfinder/Surfaces.luau` | walkable spots from downward casts |
| `plugin/pathfinder/Graph.luau`, `Arc.luau` | walk edges, regions, jump candidates; arc checks |
| `plugin/pathfinder/Search.luau`, `Route.luau`, `Pathfinder.luau` | lazy A*; moves, blocker, summary; `plan()` |
| `plugin/pathfinder/RobloxWorld.luau` | `World` over Roblox queries (Roblox-only) |
| `plugin/pathfinder/embed.mjs` | writes the core's sources into `RobloxMCP.lua`; `--check` |
| `plugin/test/pathfinder/*` | CLI tests, `harness.luau`, `FakeWorld.luau` |
| `plugin/RobloxMCP.lua` | new `pathfinder` section: sources, loader, `handlers.route_plan` |
| `server/tools.mjs`, `server/lib/actions.mjs`, `server/lib/helpers.mjs` | `explore route` |
| `plugin/test/proving-ground/*.luau`, `server/bench/*` | Studio bench, dev plugin install |

---

## M0: Facts spike

### Task 1: The bench place and the facts note

**Files:**
- Create: `docs/superpowers/notes/pathfinding-probes/track.luau`
- Create: `docs/superpowers/notes/2026-11-09-pathfinding-facts.md`

**Interfaces:**
- Produces: the place PF-Bench (local file `C:\dev\pf-bench\PF-Bench.rbxl`) and its `studio_target` id. Also `Workspace.PF_Probe`, built by `track.luau`, which returns JSON `{ runway, gaps: {width, start}[], steps, ledges, wedges, truss, ladders, pool, exits, prompt }`. Every start is an `[x,y,z]` point.

- [ ] **Step 1:** Ask the owner to open a new Baseplate place in Studio and save it as `C:\dev\pf-bench\PF-Bench.rbxl`, or to allow you to do it with computer-use. Then run `studio list` and note the id whose label contains `PF-Bench`. Pass that id as `studio_target` on every call in M0. If no such entry appears, stop and ask.
- [ ] **Step 2:** Write `track.luau` as `script run` code. It builds anchored geometry under `Workspace.PF_Probe`, all names prefixed `PF_`:
  - a 200 × 1 × 20 runway;
  - gap pairs of 20 × 1 × 20 platforms, edge to edge 8.0 to 12.0 studs in steps of 0.25;
  - blocks 0.5 to 3.0 high in steps of 0.25 (steps);
  - ledges 6.8 to 8.4 high in steps of 0.2;
  - wedges at 45, 60, 75, 85 and 89°;
  - a 2 × 40 × 2 TrussPart;
  - rung ladders (rungs 4 × 0.2 × 1) at spacings 0.8, 1.2, 1.6, 2.0 and 2.5;
  - a Terrain water pool 40 × 20 × 40 (`FillBlock`), with exit ledges 1, 2 and 3 studs above the water;
  - a part with a ProximityPrompt (HoldDuration 0.5).

  It returns the JSON above.
- [ ] **Step 3:** Run it. Expected: the JSON parses, and `explore tree root=Workspace.PF_Probe depth=1` lists the groups.
- [ ] **Step 4:** Write the facts note: one row per fact F0, F0c and F1–F11 (the ids are used in Tasks 2–4), with columns *fact · value · how measured · consequence*, and empty "Choices" and "For M2" sections.
- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/specs/2026-11-09-super-pathfinding-design.md docs/superpowers/plans/2026-11-09-super-pathfinding-m0-m1.md docs/superpowers/notes
git commit -m "pathfinding M0: design, plan, probe track and facts note skeleton"
```

### Task 2: Engine facts (F0, F0c, F10)

**Files:**
- Create: `docs/superpowers/notes/pathfinding-probes/engine.luau`
- Modify: the facts note

**Interfaces:**
- Produces: the note's "Choices" section, which later tasks read:
  - `clear method`
  - `template parent`
  - `loader parent`
  - `cell` (1 or 2)
  - `convert vectors` (yes/no)

- [ ] **Step 1:** Write `engine.luau` (`script run` code, returns JSON). It measures:
  - **F0:**
    - `typeof(vector.create(1,2,3))`;
    - whether `.x` and `.X` both read;
    - whether `workspace:Raycast(vector.create(0,50,0), vector.create(0,-100,0))` hits the Baseplate.
  - **F0c:**
    - a Folder with ModuleScripts `A` (`return { v = require(script.Parent.B).v + 1 }`) and `B` (`return { v = 1 }`), set by `Source`;
    - `require(A).v == 2` with the Folder under CoreGui, and again with Parent nil;
    - remove both afterwards.
  - **F10 costs:** µs per call, each averaged over 10,000 calls (1,000 for ReadVoxels). Use RaycastParams and OverlapParams with `CollisionGroup = "Default"` and `RespectCanCollide = true`. Calls:
    - `Raycast` 100 studs down;
    - `Blockcast` of a 2 × 4.5 × 2 box, 1 stud down;
    - `GetPartBoundsInBox` (2 × 4.5 × 2);
    - `GetPartsInPart` with a reused template Part at Parent nil. If that errors, parent it to a Folder that the OverlapParams exclude;
    - `Terrain:ReadVoxels` on a 4 × 8 × 4 region.
  - **F10 precision:** over 100 sample boxes around each of a WedgePart, a Part turned 45°, a Ball and a cylinder, count how often `GetPartBoundsInBox` and `GetPartsInPart` disagree.
  - **F10 behaviour:**
    - Does `Raycast` skip a CanQuery-off part?
    - Does `RaycastParams.CollisionGroup` skip a part in a group not collidable with Default?
    - Can either overlap call return `workspace.Terrain`?
- [ ] **Step 2:** Run it (`timeout` 120). Write the numbers into F0, F0c and F10.
- [ ] **Step 3:** Fill "Choices" by these rules:
  - **clear method:** `GetPartsInPart` if its median cost is ≤ 4× `GetPartBoundsInBox`. Otherwise use `GetPartBoundsInBox`, and confirm with `GetPartsInPart` only the candidates that aren't an unrotated Block.
  - **template parent:** whichever worked.
  - **loader parent:** CoreGui if F0c worked there, else nil. If neither worked, stop and tell the owner: the embed design in Task 11 changes.
  - **cell:** 1 if (one Raycast + one clear) × 40,000 ≤ 4 s, else 2.
  - **convert vectors:** yes only if Roblox APIs rejected `vector` values.
- [ ] **Step 4: Commit** (`pathfinding M0: engine facts`).

### Task 3: Movement and limit facts (F2, F3, F4, F9, F11)

**Files:**
- Create: `pathfinding-probes/move.luau` (client_code), `limits.luau` (client_code), `r6.luau` (`script run`)
- Modify: the facts note

**Interfaces:**
- Produces: the note's rows that Task 5 copies into `Mover.RIGS`, for R15 and R6:
  - `bodyWidth`, `bodyBottom`, `bodyHeight`: the character's CanCollide parts as a box measured from the floor under the root (bottom offset, top offset, the larger of X and Z);
  - `stepHeight` (F4);
  - `overhang` (F11): largest flat gap cleared minus the centre's travel at that speed;
  - `ledgeBonus` (F11): highest ledge landed minus the rise.

Every client probe first disables the default controls, `require(Players.LocalPlayer.PlayerScripts:WaitForChild("PlayerModule")):GetControls():Disable()`, and moves with `Humanoid:Move(dir, false)` on each `RunService.Heartbeat`. Placing the character at a probe start with `PivotTo` is setup. Results come back as compact JSON (≤ 2,000 characters). Use `client_timeout_s` 90 and `timeout` 120.

- [ ] **Step 1:** `move.luau` (F2, F3). It measures:
  - speed at Move magnitude 1, and how long it takes to reach 95 % of it from standing;
  - speed at magnitude 0.5;
  - whether `Humanoid.Jump = true` jumps with the controls disabled (rise > 3?);
  - `ChangeState(Jumping)` ×10 on flat ground: jumps counted, peak upward velocity against √(2·g·JumpHeight), apex;
  - air steering: from a standing jump, Move sideways from t = 0.05 and log the horizontal speed every frame; at the apex of a running jump, Move backwards. Record acceleration and braking in studs/s².
- [ ] **Step 2:** `limits.luau` (F4, F11):
  - **Gaps:** for each gap width, try take-off offsets d ∈ {−0.5, 0, +0.5, +1.0} (the root's centre relative to the edge, positive = past it).
    - Start 20 studs back and run at full speed.
    - `ChangeState(Jumping)` when the centre reaches edge + d, and only if still grounded.
    - Success = standing on the far platform 0.5 s later.
    - Up to 3 tries per offset. Record the largest width cleared, `maxGap16`.
    - Repeat with `Humanoid.WalkSpeed = 24` (setup) for `maxGap24`.
  - **Ledges:** a 6-stud run-up, a jump 0.5 studs before the face; record the highest ledge landed on.
  - **Steps:** walk into each block without jumping; record the highest climbed.
  - **Wedges:** record the steepest walked up without jumping.
  - **Body box** while standing, as in the Interfaces block above.
- [ ] **Step 3:** Run both for R15. Then `r6.luau`:
  - It installs `StarterPlayer.StarterCharacter`, an R6 model from `Players:CreateHumanoidModelFromDescription(Instance.new("HumanoidDescription"), Enum.HumanoidRigType.R6)`.
  - Run `limits.luau` again for the body box, steps and `maxGap16`.
  - Remove the StarterCharacter, and check that it's gone.
- [ ] **Step 4 (F9, time-box 20 minutes):** build a StarterCharacter with a ControllerManager (GroundController, AirController, a ControllerPartSensor) and check whether `Humanoid:Move` drives it. If it doesn't build in time, record "not measured; stays a non-goal".
- [ ] **Step 5:** Write F2, F3, F4, F9 and F11, with:
  - `overhang = maxGap16 − 8.67` (travel at 16), and `overhang24 = maxGap24 − 13.00`;
  - if the two differ by more than 0.3 studs, mark "overhang depends on speed" and tell the owner. Task 5 then makes `overhang` a linear function of walkSpeed fitted to the two points.
- [ ] **Step 6: Commit** (`pathfinding M0: movement and limit facts`).

### Task 4: Deaths, climb, swim, prompts, report size (F1, F5, F6, F7a, F8a); close M0

**Files:**
- Create: `pathfinding-probes/life.luau`, `climbswim.luau`, `prompt.luau`
- Modify: the facts note, and this plan where a fact contradicts it

**Interfaces:**
- Produces: the facts note complete, and the local branch `feat/super-pathfinding-m0` at the M0 commit.

- [ ] **Step 1 (F1):** `life.luau`.
  - `code` waits for the character, sets `Health = 0` at t = 2, waits ≤ 10 s for `CharacterAdded`, and returns `"respawned"`. `client_code` waits 6 s and returns its position.
  - Record whether the run returns. If it hangs:
    - `playtest stop` once;
    - read `playtest console` on the play server and the `[Roblox MCP]` lines of the newest `%LOCALAPPDATA%\Roblox\logs\*Studio*_last.log`;
    - record the cause, with the line of `plugin/RobloxMCP.lua` it points to.
  - Don't fix it: the fix belongs to M2's plan.
- [ ] **Step 2 (F5, F6):** `climbswim.luau`. It records:
  - walking into the TrussPart: does the state become Climbing, and what is the vertical speed?
  - which rung spacings climb;
  - in the pool: horizontal swim speed, and how the character rises (`Jump` held, or `ChangeState(Jumping)`);
  - which exit ledges (1, 2, 3) it climbs out onto.
- [ ] **Step 3 (F7a, F8a):** `prompt.luau`.
  - **Prompt:** `code` connects the prompt's `Triggered` and waits ≤ 10 s. `client_code` walks to the prompt and calls `prompt:InputHoldBegin()`, then waits HoldDuration + 0.2 s and calls `InputHoldEnd()`. Record whether it fired.
  - **Report size, second run:** `code` returns `string.rep("a", 50000)`; record the length that arrives. Also: the client fires a RemoteEvent that `code` created, carrying 50,000 characters, and `code` returns the length it received.
- [ ] **Step 4:** Finish the note:
  - "Consequences for M1": the constants for Task 5 and the "Choices" from Task 2.
  - "For M2": the death-hang cause; the follower's host and ClickDetector clicks, which stay open because they need the dev plugin from Task 13.
- [ ] **Step 5:** Re-read Tasks 5–13 against the facts. Edit any step a fact contradicts (for example the cell size, the clear method, the loader parent, vector conversion), and tell the owner in one line what changed.
- [ ] **Step 6: Commit** (`pathfinding M0: facts complete`), then `git branch feat/super-pathfinding-m0`. That branch is for an M0-only PR if the owner wants one; open it only on the owner's word.

---

## M1: Core and plan-only `explore route`

### Task 5: Core scaffold: Physics, Mover, tests wired into CI

**Files:**
- Create: `plugin/pathfinder/Physics.luau`, `plugin/pathfinder/Mover.luau`
- Create: `plugin/test/pathfinder/harness.luau`, `physics.test.luau`, `mover.test.luau`
- Modify:
  - `plugin/test/run.mjs`: after the chunk loop, run every `plugin/test/pathfinder/*.test.luau` with `luau <file>`, printing `pathfinder/<file>: <stdout>`. A non-zero exit fails the run.
  - `plugin/test/typecheck.mjs`: also analyze `plugin/pathfinder/*.luau`. Any diagnostic there fails; there is no baseline for the core.
  - `.github/workflows/ci.yml`, job `plugin`: add `luau-compile --null plugin/pathfinder/*.luau`, and change the selene step to `selene RobloxMCP.lua pathfinder`.
  - `plugin/selene.toml`, and a std file next to it: only if selene rejects the `vector` global.

**Interfaces:**
- Produces:

```lua
-- Mover.luau  (--!strict; requires only "./Physics" if needed)
export type Rig = "R15" | "R6"
export type Settings = {
	walkSpeed: number?, jumpHeight: number?, jumpPower: number?, useJumpPower: boolean?,
	gravity: number?, maxSlope: number?, rig: Rig?,
	bodyWidth: number?, bodyBottom: number?, bodyHeight: number?,
	stepHeight: number?, overhang: number?, ledgeBonus: number?, walkSlope: number?, airAccel: number?,
}
export type Mover = {
	walkSpeed: number, jumpSpeed: number, gravity: number, maxSlope: number, rig: Rig,
	bodyWidth: number, bodyBottom: number, bodyHeight: number,
	stepHeight: number, overhang: number, ledgeBonus: number, airAccel: number,
}
-- maxSlope is the walkable limit: min(the place's MaxSlopeAngle, walkSlope) (F4)
Mover.DEFAULTS -- { walkSpeed = 16, jumpHeight = 7.2, jumpPower = 50, useJumpPower = false, gravity = 196.2, maxSlope = 89, airAccel = 100 }
Mover.RIGS     -- from the facts note (F4, F11):
--   R15 = { bodyWidth = 2.11, bodyBottom = 1.98, bodyHeight = 4.0, stepHeight = 2.0, overhang = { at16 = 2.58, at24 = 4.50 }, ledgeBonus = 1.8, walkSlope = 65 }
--   R6  = { bodyWidth = 2.0, bodyBottom = 2.0, bodyHeight = 5.0, stepHeight = 2.0, overhang = { at16 = 2.08, at24 = 4.00 }, ledgeBonus = 3.6, walkSlope = 65 }
function Mover.new(s: Settings?): Mover
-- jumpSpeed = jumpPower if useJumpPower else sqrt(2*g*jumpHeight); unset body numbers from RIGS[rig or "R15"];
-- a rig's overhang is the line through at16 and at24 taken at walkSpeed, never below 0; a number given in s.overhang stays as given
function Mover.describe(m: Mover): { [string]: number | string }
-- keys: walk_speed, jump_height (= rise), gravity, rig, real_limit_flat, crew_line_flat, highest_ledge, step_height; numbers to 1 decimal

-- Physics.luau
export type Band = "safe" | "hard" | "impossible"
function Physics.rise(m: Mover, v0: number?): number                 -- v0^2 / (2g); v0 defaults to m.jumpSpeed
function Physics.airtime(m: Mover, dh: number, v0: number?): number? -- (v0 + sqrt(v0^2 - 2 g dh)) / g; nil when dh > rise(v0)
function Physics.travel(m: Mover, dh: number, v0: number?): number?  -- walkSpeed * airtime
function Physics.realRise(m: Mover, v0: number?): number             -- rise(v0) + ledgeBonus
function Physics.realLimit(m: Mover, dh: number, v0: number?): number?
-- nil when dh > realRise; between rise and realRise, t = v0/g; returns walkSpeed * t + overhang
function Physics.crewLine(m: Mover, dh: number, v0: number?): number? -- 0.8 * travel; nil when airtime is nil
function Physics.band(m: Mover, gap: number, dh: number, v0: number?): (Band, number)
-- impossible: dh > realRise or gap > realLimit; safe: dh <= 0.8*rise and gap <= crewLine; else hard
-- percent = 100 * max(gap / realLimit, dh > 0 and dh / realRise or 0); when realLimit is nil, 100 * dh / realRise
```

- [ ] **Step 0: Tools.** Check `luau --version` (0.742), `luau-lsp --version` (1.70.0) and `selene --version` (0.31.0). Download any that is missing or differs into `C:\dev\tools\<name>-<version>\` from its GitHub release, the same URLs `.github/workflows/ci.yml` uses. Point `LUAU` / `LUAU_LSP` at them. Also download `globalTypes.PluginSecurity.d.luau` for 1.70.0.
- [ ] **Step 1: Write the failing tests.** `harness.luau` exports `check(name, cond, detail?)` and `done()`. `done()` prints `"%d passed, %d failed"` and errors when anything failed, the same output as `plugin/test/kit.test.luau`. `physics.test.luau` and `mover.test.luau` (tolerance 0.01 unless noted):

```lua
local Mover = require("../../pathfinder/Mover")
local Physics = require("../../pathfinder/Physics")
local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })
-- jumpSpeed 53.153, rise 7.2, airtime(0) 0.5418
-- travel(0) 8.669, travel(4) 7.224, travel(-10) 11.034, travel(-10, v0 = 0) 5.108
-- realLimit(0) 10.169, crewLine(0) 6.935
-- airtime(7.5) == nil, realLimit(7.5) 5.835 (= 16 * 53.153/196.2 + 1.5), realRise 7.7
-- band(m, 6.0, 0)  -> "safe", round(pct) == 59
-- band(m, 8.0, 0)  -> "hard", 79;   band(m, 10.0, 0) -> "hard", 98;   band(m, 10.3, 0) -> "impossible", 101
-- band(m, 1, 7.5)  -> "hard", 97;   band(m, 1, 8.0)  -> "impossible", 104;   band(m, 2, 5) -> "safe"
-- Mover.new({ useJumpPower = true, jumpPower = 50 }): jumpSpeed 50, rise 6.371, travel(0) 8.155
-- Mover.new({ walkSpeed = 24 }): travel(0) 13.004
-- Mover.new({ gravity = 98.1 }): travel(0) 12.26
-- Mover.describe(m): real_limit_flat == 10.2, crew_line_flat == 6.9, rig == "R15"
-- Mover.new({}).bodyWidth == Mover.RIGS.R15.bodyWidth   (RIGS filled from the facts note)
-- Mover.new({}): overhang 2.58, maxSlope 65, airAccel 100, realLimit(0) 11.249 (F11 measured 11.25)
-- Mover.new({ walkSpeed = 24 }): overhang 4.50, realLimit(0) 17.504 (F11: 17.5);   walkSpeed 20: overhang 3.54
-- Mover.new({ rig = "R6" }): overhang 2.08, bodyHeight 5;   Mover.new({ rig = "R6", walkSpeed = 24 }).overhang == 4.00
-- Mover.new({ walkSpeed = 4 }).overhang == 0 (the line would go below 0)
-- Mover.new({ overhang = 1.5, walkSpeed = 24 }).overhang == 1.5;   Mover.new({ maxSlope = 30 }).maxSlope == 30
```

- [ ] **Step 2: Run** `node plugin/test/run.mjs`. Expected: the existing chunks pass, and `pathfinder/physics.test.luau` fails ("module not found").
- [ ] **Step 3: Implement** `Physics.luau` and `Mover.luau` with the signatures above. `Mover.RIGS` holds the numbers in the Interfaces block (the facts note, F4 and F11). F11 found the overhang speed-dependent, so a rig's `overhang` is `{ at16, at24 }`, resolved in `Mover.new` as the Interfaces comment says.
- [ ] **Step 4: Run.** `node plugin/test/run.mjs` → every chunk and every pathfinder file prints `N passed, 0 failed`, exit 0. `luau-compile --null plugin/pathfinder/*.luau` → no output. `node plugin/test/typecheck.mjs --defs <defs>` → passes. `selene RobloxMCP.lua pathfinder` (from `plugin/`) → 0 errors.
- [ ] **Step 5: Commit** (`pathfinder: physics and mover core with CLI tests`).

### Task 6: Geometry, the World interface, FakeWorld

**Files:**
- Create: `plugin/pathfinder/Geometry.luau`, `plugin/pathfinder/World.luau`, `plugin/test/pathfinder/FakeWorld.luau`
- Test: `plugin/test/pathfinder/geometry.test.luau`, `fakeworld.test.luau`

**Interfaces:**
- Produces:

```lua
-- Geometry.luau
export type Box = { center: vector, size: vector, right: vector, up: vector, back: vector }
function Geometry.box(center: vector, size: vector, yaw: number?, pitch: number?, roll: number?): Box -- degrees, R = Ry*Rx*Rz
function Geometry.fromAxes(center: vector, size: vector, right: vector, up: vector, back: vector): Box
function Geometry.overlaps(a: Box, b: Box): boolean  -- SAT over 15 axes; touching within 1e-6 counts
function Geometry.contains(b: Box, p: vector): boolean
function Geometry.ray(origin: vector, travel: vector, b: Box): (number?, vector?)
-- entry fraction t in [0,1] along travel and the entry face's normal; nil when the origin is inside b or there is no hit
function Geometry.flat(v: vector): vector             -- (x, 0, z)

-- World.luau (types only)
export type Ref = any
export type Hit = { position: vector, normal: vector, ref: Ref, water: boolean }
export type Info = { path: string, name: string, ancestry: { string } }
export type World = {
	castDown: (self: World, origin: vector, depth: number) -> Hit?,
	sweep: (self: World, center: vector, size: vector, travel: vector, ignore: { Ref }?) -> Hit?, -- axis-aligned box
	clear: (self: World, center: vector, size: vector, ignore: { Ref }?) -> Ref?,  -- first solid overlapping, nil = clear
	hazardAt: (self: World, center: vector, size: vector) -> Ref?,
	info: (self: World, ref: Ref) -> Info,
	unjudged: (self: World, min: vector, max: vector) -> { string },
	now: (self: World) -> number,
	yield: (self: World) -> (),
}

-- FakeWorld.luau (tests only): FakeWorld.new() returns a World with fields
--   group = "Default", noCollide = {} (key "A|B" with names sorted), tick = 0, clock = 0, yields = 0, casts = 0, unjudgedList = {}
-- FakeWorld:add(spec): Ref, spec = { path: string, center: vector, size: vector, yaw: number?, pitch: number?, roll: number?,
--   collide: boolean? (default true), hazard: boolean?, group: string?, water: boolean? }
```

FakeWorld's semantics, which mimic Roblox's:
- A part counts as **solid** when `collide` and its group collides with `world.group`. There is no `query` flag: Roblox ignores CanQuery while CanCollide is on (F10), so every collidable part is seen.
- **castDown:** the first solid or water part along the ray. It skips parts that contain the origin and parts not marked `water` that aren't solid. `Hit.water` is true for water parts.
- **sweep:** steps of 0.05 along `travel`; returns the first solid part not in `ignore` that overlaps, as a `Hit` at that step.
- **clear:** the first such overlap.
- **hazardAt:** the first `hazard` part that overlaps, whatever its `collide`.
- **now / yield:** `castDown`, `sweep` and `clear` each add `tick` to `clock` and count `casts`; `now()` returns `clock`; `yield()` counts `yields`.

- [ ] **Step 1: Write the failing tests.**
  - geometry:
    - two unit boxes touching at a face → overlaps; 0.01 apart → not;
    - a box turned 45° placed where the boxes' axis-aligned bounds overlap but the boxes don't → `false`;
    - a ray from above onto a box's top → t correct, normal `(0,1,0)`; a ray from inside → nil;
    - a box pitched 30° → its top normal is `(0, 0.866, ±0.5)`.
  - fakeworld:
    - two stacked boxes: `castDown` from above hits the upper one; from just inside the upper one's top, it hits the lower one;
    - `collide = false` parts are skipped;
    - a part in group `Ghost` with `noCollide["Default|Ghost"] = true` is skipped;
    - a water box is hit with `water == true`;
    - `sweep` stops at a wall; `clear` finds the wall and is nil away from it;
    - `hazardAt` finds a non-colliding hazard.
- [ ] **Step 2: Run** `node plugin/test/run.mjs`. Expected: the new files fail.
- [ ] **Step 3: Implement** `Geometry.luau` (the SAT and slab-ray methods) and `FakeWorld.luau` as specified. `World.luau` holds the types only.
- [ ] **Step 4: Run.** Everything passes; compile, typecheck and selene are clean.
- [ ] **Step 5: Commit** (`pathfinder: geometry, World interface, FakeWorld`).

### Task 7: Hazard and course rules

**Files:**
- Create: `plugin/pathfinder/Hazards.luau`, `plugin/pathfinder/Course.luau`
- Test: `plugin/test/pathfinder/rules.test.luau`

**Interfaces:**
- Produces:

```lua
function Hazards.byName(name: string): boolean      -- lower(name) contains kill, lava, spike, hazard or laser
function Hazards.byFolder(name: string): boolean    -- whole lower(name) in: killbrick(s), kill brick(s), killpart(s), kill part(s), hazard(s), lava, laser(s), spike(s)
function Hazards.scriptKills(source: string): boolean
-- contains "%.Touched" and one of: "Health%s*=%s*0" not followed by a digit or ".", ":TakeDamage%s*%(", ":BreakJoints%s*%("
export type Facts = { name: string, folders: { string }, attribute: boolean, tags: { string }, scripts: { string } }
function Hazards.isHazard(f: Facts): boolean        -- byName(name) or any byFolder(folder) or attribute or any byName(tag) or any scriptKills(script)

function Course.defaultRoots(goalAncestry: { string }?, topIsContainer: boolean): { { string } }
-- { {"Workspace", X} } when goalAncestry has >= 3 names and Workspace.X is a Folder or Model; otherwise { {"Workspace"} }
function Course.contains(roots: { { string } }, ancestry: { string }): boolean  -- whole-name prefix match on any root
```

- [ ] **Step 1: Write the failing tests.**
  - byName: true for `"KillPart"`, `"lava_floor"`, `"Spikes3"`, `"LaserBeam"` and `"HAZARD"`; false for `"Platform"`.
  - byFolder: true for `"KillBricks"`, `"kill parts"`, `"Hazards"`, `"Lava"`, `"Lasers"` and `"Spike"`; false for `"LavaStage"` and `"Stage1"`.
  - scriptKills:
    - true for `script.Parent.Touched:Connect(function(h) h.Parent.Humanoid.Health = 0 end)` and for `…:TakeDamage(10)`;
    - false for `Health = 0.5`, for `Health = 100`, and for `Health = 0` with no `.Touched`.
  - isHazard: true by each source on its own.
  - Course:
    - `defaultRoots({"Workspace","Obby","Stage1","Finish"}, true)` → `{{"Workspace","Obby"}}`;
    - `({"Workspace","Finish"}, false)` → `{{"Workspace"}}`;
    - `(nil, false)` → `{{"Workspace"}}`.
  - contains:
    - roots `{{"Workspace","Obby"}}`: `{"Workspace","Obby","A"}` true; `{"Workspace","Baseplate"}`, `{"Workspace","Terrain"}` and `{"Workspace","ObbyX","A"}` false;
    - roots `{{"Workspace"}}`: true for anything under Workspace;
    - adding the root `{"Workspace","Terrain"}` makes Terrain true.
- [ ] **Step 2: Run.** Expected: fails.
- [ ] **Step 3: Implement** both modules (Luau patterns; no alternation, so check each listed word).
- [ ] **Step 4: Run.** Passes; compile, typecheck and selene are clean.
- [ ] **Step 5: Commit** (`pathfinder: hazard and course rules`).

### Task 8: Walkable spots (Surfaces)

**Files:**
- Create: `plugin/pathfinder/Surfaces.luau`
- Test: `plugin/test/pathfinder/surfaces.test.luau`

**Interfaces:**
- Consumes: `World`, `Mover`, `Geometry.flat`.
- Produces:

```lua
export type Area = { min: vector, max: vector, cell: number }
export type Spot = { id: number, pos: vector, normal: vector, ref: Ref, col: number, row: number, course: boolean }
export type Scan = {
	area: Area, spots: { Spot },
	columns: { [number]: { number } },               -- Surfaces.key(col, row) -> spot ids, top first
	spans: { [number]: { number } },                 -- key -> { lo, hi }: the y already cast in that column
	added: { number },                               -- the spot ids the last scan call added (Graph.grow takes them)
	water: { vector }, hazardPairs: { { floor: Ref, hazard: Ref } },
}
function Surfaces.key(col: number, row: number): number   -- (col + 2^20) * 2^21 + (row + 2^20)  (pre-flight ruling)
function Surfaces.scan(world: World, m: Mover, area: Area, isCourse: (Ref) -> boolean, prev: Scan?): Scan
-- merges `area` into prev (any area, any side); `Scan.area` becomes the bounding box of everything scanned
```

The rules:
1. **The grid is absolute** (pre-flight ruling): column `(col, row)` covers `x ∈ [col · cell, (col + 1) · cell)` and the same in z, so any area shares its columns with `prev`. Columns already in `prev` are reused, not cast again. Column centres sit at `(col + 0.5) · cell`.
2. **Casting a column:** only the parts of `[area.min.y, area.max.y]` outside the column's span are cast (Task 4 ruling: a later scan may reach higher or lower). For each missing slice, `castDown` from its top with its depth; spots found above the old span go before the old ones in `columns`, spots below go after.
   - A water hit records the point and ends the column: nothing below it is cast, now or later.
   - A hit is walkable when `normal.y ≥ cos(maxSlope) − 1e-6`.
   - After each hit, cast again from `hit.position.y − 0.05`, up to 8 surfaces per column.
3. **A spot:** at a walkable hit, the clearance box runs from `pos.y + bodyBottom` to `pos.y + bodyHeight`, with a `bodyWidth` square footprint. The hazard box runs from `pos.y − 0.05` to `pos.y + bodyHeight`, same footprint.
   - A hazard drops the spot and records the `(floor, hazard)` pair once, unless the floor is the hazard itself.
   - A clearance box that isn't clear also drops the spot.
4. **Yield:** `world:yield()` after every 64 columns.

- [ ] **Step 1: Write the failing tests.** All use the test mover from Task 5 (bodyWidth 2, bodyBottom 2, bodyHeight 5, stepHeight 2).
  - A 10 × 1 × 10 floor at cell 1 → 100 spots.
  - A bridge 9 studs above the floor → 2 spots in each column under it.
  - A ceiling whose bottom is 4 studs above the floor top → no spots under it.
  - A slope pitched 30° → spots; the same with `maxSlope = 20` → none.
  - **Steep (Review Focus 4):** a ramp pitched 70° → no spots on it with the test mover (its `maxSlope` is 65 after Task 5); pitched 60° → spots.
  - A 2 × 1 × 2 kill brick lying on the floor → the spots within reach of it are gone, and `hazardPairs` holds one pair.
  - A hazard flush with half the floor's top → no spot whose footprint reaches over the hazard (the hazard half plus 1 stud); spots farther away remain.
  - `collide = false` "fake floor" → no spots on it.
  - A `Ghost` wall the character's group doesn't collide with → spots beside it remain.
  - **Water (Review Focus 3):** a water box over a floor → `water` has points, and there are no spots on the floor below.
  - **Growth:** scan area A, then a larger B with `prev = A`; `world.casts` grows only by the new columns' casts. The same when B extends A toward −x and −z.
  - **Spans:** scan a floor's columns over y `[−10, 20]`, then over `[−10, 60]` with a platform at 40 → only the slice `[20, 60]` is cast, and the platform's spots come before the floor's in their columns.
  - **Yields (Review Focus 1):** a 100 × 100 area → `world.yields ≥ 150`.
- [ ] **Step 2: Run.** Expected: fails.
- [ ] **Step 3: Implement** `Surfaces.luau`.
- [ ] **Step 4: Run.** Passes; clean checks.
- [ ] **Step 5: Commit** (`pathfinder: walkable spot scan`).

### Task 9: Graph and Arc

**Files:**
- Create: `plugin/pathfinder/Graph.luau`, `plugin/pathfinder/Arc.luau`
- Test: `plugin/test/pathfinder/arc.test.luau`

**Interfaces:**
- Consumes: `Scan`, `Spot`, `Mover`, `Physics`, `World`.
- Produces:

```lua
export type EdgeKind = "walk" | "jump" | "drop"
export type Edge = {
	from: number, to: number, kind: EdgeKind, cost: number, verified: boolean,
	gap: number?, dh: number?, band: Band?, percent: number?, low: number?, under: Ref?,
}
export type Graph = { scan: Scan, m: Mover, parent: { number }, border: { [number]: boolean }, walk: { { Edge } }, jumps: { [number]: { Edge } } }
-- The graph grows with the scan (pre-flight ruling: scanning is on demand):
function Graph.new(scan: Scan, m: Mover): Graph          -- empty
function Graph.grow(g: Graph, ids: { number })           -- the new spots' walk edges (both ways, old spots too), region unions, borders re-marked around them
function Graph.region(g: Graph, id: number): number      -- union-find root
function Graph.jumpsFrom(g: Graph, id: number): { Edge } -- the spot's jump candidates (rules below), built on the first call and cached
function Graph.build(scan: Scan, m: Mover): Graph        -- new + grow(every spot), for tests and small areas
export type Why = { kind: "far" | "high" | "blocked" | "hazard", gap: number?, dh: number?, limit: number?, percent: number?, by: Ref? }
function Arc.edges(world: World, m: Mover, a: Spot, b: Spot): (vector, vector, number) -- take-off edge e1, landing edge e2, gap
function Arc.check(world: World, m: Mover, scan: Scan, edge: Edge): (Edge?, Why?)
```

Constants: `JUMP_SETUP = 0.3` s, `MAX_DROP = 60`, `LOWER = {0.75, 0.55, 0.40}`, `ARC_DT = 0.02`, `NEAREST_PER_REGION = 3`, `EDGE_STEP = 0.25`, `EDGE_BISECT = 0.05`.

**Graph rules:**
- **Walk edges:** between spots in the 8 neighbouring columns when `|Δy| ≤ stepHeight + d · tan(acos(min(nA.y, nB.y))) `. `d` is the flat distance; the cost is `d / walkSpeed`.
- **Regions and borders:** regions are union-find over walk edges. A border spot lacks a walk neighbour in at least one of the 8 directions.
- **Jump candidates:** from each border spot `a` to border spots `b` in other regions, when the flat distance is ≤ `realLimit(dh) + 1`, `dh = b.y − a.y`, and `−MAX_DROP ≤ dh ≤ realRise`.
  - Keep the 3 nearest per `(a, region)`.
  - The optimistic cost is `dist / walkSpeed + JUMP_SETUP`, with `verified = false`.

**Arc.check rules:**
1. **Edges:** `u = unit(flat(b − a))`. Step from `a` along `u` by `EDGE_STEP` with `castDown` from `a.y + stepHeight + 0.5`.
   - `e1` is the last point whose floor is within `stepHeight` of `a.y`, refined by bisection to `EDGE_BISECT`.
   - `e2` is found the same way from `b` toward `a`.
   - `gap = max(0, dot(e2 − e1, u))`.
2. **Drop or jump:** a **drop** (`v0 = 0`) when `dh < −stepHeight` and `gap ≤ realLimit(dh, 0)`; otherwise a **jump** with `v0 = jumpSpeed`.
3. **Too high or too far:** `dh > realRise(v0)` gives `Why{kind = "high"}`; `gap > realLimit(dh, v0)` gives `Why{kind = "far", limit, percent}`.
4. **The take-off and landing points:**
   - `T` is the first clear body box among `e1 − 0.25u`, `e1 − (bodyWidth/2 + 0.05)u` and `a.pos`.
   - `L` is the first clear one among `e2 + 0.75u`, `e2 + (bodyWidth/2 + 0.05)u` and `b.pos`.
   - The flight time `t_f` is `airtime(dh, v0)`, or `v0/g` in the ledge zone. `D = |flat(L − T)|`.
   - If `D / t_f > walkSpeed`, use `T = e1 + (overhang/2)u` and `L = e2 − (overhang/2)u` instead.
5. **Horizontal profiles,** tried in order until one is clear:
   - constant speed `D / t_f` (on the ground the speed is set at once, F2, so the run-up can match it);
   - still, then `walkSpeed`, then still: a window starting at `t_s ∈ {0, s/3, 2s/3, s}`, where `s` is the latest start that still covers `D` by `t_f`. In the air the speed ramps at `m.airAccel` (F3: about 0.15 s to reach or lose 16) instead of jumping, except at `t = 0`, where a running take-off already has `walkSpeed`. The window's length is solved so the profile covers `D`; a profile that can't is skipped.
6. **The arc:** feet height `a.y + v0·t − g·t²/2` (ending at `b.y`). The body box is the spot box from Task 8. Every `ARC_DT`:
   - `world:sweep(box_i, box_{i+1} − box_i, {a.ref, b.ref})`: a solid blocks the profile;
   - `world:hazardAt` on the hazard box: a hazard gives `Why{kind = "hazard", by}`.
7. **Lower jumps:** when every profile is blocked by a solid, retry with `v0 · sqrt(f)` for each `f` in `LOWER`, re-checking steps 3–6. The first clear one sets `low = f, under = <blocker>`. All blocked gives `Why{kind = "blocked", by}`.
8. **The verified edge:**
   - `band, percent = Physics.band(m, gap, dh, v0)`.
   - `cost = t_f + JUMP_SETUP + risk`. `risk` is:
     - for a hard jump, `1 + 4 · (percent − crewPct) / (100 − crewPct)`, with `crewPct = 100 · crewLine / realLimit`;
     - `+0.5` for a lower jump;
     - `+1` if less than `bodyWidth` of landing floor continues past `e2` along `u` (cast every 0.25 for up to 3 studs);
     - `+0.5` if `world:hazardAt` finds a hazard in the landing body box widened by 1 stud on each side (spec §8.5: a hazard near the arc).

- [ ] **Step 1: Write the failing tests.** Test mover; FakeWorld platforms 6 × 1 × 6 unless stated.
  - `Arc.edges` on a 6.0 gap → the gap is within 0.06.
  - 6.0 gap → a verified `jump`, `safe`.
  - 9.5 → `hard`, percent 93 ± 1.
  - 10.5 → nil, `Why.kind == "far"`, `limit` 10.17 ± 0.05.
  - A ledge 7.5 up → `hard`, 97 ± 1; 8.0 up → `Why.kind == "high"`.
  - A drop 20 studs down onto a 2 × 1 × 2 platform 3 studs out → `kind == "drop"`.
  - A beam over a 6.0 gap, 7.5 above the take-off floor → verified with `low ~= nil` and `under` = the beam; a beam 3 above → `Why.kind == "blocked"`.
  - A hazard bar 3 above the gap → `Why.kind == "hazard"`.
  - A hurdle: a 3 × 3 × 10 wall across a 10-wide floor → two regions, verified with a profile other than constant speed.
  - Graph: a straight 1-wide beam 30 long → one region; walk edges link its ends.
- [ ] **Step 2: Run.** Expected: fails.
- [ ] **Step 3: Implement** `Graph.luau` and `Arc.luau`.
- [ ] **Step 4: Run.** Passes; clean checks.
- [ ] **Step 5: Commit** (`pathfinder: walk graph and arc checks`).

### Task 10: Search, Route, `Pathfinder.plan`, and the CLI proving ground

**Files:**
- Create: `plugin/pathfinder/Search.luau`, `Route.luau`, `Pathfinder.luau`
- Test: `plugin/test/pathfinder/search.test.luau`, `courses.test.luau`

**Interfaces:**
- Consumes: everything above.
- Produces:

```lua
export type Path = { edges: { Edge }, cost: number }
export type Stats = { expanded: number, checked: number, stopped: string? }
export type Options = { offCourse: number, offCourseStud: number, deadline: number, courseOnly: boolean }
function Search.run(world: World, m: Mover, graph: Graph, starts: { number }, isGoal: (number) -> boolean, opts: Options)
	: (Path?, Stats, { [number]: boolean })      -- the third value: spots reached

export type Target = { point: vector?, box: Box?, ref: Ref? }
export type Request = { start: Target, goal: Target, courseRoots: { { string } }, budgetSeconds: number? }
export type Move = { kind: "walk" | "jump" | "drop", from: string, to: string, studs: number,
	dh: number?, percent: number?, band: Band?, low: string?, off_course: boolean? }
export type Blocker = { from: string, to: string, reason: string, gap: number?, dh: number?, limit: number?, percent: number? }
export type Result = {
	reachable: boolean, plan_only: boolean, summary: string,
	moves: { Move }, hardest: Move?, hard: { Move },
	off_course: { { at: string, reason: string } }, blocker: Blocker?,
	hazards_on_floors: { { floor: string, hazard: string } }, unjudged: { string },
	mover: { [string]: number | string },
	stats: { spots: number, regions: number, checked: number, ms: number, area: { number } },
	stopped: string?,
}
function Route.summary(r: Result): string
function Pathfinder.plan(world: World, m: Mover, req: Request): Result
```

**Search rules:**
- The state is `(spot, entered)`, where `entered` means the route has stood on a course spot.
- Once entered, a step onto an off-course spot costs `opts.offCourse` (1000) and `opts.offCourseStud` (10) per stud off the course. Before entering, nothing extra. With `courseOnly`, off-course spots after entering aren't expanded.
- The heuristic is flat distance to the goal ÷ walkSpeed.
- Lazy checks: an unverified jump is pushed with its optimistic cost. When it is popped, `Arc.check` runs: nil drops it; a different cost pushes it again, verified.
- Every 256 pops: `world:yield()`. If `world:now() > deadline`, set `stats.stopped = "time"` and return.

**Pathfinder.plan rules:**
1. **Scanning on demand** (pre-flight ruling), in 16-stud chunks:
   - First the chunks within `realLimit(0) + 8` (flat) of the start and of the goal. Then, before the search expands a spot, the chunks within `realLimit(0) + 8` of it; `Graph.grow` takes their new spots.
   - In y, each of these scans runs from its point's y − `MAX_DROP` to its y + `realRise + bodyHeight + 4`. A column cast before over a smaller span is extended by the missing slices only (`Scan.spans`, Task 8), so a route can climb a tower taller than both the start and the goal (Task 4 ruling).
   - No chunk lies outside the start/goal flat box widened by 1,024 studs.
   - The cell is `min(1, bodyWidth / 2)` (F10: cell 1).
2. **Starts and goals:**
   - Start spots: for a box, spots whose body box overlaps the box widened by 1, nearest to its top centre first; for a point, the nearest spot within 4 flat and 8 vertical.
   - The goal test: for a box, the body box overlaps it widened by 0.5 (so CanCollide-off triggers count); for a point, flat ≤ 3 and |dy| ≤ 6.
3. **One search** over the growing graph (the pre-flight ruling replaced "grow 64 studs, up to 6 times"). The deadline is `now + (budgetSeconds or 20)`.
4. **A route that leaves the course:** run `Search` again with `courseOnly`, and use its blocker sentence as the reason: `"<blocker>, so the route leaves the course at <part>"`.
5. **No route:** the blocker comes from candidate jumps out of the reached spots, searched within 1.5 × reach (scan those chunks first). Check the 50 whose landing is nearest the goal with `Arc.check`, and report the one with the smallest excess.
6. **Unjudged items:** `world:unjudged(area)`, plus `"Terrain water (swimming isn't planned yet)"` when `scan.water` isn't empty. Moves are capped at 200, with the last one saying how many more there are.

**Exact sentences** (numbers to 1 decimal, percent as a whole number):
- `Reachable (plan only): {n} moves, {j} jumps, hardest {A} -> {B} ({gap} of {limit} studs, {pct}%, {band}).`
  With no jumps: `Reachable (plan only): {n} moves, no jumps.`
- `Not reachable (plan only): {blocker}.` The blocker is one of:
  - `{A} -> {B} is {gap} studs across, the real limit is {limit} ({crew} is safe): {pct}%`
  - `{A} -> {B} is {dh} studs up, the highest ledge is {realRise}`
  - `{A} -> {B}: the jump is blocked by {part}`
  - `{A} -> {B}: the jump passes through the hazard {part}`
  - `nothing is within reach of {A}, the last floor reached; the goal is {d} studs away`
- Suffixes, in this order, when they apply:
  - ` Leaves the course {k} time(s): {reason}; ...`
  - ` Not judged in Edit mode: {items}.`
- Instead of the above:
  - `No floor at the start: nothing walkable within 4 studs beside and 8 above or below {start}.`
  - `Nothing walkable touches the goal {goal}.`
  - `Stopped after {s} s without finding a route (searched {x} x {z} studs).`

- [ ] **Step 1: Write the failing tests.**

  `search.test.luau` (lazy checks): a candidate that fails `Arc.check` is never used, and `stats.checked` counts only the candidates popped.

  `courses.test.luau` builds each course in a FakeWorld whose paths are `Workspace.Obby.*`, with `courseRoots = {{"Workspace","Obby"}}` unless stated, and calls `Pathfinder.plan`:

  | Course | Expected |
  |---|---|
  | Flat gaps at 60, 75, 85, 95 % of the real limit (10.17) | reachable; hardest percent within 2 of the target |
  | Gaps at 105 and 110 % | not reachable; the blocker reason contains `studs across`; percent ≥ 104 |
  | A gap at the Crew line (6.9) | reachable; hardest band `safe` |
  | A 12.0 gap | reachable with `walkSpeed = 24`; not with 16 |
  | A 13.0 gap | reachable with `gravity = 98.1`; not with 196.2 |
  | Step-ups at 70, 90, 100 % of 7.7 | reachable |
  | A step-up at 110 % | not reachable; contains `studs up` |
  | A drop 20 down onto a 2 × 2 platform | reachable; has a `drop` move |
  | A 1-wide beam 30 long, aligned to the column centres | reachable |
  | A zigzag of beams turned ±45° | reachable |
  | A spiral tower: 12 platforms of 6 × 6, each turned 30°, rising 3, gaps 4 | reachable; 11 jumps |
  | A beam 7.5 above a 6 gap | reachable; a move with `low` |
  | A beam 3 above | not reachable; contains `blocked by` |
  | A kill brick across the only bridge | not reachable; `hazards_on_floors` names it |
  | A kill brick on half of a 6-wide bridge | reachable |
  | A laser over the gap | not reachable; contains `hazard` |
  | A `collide = false` bridge over a 12 gap | not reachable |
  | A `Ghost`-group wall across a corridor | reachable |
  | The hurdle from Task 9 with no way around | reachable |
  | **Off the course:** the obby over `Workspace.Baseplate` with one 110 % gap | reachable; `off_course` has 1 entry whose reason contains `studs across` |
  | Every gap at 75 % | reachable; `off_course` empty |
  | Starting on `Workspace.Lobby` and walking onto the obby | `off_course` empty |
  | The goal directly in Workspace, roots `{{"Workspace"}}` | reachable over the Baseplate; `off_course` empty |
  | **Water (Review Focus 3):** a 110 % gap over a water box | not reachable; `unjudged` contains `water` |
  | **Steep (Review Focus 4):** a ramp pitched 70° up to a platform 12 above the floor | not reachable; contains `studs up` |
  | The same ramp pitched 60° | reachable |
  | **A tower:** start and goal on the floor, a 30-high wall between them, steps of 2 up one side and down the other | reachable |
  | **Goals (Review Focus 2):** a `collide = false` 6 × 8 × 6 trigger over the finish | reachable |
  | A goal box floating 20 up with nothing under it | not reachable; summary contains `Nothing walkable touches the goal` |
  | A start inside a wall | summary contains `No floor at the start` |
  | **Time (Review Focus 1):** `tick = 0.001`, `budgetSeconds = 0.5`, a 300 × 300 floor with the goal on a pillar out of reach | `stopped == "time"`; summary contains `Stopped after`; `world.yields > 0` |

- [ ] **Step 2: Run.** Expected: fails.
- [ ] **Step 3: Implement** `Search.luau` (a binary heap; the lazy rule above), `Route.luau` (walk edges merged into one move per floor run; moves, hardest, hard, blocker, summary) and `Pathfinder.luau`. The result holds only strings, numbers, booleans and tables, never vectors.
- [ ] **Step 4: Run.** Passes; clean checks.
- [ ] **Step 5: Commit** (`pathfinder: lazy search, route reports, plan()`).

### Task 11: RobloxWorld, the embed, and `handlers.route_plan`

**Files:**
- Create: `plugin/pathfinder/RobloxWorld.luau`, `plugin/pathfinder/embed.mjs`
- Modify:
  - `plugin/RobloxMCP.lua`: a new section right after `end -- explore` (line 2372);
  - `.github/workflows/ci.yml`: add `node plugin/pathfinder/embed.mjs --check` to job `plugin`.

**Interfaces:**
- Consumes: the core modules; the plugin's `resolvePath(path: any): Instance?`.
- Produces:

```lua
-- RobloxWorld.luau
export type Options = { group: string, hazards: { BasePart }? }
function RobloxWorld.new(opts: Options): World
-- the plugin's handler, payload = { goal, start?, course?, agent?, timeout_s? } -> Pathfinder Result or { error: string }
handlers.route_plan
```

**RobloxWorld:**
- One pass over the Workspace descendants at `new` collects:
  - **hazards**, by `Hazards.isHazard`. The facts are the name, ancestor Folder names, the `GaxiaHazard` attribute, CollectionService tags, and the `Source` of child scripts read with `pcall`. `opts.hazards` replaces this list.
  - **unjudged:**
    - TrussParts ("climbing isn't planned yet");
    - ProximityPrompts and ClickDetectors;
    - moving parts: an anchored part with a linear or angular velocity over 0.01, or a Hinge or Prismatic constraint with a Motor or Servo actuator.
- **The queries:**
  - `castDown`: `workspace:Raycast` with `CollisionGroup = opts.group`, `RespectCanCollide = true`, `IgnoreWater = false`. `water` means the hit's Material is Water.
  - `sweep`: `workspace:Blockcast`. A Blockcast misses a part or Terrain it starts inside (F10); Arc only sweeps on from boxes already found clear, so this holds.
  - `clear`: `workspace:GetPartsInPart` with one template Part kept at Parent nil, resized and moved per call, and OverlapParams with the group and `RespectCanCollide = true` (F10: exact on turned boxes, wedges and balls, where `GetPartBoundsInBox` disagreed on up to 23 in 100). Overlap calls never return Terrain, so Terrain is checked by `ReadVoxels`: any solid voxel with occupancy ≥ 0.5 means not clear, with `workspace.Terrain` as the ref.
  - `hazardAt`: `Geometry.overlaps` against the hazard boxes in a 16-stud spatial hash.
  - `info`: names from `game` down. `now` is `os.clock`. `yield` calls `task.wait()` when more than 0.03 s have passed since the last yield.
  - The core's vectors go to `Raycast`, `Blockcast` and CFrames as they are: a `vector` is a Vector3 (F0), so nothing is converted.

**embed.mjs:**
- Reads `plugin/pathfinder/*.luau`, sorted, with CRLF turned into LF.
- Fails on:
  - a non-ASCII character;
  - any `require(` that isn't exactly `require("./Name")` with `Name.luau` present.
- Wraps each source in the smallest long-bracket level the source doesn't contain, and writes `local PATHFINDER_SOURCES: { [string]: string } = { ["Name"] = [==[…]==], … }` between the lines `-- BEGIN PATHFINDER SOURCES (generated by plugin/pathfinder/embed.mjs; do not edit)` and `-- END PATHFINDER SOURCES`.
- `--check` writes nothing. It exits 1 with `pathfinder sources in RobloxMCP.lua are stale: run node plugin/pathfinder/embed.mjs` when they differ.

**The plugin section** sits under a banner `-- pathfinder: explore route over the core in plugin/pathfinder (embedded below)`. Its block-top locals are `PATHFINDER_SOURCES`, `pathfinder`, `loadPathfinder`, `targetOf` and `moverSettings`. `handlers.route_plan` does this:
1. **Load:** `loadPathfinder()` first destroys any `RobloxMCP_Pathfinder` folder a previous plugin load left behind (a hot reload would otherwise pile them up). It then makes a Folder `RobloxMCP_Pathfinder` with one ModuleScript per source, `require%("%./(%w+)"%)` rewritten to `require(script.Parent.%1)`, under CoreGui (F0c). It caches the result for the plugin session.
2. **The goal:** `targetOf(payload.goal)`. A path becomes a box: a BasePart's `CFrame` and `Size`, or a Model's `GetBoundingBox()`, with its ancestry. A list `[x,y,z]` becomes a point. Otherwise → `{ error = "route: goal not found: <value>" }`.
3. **The start:** `payload.start`, or the first SpawnLocation (`workspace:FindFirstChildWhichIsA("SpawnLocation", true)`). With neither → `{ error = "route: no SpawnLocation in Workspace; pass start" }`.
4. **The course:**
   - nil → `Course.defaultRoots(goal ancestry, Workspace.<second name> is a Folder or Model)`;
   - `"Workspace"` → `{{"Workspace"}}`;
   - otherwise each path's ancestry. An unknown path → `{ error = "route: course path not found: <path>" }`.
5. **The mover:** `moverSettings(payload.agent)` reads StarterPlayer's CharacterWalkSpeed, CharacterUseJumpPower, CharacterJumpPower, CharacterJumpHeight and CharacterMaxSlopeAngle, and `Workspace.Gravity`. A `StarterPlayer.StarterCharacter` supplies `rig` (its Humanoid's RigType) and its CanCollide body box. Then the `agent` overrides apply: `walk_speed`, `jump_power` (sets useJumpPower), `jump_height` (clears it), `gravity`.
6. **Run:** `RobloxWorld.new({ group = <StarterCharacter HumanoidRootPart.CollisionGroup or "Default"> })`. `budgetSeconds = math.clamp((tonumber(payload.timeout_s) or 60) - 15, 5, 45)`. Return `Pathfinder.plan(...)`.

- [ ] **Step 1:** Write `embed.mjs`. Add the marker lines and an empty table inside the new section. Run `node plugin/pathfinder/embed.mjs`, then `--check` → `up to date`.
- [ ] **Step 2:** Write `RobloxWorld.luau` and the rest of the section.
- [ ] **Step 3: Run** the plugin checks:
  - `luau-compile --null plugin/RobloxMCP.lua`;
  - `node plugin/test/locals.mjs`: the peak stays ≤ 200;
  - `node plugin/test/run.mjs`: exit 0;
  - `selene RobloxMCP.lua pathfinder`: 0 errors;
  - `node plugin/test/typecheck.mjs --defs <defs>`: no new diagnostics;
  - `node plugin/pathfinder/embed.mjs --check`: up to date.

  Expected: all pass. A locals failure means moving helpers into nested `do … end` blocks, never raising a limit.
- [ ] **Step 4: Commit** (`plugin: embed the pathfinder core and serve route_plan`).

### Task 12: Server action `explore route`, and the docs

**Files:**
- Modify:
  - `server/tools.mjs` (explore: the action enum, one description line, params `start`, `goal`, `course`, `agent`);
  - `server/lib/actions.mjs` (`case "route"`);
  - `server/lib/helpers.mjs` (`toolTimeoutMs` case `"route_plan"`);
  - the docs `skills/studio-tools/SKILL.md`, `skills/orchestrator/references/tools.md`, `README.md` (the explore row), `agents/roblox-tester.md`, `skills/building/SKILL.md`.
- Test: `server/test/actions.test.mjs`, `server/test/tools.test.mjs`, `server/test/helpers.test.mjs`

**Interfaces:**
- Consumes: the plugin command `route_plan` (Task 11).
- Produces: `explore {action:"route", goal, start?, course?, agent?}` → `{ kind:"plugin", command:"route_plan", payload: clean({goal, start, course, agent}) }`.

**Exact text for `server/tools.mjs`:**
- The explore description line, added after the `pathfind` line (the backticks are literal characters in tools.mjs's double-quoted string):

  ```
  • route: plan only, Edit or Play. Plans the walk from `start` (path or [x,y,z]; default the first SpawnLocation) to `goal` with the character's own moves (walk, step, drop, jump with air steering) and numbers (StarterPlayer, Gravity; `agent` {walk_speed, jump_power, jump_height, gravity} for what-ifs) on the real collision shapes. Stays on `course` (default: the Workspace folder holding the goal) unless there is no other way. Returns reachable, each jump's margin, or the first blocker with numbers. Doesn't climb, swim or judge moving things yet.
  ```
- The params:
  - `start: anyValue("pathfind: [x,y,z]. route: a path or [x,y,z] (default: the first SpawnLocation).")`
  - `goal: anyValue("pathfind: [x,y,z]. route: a path or [x,y,z].")`
  - `course: anyValue("route: path or list of paths whose floors are the course; \"Workspace\" = any route.")`
  - `agent: obj("pathfind: {radius, height, can_jump, jump_height, max_slope}. route: what-if {walk_speed, jump_power, jump_height, gravity}.")`

  `agent` is reused instead of the spec's four flat params, to save schema text.

**No version bump here.** The release PR bumps every version file together (the repo's release recipe). Until then, a plugin older than the server answers `unknown command: route_plan`, which the agent can read.

- [ ] **Step 1: Write the failing tests.**
  - actions:
    - `{action:"route", goal:"Workspace.Obby.Finish"}` → command `route_plan` with payload `{goal:"Workspace.Obby.Finish"}`;
    - goal `[1,2,3]` with `start`, `course: ["Workspace.Obby"]` and `agent: {walk_speed: 24}` → all four in the payload;
    - no goal → `kind:"error"` with ``explore route: missing `goal`.``;
    - `goal: []` → the same error;
    - `pathfind` is unchanged.
  - tools: "explore route declares every argument its translator reads", in the Proxy style of the existing build-lint test.
  - helpers: `toolTimeoutMs("route_plan", {}) === 75_000`.
- [ ] **Step 2: Run** `cd server && npm test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - The translator: goal is a non-empty string or a list of 3 numbers.
  - The timeout is `60_000 + SLACK_MS`.
  - The text above.
  - Docs:
    - add `route` to the explore lists in studio-tools, the orchestrator's tools.md and the README;
    - in studio-tools, "Can a character walk from A to B?" → `explore route` (Edit mode) first;
    - in the tester's movement row, `explore route` (plans jumps with the real numbers and names the first impossible gap), then `playtest walk`. Replace "pathfind/walk rarely route across jump gaps" with a line that this applies to `pathfind` and `walk` only;
    - in building, `explore pathfind` for one route → `explore route`.
- [ ] **Step 4: Run** `cd server && npm test` (Windows, Node 24). Expected: all pass, including the schema size test (< 66,000), schema-compat and plugin-contract (`route_plan` has a handler).
- [ ] **Step 5: Commit** (`explore route: plan-only pathfinding action`).

### Task 13: The Studio proving ground (bench) and M1 close

**Files:**
- Create:
  - `plugin/test/proving-ground/courses.luau`, `plugin/test/proving-ground/big.luau`;
  - `server/bench/install-dev-plugin.ps1`, `server/bench/route-bench.mjs`;
  - `docs/superpowers/notes/pathfinding-bench/m1-route.md` (the bench's output).

**Interfaces:**
- Consumes: `explore route` (Task 12), PF-Bench (Task 1), the facts note's constants.
- Produces: the results table, and the M1 done-check.

**install-dev-plugin.ps1** (`-Port 8791 -Token <t>`, or `-Remove`):
- Reads `plugin/RobloxMCP.lua` as UTF-8.
- Replaces these, and fails if any of the four doesn't match exactly once:
  - `local SERVER_URL = "http://127.0.0.1:8765"` → the port;
  - the `local AUTH_TOKEN = "…"` line → the token;
  - `plugin:CreateToolbar("Roblox MCP")` → `"Roblox MCP PF Dev"`;
  - `"MultiAISessionPicker"` → `"MultiAISessionPickerPFDev"`.
- Writes `%LOCALAPPDATA%\Roblox\Plugins\RobloxMCP_PFDev.lua` with no BOM. `-Remove` deletes it.

**courses.luau** (`script run` code):
- Rebuilds `Workspace.PF_Bench`. Each course is a Folder holding `Start` and `Goal` parts, with attributes:
  - `Expect` = `reachable` | `impossible` | `off_course`;
  - optional `Band`, `Blocker` (names), `Agent` (JSON), `Course` (a path).
- Sizes come from the facts note's constants at the top of the file (`OVERHANG16 = 2.58`, `OVERHANG24 = 4.50`, `LEDGE = 1.8`, `STEP = 2.0`, `WALKSLOPE = 65`, and the travel formula).
- It returns the course list as JSON.

**The courses, M1's static set from spec §9:**
- items 1–7: gaps (with agent speed and gravity variants), step-ups, a drop, a beam, a zigzag, a spiral, ceilings, hazards;
- shapes: a union with a hole, a Terrain platform, and a MeshPart from `AssetService:CreateMeshPartAsync` with any public mesh that loads. If none loads, record it as skipped;
- item 13: leaving the course over the Baseplate and over water. Over water, M1 expects `impossible` plus the water note;
- `steep_ramp` (Review Focus 4): a 70° wedge up to a platform 12 above, under MaxSlopeAngle 89; expected `impossible`;
- `canquery_bridge`: a bridge with CanCollide on and CanQuery off over a gap too wide to jump; expected `reachable` (F10: Roblox ignores CanQuery while CanCollide is on);
- `trigger_goal` and `floating_goal` (Review Focus 2);
- `starterplayer_speed` (Review Focus 5): sets `StarterPlayer.CharacterWalkSpeed = 24`, routes a 24-only gap with no agent, then restores the old value.

**big.luau:** a seeded 5,000-part obby and town spread over 2,000 × 2,000 studs, with a corner-to-corner course.

**route-bench.mjs** (`--place PF-Bench --out <md> --port 8791`):
- Spawns `node server/server.mjs` with `ROBLOX_MCP_PORT` and a random `ROBLOX_MCP_TOKEN`, and connects with `@modelcontextprotocol/sdk`'s `Client` and `StdioClientTransport`.
- Waits ≤ 60 s for `studio list` to show the place, then `studio attach`.
- `script run` courses.luau, then `explore snapshot root=Workspace snapshot=pf-pre`.
- For each course, calls `explore route` and the baseline `explore pathfind` (Start → Goal positions).
- **Leftovers (spec §9):** after the last route, `explore diff snapshot=pf-pre` must list nothing added or removed. Restoring `starterplayer_speed`'s setting is the course's own job.
- Compares the result with `Expect` and `Blocker`, and records `stats.ms`.
- Writes a Markdown table (course · expected · got · pass · ms · pathfind) plus totals, and exits 1 on any mismatch.
- On exit: stop the server, and delete the session file it minted in `SESSION_DIR`.

- [ ] **Step 1:** Write the four files.
- [ ] **Step 2:** **Ask the owner:** "Install a dev copy of the plugin (RobloxMCP_PFDev, port 8791)? It loads into every open Studio window until it's removed." Proceed only on a yes. Then `.\server\bench\install-dev-plugin.ps1 -Port 8791 -Token <random>`.
- [ ] **Step 3: Run** `node server/bench/route-bench.mjs --place PF-Bench --out docs/superpowers/notes/pathfinding-bench/m1-route.md`. Expected:
  - every course passes;
  - every course's ms ≤ 2,000;
  - the big course ≤ 10,000.

  For a failure, go back to the task that owns it, add a CLI test that reproduces it, fix it, and rerun. After the same failure twice, stop and tell the owner.
- [ ] **Step 4:** `.\server\bench\install-dev-plugin.ps1 -Remove`. Check that the file is gone. The PF-Bench place stays; it's a scratch place.
- [ ] **Step 5: Final verification:**
  - `cd server && npm test` on Windows;
  - the six plugin checks from Task 11;
  - `git status` clean apart from intended files.

  Record the commands and results at the end of `m1-route.md`.
- [ ] **Step 6: Commit** (`pathfinding M1: Studio bench results`). Then report to the owner and wait for their word on push and PR.
