# Super pathfinding: plan a route and walk it with the real character

- **Date:** 2026-11-09
- **Branch:** `feat/super-pathfinding` (worktree `C:/dev/roblox-mcp-pathfinder`, from `main` 4384084)
- **Status:** Approved by the owner on 2026-11-09 ("อนุมัติ เริ่มวางแผน"). Plan: `docs/superpowers/plans/2026-11-09-super-pathfinding-m0-m1.md`.
- **Builds on:** Gaxia Crew's `course_check` (`C:/dev/gaxia-crew/server/course.mjs`, `docs/platformer-pathfinding-design.md`): its jump math and its safe / hard / impossible bands. Roblox-MCP's `playtest run` with `client_code`, and `playtest walk` (`npc_walk_path`).

Marking used below: **(owner)** is the owner's decision. Everything else in §8–§10 is my call, which the owner can overrule while reviewing this document.

---

## 1. Why

The owner's words:

- 2026-10-22, after an AI-built obby test (Gaxia Crew): the obby was unplayable because kill bricks overlapped the platforms, and in the playtest the agent "just walked in a straight line, like holding W". The owner asked for "advanced pathfinding that can work out the hard spots and find routes in more detail than Roblox's pathfinding, and then in a playtest the agent only picks the start point and the goal".
- 2026-11-09: "make the best super pathfinding in the world for agents to use", and, asked what went wrong last time: "it's just not good enough yet, so I want a better version".

What is not good enough today, with evidence:

- `explore pathfind` and `playtest walk` use PathfindingService. The tool docs already warn that they "rarely route across jump gaps". PathfindingService treats kill bricks as floor. It said `NoPath` up a 12° switchback and up a 31° ramp that a real Humanoid then walked at full speed (`skills/roblox-dev/LESSONS.md`, 2026-10-16 and 2026-10-17).
- `playtest walk` moves a server-side NPC in a Run session. That isn't the player's character, isn't client physics, and doesn't fire triggers that check for a Player.
- On tales-runner, agents hand-wrote a jump bot for each check and hit the same traps one after another (LESSONS 2026-10-16). With the PlayerModule controls off, `Humanoid.Jump = true` did nothing, so the "passes" were walk-throughs. A no-jump control "passed" by falling in the water and swimming. A teleport on a streamed map fell through the floor. A gap predicted at about 5 studs measured 6.13.
- `roblox-tester`'s fallback for an obby is driving real keys stage by stage with screenshots. That is slow and imprecise.
- Gaxia Crew's `course_check` plans over part boxes only. It can't see meshes, unions, terrain, trusses, water or moving things, and it never drives a character.

## 2. What it is

An agent names a start and a goal. The system reads the place the way the player's character meets it: the real collision shapes, and the character's own movement numbers at that moment. It plans a route with every move the default character has (walk, step up, drop, jump with mid-air steering, climb, swim) and the things the place adds (conveyors, moving platforms, jump pads, doors and buttons). Then a real playtest character follows that route under its own physics, corrects itself as it goes, re-plans when something changes, and reports either how it got there and how close each move came to the limit, or exactly where and why it fell, died or got stuck.

## 3. Decided by the owner (2026-11-09)

- **Home (owner):** Roblox-MCP first, for its Claude Code agents (`roblox-tester`, `roblox-builder` and the rest). Local plugin sync only, no Creator Store publish.
- **Scope (owner):** plan the route *and* drive the real character in a playtest. The agent gives only a start and a goal.
- **Moves (owner):** walk, jump with mid-air steering, drop; climbing TrussParts and ladders; swimming in Terrain water; moving things (moving platforms, jump pads, conveyors); doors and buttons (ProximityPrompt, ClickDetector).
- **Speed-true (owner, translated):** "Everything must follow the character's movement speed, because speed changes the jump distance and more."
- **Bar (owner):** better than what exists. No single failing course was named, so "better" is defined by the proving ground in §9.
- **Stay on the course first (owner):** when an obby floats over the ground or over water, the route stays on the course whenever it can. It leaves the course (dropping to the ground below, or swimming under the jumps) only when there is no other way, and then the report says plainly where it left and why: that jump can't be made, and the course can be skipped there. How "the course" is defined is in §8.5.

