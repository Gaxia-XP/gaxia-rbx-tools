# Super Pathfinding M2a (the follower, first slice) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `playtest walk` starts its own Play test, plans a route with the M1 core on the player's client, and drives the real character along it (walk, step, drop, jump with air steering), then reports what happened; before that, the planner's "lower jump under a ceiling" is measured and corrected.

**Architecture:**
- The M1 core (`plugin/pathfinder/`) gains a `Track`: the plan's geometry (walk points, each jump's take-off and landing) that a follower can steer by. Its public result does not change shape.
- A new plain-Luau library, `plugin/follower/`, holds a pure controller (`Follow`: observation in, command out), the report builder, and the thin Roblox glue (`Live`, `Client`). The controller is unit-tested under the `luau` CLI against a `FakeBody` that moves by M0's measured facts.
- The plugin embeds both libraries, places them in ReplicatedStorage for one Play test, runs the test through the existing `playtest run` machinery, and removes everything after.
- A Studio bench drives 5 followed runs per course in the scratch place PF-Bench.

**Tech Stack:** Luau (luau CLI 0.742 at `C:/dev/tools/luau-0.742/luau.exe`, luau-lsp 1.70.0 at `C:/dev/tools/luau-lsp-1.70.0/`, selene 0.31.0 at `~/.aftman/tool-storage/Kampfkarren/selene/0.31.0/selene.exe`); Roblox Studio plugin APIs; Node (`node --test`, `@modelcontextprotocol/sdk`); PowerShell.

**Spec:** `docs/superpowers/specs/2026-11-14-super-pathfinding-m2-follower-design.md` (approved 2026-11-14), an addendum to `docs/superpowers/specs/2026-11-09-super-pathfinding-design.md` ("the parent"). Read both first. Facts: `docs/superpowers/notes/2026-11-09-pathfinding-facts.md`.

**Scope:** M2a only (spec §8). Re-plans, retries, going on after a death, learned hazards, a list of goals and measuring on the real character are M2b, which gets its own plan after this lands.

## Global Constraints

**No faking (parent §6):** during a run the character moves only through `Humanoid:Move` and a jump through `ChangeState(Enum.HumanoidStateType.Jumping)`. No CFrame, velocity, WalkSpeed or JumpHeight writes by the follower. Placing the character at `start`, and the bench setting a course's numbers, happen before the clock starts and are done by the run's server code.

**Numbers (facts note):**
- On the ground `Humanoid:Move` gives WalkSpeed x magnitude from the first frame (F2).
- A jump from `ChangeState(Jumping)` rises JumpHeight (F3); in the air the horizontal speed changes at `Mover.airAccel` (100 studs/s^2).
- A running jump is taken with the root's centre 0 to +0.5 studs past the take-off edge; at +1.0 the character is no longer grounded and does not jump (F11).
- A background Studio runs about 34 frames a second, worst frame 76 ms. The jump is triggered on the predicted position: position + velocity x the expected frame time.
- R15's Head does not collide; the body's box is 1.98 to 4.00 studs over the floor (F4).

**A followed run (spec §6, §7):** `timeout` default 60 s, at most 300 s. One plan per run. A move that fails ends the run with the report. "Reached" is said only when the followed character ended at the goal.

**Reports:** one plain sentence first, then small structured details; the JSON stays under 20,000 characters; moves are cut at 60 with a count of the rest. ASCII `->` in Luau strings.

