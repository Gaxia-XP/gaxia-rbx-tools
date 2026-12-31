# Game production flow (the owner's standard)

Agreed with the owner on 2026-10-16 for every new game and every big new area. Each phase ends at a **gate**: written pass criteria, checked with tools where possible, then signed off by the owner **playing it** (standing rule 2: no roblox-tester). Don't start a gated phase before the previous gate passes. The one exception is the systems track, which runs alongside the art track once 5.1 passes.

## The flow

| # | Phase | Output | Gate |
|---|---|---|---|
| 1 | Idea | One page: the hook, trend evidence, 3–5 competitors and what we do differently | The owner picks one idea |
| 2 | Pillars | 3–4 pillars at the top of GDD.md | Each pillar can veto a feature |
| 3 | Core loop + selling mechanic | The loop, and the one mechanic players will describe to friends | Nothing in it fights a pillar |
| 4 | Throwaway prototype | Core loop only, greybox, minimal juice | `fun-gate-checklist.md` PASS after the owner's playtest |
| 5 | Production | 5.0–5.10 below | One gate per sub-phase |
| 6 | Handoff | The build, a test script, known issues | The owner tests |

Steps 1–3 use `/gaxia-rbx-tools:roblox-trends` and `/gaxia-rbx-tools:roblox-game-builder` (GDD, balancing model, fun gate, pitch).

## 4. Prototype
- Throwaway: it answers go/no-go and nothing else. No polish, no production models, no UI beyond a debug HUD.
- **Minimal juice is in scope**: placeholder sounds for jump, land, hit, checkpoint and finish, plus one VFX burst per pad. Without feedback a good loop can test as "not fun".
- Animations that change gameplay (stun, slide, knockback) are not juice; they belong to the systems track.

When the fun gate fails, find the cause before looping back:

| What the owner's playtest showed | Go back to |
|---|---|
| The loop works but a number is off (speed, gap, timer) | Tune the prototype once and test again |
| The loop is dull, or fights the selling mechanic | 3 |
| The loop is fun but breaks a pillar, or the pillars don't promise fun | 2 |
| Nobody wants this game even when it works | 1 |

Cap: **2 failed prototypes per idea**, then a new idea. Don't ping-pong.

## 5. Production

```
5.0 Plan: milestones + issues per gate
5.1 Blockout ──► gate: the owner plays the greybox
 ├─ Art track:     5.2a MAP-Design.md ─► 5.2b vertical slice ─► 5.2c production models
 └─ Systems track: 5.4 plan ─► 5.5 independent review ─► implement ─► 5.3 tag components
5.6 UX/UI structure ─► 5.7 UI-Design.md ─► 5.8 UI build
5.9 Animation ─► 5.10 VFX/SFX ─► 6 Handoff
```

The owner playtests at the prototype, the greybox (end of 5.1), the vertical slice, the systems milestone, the UI milestone and the handoff.

### 5.0 Plan and tracking
- One private GitHub repo per game: docs, Blender sources and exports, tools, `models/asset-ids.md`. The place itself lives in Roblox; never commit keys.
- **One milestone per gate.** Every issue has an `Acceptance criteria` checklist and a `Pillars served` line. Labels: `phase:*` and `area:*` (map, model, system, ui, anim, fx).
- Close an issue only when each criterion is backed by a number, a lint result or a screenshot.
- Every design doc (GDD, MAP-Design, SYSTEMS, UI-Design) opens with the pillars and says how it serves each one. Reviewers check decisions against them; a feature that serves no pillar is cut or parked.

### 5.1 Blockout (greybox)
Rough part-built models are allowed **only in this phase**. Mark every piece that a production model must replace with the attribute `Placeholder = true`; their count is the art backlog and must reach 0 by the end of 5.2.

Visual gate:
- [ ] The 6 plausibility questions (`references/plausibility.md`) for every area, then a map-wide audit.
- [ ] It fits the theme and looks natural: no grids of copies, varied sizes and rotations, everything grounded.
- [ ] `build lint paths=[zone]` is clean for each zone: nothing floating or hovering, no z-fighting, no poking through or clipping. Moving or hanging parts that look afloat get `FloatsOnPurpose = true`; deliberate overlaps get `OverlapsOnPurpose = true`.
- [ ] Each area reads at once from its entry view: the spawn as a spawn, the shop as a shop, the course start as a start. Take a screenshot from each entry point; the owner names the area without labels.
- [ ] The `building` skill's rubric (`references/review-rubric.md`) scores C1 focal point, C2 readability, C3 scale and C6 grounding at 4 or more. Palette and lighting wait for MAP-Design.

Gameplay gate (the owner plays):
- [ ] Lap time inside the GDD target, from three runs: clean, average, and with two falls.
- [ ] Every jump is reachable with the movement numbers (`references/race-level-design.md`). Measure gaps with `explore inspect` bounds; `build lint goals=[…]` checks walking paths, but pathfinding can't route jumps.
- [ ] No unintended shortcuts: off-course ground is non-colliding or sits under a KillZone, walls are high enough, and the route corridor is clear.
- [ ] Spawns and respawns are safe; checkpoints fire in order.