## 4. Goals

1. A real playtest character gets from start to goal on any course the default character can clear, using every move in §3.
2. Every distance, height and timing comes from the character's actual numbers at that moment (WalkSpeed, jump, gravity, size), checked against how it really moves. When a number changes mid-run (a speed pad, a sprint script, a gravity zone), the rest of the route is re-planned with the new numbers.
3. The answer tells the agent what happened: reached or not, the route as moves, each jump's margin, and for a failure the spot, the parts, the move and the numbers.
4. A plan-only answer in Edit mode, for builders: reachable, or the first blocker with its numbers.
5. Measurably better than today on a proving ground kept in the repo (§9).
6. The core is a standalone Luau library, so Gaxia Crew and in-game NPCs can use it later.

## 5. Non-goals (this project)

- Porting to Gaxia Crew (Crew's `course_check` stays as it is), packaging it as an in-game NPC library, or any Creator Store publish.
- Game-specific abilities: sprint keys, double jump, dash, grapple, vehicles, tools. The follower does what the default character does. When a course needs more, the report says so.
- Characters moved by custom movement scripts or a ControllerManager, unless the facts spike (M0) shows the same calls drive them. Otherwise the report says "unsupported character controller".
- Speedrun tricks (wall hops, truss flicks, corner clips).
- Real OS keyboard and mouse: it never takes over the owner's mouse or keyboard.
- Driving inside a test the agent started with `playtest start`. The follow starts its own test, as `run` does today.
- Changing `build lint`'s walking-path check. It can adopt the core later.

## 6. Anti-goals: failures even if it "works"

- **Faking the run:** teleporting past hard parts, setting the character's CFrame or velocity to make a jump, editing the place, or firing a door's server handler. The character moves only through the calls the default controls make. The one exception is setup: placing the character at `start` before the clock starts.
- **False confidence:** saying "reachable" when the real character can't make it. A plan-only answer is labelled a plan; only a followed run says "reached".
- **A pass that isn't one:** reaching the goal by leaving the course, by swimming around, by dying and respawning past the hard part, or by a lucky bounce, and calling it clean. The report names each of these.
- **Leftovers:** any script, part or attribute left in the place after a run.
- **Too slow to use:** agents will skip it. The time budget is in §9.

## 7. Constraints

**Repo conventions** (`CLAUDE.md`):
- New behaviour is a new `action` on an existing tool, not a new tool.
- The schema size test allows 66,000 characters in total and under 4,000 per tool description. New text must shorten something else.
- Schemas stay Gemini-safe (no `oneOf`, no type arrays, every array has `items`).
- The plugin is one chunk with 200 live locals per function, so new code goes in `do … end` sections. It must pass selene and the type-check baseline. Luau unit tests run through `plugin/test/run.mjs`, which cuts named pieces out of `plugin/RobloxMCP.lua`.
- Each new action needs its translation in `server/lib/actions.mjs` (missing params fail there) and a case in `server/test/actions.test.mjs`.
- The docs to update: `skills/studio-tools/SKILL.md`, `skills/orchestrator/references/tools.md`, `agents/roblox-tester.md`, the README tool table. Versions move together.

**Studio facts already learned:**
- `playtest run` cuts `client_code`'s returned value to 2,000 characters (`safeText`), so the follower's report needs its own way back.
- A Script's `Source` set from Lua is capped at 200,000 characters, and the play server has no `loadstring`.
- On 2026-10-03 a `playtest run` whose server code killed the character never returned. Deaths are normal on an obby, so this must be solved first (M0).
- One test at a time, and the Edit Studio answers nothing else while a run is going.
- With the PlayerModule controls disabled, `Humanoid.Jump = true` does nothing; `ChangeState(Jumping)` works (LESSONS 2026-10-16).
- Virtual input does nothing until the game view has been clicked once since Studio started. The sign is `Camera.ViewportSize` of 1×1 (Gaxia Crew Plan I, 2026-10-21).
- On a streamed map, far parts don't exist on the client. A teleport there needs: anchor the root, pivot, wait until a ground ray hits, then unanchor.
- `Humanoid:MoveTo` counts as finished by ground distance only.

**Process:**
- Test only in new scratch places, never the owner's open places.
- End-to-end tests run the branch server on port 8791 with a throwaway token; the shared broker on 8765 is left alone.
- Ask before syncing the Studio plugin while the owner's places are open.
- Push, PR, merge and release only on the owner's word.
- No paid APIs anywhere in this work.

## 8. How it works

### 8.1 Shape: one core, two hosts

- **The core:** plain Luau modules: the character model, the world reader, the graph and search, the route, and the follower's controllers. They depend on neither the plugin nor MCP. All Roblox access goes through a small World interface (raycast, blockcast and shapecast, overlap, terrain voxels, part properties, the clock). So the unit tests run under the `luau` CLI against a fake world of boxes, wedges and cylinders.
- **Host 1, the Edit plugin:** plan only (`explore route`), over the static place.
- **Host 2, the player's client** in a playtest the plugin starts, as `run` and `walk` do today: measure, plan, follow, report. The client is the right host because it sees what the player sees (platforms moved by client scripts, client-side doors, streaming), and it owns the character's physics.
- **One source:** the core lives in its own files in the repo, and the plugin build embeds it. How (a source string the plugin turns into ModuleScripts, or child ModuleScripts in the .rbxmx) is the builder's call, within the 200,000-character cap and `run.mjs`'s way of cutting tests.

### 8.2 The character model: speed-true

The numbers come from three sources, the most trusted first:

1. **Measured** on the real character as it moves.
2. **Read** from the place: the Humanoid's WalkSpeed, UseJumpPower / JumpPower / JumpHeight, HipHeight and MaxSlopeAngle (default 89°); the character's collision box (R6, R15, scaled); its CollisionGroup; `Workspace.Gravity`.
3. **Roblox defaults:** WalkSpeed 16, JumpHeight 7.2, gravity 196.2.

The jump math, from Crew's `course_check`:

| | formula |
|---|---|
| take-off speed | v₀ = JumpPower, or √(2·g·JumpHeight) |
| airtime to land Δh higher (Δh < 0 = lower) | t = (v₀ + √(v₀² − 2·g·Δh)) / g |
| travel of the body's centre | horizontal speed × t |

Two lines come out of this, and the report gives every jump's distance against both:

- **The real limit (100 %)** is the widest edge-to-edge gap the real character clears with a running take-off at the edge: the centre's travel, plus how far the body can hang past the take-off edge and short of the landing edge. That overhang is measured in M0. Over 100 % is **impossible**: the planner never plans it, and the follower never tries it. (Measured in M2a, F17: the limit is not a line the character always clears. A flat gap from 90 to 94 % of it was landed in 49 of 50 tries, one over 94 % in 48 of 80, and one just over it, to 105 %, in 10 of 50. Whether plans should name the last tenth apart from "hard" is open: the M2 design, section 13.)
- **The Crew line** is the "safe" line the owner approved for Crew on 2026-10-23: an edge-to-edge gap of up to 80 % of the centre's travel, about 6.9 studs flat at the defaults. It leaves room for take-off timing and the body's width, so it marks what a normal player clears comfortably.

So a jump is **safe** up to the Crew line, **hard** past it and up to the real limit (allowed, and named with its margin), and **impossible** past the real limit. Heights work the same way: the real limit is the highest ledge the character is measured to land on, and the Crew line is 80 % of the jump's rise.

What is measured, and refreshed during the run:
- run speed, and how quickly a standing character reaches it (a standing jump is shorter than a running one);
- jump take-off speed and apex;
- mid-air steering: how fast the horizontal speed can turn or brake in the air;
- the largest step walked without a jump;
- climb speed (truss, ladder) and swim speeds.

How it is measured: one short jump in place at the start, after checking there is headroom. After that it is measured online, since every walk and jump updates the numbers. A move that comes out differently from the model (short, long, slow) updates the model and triggers a re-plan. A separate "lab" calibration on a temporary client-only floor is the builder's option, only if M0 shows that measuring in place isn't enough.

**Live changes:** WalkSpeed, JumpPower / JumpHeight, gravity, HipHeight and the character's scale are watched. When one changes, the rest of the route is re-planned from where the character stands.

### 8.3 Reading the world

- **Real collision shapes** through spatial queries (raycast, blockcast and shapecast, overlap) with the character's CollisionGroup and RespectCanCollide. So MeshParts, unions, terrain and collision-group ghost walls count the way the character feels them, never as part boxes.
- **Walkable surfaces:** a grid of downward casts over the region of interest, repeated under each hit, so stacked floors (bridges, towers) all show. Each surface spot gets a body-clearance check. The region starts around the start and the goal and grows when the search reaches its border, so a big map is never scanned whole.
- **Hazards**, three ways:
  - names, tags and attributes: Crew's name rules (Kill, Lava, Spike, Hazard, Laser, and folders such as KillBricks), plus `GaxiaHazard`;
  - scripts: in Edit mode the plugin reads the scripts and marks parts whose Touched handler kills or damages. It hands that list to the play client, because the client can't read server scripts;
  - learned: a part the character died on, or lost health touching, is a hazard for the rest of the session.

  A CanCollide-off part over a gap is not a floor.
- **Things that move:**
  - anchored parts with a non-zero AssemblyLinearVelocity or AssemblyAngularVelocity are conveyors and spinners;
  - in a playtest, parts whose CFrame changes are watched for a few seconds to learn their path and period (back and forth, loop, rotation), or are flagged as unpredictable;
  - parts that come and go: CanCollide or Transparency toggling, or destroyed on touch.
- **Streaming:** on a streamed map the client asks for the area along the route (`RequestStreamAroundAsync`). It treats space it hasn't received as unknown, plans through it, and re-plans when it loads.

### 8.4 Moves

| Move | How it is planned | How it is followed |
|---|---|---|
| Walk, step up | Neighbouring spots within the step height and the slope limit; the body's sweep between them is clear. | Steer along the path with `Humanoid:Move` each frame; a smaller magnitude for slow, precise approaches. |
| Drop | Walk off an edge; the fall is simulated with air steering to a safe landing. The drop height is noted, because a game may add fall damage, which is then learned. | Walk off, then steer to the landing spot. |
| Jump | Take-off spot, landing spot, airtime, needed speed, margin. The body is swept along the arc. Under a ceiling, lower arcs are tried (as in Crew). Curved arcs that steer around an obstacle in the air are allowed. | Run up, jump at the take-off mark, steer in the air toward the landing spot in a closed loop (brake if it would land long), then settle. |
| Climb | TrussParts (certain) and ladder-like rungs (likely, confirmed by trying). | Face the truss and move into it, climb, step off at the top or jump off sideways. |
| Swim | Terrain water voxels form a 3D swim graph, with exits where water meets a floor within reach. | Steer in three dimensions; jump to rise. |
| Conveyor | Walk edges with the belt's velocity added: cheaper along it, dearer against it, impossible when the belt is faster than the character. | Steer with compensation for the belt. |
| Moving platform, moving hazard, vanishing platform | Edges with time windows predicted from what was watched. | Wait on safe ground for the window, time the jump to where the platform will be at landing, ride by matching its motion, leave at the next window. For a spinner or sweeper, wait for the gap. |
| Jump pad, launcher, speed pad | Unknown until tried. | Tried once when the route needs it. Where it sent the character (or how it changed the numbers) becomes a known edge for the rest of the run. Pads that fire only for a Player are why this happens in a real playtest, not with an NPC. |
| Door, button | A ProximityPrompt in range, in line of sight and shown is held for its HoldDuration, like a player. A ClickDetector gets a virtual mouse click on the part's screen point. A pressure plate is walked onto. | After an interaction, the area is read again and the route re-planned. |

**Trying the unknowns:** when the goal can't be reached, the planner tries the reachable unknowns, nearest first: pads, buttons, prompts, plates. There is a cap (about 6 tries), and the report says what each one did ("pressing Gate1.Button opened Gate1.Door").

**Clicks:** a ClickDetector click needs the game view to have been clicked once since Studio started. If it hasn't been, the follower stops there and the report asks for that one click. Whether a prompt is held through `ProximityPrompt:InputHoldBegin/InputHoldEnd` or through its key on virtual input is decided in M0.

### 8.5 Planning

- **Graph:** walkable spots, grouped into connected regions, plus the move edges above. Jump and drop edges are found between region borders within reach, and checked lazily: the expensive arc sweep runs only when the search wants that edge.
- **Search:** A\* over expected time plus a risk cost (a jump past the Crew line, a narrow landing, a hazard near the arc, a tight timing window). The heuristic is distance over top speed. Timed edges carry their expected wait. The result is a list of moves with spots, part names and margins.
- **Staying on the course** (owner's rule, §3; the definition is my call):
  - "The course" is the parts inside the top-level Folder or Model under Workspace that holds the goal, plus the floor the start stands on. The agent can name it instead with `course`: one path or a list, for example `["Workspace.Obby", "Workspace.Terrain"]` for an obby with a Terrain swim stage.
  - Everything else is outside the course: other parts, the Baseplate, Terrain ground and water.
  - When the goal sits directly in Workspace, or `course` is `"Workspace"`, everything is the course and any route counts, which suits a town or an open map.
  - A move onto a floor or into water outside the course carries a cost so large that the search takes it only when no route on the course exists. The route marks each place it leaves and comes back, and the reason: "Stage3.B → Stage4.A is 10.8 studs, over the real limit, so the route drops to Workspace.Baseplate there."
  - When the follower falls off the course, that move counts as failed. It then re-plans back onto the course if there is a way up (stairs, a ladder), or reports.
- **Re-plan** from the current position when the character leaves the plan beyond a tolerance, when its numbers change, when the world near the route changes, after an interaction, or after a failed move. Re-plans are counted and capped.
- **No hitches:** while the character is moving, planning yields between frames so it never stalls the controls (about 8 ms of work per frame). A big re-plan first stops the character on safe ground.
- A full space-time search (such as SIPP) for many moving hazards at once is the builder's option, used only if waiting move by move proves weak on the proving ground.

### 8.6 Following in the playtest

- **Where:** on the player's client. The default controls are switched off for the run, so they don't override it. The follower makes the same calls they make: `Humanoid:Move` each frame, and a jump through `Jump` or `ChangeState(Jumping)`. This is the same kind of drive as today's `playtest move`, which the tester's rules already allow. It needs no key focus, so it works with Studio in the background.
- **Closed loop:** each frame, compare the position and velocity with the plan and correct the steering. In the air, aim at the landing spot.
- **Watchers:**
  - deaths: on `Died` the character respawns, and the run goes on from wherever the game respawns it, re-planned and counted;
  - falls: below the move's lowest floor;
  - stuck: no progress for a few seconds;
  - health loss: the part touched becomes a learned hazard;
  - the state log (Running, Jumping, Freefall, Landed, Climbing, Swimming): a "pass" that swam where it should have jumped is flagged.
- **Retries:** a failed move is retried with the updated model up to 2 times. Then the run either goes around it or ends with the report.
- **Budget:** `timeout`, default 60 s, at most 300 s.
- **No leftovers:** everything it creates is removed, as `run` does, and the `pre-playtest` checkpoint is taken as today.

### 8.7 What the agent calls

`playtest walk` is upgraded in place and `explore route` is added. The old walk's description text goes, which pays for most of the new text.

- **`explore route { goal, start?, course?, walk_speed?, jump_power?, jump_height?, gravity? }`:** plan only, in Edit or Play.
  - `start` and `goal` take a path or `[x,y,z]`; `start` defaults to the first SpawnLocation. `course` is as in §8.5. The optional numbers are for "what if" checks.
  - It answers reachable or not, the moves, the hardest move, every hard move with its margin, and the first blocker with its numbers.
  - It also lists what it can't judge in Edit mode (moving things, pads, doors), with "use `playtest walk`".
- **`playtest walk { goal, start?, course?, timeout? }`, upgraded:** starts its own Play test with the real player character, not an NPC.
  - If `start` is given, the character is placed there first (setup). Otherwise it starts where the game spawns it.
  - It plans and follows to `goal`, or to each item of a `goal` list in order (every checkpoint, say).
  - It answers: reached or not, the time, each move done with its result and margin, every death, fall or stuck spot (with the spot, the part, the move and the numbers), each place it left the course and why, the re-plans, the measured character numbers against the place's settings, the hazards, pads and doors it learned, and the limits it hit (streaming gaps, unknowns).
- **`explore pathfind`** stays: Roblox's own PathfindingService, cheap. The old NPC walk goes away from the tool, and the proving ground keeps it as the baseline.
- **Answers** lead with one plain sentence for the agent, then structured details, kept small. For example (the numbers are made up until M0 measures the real limit):
  - "Reached Obby.Finish in 41.2 s: 23 moves, 9 jumps, hardest Stage4.B → Stage4.C (9.2 studs of a real limit of 10.1, 91 %, hard), 1 retry."
  - "Not reached: Stage3.A → Stage3.B is 10.8 studs edge to edge, and the real limit at WalkSpeed 16 is 10.1 (107 %), so it's impossible at this speed. Died twice on Stage2.Lava (learned hazard)."

## 9. The proving ground: what "better" means

The proving ground is a set of courses built by code kept in the repo, into a new scratch place. Each course has a Start, a Goal and an expected answer. Each kind comes in variants:

1. **Flat gaps** at 60, 75, 85, 95, 105 and 110 % of the real limit, plus one at the Crew line.
2. **The same gaps at other numbers:** WalkSpeed 10, 16 and 24; JumpHeight 5, 7.2 and 10 (and UseJumpPower with JumpPower 50); gravity 98.1 and 196.2.
3. **Step-ups** at 70, 90, 100 and 110 % of the real height limit; **drops** onto narrow platforms.
4. **Narrow beams** 1 stud wide, a zigzag, a spiral tower of turned platforms.
5. **A ceiling over a jump** (a lower jump works) and one too low (blocked).
6. **Hazards:** a kill brick lying on a platform; one flush with half the top; a laser over a jump; a CanCollide-off fake floor; a collision-group ghost wall.
7. **Shapes:** MeshPart, union and terrain platforms.
8. **Climbing:** a truss, a ladder of rungs, a jump off a truss.
9. **Swimming:** across water; swim, then climb out.
10. **Conveyors** along and against; a tweened moving bridge; a physics-driven platform; a spinner kill bar; vanishing platforms.
11. **A jump pad** to a ledge that can't be reached otherwise, and **a speed pad** before a gap that only the faster character can clear.
12. **A door** with a ProximityPrompt, **a button** with a ClickDetector, **a pressure plate** that opens a gate.
13. **Leaving the course:** an obby over a Baseplate with one gap over the real limit (expected: reached only by leaving the course at that gap, and the report says so), the same over Terrain water (swims under it there), the same obby with every gap possible (stays on the course the whole way), and a goal placed directly in Workspace (any route counts).
14. **A copy of one of the owner's own obby maps**, opened in a scratch place. It is picked with the owner at M6 (tales-runner and Free UGC Obby are candidates). The copy stays outside the repo, because it is the owner's game.

Measures and targets:

| Measure | Target |
|---|---|
| Plan answer (reachable or not, and the blocker) on the static courses | right on every course; never "reachable" for a course over the real limit |
| Followed runs, 5 per course | on every course at or under 90 % of the real limit, at least 4 of 5 runs reach the goal, and at least 95 % of all those runs together do. Courses at 90–100 % are reported with their rate, not gated. Timing courses (spinners, vanishing and moving platforms) count the same way. |
| The real limit is real | in a bench-only "try anyway" mode the follower attempts the 105 % and 110 % courses: at most 1 of 5 runs reaches the goal at 105 %, none at 110 % |
| Speed-true | at each WalkSpeed, JumpHeight and gravity, the plan flips from reachable to impossible where the math says, and the followed runs agree |
| Against the old tools | clears every course `playtest walk` (PathfindingService NPC) clears; the table shows how many more |
| Plan time (dev PC) | ≤ 2 s per proving-ground course, ≤ 10 s for a map of about 5,000 parts (the real map copy is measured and reported); re-plans while moving don't stall the character |
| Leftovers | none after any run (checked with `explore snapshot` / `diff`) |

The results table goes in the repo with each milestone's PR. "Best in the world" can't be measured against every pathfinder that exists. This table measures it against Roblox's own PathfindingService and our previous tools, on courses anyone can rebuild.

## 10. Milestones

Each milestone is its own branch and PR, merged and synced only on the owner's word.

| | What | Done when |
|---|---|---|
| **M0** | **Facts spike** (throwaway, scratch place): the open facts in §11. | A short facts note with the measured numbers is in the repo. |
| **M1** | **Core and plan-only:** the character model; the world reader (collision shapes, collision groups, meshes, unions, terrain, hazards); walk, step, drop and jump; `explore route`; Luau unit tests on a fake world; the static proving-ground courses. | Plan answers are right on every static course; unit tests and CI checks pass. |
| **M2** | **Follower:** the upgraded `playtest walk` (walk, step, drop, jump with air steering), live speed-true re-plans, deaths, falls and stuck, learned hazards, the report; the benchmark against the old walk. | §9 targets met for gaps, steps, drops, beams, ceilings, hazards, speed variants and leaving the course. |
| **M3** | **Climb and swim.** | Climb and swim courses meet §9. |
| **M4** | **Moving things:** conveyors, moving platforms, spinners, vanishing platforms, jump pads, speed pads. | Those courses meet §9. |
| **M5** | **Doors and buttons**, and trying the unknowns. | Door, button and plate courses meet §9. |
| **M6** | **For the agents:** `studio-tools`, `roblox-tester`, the orchestrator's tool list and the README; a version bump; a local plugin sync (owner's OK); the real map copy, picked with the owner. | The tester's obby check uses `playtest walk`; the real map's report matches what the agent's screenshots show along the route, and the owner spot-checks it. |

## 11. Open facts to settle in M0

1. Does a death during a play test still hang the run (2026-10-03)? Find the cause and fix it before anything else.
2. With the default controls off, does `Humanoid:Move` from the client drive the character at a steady WalkSpeed? Does a magnitude under 1 move it slower? Does `ChangeState(Jumping)` jump every time on the first allowed frame?
3. Air steering: how fast can horizontal speed turn and brake in the air? This fixes the jump model.
4. The largest step walked without jumping, for R6 and R15, at a few HipHeights.
5. Climb: which rung spacings and widths does a Humanoid climb? Climb speed against WalkSpeed.
6. Swim speeds, and how a character leaves the water onto a ledge.
7. Can client code trigger a ProximityPrompt with `InputHoldBegin` / `InputHoldEnd`, or does it need the key on virtual input? Can the follower's host click a ClickDetector?
8. Where the follower runs: the `run` client runner (a LocalScript, no plugin security), or the plugin's own client-side copy (has virtual input, as Crew used). How its long report gets back past the 2,000-character cut.
9. Characters on a ControllerManager: are they driven by the same calls?
10. Raycast and blockcast costs on the dev PC, to size the grid (1 stud or 0.5 at edges) against the time budget.

## 12. Left to the builder

- Module layout, names and the World interface; how the core is embedded in the plugin build.
- The grid resolution and when to refine it near edges; how regions are formed; how jump candidates are sampled.
- The risk-cost weights, the deviation tolerances, the stuck timer and the retry count (within §8).
- The JSON shape of the report, within §8.7's contents and the size limits.
- How the proving ground is built (Luau builder or `instance create` specs) and how the benchmark is driven (an agent, or a node script against the branch server).
- Whether SIPP, Parallel Luau or a lab calibration is needed, decided on measurements, not up front.

## 13. Prior art and reuse

- **Gaxia Crew `course_check`** (`server/course.mjs`, 691 lines, JS): the jump formulas, the 80 % band, the lower-arc retries under a ceiling, the hazard name rules, and its way of reporting ("Obby.Start → Obby.Next: 10 studs across, the limit is 8.7 (6.9 is safe)"). Ported in idea, not code: it works on part boxes and doesn't drive a character.
- **Roblox-MCP `npc_walk_path`:** jumps at the edge before a jump waypoint (`atEdge`). It is replaced, and kept only as the proving-ground baseline.
- **LESSONS 2026-10-16 / 2026-10-17:** the hand-made jump bots: ChangeState for jumps, the state log against swim "passes", streamed-map teleports, measuring gaps instead of predicting them. Each of these becomes a rule of the follower or a proving-ground course.