**Repo rules:**
- Plugin, core and follower sources are ASCII only.
- 200 live locals per function; the plugin's peak is 193. New plugin code lives in its own `do ... end` block with at most 5 locals at the block's top.
- selene clean; the type-check baseline (45 known) does not grow; `plugin/pathfinder` and `plugin/follower` type-check clean under `--!strict`.
- All tool schemas stay under 66,000 characters (60,615 today) and each tool description under 4,000 (playtest's is 1,826). Schemas stay Gemini-safe (`server/test/schema-compat.test.mjs`).
- Crew bundles every file in `plugin/pathfinder/` and refuses more than 90,000 bytes (81,659 today). Follower code never goes in that folder, and `Place.plan`'s first return value keeps its shape.

**Safety:**
- Studio work happens only in the scratch place **PF-Bench** (`C:\dev\pf-bench\PF-Bench.rbxl`), never the owner's open places.
- The branch server runs on port 8791 with a throwaway token. Never restart the shared broker on 8765.
- The dev plugin copy (`server/bench/install-dev-plugin.ps1`) is installed only after the owner's OK each time, and removed (`-Remove`) when the session ends. Tasks 1 and 2 need no dev plugin. Tasks 11 and 12 share one dev-plugin session: ask once, before Task 11.

**Git:** commit locally on `feat/pathfinder-follow` at the end of each task. No push, PR, merge, release or plugin sync without the owner's word.

**No paid APIs.**

## Review Focus

1. **A frame hitch at a take-off.** One 250 ms frame as the character nears the edge must end in a landing or in a report that says it fell there. It must never jump from the air, and never say "reached" without standing at the goal. Test: Task 7.
2. **The goal is where the character already stands.** A route of 0 moves is "Reached ... in 0.0 s: 0 moves, no jumps", not a stuck timer. Tests: Task 6 and Task 8.
3. **The game changes the character's numbers during the run** (a sprint script sets WalkSpeed 20 a second after spawn). M2a does not re-plan; the report lists each number that differs from the one the plan used ("WalkSpeed 16 -> 20; re-planning comes with M2b"). Test: Task 8.
4. **No character, or the goal not loaded on the client.** With no character within 15 s, or a goal that streaming has not sent, the answer is one sentence that names it, in bounded time. Tests: Task 8 (the sentences); the bounded waits are a review item in Task 9.
5. **A death.** Health 0 ends the run as "died" with the move and the spot; the run's server code returns in bounded time (F1: no hang). Test: Task 8.

---

## File Structure

| File | Responsibility |
|---|---|
| `docs/superpowers/notes/pathfinding-probes/ceiling.luau` (new) | The M2a probe: what a full jump does under a ceiling. |
| `docs/superpowers/notes/2026-11-09-pathfinding-facts.md` | Gets fact F12 and its consequence. |
| `plugin/pathfinder/Physics.luau`, `Arc.luau`, `Graph.luau` | The capped-jump arc; verified edges carry take-off and landing. |
| `plugin/pathfinder/Route.luau`, `Pathfinder.luau`, `Place.luau` | `Route.track`; the plan returns the track as a second value. |
| `plugin/pathfinder/RobloxWorld.luau` | Options `ignore` and `yieldAfter`. |
| `plugin/pathfinder/embed.mjs` | Also embeds `plugin/follower/` as `FOLLOWER_SOURCES`. |
| `plugin/follower/Follow.luau` (new) | The controller: `Obs` in, `Cmd` out, an outcome and a log. Pure. |
| `plugin/follower/Report.luau` (new) | The report and its sentences from the plan and the log. Pure. |
| `plugin/follower/Live.luau` (new) | The live character's numbers. Roblox APIs. |
| `plugin/follower/Client.luau` (new) | The client's run: world, plan, controls off, the frame loop, the report sent. Roblox APIs. |
| `plugin/test/follower/FakeBody.luau`, `*.test.luau` (new) | The fake character and the follower's tests. |
| `plugin/RobloxMCP.lua` | `handlers.route_walk`, the package in ReplicatedStorage, cleanup. |
| `server/lib/actions.mjs`, `effects.mjs`, `helpers.mjs`, `server/tools.mjs` | `playtest walk` upgraded; `engine: "npc"` keeps the old walk. |
| `server/bench/bench-lib.mjs` (new), `route-bench.mjs`, `walk-bench.mjs` (new) | Shared bench plumbing; the followed-run bench. |

---

### Task 1: The ceiling probe (fact F12)

**Files:**
- Create: `docs/superpowers/notes/pathfinding-probes/ceiling.luau`
- Modify: `docs/superpowers/notes/2026-11-09-pathfinding-facts.md` (the Facts table and "For M2")

**Interfaces:**
- Produces: fact F12, which Task 2 implements: the vertical speed right after the body meets a ceiling, the share of horizontal speed kept, and the airtime against the formula below.

The probe runs like M0's (see `move.luau` and `limits.luau` beside it): through the installed plugin's `playtest run` in PF-Bench, server `code` plus `client_code`, everything it builds made during the test.

- [ ] **Step 1: Write the probe.** The server code builds, 300 studs above the Baseplate, a floor 80 x 1 x 12 and, over it, anchored ceiling slabs 12 long whose undersides sit at floor + 4.0 + rise x {0.75, 0.55, 0.40} (rise = the Humanoid's JumpHeight; 4.0 is R15's body top, F4), 16 studs apart, with an open stretch as the control. The client code, with the default controls off, runs under each at magnitude 1 and jumps with `ChangeState(Jumping)` on entering the slab's shadow, 5 times per slab, logging position and velocity every frame. It reports per slab: apex rise, airtime from Jumping to Landed, horizontal travel in the air, the vertical speed on the first frame after the peak, and horizontal speed just before and just after contact.

- [ ] **Step 2: Run it** in PF-Bench (the installed plugin, `studio attach` to PF-Bench first).
Expected: a table of 4 rows (control, 0.75, 0.55, 0.40) with 5 jumps each, and no instance left in the place (`explore snapshot` before, `explore diff` after: nothing added).

- [ ] **Step 3: Write F12 into the facts note.** One row in the Facts table with the measured numbers, and one "For M2" bullet that states the law Task 2 implements. The expected law, to be confirmed or replaced by the numbers:
  - rise is capped at the clearance `c` (ceiling underside minus body top);
  - time up `t1 = (v0 - sqrt(v0^2 - 2 g c)) / g`, then a fall from rest: airtime to land `dh` higher is `t1 + sqrt(2 (c - dh) / g)`;
  - horizontal speed is kept.

  The law is confirmed when, for all three slabs, the measured airtime is within 10 % of the formula, the vertical speed after contact is at most 0, and at least 90 % of the horizontal speed is kept. Otherwise write the law the numbers support and record a `Ruling:`.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/notes/pathfinding-probes/ceiling.luau docs/superpowers/notes/2026-11-09-pathfinding-facts.md
git commit -m "docs(pathfinder): F12, a full jump under a ceiling (M2a probe)"
```

### Task 2: The planner's lower jump follows F12

**Files:**
- Modify: `plugin/pathfinder/Physics.luau`, `plugin/pathfinder/Arc.luau`, `plugin/RobloxMCP.lua` (embedded sources, by `embed.mjs`)
- Test: `plugin/test/pathfinder/physics.test.luau`, `plugin/test/pathfinder/arc.test.luau`, `plugin/test/pathfinder/courses.test.luau`

**Interfaces:**
- Produces: `Physics.airtimeCapped(m: Mover, dh: number, cap: number): number?` (nil when `dh > cap`); `Physics.realLimitCapped(m: Mover, dh: number, cap: number): number?`. A verified jump edge under a ceiling carries `cap: number` (studs of rise before the ceiling) and keeps `low` = `cap / Physics.realRise(m)` and `under`.

Today `Arc.check` retries a blocked jump at `v0 * sqrt(f)` for `f` in `LOWER`. The default controls cannot jump softer. Replace that with: the full jump is flown; a solid met while the body is rising, whose hit surface faces down, caps the rise there (`cap`); the arc from that moment is the capped one; any other solid on it blocks the jump. `World.sweep`'s `Hit` gains what is needed to tell a ceiling from a wall (the hit normal), in `FakeWorld` and `RobloxWorld` both.

- [ ] **Step 1: Write the failing tests**

```lua
-- physics.test.luau (default mover: JumpHeight 7.2, gravity 196.2; v0 = 53.15)
local t = Physics.airtimeCapped(m, 0, 5.4) -- the ceiling leaves 75 % of the rise
check("capped airtime at 75 %: up at full speed, down from rest", math.abs(t - 0.370) < 0.004, t)
check("an uncapped jump's airtime is the plain one", math.abs(Physics.airtimeCapped(m, 0, 7.2) - Physics.airtime(m, 0)) < 1e-6)
check("a landing above the cap is impossible", Physics.airtimeCapped(m, 6, 5.4) == nil)
check("the capped limit is shorter than the plain one", Physics.realLimitCapped(m, 0, 5.4) < Physics.realLimit(m, 0))
```

```lua
-- courses.test.luau: A and B 6 x 1 x 6, a ceiling over the gap with its underside 4.0 + 5.4 over the tops
r = gapUnderCeiling(LIMIT * 0.70, 5.4)
check("under a ceiling at 75 %, a gap at 70 % of the open limit: reachable, with the cap", r.reachable and r.moves[1].low ~= nil, show(r))
r = gapUnderCeiling(LIMIT * 0.90, 5.4)
check("... a gap at 90 % of the open limit is over the capped limit: not reachable", not r.reachable, show(r))
check("... and the blocker gives the capped limit", r.blocker ~= nil and r.blocker.limit < LIMIT, r.blocker and r.blocker.reason)
```

Add to `arc.test.luau`: a wall (a side face) met while rising blocks the jump; a ceiling met while rising caps it.

- [ ] **Step 2: Run them to make sure they fail**

Run (from `plugin/test/pathfinder`): `C:/dev/tools/luau-0.742/luau.exe physics.test.luau` and `... courses.test.luau`
Expected: FAIL: `airtimeCapped` is nil; the 90 % course says reachable.

- [ ] **Step 3: Implement** the two Physics functions from F12's law, and the cap in `Arc.check` in place of the `LOWER` loop (delete `LOWER`). The sweeps fly the capped arc.

- [ ] **Step 4: Run the tests and the checks**

Run: the three test files above; then from `server/`: `LUAU=C:/dev/tools/luau-0.742/luau.exe node ../plugin/test/run.mjs`; `node plugin/pathfinder/embed.mjs`; selene; `node plugin/test/typecheck.mjs --defs C:/dev/tools/luau-lsp-1.70.0/globalTypes.PluginSecurity.d.luau`
Expected: every file `0 failed`; `run.mjs` exits 0; selene `0 errors, 0 warnings`; `no new diagnostics (45 known)`.

- [ ] **Step 5: Commit**

```bash
git add plugin
git commit -m "fix(pathfinder): a jump under a ceiling is a full jump cut short (F12)"
```

The plan-only Studio bench is run again in Task 12's session. If `ceiling_low_jump` or another course changes its answer there, the course's expected answer follows the measurement and the PR says so (spec §9, call 11).

### Task 3: The track

**Files:**
- Modify: `plugin/pathfinder/Graph.luau` (Edge fields), `Arc.luau`, `Route.luau`, `Pathfinder.luau`, `Place.luau`, `plugin/RobloxMCP.lua` (embedded)
- Test: `plugin/test/pathfinder/courses.test.luau`

**Interfaces:**
- Produces, in `Route.luau`:

```lua
export type Segment = {
	kind: "walk" | "jump" | "drop",
	move: number, -- the index of this segment's move in Result.moves
	points: { vector }?, -- walk: the spots walked, in order, at floor height
	from: vector?, -- jump, drop: the take-off point (the body's centre, at floor height)
	to: vector?, -- the landing point
	edge: vector?, -- the point on the take-off floor's edge the jump leaves from
	dir: vector?, -- unit, flat: from the take-off toward the landing
	dh: number?,
	airtime: number?, -- the planned time in the air
	speed: number?, -- the planned mean horizontal speed in the air
	cap: number?, -- a jump under a ceiling: the rise before it
}
export type Track = { Segment }
function Route.track(m: Mover, scan: Scan, edges: { Edge }, moves: { Move }): Track
```

- `Graph.Edge` gains `T: vector?`, `L: vector?`, `e1: vector?`, `tf: number?`, set by `Arc.check` on the edge it verifies.
- `Pathfinder.plan(world, m, req): (Result, Track?)` and `Place.plan(req): (Result | { error: string }, Track?)`. The track is nil when the route is not reachable. The first return value is unchanged (Crew reads only that).

- [ ] **Step 1: Write the failing tests** (in `courses.test.luau`, with the existing `plan` helper returning both values)

```lua
local r3, track = planBoth(ow, { start = v(-3, 0.5, 0), goal = P3 }) -- the 75 % obby: P1 -> P2 -> P3
check("a reachable plan returns a track", track ~= nil and #track > 0)
check("every segment names a move of the result", allOf(track, function(s) return r3.moves[s.move] ~= nil and r3.moves[s.move].kind == s.kind end))
check("consecutive segments meet within 1.5 studs", gapsOf(track) <= 1.5, gapsOf(track))
check("a jump's take-off lies on its floor, 0 to 0.75 inside the edge", jumpInsets(track, 0, 0.75))
check("a jump's airtime and speed give its length", allJumps(track, function(s) return math.abs(vector.magnitude(flat(s.to - s.from)) - s.speed * s.airtime) < 0.05 end))
check("the result still holds no vectors", noVectors(r3, 0))
local r4, none = planBoth(ow110only, { start = v(-3, 0.5, 0), goal = P3, roots = { { "Workspace", "Obby" } } })
check("no track for a route that isn't reachable", not r4.reachable and none == nil)
```

- [ ] **Step 2: Run to make sure they fail**

Run: `C:/dev/tools/luau-0.742/luau.exe courses.test.luau`
Expected: FAIL: the second return value is nil.

- [ ] **Step 3: Implement.** `Arc.attempt` already computes `T`, `L`, `e1` and `tf`; keep them on the edge. `Route.track` walks `edges` exactly as `Route.moves` does, so `move` indexes match (consecutive walk edges are one move and one segment).

- [ ] **Step 4: Run the tests, then measure Crew's bundle**

Run: the course tests; `run.mjs` as in Task 2; then, when `C:/dev/gaxia-crew-route` exists:

```bash
node -e "const fs=require('fs');import('file:///C:/dev/gaxia-crew-route/scripts/build-route-bundle.mjs').then(m=>{const d='plugin/pathfinder';const s={};for(const f of fs.readdirSync(d).filter(n=>n.endsWith('.luau')).sort())s[f]=fs.readFileSync(d+'/'+f,'utf8').replace(/\r\n/g,'\n');console.log(m.bundleSources(s).length)})"
```

Expected: tests `0 failed`; a number under 90000 (the builder throws past it). If it throws, move what this task and Task 2 added that only a follower needs out of the core, and record a `Ruling:`.

- [ ] **Step 5: Commit**

```bash
git add plugin
git commit -m "feat(pathfinder): the plan returns a track a follower can steer by"
```

### Task 4: The follower's folder, its embed, and FakeBody

**Files:**
- Create: `plugin/follower/Follow.luau` (types only in this task), `plugin/test/follower/FakeBody.luau`, `plugin/test/follower/fakebody.test.luau`
- Modify: `plugin/pathfinder/embed.mjs`, `plugin/test/run.mjs`, `plugin/test/typecheck.mjs`, `.github/workflows/ci.yml`, `plugin/RobloxMCP.lua` (a `FOLLOWER_SOURCES` block)

**Interfaces:**
- Produces, in `Follow.luau`:

```lua
export type Obs = { pos: vector, vel: vector, grounded: boolean, health: number } -- pos: under the root's centre, at the feet
export type Cmd = { move: vector, jump: boolean } -- move: flat, magnitude 0 to 1
```

- Produces, in `FakeBody.luau`: `FakeBody.new(world: FakeWorld, m: Mover, pos: vector, seed: number): FakeBody`; `FakeBody.frame(b): number` (the next frame's length, seeded, 0.020 to 0.076 s, mean about 0.030; `b.hitch = 0.25` makes the next one 0.25 once); `FakeBody.apply(b, cmd: Cmd, dt: number)`; `FakeBody.obs(b): Obs`. It moves by the facts: ground speed = move x walkSpeed at once (F2); a jump only when grounded, at `m.jumpSpeed` (F3); grounded while a floor lies under a point within 0.75 studs of the centre (F11); air speed toward move x walkSpeed at `m.airAccel`; gravity; the ceiling law of F12; dead (health 0) on touching a hazard.
- `embed.mjs` embeds `plugin/follower/*.luau` as `FOLLOWER_SOURCES` between its own BEGIN and END marker lines; there a require is `require("./Name")` or `require("../pathfinder/Name")`. `--check` covers both blocks.
- `run.mjs` runs `plugin/test/follower/*.test.luau` the way it runs the pathfinder's; `typecheck.mjs` holds `plugin/follower` to zero diagnostics; CI compiles and lints `follower` beside `pathfinder`.

- [ ] **Step 1: Write the failing test** (`fakebody.test.luau`, a `FakeWorld` with A and B 12 x 1 x 12 and a gap between them; default mover, WalkSpeed 16)

```lua
-- F11: at WalkSpeed 16 the largest gap cleared is 11.25; 11.5 failed
check("a running jump from the edge clears 11.25", jumpAcross(11.25).landedOn == "Workspace.Obby.B")
check("... and not 11.75", jumpAcross(11.75).landedOn ~= "Workspace.Obby.B")
check("no jump once the centre is 1.0 past the edge", jumpAt(1.0).jumped == false)
check("ground speed follows the magnitude", math.abs(speedAt(0.5) - 8) < 0.01)
check("frames are 20 to 76 ms", framesWithin(FakeBody.new(w, m, v(0, 0.5, 0), 7), 0.020, 0.076, 500))
```

- [ ] **Step 2: Run to make sure it fails**

Run (from `plugin/test/follower`): `C:/dev/tools/luau-0.742/luau.exe fakebody.test.luau`
Expected: FAIL: `FakeBody` not found.

- [ ] **Step 3: Implement** `FakeBody`, the `Follow.luau` types, and the wiring above.

- [ ] **Step 4: Run**

Run: the test; `node plugin/pathfinder/embed.mjs` then `node plugin/pathfinder/embed.mjs --check`; `run.mjs`; the type check; `node plugin/test/locals.mjs`
Expected: `0 failed`; `up to date` for both blocks; `run.mjs` exits 0 and lists `follower/fakebody.test.luau`; `plugin/follower clean`; `locals: peak` at most 200.

- [ ] **Step 5: Commit**

```bash
git add plugin .github
git commit -m "feat(follower): the follower's folder, its embed, and a fake body from M0's facts"
```

### Task 5: Follow walks

**Files:**
- Modify: `plugin/follower/Follow.luau`
- Test: `plugin/test/follower/walk.test.luau`

**Interfaces:**
- Consumes: `Route.Track`, `Mover.Mover`, `FakeBody`.
- Produces:

```lua
export type Outcome = { result: "reached" | "fell" | "stuck" | "died" | "timeout", segment: number, at: vector, detail: string? }
export type SegmentLog = { segment: number, move: number, result: "done" | "fell" | "stuck" | "died" | "timeout", time: number, takeoff: number?, miss: number? }
export type Options = { timeout: number, goal: vector, goalRadius: number, frame: number? } -- frame: the expected frame time, default 0.03
function Follow.new(track: Route.Track, m: Mover.Mover, opts: Options): Follow
function Follow.step(f: Follow, obs: Obs, dt: number): Cmd
function Follow.outcome(f: Follow): Outcome? -- nil while it runs
function Follow.log(f: Follow): { SegmentLog }
```

- [ ] **Step 1: Write the failing tests** (a helper `run(world, track, seed)` steps `FakeBody` and `Follow` until an outcome, at most 120 simulated seconds)

```lua
check("a straight 40-stud walk: reached in 2.5 s, give or take 0.4", o.result == "reached" and math.abs(t - 2.5) <= 0.4, t)
check("a zigzag on a beam 1 stud wide, 3 turns: reached, never more than 0.4 off the track", o.result == "reached" and maxOff <= 0.4, maxOff)
check("a step up 2.0 high is walked, not jumped", o.result == "reached" and jumps == 0)
check("the walk slows for the last 2 studs before a take-off mark", speedAtMark <= 16 and minSpeedBefore >= 8)
```

- [ ] **Step 2: Run to make sure they fail**

Run: `C:/dev/tools/luau-0.742/luau.exe walk.test.luau`
Expected: FAIL: `Follow.new` is nil.

- [ ] **Step 3: Implement** the walk controller: steer at a look-ahead point on the segment's points; magnitude 1, lower near a take-off mark only as far as the jump's planned speed needs (never under the speed the plan flies at).

- [ ] **Step 4: Run** the test, `run.mjs`, the type check. Expected: `0 failed`; exit 0; clean.

- [ ] **Step 5: Commit**

```bash
git add plugin
git commit -m "feat(follower): Follow walks a track"
```

### Task 6: Follow jumps, drops, and reaches the goal

**Files:**
- Modify: `plugin/follower/Follow.luau`
- Test: `plugin/test/follower/jump.test.luau`

**Interfaces:**
- Consumes: Task 5's `Follow`, the track's jump fields (`from`, `to`, `edge`, `dir`, `airtime`, `speed`, `cap`).
- Produces: `SegmentLog.takeoff` (the centre's offset past the edge on the jump's frame) and `SegmentLog.miss` (flat distance from the planned landing).

Each test below runs seeds 1 to 20 on a course planned by the real core on a `FakeWorld`, with `LIMIT = Physics.realLimit(m, 0)`.

- [ ] **Step 1: Write the failing tests**

```lua
for _, pct in { 60, 75, 85, 90 } do
	check(`a flat gap at {pct} %: 20 of 20 runs land and reach the goal`, reached(gapCourse(LIMIT * pct / 100)) == 20)
end
check("at 90 % every take-off is -0.1 to +0.7 past the edge", takeoffsWithin(gapCourse(LIMIT * 0.9), -0.1, 0.7))
check("a ledge at 90 % of the real rise: 20 of 20", reached(ledgeCourse(Physics.realRise(m) * 0.9)) == 20)
check("a drop 30 down onto a 6 x 6 platform 2.2 away: 20 of 20", reached(dropCourse(30, 2.2)) == 20)
check("a short jump (gap 4) lands within 1.5 studs of the planned landing", maxMiss(gapCourse(4)) <= 1.5)
check("a jump under a ceiling at 75 %: 20 of 20", reached(ceilingCourse(LIMIT * 0.6, 5.4)) == 20)
check("three jumps in a row with turns: 20 of 20", reached(turnsCourse()) == 20)
-- Review Focus 2
check("a goal on the floor the character stands on: reached at once", atOnce.result == "reached" and atOnce.time == 0 and #atOnce.log == 0)
```

- [ ] **Step 2: Run to make sure they fail**

Run: `C:/dev/tools/luau-0.742/luau.exe jump.test.luau`
Expected: FAIL: the runs end "fell" or never jump.

- [ ] **Step 3: Implement.** Run up along `dir` at the planned speed; raise `cmd.jump` on the first frame whose predicted centre (position + velocity x `opts.frame`) is at or past the edge, and at the latest 0.5 past it; in the air, steer toward `to` with the speed that lands there in the time left, changing at most `m.airAccel`, and brake when the landing would be long; after landing, settle (no move past the landing floor) before the next segment. A drop is the same without the jump. The run ends "reached" when grounded within `opts.goalRadius` of `opts.goal`.

- [ ] **Step 4: Run** the test, `run.mjs`, the type check. Expected: `0 failed`; exit 0; clean.

- [ ] **Step 5: Commit**

```bash
git add plugin
git commit -m "feat(follower): Follow jumps on the predicted position and steers in the air"
```

### Task 7: Follow's failures

**Files:**
- Modify: `plugin/follower/Follow.luau`
- Test: `plugin/test/follower/fail.test.luau`

**Interfaces:**
- Produces: the non-"reached" outcomes of Task 5's `Outcome`, each with `segment`, `at` and a `detail` sentence fragment. Fell: grounded on a floor lower than the segment's lowest floor by more than 3 studs, or in the air 3 studs under it past the planned airtime. Stuck: less than 1 stud of progress along the track in 3 s. Died: `obs.health <= 0`. Timeout: `opts.timeout` passed.

- [ ] **Step 1: Write the failing tests**

```lua
check("the landing floor is gone: fell, at the jump's segment, with the spot", o.result == "fell" and o.segment == 2 and o.at.y < 0)
check("a wall across the walk: stuck within 4 s", o2.result == "stuck" and t2 <= 4 and o2.segment == 1)
check("health 0 on a kill brick: died, with the move and the spot", o3.result == "died" and o3.segment == 3)
check("timeout 1 on a 40-stud walk: timeout at 1.0 s, give or take a frame", o4.result == "timeout" and math.abs(t4 - 1) <= 0.08)
-- Review Focus 1: one 250 ms frame as the body nears the edge, seeds 1 to 20
check("a hitch at the take-off never jumps from the air", jumpsWhileAirborne(hitchRuns) == 0)
check("... and every run either reaches the goal or says it fell at that jump", allOf(hitchRuns, function(x) return x.result == "reached" or (x.result == "fell" and x.segment == 2) end))
check("the log has one entry per segment tried, the last one failed", #log == 2 and log[1].result == "done" and log[2].result == "fell")
```

- [ ] **Step 2: Run to make sure they fail**

Run: `C:/dev/tools/luau-0.742/luau.exe fail.test.luau`
Expected: FAIL: the runs never end (the helper's 120 s cap reports "no outcome").

- [ ] **Step 3: Implement** the four watchers and the log entries. A jump is only ever commanded while `obs.grounded`.

- [ ] **Step 4: Run** the test, `run.mjs`, the type check. Expected: `0 failed`; exit 0; clean.

- [ ] **Step 5: Commit**

```bash
git add plugin
git commit -m "feat(follower): fell, stuck, died and timeout end a run with the spot"
```

### Task 8: The report

**Files:**
- Create: `plugin/follower/Report.luau`
- Test: `plugin/test/follower/report.test.luau`

**Interfaces:**
- Consumes: `Route.Result`, `Follow.Outcome`, `Follow.log`.
- Produces:

```lua
export type Numbers = { walk_speed: number, jump_height: number, gravity: number, rig: string }
function Report.followed(plan: Route.Result, outcome: Follow.Outcome, log: { Follow.SegmentLog }, time: number, used: Numbers, now: Numbers, goalName: string): { [string]: any }
function Report.notAttempted(why: "not_reachable" | "controller" | "no_character" | "goal_not_loaded" | "stopped", plan: Route.Result?, goalName: string): { [string]: any }
```

The table: `reached`, `followed`, `summary`, `time_s`, `plan` (`summary`, `reachable`), `moves` (each of the plan's moves that was tried: `kind`, `from`, `to`, `studs`, `percent`, `band`, `result`, `miss`), `failed` (`move`, `kind`, `from`, `to`, `result`, `at` as `{x, y, z}` with 1 decimal, `detail`), `left_course` (the plan's `off_course`), `character` (`used`), `changed` (a list of strings), `hazards_on_floors`, `unjudged`, `limits` (a list of strings).

- [ ] **Step 1: Write the failing tests**

```lua
check("reached", rep.summary == "Reached Obby.Finish in 41.2 s: 23 moves, 9 jumps, hardest Stage4.B -> Stage4.C (9.2 of 10.1 studs, 91%, hard).")
check("reached with no jumps (Review Focus 2)", rep0.summary == "Reached Obby.Start in 0.0 s: 0 moves, no jumps.")
check("fell", repF.summary == "Not reached: fell at Obby.B -> Obby.C (jump, 9.2 of 10.1 studs, 91%) after 12.3 s, at 31.5, 20.5, 2.0." and repF.reached == false and repF.followed == true)
check("died (Review Focus 5)", repD.summary == "Not reached: died at Obby.C -> Obby.D (walk) after 20.1 s, at 44.0, 20.5, 2.0.")
check("not reachable is not attempted", repN.summary == "Not reachable, so not attempted: Obby.B -> Obby.C is 11.2 studs across, the real limit is 10.2 (6.9 is safe): 110%." and repN.followed == false)
check("controller", Report.notAttempted("controller", nil, "Obby.Finish").summary == "Not attempted: unsupported character controller (ControllerManager).")
check("no character (Review Focus 4)", Report.notAttempted("no_character", nil, "Obby.Finish").summary == "Not attempted: no character within 15 s.")
check("goal not loaded (Review Focus 4)", Report.notAttempted("goal_not_loaded", nil, "Obby.Finish").summary == "Not attempted: Obby.Finish isn't loaded on the client (streaming).")
check("a route that left the course says so after the first sentence", string.find(repL.summary, " Left the course 1 time: ", 1, true) ~= nil)
check("numbers that changed are listed (Review Focus 3)", repC.changed[1] == "WalkSpeed 16 -> 20; re-planning comes with M2b")
check("a moving thing the route needed is a limit", repU.limits[1] == "Obby.Ladder (climbing isn't planned yet)")
check("80 moves are cut at 60, with the count", #rep80.moves == 61 and rep80.moves[61].to == "(20 more moves)")
check("the JSON is under 20,000 characters", #encode(rep80) < 20000)
```

- [ ] **Step 2: Run to make sure they fail**

Run: `C:/dev/tools/luau-0.742/luau.exe report.test.luau`
Expected: FAIL: `Report` not found.

- [ ] **Step 3: Implement** `Report.luau`. The plan's `unjudged` becomes `limits`.

- [ ] **Step 4: Run** the test, `run.mjs`, the type check. Expected: `0 failed`; exit 0; clean.

- [ ] **Step 5: Commit**

```bash
git add plugin
git commit -m "feat(follower): the followed run's report and its sentences"
```

### Task 9: The run in Studio (Live, Client, the plugin's handler)

**Files:**
- Create: `plugin/follower/Live.luau`, `plugin/follower/Client.luau`
- Modify: `plugin/pathfinder/RobloxWorld.luau`, `plugin/RobloxMCP.lua`
- Test: `plugin/test/client-run.test.luau` (and its mocks)

**Interfaces:**
- Consumes: Tasks 3 to 8.
- Produces:
  - `RobloxWorld.new(opts)` takes `ignore: { Instance }?` (left out of every cast and overlap, the downward one too) and `yieldAfter: number?` (seconds of work between yields, default 0.03).
  - `Live.read(character: Model): (Mover.Settings, string, "humanoid" | "controller_manager")`: the live Humanoid's WalkSpeed, UseJumpPower, JumpPower or JumpHeight, MaxSlopeAngle, HipHeight, the rig, the body box as `Place.settings` measures it, `Workspace.Gravity`; the root's collision group; and the controller kind (F9).
  - `Client.run(pkg: Folder): ()`: the client's whole run, ending with the report sent.
  - `handlers.route_walk(payload)`: payload `{ goal, start?, course?, timeout?, agent?, plan_agent?, runs? }`; returns the report table, `{ runs = { report... } }` for a `runs` list, or `{ error }`.
  - `handlers.run_script_in_play_mode` takes an internal `inject: (() -> ())?`, called right after its first `clearRunLeftovers()`. `clearRunLeftovers` also removes ReplicatedStorage children named `__MCP_Pkg_...`.

How one run goes:
1. Edit side (`route_walk`): the `pre-playtest` checkpoint and the "a test is running" refusal come with `run_script_in_play_mode`, which it calls. Resolve `goal`, `start`, `course` as `route_plan` does; refuse a `timeout` outside 1 to 300 (default 60); collect the hazards only scripts reveal with the Edit-mode reader.
2. `inject` builds `ReplicatedStorage.__MCP_Pkg_<nonce>`: Folders `pathfinder` and `follower` (ModuleScripts from the embedded sources, requires rewritten to `script.Parent.Name` and `script.Parent.Parent.pathfinder.Name`), `refs` (ObjectValues: `Goal`, `Start`, `Course1..n`, `Hazard1..n`), and a StringValue `Request` (JSON: points, timeout, agent, plan_agent).
3. The run's server code waits up to 15 s for the player's character; places it standing on `start` when given; applies `agent` (bench: WalkSpeed, JumpHeight or JumpPower on the Humanoid, `Workspace.Gravity`); asks for the area around the goal with `RequestStreamAroundAsync`; creates the RemoteEvent `Report` in the package; signals the client; waits `timeout + 20` s for the report; returns it.
4. The client (`client_code` is one line: `require(pkg.follower.Client).run(pkg)`): `Live.read`; a ControllerManager ends with `Report.notAttempted("controller")`; a `Goal` ref that is nil ends with `goal_not_loaded`; `RobloxWorld.new({ group, hazards, ignore = { character }, yieldAfter = 0.008 })`; `Pathfinder.plan` with a budget of `min(20, timeout / 3)` s (with `plan_agent`'s numbers when given, else the live ones); not reachable ends with `not_reachable`; the default controls off (`PlayerModule:GetControls():Disable()`); each `RunService.PreSimulation` frame: `Obs` from the root, `Follow.step`, `Humanoid:Move(cmd.move)`, the jump; on the outcome, `Live.read` again for `changed`, `Report.followed`, sent in one RemoteEvent call as JSON.

- [ ] **Step 1: Write the failing tests** (in `client-run.test.luau`, with its mocks' DataModel)

```lua
check("clearRunLeftovers removes a package left in ReplicatedStorage", leftover("__MCP_Pkg_abc") == 0)
check("the package holds both libraries, with requires rewritten", pkgRequire("follower", "Client") == "require(script.Parent.Parent.pathfinder.Pathfinder)")
check("inject runs after the first cleanup, so the package survives it", injectedSurvives == true)
check("a timeout of 400 is refused", errOf({ goal = "Workspace.Obby.Finish", timeout = 400 }) == "walk: timeout is 1 to 300 s")
check("a goal that isn't a part, a model or a point is refused", errOf({ goal = "Workspace.Nope" }) == 'walk: goal not found: "Workspace.Nope"')
```

- [ ] **Step 2: Run to make sure they fail**

Run (from `server/`): `LUAU=C:/dev/tools/luau-0.742/luau.exe node ../plugin/test/run.mjs`
Expected: exit 1; `clientrun:` names the five new checks as FAIL.

- [ ] **Step 3: Implement** `Live`, `Client`, the `RobloxWorld` options, and the plugin section (its own `do ... end` block, at most 5 locals at its top). Review item (Review Focus 4): every wait in the server code and the client has a bound, and each bound ends in a `Report.notAttempted` sentence or `{ error }`.

- [ ] **Step 4: Run every check**

Run: `node plugin/pathfinder/embed.mjs`; `run.mjs`; selene; the type check; `node plugin/test/locals.mjs`; the Crew bundle measure from Task 3
Expected: `run.mjs` exits 0; `0 errors, 0 warnings`; `no new diagnostics (45 known)`, both folders clean; `locals: peak` at most 200; a bundle under 90000.

- [ ] **Step 5: Commit**

```bash
git add plugin
git commit -m "feat(plugin): route_walk runs the planner and the follower on the player's client"
```

### Task 10: `playtest walk` on the server

**Files:**
- Modify: `server/lib/actions.mjs` (the `walk` case, near line 560), `server/lib/effects.mjs`, `server/lib/helpers.mjs` (`toolTimeoutMs`), `server/tools.mjs` (the playtest tool's text and schema)
- Test: `server/test/actions.test.mjs`, `server/test/helpers.test.mjs`, `server/test/effects.test.mjs`, `server/test/tools.test.mjs`

**Interfaces:**
- Consumes: `route_walk`'s payload (Task 9).
- Produces: `playtest walk { goal, start?, course?, timeout?, engine? }`. `goal` and `start` are a path or `[x, y, z]`. `engine: "npc"` is the old walk, unchanged (`start` and `goal` as `[x, y, z]`, default timeout 30). The bench-only arguments `agent`, `plan_agent` and `runs` are passed to the plugin only when the server was started with `ROBLOX_MCP_BENCH=1`; they are not in the schema.

- [ ] **Step 1: Write the failing tests**

```js
// actions.test.mjs: in CASES.playtest, the walk entry becomes
walk: [{ goal: "Workspace.Obby.Finish" }, "plugin:route_walk"],

test("playtest walk: a path goal, default timeout 60", () => {
  assert.deepEqual(translate("playtest", { action: "walk", goal: "Workspace.Obby.Finish" }), { kind: "plugin", command: "route_walk", payload: { goal: "Workspace.Obby.Finish", timeout: 60 } });
});
test("playtest walk: engine npc keeps the old walk", () => {
  assert.deepEqual(translate("playtest", { action: "walk", engine: "npc", start: [0, 3, 0], goal: [9, 3, 0] }), { kind: "plugin", command: "npc_walk_path", payload: { start: [0, 3, 0], goal: [9, 3, 0], timeout: 30 } });
});
test("playtest walk: bench arguments pass only with ROBLOX_MCP_BENCH=1", () => {
  assert.equal("runs" in translate("playtest", { action: "walk", goal: "Workspace.A", runs: [] }).payload, false);
});

// helpers.test.mjs
test("toolTimeoutMs: route_walk -> timeout + 45 s (start, spawn, plan, report) + 15 s slack", () => {
  assert.equal(toolTimeoutMs("route_walk", { timeout: 60 }), 120_000);
  assert.equal(toolTimeoutMs("route_walk", {}), 120_000);
});

// effects.test.mjs
assert.deepEqual(classify("route_walk", { goal: "Workspace.A" }).effect, "play_run");
```

A `walk` with no `goal` answers the way a missing argument does today (`missing("playtest", "walk", "`goal`")`); add its case beside the file's other missing-argument cases.
`tools.test.mjs` already holds the budgets ("tool descriptions stay within a sane size budget"): it must still pass.

- [ ] **Step 2: Run to make sure they fail**

Run (from `server/`): `node --test test/actions.test.mjs test/helpers.test.mjs test/effects.test.mjs`
Expected: FAIL: `walk` goes to `npc_walk_path`; `route_walk` has no budget and no effect.

- [ ] **Step 3: Implement.** `effects.mjs`: `route_walk: { effect: "play_run" }`. The walk line of the playtest description is rewritten in place to say: Edit mode only; the real player character in its own Play test; plans, then follows with walk, step, drop and jump; returns `reached`, the sentence, each move's result, the failed move with its spot; doesn't climb, swim or use moving things yet (`engine: "npc"` for the old PathfindingService walk).

- [ ] **Step 4: Run the server's tests**

Run (from `server/`): `npm test`
Expected: `fail 0`; the budget test passes (all schemas under 66,000, playtest's description under 4,000).

- [ ] **Step 5: Commit**

```bash
git add server
git commit -m "feat(server): playtest walk follows the planned route; engine npc keeps the old walk"
```

### Task 11: A first run in Studio

**Files:** none (a session; its numbers go in the ledger)

**STOP before this task:** ask the owner for the OK to install the dev plugin for one session covering Tasks 11 and 12.

- [ ] **Step 1: Start the session.** `powershell .\server\bench\install-dev-plugin.ps1 -Port 8791 -Token <random>`; open `C:\dev\pf-bench\PF-Bench.rbxl`.

- [ ] **Step 2: One course by hand,** through this branch's server (a small script on the pattern of `server/bench/route-bench.mjs`'s connection code): build the bench courses, then `playtest walk` on `gap_60` and on `gap_110`.
Expected: `gap_60`: `reached: true`, a summary that starts "Reached ", 1 jump whose `miss` is under 2; `gap_110`: `followed: false`, a summary that starts "Not reachable, so not attempted: ". `explore diff` against a snapshot taken before: nothing added.

- [ ] **Step 3: Fix what the first run shows** with superpowers:systematic-debugging; every fix gets a CLI test where the fault can be reproduced on `FakeBody`, and a `Ruling:` where the fake had to change to match Studio.

- [ ] **Step 4: Commit** any fixes.

```bash
git add plugin server
git commit -m "fix(follower): what the first Studio run showed"
```

### Task 12: The bench

**Files:**
- Create: `server/bench/bench-lib.mjs`, `server/bench/walk-bench.mjs`, `docs/superpowers/notes/pathfinding-bench/m2a-follow.md`
- Modify: `server/bench/route-bench.mjs` (uses `bench-lib.mjs`), `plugin/test/proving-ground/courses.luau` (only if Task 2 changed an expected answer)

**Interfaces:**
- Produces: `bench-lib.mjs` exports what both benches share, moved out of `route-bench.mjs` unchanged: `devToken(port)`, `connect({ port, token, env })` (returns `{ client, call, runLuau, close }`), `attach(call, place)`, `buildCourses(runLuau, { big })`.
- `node server/bench/walk-bench.mjs --place PF-Bench --out <file.md> [--runs 5] [--only a,b]` starts the branch server with `ROBLOX_MCP_BENCH=1`, and exits 1 when a gate below is missed.

What it runs, on the courses of the parent's kinds 1 to 7 and 13 whose plan is reachable:
- 5 followed runs per course, several courses per Play test through `runs` (each run: the character placed at the course's start, the course's numbers set, then the clock).
- Gate A: every course whose hardest move is at or under 90 % reaches the goal in at least 4 of 5 runs, and at least 95 % of all those runs do. Courses over 90 % are listed with their rate.
- Gate B ("try anyway"): on `gap_105` and on every `_110` course, the plan is made with `plan_agent` = the course's WalkSpeed x 1.25 while the character keeps its own: at most 1 of 5 reaches the goal at 105 %, none at 110 %.
- Gate C (speed-true): on the WalkSpeed, JumpHeight, JumpPower and gravity variants, the followed runs agree with the plan (reachable ones pass Gate A; the `_110` ones pass Gate B).
- The old walk: `playtest walk` with `engine: "npc"` once per course that has `start_pos` and `goal_pos`; the table shows both, and every course the old walk clears the follower clears.
- Leftovers: `explore snapshot` before the first run, `explore diff` after the last: nothing added.

- [ ] **Step 1: Move the shared plumbing** to `bench-lib.mjs` and run the plan-only bench again:

Run (from `server/`): `node bench/route-bench.mjs --place PF-Bench --out ../.superpowers/sdd/<plan>/bench-plan.md`
Expected: `49 of 49 pass` (or the count after a course whose expected answer Task 2 changed, named in the ledger); `leftovers none`.

- [ ] **Step 2: Write `walk-bench.mjs`** and run it:

Run: `node bench/walk-bench.mjs --place PF-Bench --out ../docs/superpowers/notes/pathfinding-bench/m2a-follow.md`
Expected: exit 0; the last lines read `gate A pass`, `gate B pass`, `gate C pass`, `old walk: N cleared, follower: M cleared`, `leftovers none`.

- [ ] **Step 3: When a gate fails,** debug with superpowers:systematic-debugging, fix with a CLI test first where `FakeBody` can show the fault, and run the bench again. After two failed bench runs on the same gate, stop and report the table as it is: the numbers decide what M2a's PR claims.

- [ ] **Step 4: End the session.** `powershell .\server\bench\install-dev-plugin.ps1 -Remove`; close the PF-Bench window that this session opened.

- [ ] **Step 5: Commit**

```bash
git add server docs plugin
git commit -m "test(follower): the followed-run bench and its first table"
```

---

## After the last task

One fresh whole-branch review (the executing skill's final review), with this plan's Review Focus. Then the owner decides on the push and the PR; M2a's PR waits for PR Gaxia-XP/Roblox-MCP#139, and Crew's bundle is rebuilt from the merged core (Task 2 changes plan answers under ceilings).