Mark the blockout (`script run`; adjust the four settings to the place):
```lua
local CHS = game:GetService("ChangeHistoryService")
local ROOT = workspace.Map                              -- art lives here; Workspace.Gameplay stays out
local TRACK_AREAS = { workspace.Map.Course }            -- loose parts here are walkable track, not art
local TRACK_MODELS = { Curve = true }                   -- walkable models inside TRACK_AREAS
local function visiblePrim(p: Instance): boolean
	if not p:IsA("BasePart") or p:IsA("MeshPart") or p:IsA("SpawnLocation") then return false end
	if p.Transparency >= 0.5 or p.Material == Enum.Material.Glass or p.Material == Enum.Material.Water then return false end
	return not (p.Name:find("Water") or p.Name:find("Surface"))   -- flat water planes are final art
end
local function inTrack(d: Instance): boolean
	for _, a in TRACK_AREAS do if d:IsDescendantOf(a) then return true end end
	return false
end
local rec = CHS:TryBeginRecording("Mark blockout Placeholders")
local marked = 0
for _, d in ROOT:GetDescendants() do
	local mark = false
	if d:IsA("Model") and not (inTrack(d) and TRACK_MODELS[d.Name]) then
		for _, c in d:GetChildren() do if visiblePrim(c) then mark = true break end end
	elseif visiblePrim(d) and d.Parent:IsA("Folder") and not inTrack(d) then
		mark = true
	end
	if mark then d:SetAttribute("Placeholder", true); marked += 1 end
end
if rec then CHS:FinishRecording(rec, Enum.FinishRecordingOperation.Commit) end
return marked
```
A Model is marked when it holds visible primitive parts itself, so a tree in a grove counts once and the grove folder doesn't. Tags on parts inside a marked model stay; the production swap must carry them over.

Count the backlog by area:
```lua
local total, byArea = 0, {}
for _, inst in workspace:GetDescendants() do
	if inst:GetAttribute("Placeholder") == true then
		total += 1
		local path = string.split(inst:GetFullName(), ".")
		local area = #path > 2 and table.concat(path, ".", 2, math.min(#path - 1, 3)) or "Workspace"
		byArea[area] = (byArea[area] or 0) + 1
	end
end
return { total = total, byArea = byArea }
```

### 5.2 Production models (art track)
**a. MAP-Design.md first** (template: `templates/MAP-Design.md`). Lock these before any model is made:
- The style: Stud, Cartoon or Low-poly, from the `building` skill's guides (`references/style-classic-stud.md`, `style-cartoon.md`, `style-low-poly.md`).
- The lighting recipe, tried in the real map: screenshots of the same views under 2–3 options, the owner picks, then restore anything not chosen.
- The palette: 3-step ramps baked into **one shared palette texture** that every mesh UV-maps into.
- **Perf budgets** and a **modular kit** (walls, floors, cliffs, fences, trims on one grid) so pieces repeat instead of being one-offs.
- The model list, taken from the Placeholder count.

**b. Vertical slice.** One zone, usually the spawn, at final quality in every discipline: production models, final lighting, its tag scripts, a first pass of its UI, placeholder sounds and effects. The owner plays and approves it before mass production; a style mistake found here costs one zone instead of forty models.

**c. Produce** with `blender-builder` (the `blender-modeling` skill) and upload through Open Cloud (`references/persistent-meshes.md`). From 5.2 on, Studio part-builds and the `mesh` tool are for blockout only: the owner judged Studio-built props poor.
- Swap blockout for production in place (`references/art-swap.md`): keep tags and attributes, set `Placeholder = false`, archive the old model in `ServerStorage.Assets.Unused.Old<Name>`, and record the ids in `models/asset-ids.md`.
- Walkable track can stay as simple parts for exact collision, restyled by MAP-Design. Its trims and decor become meshes.
- Test on mobile: Studio's device emulator, then a real phone.

### 5.3 Model scripts: one tag, one component
- Shared behaviour lives in one component per CollectionService tag (`SpinRide`, `Bobber`, `Door`), configured by attributes (`Rpm`, `SpinAxis`, `Amplitude`). Never put a copy of a script inside each model.
- Cosmetic motion runs on the client. Motion that moves collisions runs on the server, or on clients synced to `workspace:GetServerTimeNow()`.
- Write the components after the systems plan (5.4) fixes the tag and attribute contract.
- Find copies (`script run`; zero groups means pass):
```lua
local SERVICES = { "Workspace", "ReplicatedStorage", "ReplicatedFirst", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer" }
local groups = {}
for _, name in SERVICES do
	for _, s in game:GetService(name):GetDescendants() do
		if s:IsA("LuaSourceContainer") and not s:GetFullName():find("%.Unused%.") then
			local list = groups[s.Source] or {}
			table.insert(list, s:GetFullName())
			groups[s.Source] = list
		end
	end
end
local copies = {}
for _, list in groups do
	if #list > 1 then table.insert(copies, { count = #list, example = list[1] }) end
end
return copies
```

