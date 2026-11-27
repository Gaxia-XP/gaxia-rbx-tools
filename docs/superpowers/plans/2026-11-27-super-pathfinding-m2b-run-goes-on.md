# Super Pathfinding M2b (a run that goes on) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a followed run (`playtest walk`) goes on after a failed move, a number change, a fall to another floor and a death: it plans again from where the body stands, retries a move up to 2 more times, leaves out a move that keeps failing, learns the parts that hurt it, follows a list of goals on one clock, and says honestly how clean the pass was.

**Architecture:**
- A new pure module `plugin/follower/Run.luau` holds what a run has learned and answers "what next" (design section 5's table). It is tested on the Luau CLI.
- `plugin/follower/Client.luau`'s `one` becomes a loop: plan, drive, read the outcome, ask `Run`, act. `Follow` gets no new moving rules (only two logged numbers). `Live` gains the raw-number snapshot and the touch/state watcher.
- The core gets one addition: `Pathfinder.plan`'s request takes `avoid`, and the track's jump, drop and climb segments carry their two floors' refs.
- The plugin's `route_walk` takes a list of goals, and, for the bench only, a mid-run number writer and a respawn spot. Eight new proving-ground courses and their gate in `walk-bench.mjs`.

**Tech Stack:** Luau (luau CLI 0.742 at `C:/dev/tools/luau-0.742/luau.exe`, luau-lsp 1.70.0 at `C:/dev/tools/luau-lsp-1.70.0/`, selene 0.31.0); Roblox Studio plugin APIs; Node (`node --test`); PowerShell.

**Spec:** `docs/superpowers/specs/2026-11-27-super-pathfinding-m2b-design.md` (approved 2026-11-27, measuring on the real character split off to M2c), an addendum to `docs/superpowers/specs/2026-11-14-super-pathfinding-m2-follower-design.md` ("M2"). Read both. Facts: `docs/superpowers/notes/2026-11-09-pathfinding-facts.md`.

**Scope:** M2b only. Not built (spec section 8 call 11): planning while moving, a re-plan for sideways drift, world-changed or streaming re-plans, fall damage learned from a drop's height, walking off a learned part, R6, ControllerManager, and M2c's jump in place and self-correcting model.

## Global Constraints

**No faking (parent section 6):** during a run the character moves only through `Humanoid:Move` and a jump through `ChangeState(Jumping)`. The bench's number writer and respawn spot are the run's server code, never the follower.

**The run (spec section 5):**
- Caps: 8 new plans after a failure, a death or a change; 3 deaths; 3 tries of one move; 6 prompts and rides for the whole call (their plans are not among the 8). `timeout` (default 60, at most 300) covers everything: plans, waits, respawns, every goal of a list.
- A jump, drop or climb is known by its two floors' refs and its kind; a walk or swim by its spot within 2 studs.
- After *fell* the host waits until the body stands or is dead, 3 s at most. A respawn is waited for 10 s at most.
- A hazard is learned from the parts whose touch began in the last 0.3 s before health dropped; nothing when the body was falling more than the jump's own rise (fall damage) or when no touch began then ("cause not found"). Learned parts last for the call.
- *changed* compares the raw live properties WalkSpeed, JumpPower, JumpHeight, UseJumpPower, HipHeight, the Humanoid's scale NumberValues (BodyHeightScale, BodyWidthScale, BodyDepthScale, HeadScale) and Workspace.Gravity with their values when the plan was made. On the ground the drive ends at once; in the air the move in flight finishes first.

**Reports:** one plain sentence first; the JSON under 20,000 characters; moves cut at 60 across all legs with a count of the rest. New fields: `deaths`, `replans`, `learned`, `retries`, `goals`, `clean`. ASCII `->` in Luau strings.

**Repo rules (M2 section 11):** ASCII-only plugin, core and follower sources; the plugin's live locals at or under 200 (193 today), new plugin code in its own `do ... end` block; selene clean; type-check baseline (45 known) does not grow, `plugin/pathfinder` and `plugin/follower` clean under `--!strict`; `node plugin/pathfinder/embed.mjs --check` up to date; tool schemas under 66,000 characters (62,387 today), each tool description under 4,000, Gemini-safe.

**Crew's bundle:** every file in `plugin/pathfinder/` goes in it and it refuses more than 90,000 bytes (86,509 before climb and swim, not rebuilt since). Follower code never goes in that folder; `Place.plan`'s first return value keeps its shape.

**Checks (all tasks):** `cd server && LUAU=C:/dev/tools/luau-0.742/luau.exe node ../plugin/test/run.mjs` (exit 0); `cd server && npm test` (0 fail); `node plugin/pathfinder/embed.mjs --check`; `node plugin/test/locals.mjs`; `LUAU_LSP=C:/dev/tools/luau-lsp-1.70.0/luau-lsp.exe node plugin/test/typecheck.mjs --defs C:/dev/tools/luau-lsp-1.70.0/globalTypes.PluginSecurity.d.luau`; from `plugin/`: `selene RobloxMCP.lua pathfinder follower`. Redirect long output to `.superpowers/sdd/<plan>/` and read the tail.

**Safety:** Studio work only in the scratch place PF-Bench (`C:\dev\pf-bench\PF-Bench.rbxl`), never the owner's open places; never the `mcp__plugin_roblox-mcp_roblox__*` tools for this work. The branch server on port 8791 with a throwaway token; never restart the shared broker on 8765. The dev plugin copy (`server/bench/install-dev-plugin.ps1`) only after the owner's OK, removed (`-Remove`) after; ask once, before Task 8.

**Git:** commit locally on `feat/pathfinder-m2b` at the end of each task, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No push, PR, merge, release or plugin sync without the owner's word. No paid APIs.

## Review Focus

1. **A floor with no ref** (Terrain, or two jumps whose `fromRef`/`toRef` are both nil): two different failed jumps must not count as one move. `Run.same` falls back to the spot rule when either ref is nil. Test: Task 3.
2. **Numbers that flap** (a sprint script toggles WalkSpeed every second): each change is a re-plan; the 9th ends the run with "the numbers kept changing (8 new plans)", never a loop. Test: Task 3.
3. **A death with nothing touched and no fall** (a void, a script's timer): nothing is learned and the report says "cause not found". Test: Task 3.
4. **A respawn or a fall onto a learned part**: the next plan would start on it; the run ends naming the part, it does not plan across it. Test: Task 3.
5. **Eight legs of 60 moves each**: the report stays under 20,000 characters, moves cut at 60 in all with a count of the rest. Test: Task 4.

---

## File Structure

| File | Responsibility |
|---|---|
| `plugin/pathfinder/Pathfinder.luau`, `Search.luau` | `Request.avoid`; the search drops an avoided jump, drop or climb. |
| `plugin/pathfinder/Route.luau` | Jump, drop and climb segments carry `fromRef` and `toRef`. |
| `plugin/follower/Follow.luau` | Logs a jump's or drop's measured `rise` and `length`; `"changed"` in the outcome and log unions (the host sets it). |
| `plugin/follower/Run.luau` (new) | The run's decisions and memory. Pure. |
| `plugin/follower/Report.luau` | Legs, the run's fields, a list of goals. |
| `plugin/follower/Live.luau` | `Live.raw` (the watched numbers) and `Live.watch` (touches and Humanoid states). Roblox APIs. |
| `plugin/follower/Client.luau` | The loop: goals, legs, re-plans, respawns. Roblox APIs. |
| `plugin/RobloxMCP.lua` | `route_walk`: a goal list; bench-only `set_at` and `respawn`; embedded sources. |
| `server/lib/actions.mjs`, `server/tools.mjs` | `goal` takes a list; the bench's two new fields; the description. |
| `plugin/test/proving-ground/courses.luau`, `server/bench/walk-bench.mjs` | Eight courses; gate D. |
| `plugin/test/pathfinder/route.test.luau`, `plugin/test/follower/{run,report,jump}.test.luau`, `server/test/actions.test.mjs` | Tests. |

---

### Task 1: The core leaves a move out (`avoid`) and names a segment's floors

**Files:**
- Modify: `plugin/pathfinder/Pathfinder.luau:33` (Request), the `attempt` call into `Search.run`; `plugin/pathfinder/Search.luau:22-32` (Options), `relax` (line 139) and the pop path that resolves an unverified edge (line ~198); `plugin/pathfinder/Route.luau:39-55` (Segment), `Route.moves` (lines 161 and 198)
- Test: `plugin/test/pathfinder/route.test.luau`

**Interfaces:**
- Produces: `Pathfinder.Avoid = { from: Ref, to: Ref, kind: "jump" | "drop" | "climb" }`; `Pathfinder.Request.avoid: { Avoid }?`; `Route.Segment.fromRef: Ref?`, `Route.Segment.toRef: Ref?` (set on jump, drop and climb segments: `spots[e.from].ref`, `spots[e.to].ref`); `Search.Options.avoid: ((edge: Graph.Edge) -> boolean)?` (true: drop the edge).

`Pathfinder.plan` turns the list into the predicate: an edge is dropped when its kind (the verified kind: a candidate checked as a drop is a drop) equals an entry's and `spots[edge.from].ref == from` and `spots[edge.to].ref == to`. `relax` asks it for `use` (after `known`), and the pop path asks it after `check` verifies an edge, so a candidate verified as an avoided drop is dropped too. Walks and swims are never asked.

- [ ] **Step 1: Write the failing tests** (FakeWorld: A 6x1x6 with its far edge at x = 0; B 6x1x6 a 60 % gap on; C a stair of three 4-wide blocks, steps of 1.5, beside the gap so A -> C -> B walks round; `plan(w, req)` as the file's other tests)

```lua
local r, track = plan(w, { start = onA, goal = onB })
check("without avoid: the jump A -> B", r.reachable and r.moves[1].kind == "jump", show(r))
local seg = track[1]
check("the jump's segment names its floors", seg.fromRef == A and seg.toRef == B)
r, track = plan(w, { start = onA, goal = onB, avoid = { { from = A, to = B, kind = "jump" } } })
check("avoid A -> B jump: the route goes round by C", r.reachable and not hasJump(r, "A", "B"), show(r))
r = plan(wNoC, { start = onA, goal = onB, avoid = { { from = A, to = B, kind = "jump" } } })
check("avoid with no way round: not reachable", not r.reachable, show(r))
r = plan(w, { start = onA, goal = onB, avoid = { { from = B, to = A, kind = "jump" } } })
check("avoid is one way: B -> A left out does not touch A -> B", r.reachable and hasJump(r, "A", "B"), show(r))
r = plan(w, { start = onA, goal = onB, avoid = { { from = A, to = B, kind = "drop" } } })
check("avoid is by kind: a drop left out does not touch a jump", r.reachable and hasJump(r, "A", "B"), show(r))
```

- [ ] **Step 2: Run them** (one test file, from the repo root; `run.mjs` takes no filter): `C:/dev/tools/luau-0.742/luau.exe plugin/test/pathfinder/route.test.luau`
Expected: FAIL on "the jump's segment names its floors" and "avoid A -> B jump".

- [ ] **Step 3: Implement** the types, the predicate in `Pathfinder.plan` (passed through `attempt` to `Search.run` in both passes), the two checks in `Search`, and `fromRef`/`toRef` in `Route.moves`.

- [ ] **Step 4: Run the tests and the whole CLI suite.** Expected: PASS; `run.mjs` exit 0.

- [ ] **Step 5: Embed and measure.** `node plugin/pathfinder/embed.mjs` then `--check` (up to date). Find Crew's bundle builder in `C:/dev/gaxia-crew-route` (grep `90000` or `90_000`), run it read-only against this branch's `plugin/pathfinder/` and write the byte count in the ledger. Over 90,000: a `Ruling:` and a line for the owner in the final message (Crew pins its own copy; M2b does not wait on it).

- [ ] **Step 6: Commit** `feat(pathfinder): plan with avoid, track names a jump's floors (M2b)`.

### Task 2: Follow logs each jump's measured rise and length

**Files:**
- Modify: `plugin/follower/Follow.luau:51-68` (Outcome, SegmentLog), the air phase (`air`, line 544) and `finish`
- Test: `plugin/test/follower/jump.test.luau`

**Interfaces:**
- Produces: `Follow.SegmentLog.rise: number?` (a jump or drop: the highest feet height in the air less the take-off's), `Follow.SegmentLog.length: number?` (flat distance from where the body left the ground to where it touched down); `"changed"` added to `Follow.Outcome.result` and `Follow.SegmentLog.result` (only the host sets it, Task 6).

This is spec section 7's last paragraph (data for M2c). No rule for moving changes.

- [ ] **Step 1: Write the failing test** (the file's 75 % flat gap course, `Sim.go`, seed 1)

```lua
local e = jumpEntry(out.log)
check("a jump logs its measured rise near the mover's", e.rise ~= nil and math.abs(e.rise - Physics.realRise(m)) < 0.6, e.rise)
check("... and its length past the gap", e.length ~= nil and e.length > GAP and e.length < GAP + 6, e.length)
check("a walk logs neither", walkEntry(out.log).rise == nil and walkEntry(out.log).length == nil)
```

- [ ] **Step 2: Run** `C:/dev/tools/luau-0.742/luau.exe plugin/test/follower/jump.test.luau`. Expected: FAIL on "measured rise".
- [ ] **Step 3: Implement** in `air` (track the top feet height and the lift-off point while airborne) and write both in the segment's entry when it lands.
- [ ] **Step 4: Run** `run.mjs` (all). Expected: PASS, exit 0.
- [ ] **Step 5: Commit** `feat(follower): log each jump's measured rise and length (M2b, data for M2c)`.

### Task 3: `Run.luau`, the run's decisions

**Files:**
- Create: `plugin/follower/Run.luau`
- Test: `plugin/test/follower/run.test.luau`

**Interfaces:**
- Consumes: `Route.Segment.fromRef/toRef` (Task 1).
- Produces (all pure, no engine calls):
  - `Run.CAPS = { plans = 8, deaths = 3, tries = 3 }`, `Run.WINDOW = 0.3`, `Run.NEAR = 2`
  - `export type Key = { kind: string, from: any?, to: any?, at: vector }`
  - `export type Verdict = { act: "plan" | "next" | "respawn" | "end", reason: string?, detail: string? }` (end reasons: `"done"`, `"walk_failed"`, `"cap_plans"`, `"cap_deaths"`, `"died"`, `"on_learned"`, `"avoided"`)
  - `Run.new(goals: number): Run`
  - `Run.keyOf(seg: Route.Segment, at: vector): Key`
  - `Run.same(a: Key, b: Key): boolean`
  - `Run.failed(r, key: Key, result: "fell" | "stuck"): Verdict`
  - `Run.done(r, key: Key)`
  - `Run.changed(r, what: { string }): Verdict`
  - `Run.died(r, key: Key?, at: vector, parts: { any }, cause: "touch" | "fall" | "none", fall: number): Verdict`
  - `Run.respawned(r, ok: boolean): Verdict`
  - `Run.hurt(r, parts: { any }, cause: "touch" | "fall" | "none", fall: number)` (cause "fall" adds the note "lost health landing a drop of N studs", "none" adds "lost health, cause not found"; died adds "died ..., cause not found" the same way)
  - `Run.blame(touches: { { part: any, since: number } }, now: number, fall: number, rise: number): ({ any }, "touch" | "fall" | "none")`
  - `Run.differs(was: { [string]: any }, now: { [string]: any }): { string }` (each as `"WalkSpeed 16 -> 24"`, in a fixed key order)
  - `Run.avoid(r): { { from: any, to: any, kind: string } }`
  - `Run.startsOn(r, ref: any): Verdict?`
  - `Run.flag(r, why: string)`
  - `Run.reached(r): Verdict`
  - `export type Fields = { deaths: { { at: { number }, part: string?, move: string? } }, replans: { { reason: string } }, learned: { { part: string, did: string } }, retries: { { move: string, tries: number } }, clean: boolean, why: { string }, notes: { string } }` and `Run.fields(r): Fields` (`notes` go after the first sentence; a replan's reason is "numbers changed: WalkSpeed 16 -> 24", "fell at ...", "stuck at ...", "respawned"; `part` names come from a `name: (any) -> string` the host passes to `Run.new` as a second argument, default `tostring`)

Rules the tests pin (spec section 5's table): a move's 1st and 2nd failure are `plan`; at the 3rd a jump, drop or climb goes into `Run.avoid` and the verdict is `plan`; a walk or swim's 3rd failure at one spot is `end walk_failed`. Every `plan` verdict from `failed`, `changed` or `respawned` counts one new plan; the 9th is `end cap_plans`. A 3rd death is `end cap_deaths`. `same`: kind equal and, when both keys have both refs, the refs equal; otherwise the spots within `NEAR`. `blame`: `fall > rise` -> `({}, "fall")`; the parts with `since >= now - WINDOW` -> `(parts, "touch")`; none -> `({}, "none")`. A key failed and never `done` afterwards makes `clean` false ("X -> Y was never completed"), as do a death and a `flag`.

- [ ] **Step 1: Write the failing tests** (one block a rule; `k(kind, from, to, x)` builds a Key at `vector.create(x, 0, 0)`)

```lua
local r = Run.new(1)
check("1st and 2nd fail: plan again", Run.failed(r, k("jump", A, B, 0), "fell").act == "plan" and Run.failed(r, k("jump", A, B, 0.6), "fell").act == "plan")
check("3rd fail of a jump: plan again, without it", Run.failed(r, k("jump", A, B, 1.1), "fell").act == "plan" and #Run.avoid(r) == 1)
r = Run.new(1)
Run.failed(r, k("walk", nil, nil, 0), "stuck"); Run.failed(r, k("walk", nil, nil, 1), "stuck")
local v = Run.failed(r, k("walk", nil, nil, 1.9), "stuck")
check("3rd walk fail within 2 studs: end walk_failed", v.act == "end" and v.reason == "walk_failed")
r = Run.new(1)
Run.failed(r, k("jump", nil, nil, 0), "fell"); Run.failed(r, k("jump", nil, nil, 30), "fell")
check("refless jumps far apart are two moves", #Run.fields(r).retries == 2) -- Review Focus 1
r = Run.new(1)
for i = 1, 8 do assert(Run.changed(r, { "WalkSpeed 16 -> 20" }).act == "plan") end
v = Run.changed(r, { "WalkSpeed 20 -> 16" })
check("9th new plan: end cap_plans", v.act == "end" and v.reason == "cap_plans") -- Review Focus 2
r = Run.new(1)
check("deaths 1, 2: respawn; 3: end", Run.died(r, nil, ORIGIN, {}, "none", 0).act == "respawn" and Run.died(r, nil, ORIGIN, {}, "none", 0).act == "respawn" and Run.died(r, nil, ORIGIN, {}, "none", 0).reason == "cap_deaths")
check("... with no part: cause not found, nothing learned", #Run.fields(r).learned == 0 and string.find(table.concat(Run.fields(r).notes, " "), "cause not found") ~= nil)
check("no respawn in time: end died", Run.respawned(Run.new(1), false).reason == "died")
local parts, why = Run.blame({ { part = Floor, since = 1.0 }, { part = Beam, since = 9.85 } }, 10, 0, 7.2)
check("blame: only the touch that began in the last 0.3 s", why == "touch" and #parts == 1 and parts[1] == Beam)
parts, why = Run.blame({ { part = Beam, since = 9.9 } }, 10, 12, 7.2)
check("blame: a fall higher than the rise is fall damage, nothing learned", why == "fall" and #parts == 0)
parts, why = Run.blame({ { part = Floor, since = 1 } }, 10, 0, 7.2)
check("blame: no fresh touch is cause not found", why == "none" and #parts == 0) -- Review Focus 3
r = Run.new(1)
Run.died(r, nil, ORIGIN, { Beam }, "touch", 0)
check("a plan that starts on a learned part: end on_learned", (Run.startsOn(r, Beam) or {}).reason == "on_learned") -- Review Focus 4
check("... another part: nil", Run.startsOn(r, Floor) == nil)
check("differs: names each changed number", table.concat(Run.differs({ WalkSpeed = 16, Gravity = 196.2 }, { WalkSpeed = 24, Gravity = 196.2 }), ";") == "WalkSpeed 16 -> 24")
r = Run.new(1)
Run.failed(r, k("jump", A, B, 0), "fell")
check("a failed move never done: not clean", Run.fields(r).clean == false)
Run.done(r, k("jump", A, B, 0.4))
check("... done later: clean again", Run.fields(r).clean == true)
r = Run.new(3)
check("reached: next, next, then end done", Run.reached(r).act == "next" and Run.reached(r).act == "next" and Run.reached(r).reason == "done")
```

- [ ] **Step 2: Run** `C:/dev/tools/luau-0.742/luau.exe plugin/test/follower/run.test.luau`. Expected: FAIL (`Run` not found).
- [ ] **Step 3: Implement `Run.luau`** to the Interfaces block, `--!strict`, ASCII.
- [ ] **Step 4: Run** `run.mjs` (all) and the type check. Expected: PASS; follower clean (6 files).
- [ ] **Step 5: Commit** `feat(follower): Run, the decisions of a run that goes on (M2b)`.

### Task 4: The report of a run with legs, its fields and a list of goals

**Files:**
- Modify: `plugin/follower/Report.luau` (`followed`, `changedOf`, new `withRun`, `goals`)
- Test: `plugin/test/follower/report.test.luau`

**Interfaces:**
- Consumes: `Run.fields` (Task 3); `Follow.SegmentLog.rise/length` (Task 2).
- Produces:
  - `export type Leg = { plan: Route.Result, log: { Follow.SegmentLog } }`
  - `Report.followed(legs: { Leg }, outcome: Follow.Outcome, time: number, used: Numbers, now: Numbers, goalName: string, frames: {...}?)` (was one plan and one log; the moves are every leg's, in order, cut at 60 in all; the summary's route text is the last leg's)
  - `Report.withRun(rep, fields: Run.Fields): rep` (adds `deaths`, `replans`, `learned`, `retries`, `clean`; when not clean, the first sentence gets ", not clean: " and `fields.why` joined by "; "; `fields.notes` follow the first sentence)
  - `Report.goals(reps: { { [string]: any } }, names: { string }): { [string]: any }` (`reached` only when all are; `goals` = one entry a goal `{ name, reached, summary }` and `{ name, tried = false }` for each after the first not reached; one sentence: "Reached 3 of 3 goals in 41.2 s." or "Reached 1 of 3 goals: <the failing goal's first sentence> Not tried: G3.")
  - Each move entry adds `rise` and `length` when logged, beside `planned_rise` and `planned_length` from the segment.
  - `changedOf`'s sentences drop "; re-planning comes with M2b".

- [ ] **Step 1: Write the failing tests**

```lua
local rep = Report.followed({ leg1, leg2 }, reachedOutcome, 30, used, used, "Obby.Finish", nil)
check("two legs: both legs' moves, in order", #rep.moves == #leg1.log + #leg2.log and rep.moves[1].from == leg1.plan.moves[1].from)
rep = Report.withRun(rep, { deaths = { { at = { 0, 0, 0 } } }, replans = {}, learned = { { part = "Stage2.Beam", did = "killed" } }, retries = {}, clean = false, why = { "died once on Stage2.Beam (learned)" }, notes = {} })
check("not clean: said in the first sentence", string.find(rep.summary, "^Reached Obby.Finish in 30.0 s, not clean: died once on Stage2.Beam") ~= nil, rep.summary)
local big = {}
for i = 1, 8 do big[i] = legOf(60) end
rep = Report.followed(big, failOutcome, 60, used, used, "G", nil)
check("8 legs of 60 moves: 60 entries and a count", #rep.moves == 61 and string.find(rep.moves[61].to, "420 more moves") ~= nil)
check("... the JSON under 20,000", #json(Report.withRun(rep, fieldsOf(8))) < 20000) -- Review Focus 5
local all = Report.goals({ okRep("G1"), failRep("G2") }, { "G1", "G2", "G3" })
check("goals: 1 of 3, the failing sentence, G3 not tried", not all.reached and string.find(all.summary, "^Reached 1 of 3 goals: ") ~= nil and string.find(all.summary, "Not tried: G3%.") ~= nil, all.summary)
check("goals: one entry a goal", #all.goals == 3 and all.goals[3].tried == false)
```

- [ ] **Step 2: Run** `C:/dev/tools/luau-0.742/luau.exe plugin/test/follower/report.test.luau`. Expected: FAIL. Update the file's existing `Report.followed` calls to the `{ { plan = p, log = l } }` form in the same step.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `run.mjs` (all). Expected: PASS.
- [ ] **Step 5: Commit** `feat(follower): report legs, the run's fields and a list of goals (M2b)`.

### Task 5: `Live.raw` and `Live.watch`

**Files:**
- Modify: `plugin/follower/Live.luau`

**Interfaces:**
- Produces:
  - `Live.raw(humanoid: Humanoid): { [string]: any }` (keys: `WalkSpeed`, `JumpPower`, `JumpHeight`, `UseJumpPower`, `HipHeight`, `BodyHeightScale`, `BodyWidthScale`, `BodyDepthScale`, `HeadScale` (the NumberValue children, absent when missing), `Gravity`)
  - `export type Watch = { touches: { { part: BasePart, since: number } }, states: { [Enum.HumanoidStateType]: boolean }, top: number, stop: () -> () }` and `Live.watch(character: Model, humanoid: Humanoid): Watch` (Touched/TouchEnded on the character's BaseParts: a part's entry is added at its first touch with `since = os.clock()` and removed when no character part touches it; `states` collects every state seen since the last `table.clear`; `top`: the highest root Y since the body last stood, for the fall rule)

Roblox APIs only; no CLI test. The bench (Task 8) is its test: `hazard_round` needs `touches`, `fall_stairs` needs `top`.

- [ ] **Step 1: Implement**, `--!strict`, ASCII.
- [ ] **Step 2: Type check and selene.** Expected: follower clean; selene 0 errors.
- [ ] **Step 3: Commit** `feat(follower): Live.raw and Live.watch (M2b)`.

### Task 6: The client's loop

**Files:**
- Modify: `plugin/follower/Client.luau` (`one`, `drive`, the tries-things block at lines 371-652), `plugin/RobloxMCP.lua` (embedded, by `embed.mjs`)

**Interfaces:**
- Consumes: `Pathfinder.Request.avoid` (Task 1), `Run.*` (Task 3), `Report.followed/withRun/goals` (Task 4), `Live.raw/watch` (Task 5).
- Produces: the request's run takes `goals: { spec }` (Task 7 sends it; `run.goal` alone still works as a list of one).

The shape (names are the builder's; the behaviour is the spec's):
1. `one` reads the character as today, builds `Run.new(#goals, name)`, starts `Live.watch`, and loops over the goals. One clock (`started`) for the call. Each goal gets `legs = {}`.
2. The tries-things block becomes a local function `tryThings()` (prompts and rides, the block watch, the `tried` list and its cap of 6 for the whole call). It runs before the first drive as today and again before every new plan that follows a failure or a respawn.
3. A leg: `world = readWorld()` with `hazards` plus `Run`'s learned parts; `planTo(goal)` with `avoid = Run.avoid(r)`; `Run.startsOn(r, <the floor under the feet>)`; not reachable: when something was learned, plan once more without the learned parts and record whether that closed it, then end; when `Run.avoid` is not empty, end `avoided` naming the moves. Drive; append `{ plan, log }` to `legs`; mark every completed segment `Run.done`.
4. `drive` also ends with `"changed"` when `Run.differs(rawAtPlan, Live.raw(humanoid))` is not empty and the body is grounded (in the air: when it lands); the host writes that segment's log entry with result `"changed"`. Then `Run.changed`, rebuild `m` from `Live.read` (with `withOverrides(run.plan_agent)`), new leg.
5. *fell* / *stuck*: wait until grounded or dead (3 s); `Run.failed(r, Run.keyOf(seg, at), result)`; `plan` -> `tryThings()` and a new leg.
6. A health drop (alive): `fall = watch.top - <root Y now>`; `parts, cause = Run.blame(watch.touches, os.clock(), fall, Physics.realRise(m))`; `Run.hurt(r, parts, cause, fall)`; the drive goes on. *died*: `Run.died(...)`; `respawn` -> wait up to 10 s for a new `player.Character` with a Humanoid and root; re-read numbers, standing height, both movers; `watch.stop()` and a new `Live.watch`; `controls:Disable()` again; `Run.respawned`.
7. Each frame, `watch.states` seen during a segment planned as walk, jump or drop that holds Swimming or Climbing -> `Run.flag(r, "<from> -> <to> was swum or climbed, not <kind>ed")`.
8. Reached -> `Run.reached`; the goal's report is `Report.withRun(Report.followed(legs, ...), Run.fields(r))`; the call's is `Report.goals` for a list, else the one report.

- [ ] **Step 1: Implement** the loop. Keep `one` under 200 locals by keeping the leg and the goal in their own local functions.
- [ ] **Step 2: Embed.** `node plugin/pathfinder/embed.mjs` then `--check`. Expected: up to date.
- [ ] **Step 3: All checks** (Global Constraints). Expected: run.mjs exit 0, npm test 0 fail, locals peak at or under 200, type check 45 known and follower clean, selene clean.
- [ ] **Step 4: Commit** `feat(follower): a run that goes on: re-plans, retries, respawns, learned hazards, goal lists (M2b)`.

### Task 7: `route_walk` and `playtest walk` take a list of goals; the bench's writer and respawn spot

**Files:**
- Modify: `plugin/RobloxMCP.lua` (`handlers.route_walk` line 8862, `WALK_SERVER_SOURCE` line 8697), `server/lib/actions.mjs:566-576`, `server/tools.mjs` (playtest description line 600, `goal` line 647)
- Test: `server/test/actions.test.mjs`, `plugin/test/client-run.test.luau` only if it covers `route_walk`'s argument parsing (look first)

**Interfaces:**
- Consumes: Task 6's `run.goals`.
- Produces:
  - `goal`: a path, `[x,y,z]`, or a list of those (a list of three numbers is one point). The request's run carries `goals = { spec, ... }` with refs `Goal<i>_<g>`, and `goal = goals[1]`. The server asks for streaming around each goal.
  - Bench only (`ROBLOX_MCP_BENCH=1`, not in the schema): `set_at = { floor: path, agent: { walk_speed?, jump_power?, jump_height?, gravity? } }`: once the root stands over that floor's box (flat inside it, feet within 6 studs above its top), the server code sets those numbers, once; `respawn: path` of a SpawnLocation: the server sets `player.RespawnLocation` to it for the run and back to nil after.
  - Errors: `walk: goal not found: <value>` names the first goal of a list not found.

- [ ] **Step 1: Write the failing tests**

```js
test("playtest walk: a list of goals passes as a list", () => {
  const p = translate("playtest", { action: "walk", goal: ["Workspace.A", "Workspace.B", [1, 2, 3]] }).payload;
  assert.deepEqual(p.goal, ["Workspace.A", "Workspace.B", [1, 2, 3]]);
});
test("playtest walk: set_at and respawn pass only with ROBLOX_MCP_BENCH=1", () => {
  const args = { action: "walk", goal: "Workspace.A", set_at: { floor: "Workspace.F", agent: { walk_speed: 24 } }, respawn: "Workspace.S" };
  assert.equal(translate("playtest", args).payload.set_at, undefined);
  // with the env set (as the existing bench test does): both present
});
```

- [ ] **Step 2: Run** `cd server && node --test test/actions.test.mjs`. Expected: FAIL on the bench test.
- [ ] **Step 3: Implement** actions.mjs (`set_at`, `respawn` in the bench object), `route_walk` (a list goal; `set_at` and `respawn` refs) and the server code (the writer as a `task.spawn` loop every 0.05 s until it fires or the run's wait ends; `RespawnLocation` set and cleared). The tool text: `goal` "walk: a path or [x,y,z], or a list of them, followed in order"; the description replaces "within `timeout`" with "within `timeout` (one clock for every goal); after a failed move, a fall or a death it plans again from where the character stands, retries a move twice, learns parts that hurt it, and says whether the pass was clean". Pay for the words in the same description (it is under 4,000).
- [ ] **Step 4: Run** `npm test` (all, includes schema size and Gemini checks) and `embed.mjs --check`. Expected: 0 fail; schemas under 66,000.
- [ ] **Step 5: Commit** `feat(playtest): walk takes a list of goals; bench writer and respawn spot (M2b)`.

### Task 8: Eight courses, gate D, and the Studio bench

**Files:**
- Modify: `plugin/test/proving-ground/courses.luau` (a new section 15 after line 904), `server/bench/walk-bench.mjs`
- Create: `docs/superpowers/notes/pathfinding-bench/m2b-follow.md` (the bench writes it)

**Interfaces:**
- Consumes: Tasks 6 and 7.
- Produces: each new course record has `m2b = { reached: boolean, clean: boolean?, replan: string?, deaths: number?, learned: string?, tries: number?, goals: number? }`, and `set_at`, `respawn`, `goals` (a list of paths) where the course needs them. Gate D: a course whose `m2b.reached` is true passes when at least 4 of 5 runs match every field given; one whose `m2b.reached` is false when all 5 match.

The courses (spec section 6; sizes from the course file's own `numbers()`):

| Course | Build | `m2b` |
|---|---|---|
| `speed_up` | A, a marked floor M, then a gap of 95 % of the limit at WalkSpeed 24 (over it at 16); `set_at = { floor = M, agent = { walk_speed = 24 } }` | reached, replan `"numbers"` |
| `speed_down` | A gap of 85 % at 16; `set_at` 10 on the floor before it | not reached, the report's blocker says "studs across" and no jump was tried |
| `hazard_round` | A beam named `Beam` (no kill words), killed by a Script in the course folder (not a child of the part), with a way round; the course's own SpawnLocation (Neutral false) as `respawn` | reached, clean false, deaths 1, learned `"Beam"` |
| `hazard_only` | The same, no way round | not reached, learned `"Beam"`, the summary names it as what closes the route |
| `fall_stairs` | gap_110's gap, a floor 8 below it with stairs back up; try-anyway (`plan_agent` walk x 1.25) | not reached, tries 3, deaths 0 |
| `plat_dwell` | `platCourse` with `dwell = 30` | reached |
| `checkpoint` | A hard jump, a kill floor after the landing, the respawn spot past the jump | reached, clean false, the summary says "never completed" |
| `goals3` | Three pads along one walk, `goals` = the three | reached, goals 3 |

- [ ] **Step 1: Add the courses and gate D** (`--only` works with them; a course with `goals` passes `goal: c.goals`). Run the CLI suite (the courses file is Edit-mode Luau: `luau-lsp analyze` only) and `node --check server/bench/walk-bench.mjs`.
- [ ] **Step 2: Ask the owner** to install the dev plugin copy (once, for this task). Wait for the OK.
- [ ] **Step 3: First check of the bench's own parts** in PF-Bench: `--only hazard_round --runs 1`: the respawn lands on the course's SpawnLocation (else a `Ruling:` with what was used instead); the kill script is not in `route_walk`'s hazard scan (the plan crosses the beam the first time).
- [ ] **Step 4: Run the eight courses**, `node server/bench/walk-bench.mjs --place PF-Bench --out docs/superpowers/notes/pathfinding-bench/m2b-follow.md --only speed_up,speed_down,hazard_round,hazard_only,fall_stairs,plat_dwell,checkpoint,goals3 --no-old` (background; never edit a file it reads while it runs). Expected: gate D pass, leftovers none. A miss: superpowers:systematic-debugging, fix, rerun only the missed course.
- [ ] **Step 5: Run the 80 courses there were** (the full bench, `--no-old`, out `docs/superpowers/notes/pathfinding-bench/m2b-regress.md`). Expected: gates A, B, C pass; leftovers none.
- [ ] **Step 6: Remove the dev plugin** (`install-dev-plugin.ps1 -Remove`) and close PF-Bench without saving.
- [ ] **Step 7: Commit** `test(bench): M2b courses and gate D; bench results (M2b)`.

---

After Task 8: the whole-branch review (one fresh reviewer on Opus) and the finish, as superpowers:executing-plans says. No push or PR without the owner's word.