### 5.4 Systems plan → 5.5 review → implement (systems track)
- Starts right after the 5.1 gate, in parallel with the art track.
- The plan (`SYSTEMS.md`) covers:
  - services and their start order: a small lifecycle loader that runs every `Init`, then every `Start`;
  - the data schema: Gaxia `Data` (ProfileStore inside), with a version number and migrations;
  - the remote contract: name, payload, rate limit and server-side validation for each;
  - the tag and attribute contract;
  - the libraries: Gaxia packages, mandatory (`script install_gaxia`; its `Data` wraps ProfileStore, and it bundles Signal, Promise, Trove and ZonePlus). Name the Gaxia package each system uses. For a job Gaxia doesn't cover, name the general half that goes into Gaxia and what stays in the game (`gaxia-packages/references/add-to-gaxia.md`).
- Animations that change gameplay (stun, slide, knockback, landing) are designed here, because their timing is gameplay.
- **5.5 review:** a separate agent with a fresh context reviews the plan against the pillars, server authority, data safety, performance and the scripting skill's rules. Fix what it finds, then implement with `roblox-scripter`: one `playtest run` smoke test, `script lint`, then the owner plays the systems milestone.
  - Public displays: list every input path of each shown list (a seed read from a log or DataStore at server start, live pushes, cross-server messages) and check that all of them apply the same truth filter. The obby redeem board filtered its live pushes but not its start-up seed, so admin tags such as "[UNAUTHORIZED]" showed after every restart (2026-11-09).

### 5.6–5.8 UI
- **5.6 Structure** (`ui build mode="structure"`):
  - every screen: the HUD, a custom top bar, inventory, custom leaderstats, shop, results and settings;
  - every state: empty, loading, error;
  - position, size and layout on phone, tablet and desktop;
  - the flow between screens, what each animation should do, and how the controller scripts are split.
  - Gate: `ui lint screens=["all"]` is clean and the owner approves the wireframes.
- **5.7 UI-Design.md** (template: `templates/UI-Design.md`): palette tokens, type scale, corner radius, strokes, spacing scale, icons, button states, motion tokens and UI sounds. It becomes the StyleSheet in `ReplicatedStorage.Design`.
- **5.8 Build** from UI-Design.md (the `ui-kit` and `ui-design` skills). Run `ui lint` and take screenshots on phone, tablet and desktop; the owner signs off.

### 5.9 Animation: which tool for which motion
| Motion | Made in | Why |
|---|---|---|
| Characters and creatures: the game's own run, jump, fall, land, swim and idle set; NPCs; emotes | **Blender**: a rig with R15 bone names (`blender_animation armature template=r15`), keyed in the Graph Editor with IK and constraints | Far better tools than Studio's Animation Editor |
| Moving obstacles and platforms | **Code**: TweenService or constraints (Hinge, Prismatic), as tag components (5.3) | A skinned animation moves the look, not the collision; the server owns the timing |
| UI | **Code**: TweenService with UI-Design.md's motion tokens | Durations and easing stay consistent |

From Blender to Studio:
1. Name the bones after the R15 parts (HumanoidRootPart, LowerTorso, UpperTorso, Head, LeftUpperArm, …). Characters face −Y in Blender.
2. Export with `blender_export export format=fbx animation=true`.
3. The owner imports it by hand: Animation Editor → pick the rig → ⋯ → Import → From FBX Animation. The keys arrive baked on every frame, so finish the easing in Blender first.
4. Publish with `animation publish` (Open Cloud; ask first) and record the id.
5. Key rotations only, except on the root, and test on at least 3 body types (blocky R15, Rthro, slim). Position keys break on other proportions.
6. When hitbox fairness matters, the game's pack replaces players' own: set the `Animate` script's ids on spawn.

### 5.10 VFX and SFX
Replace the prototype's placeholders: SoundGroups (Music, SFX, UI, Ambience), sounds checked with `audio preview`, effects tuned to the style and synced to animation markers. Budget: Rate × Lifetime adds up to about 300 live particles or fewer in a phone view (`references/race-level-design.md`).

## Which check proves what
| Claim | Proof |
|---|---|
| Nothing floats, z-fights or clips; paths are walkable | `build lint paths=[zone] goals=[…]` |
| It makes sense | The 6 plausibility questions and audits (`references/plausibility.md`) |
| It looks good | The `building` rubric (`references/review-rubric.md`) from screenshots in 3 views |
| It fits the perf budget | Triangles from the `.glb` × instances, RenderFidelity, CastShadow, particles (`references/race-level-design.md`) |
| The art backlog is done | Placeholder count = 0 |
| No copied scripts | The copies check returns nothing |
| The UI works on every screen | `ui lint screens=["all"]` |
| Remotes and data are safe | `script lint`, then the 5.5 review |
| It's fun | Only the owner's playtest |
