# Scene health: draw calls, triangles, instances, memory

Load for a performance pass on a map ("lag on phone", before launch, after a big decoration pass), for draw call and triangle questions, and for memory or unparented-instance questions about a scene.

The tool is `SceneAnalysisService`. Run `skills/roblox-dev/references/scripts/scene_health.luau` with `script run`: it does every query below and returns one compact report. Don't copy its code; set its `SPOTS` (§3) and run it.

## 1. Facts about the service

- All six queries answer in **Edit** mode through `script run` (checked 2026-10-17), although Roblox's own guide says Play is required. In Edit they describe the place as built: nothing has run yet, so runtime memory and leaks need a running game (§6).
- Triangle and draw call numbers come from what the camera sees. One view is one sample: measure several (§3).
- Every result is a tree of `{ Name, Size?, Children? }` nodes; numbers are integers.

The six queries:
- **Instances**, `GetInstanceCompositionAsync()`: the total in `Size`, then categories (3D Objects, Physics, UI, Lights, Scripts, Audio, Animation, Particles, Textures and more) holding a count per class. It covers Workspace, Players, Lighting, MaterialService, ReplicatedFirst, ReplicatedStorage, ServerScriptService, ServerStorage, StarterGui, StarterPack, StarterPlayer, Teams, SoundService and TextChatService.
- **Rendering**, `GetTriangleCompositionAsync()`: `Sizes = { Triangles, Drawcalls }` for the frame, and one child per render pass with its own `Sizes`. Passes: Opaque, Transparent, Terrain, Grass, UI, Decal, Cloud, GenericPostProcess, SSAO, DOF, Particles, Sky, Shadows, Undefined. A pass at zero is left out.
- **Script memory**, `GetScriptMemoryAsync()`: total Luau VM bytes, then service → `ModuleScripts` or `Scripts` → one entry per script (dotted path, bytes). Entries that don't map to a script in the DataModel are dropped.
- **Leaks**, `GetUnparentedInstancesAsync()`: instances Luau still holds outside the DataModel, grouped by the script holding them (`(unknown)` when it can't be traced), then by class.
- **Animation memory**, `GetAnimationMemoryAsync()`: one entry per loaded clip (`Name` is the asset id, bytes, `Owners` lists the Animators with their paths), plus a `Not In DataModel` group.
- **Audio memory**, `GetAudioMemoryAsync()`: bytes per loaded audio asset, grouped by the parent of its Sound or AudioPlayer; an asset used under several parents lists its `Owners`. `Size = 0` means not loaded.

## 2. Budgets

- About **800k triangles and 600 draw calls** keep most devices at 60 FPS. That is a reference point, not a pass/fail line: ask the user's target (devices, frame rate) before calling anything too high.
- Leave the **Shadows** pass out of both totals: the engine drives it.
- Count the passes the creator controls: Opaque, Transparent, UI, Decal, Particles, Cloud, and the post-process ones. Terrain and Grass are reported apart; when Terrain is a large share, mention mesh-built ground as an option.
- One draw call costs the GPU about as much as 20k triangles, so draw calls are the bigger lever. Use the ratio to rank fixes; the user needs the numbers, not the ratio.
- Instances: about 0.5 KB each and about 10k per second to replicate on join. Around 50k instances means roughly 25 MB and a 5-second join; below that, don't bring it up.

## 3. Choosing the views (`SPOTS`)

`scene_health.luau` stands the camera at each spot at eye height (ground + 5.5), looks along the 4 compass headings, and keeps the view with the most draw calls. Busy spots:

```luau
--!strict
-- script run (Edit): the busiest ground spots, to paste into SPOTS in scene_health.luau.
const COARSE = 256 -- studs per cell for the first pass
const FINE = 64 -- studs per cell inside the busiest coarse cells
const COARSE_KEEP = 4
const SPOT_COUNT = 6

type Point = { x: number, y: number, z: number, weight: number }
type Cell = { weight: number, count: number, sumX: number, sumZ: number, minY: number }

-- MeshParts weigh 3, other parts 1: meshes usually carry more triangles.
const points: { Point } = {}
for _, d in workspace:GetDescendants() do
	if d:IsA("BasePart") and not d:IsA("Terrain") then
		const p = d.Position
		points[#points + 1] = { x = p.X, y = p.Y, z = p.Z, weight = if d:IsA("MeshPart") then 3 else 1 }
	end
end

local function cellKey(pt: Point, size: number): string
	return `{pt.x // size},{pt.z // size}`
end

local function bucket(size: number, keep: (Point) -> boolean): { [string]: Cell }
	const cells: { [string]: Cell } = {}
	for _, pt in points do
		if keep(pt) then
			const key = cellKey(pt, size)
			const cell: Cell = cells[key] or { weight = 0, count = 0, sumX = 0, sumZ = 0, minY = math.huge }
			cells[key] = cell
			cell.weight += pt.weight
			cell.count += 1
			cell.sumX += pt.x
			cell.sumZ += pt.z
			cell.minY = math.min(cell.minY, pt.y)
		end
	end
	return cells
end

local function heaviest(cells: { [string]: Cell }, n: number): { string }
	const keys: { string } = {}
	for key in cells do
		keys[#keys + 1] = key
	end
	table.sort(keys, function(a: string, b: string): boolean
		return cells[a].weight > cells[b].weight
	end)
	return table.move(keys, 1, math.min(n, #keys), 1, table.create(n))
end

const busy: { [string]: boolean } = {}
for _, key in heaviest(bucket(COARSE, function(): boolean return true end), COARSE_KEEP) do
	busy[key] = true
end
const fine = bucket(FINE, function(pt: Point): boolean
	return busy[cellKey(pt, COARSE)] == true
end)
const lines: { string } = {}
for _, key in heaviest(fine, SPOT_COUNT) do
	const c = fine[key]
	lines[#lines + 1] = string.format("Vector3.new(%d, %d, %d), -- %d parts",
		math.round(c.sumX / c.count), math.round(c.minY), math.round(c.sumZ / c.count), c.count)
end
return table.concat(lines, "\n")
```

- Part density doesn't always predict cost: a long sightline down a street can see more than a crowded corner. Add the spawn, the main hub and any long view the game has.
- The worst views are also the best screenshot spots for the user.
- The script moves the Edit camera and puts it back. Run it only while the user isn't working in that viewport, and never while they play.
- To show the user where a spot is: `view marker` (never saved with the place), then `view clear` before you report. Don't leave marker parts in Workspace.

## 4. From numbers to options

**Draw calls**
- MeshParts batch when Material, MaterialVariant and MeshId all match. Many unique combinations, or many used only once (the report's `singletons`), break batching: reuse MeshIds for similar props and consolidate MaterialVariants.
- Semi-transparent parts that are neither Glass nor carry a SurfaceAppearance cost extra: Glass suits windows, barriers and panels and batches; SurfaceAppearance alpha keeps a specific material.
- Each Decal and Texture adds draw calls. When it only changes the surface (wear, dirt, color variation), a MaterialVariant does the job inside batching.
- Fewer distinct base materials in view batch better.
- Many small parts in view: merge nearby ones, or use fewer, more detailed meshes.

**Triangles**
- Opaque is the main pass with many MeshParts: check mesh detail and level of detail. Opaque with many plain Parts: consolidate into meshes.
- Mention particles and UI only when they are a real share.

**Instances**: see §2; the parts budget for the whole map is in the building skill §8.

## 5. Memory in the report

- Script memory: the default player scripts (camera, controls) usually lead, which is normal. A large custom script is worth reading for caches that only grow, instances kept in tables, and long strings built up.
- Animation clips are loaded once per asset and shared: many owners on one clip is efficient. A clip stays in memory while any Animator holds it, so freeing it means removing the clip or cleaning up every Animator. Clips under `Not In DataModel` belong to Animators outside the game tree: leftovers worth tracing.
- Audio assets are shared the same way and free only when no Sound or AudioPlayer uses them. A very large single asset can be a shorter loop or a lower sample rate.

## 6. Unparented instances (leaks)

- A few (under 5) light ones, like BindableEvents, values and Animations held by the default player scripts, are normal.
- Over 50, or Parts, MeshParts or Frames piling up under one script, deserve a look. `(unknown)` holders are harder to trace; say so.
- Leaks happen while the game runs, so an Edit-mode count is close to zero by nature. A runtime count needs the query inside a running test: from the plugin's play-session copy (`studio list` → `studio_target`) or, if the service answers game scripts, inside `playtest run`. Neither is verified: probe once with `pcall` and report what happened. Server-side leaks (Animators, parts) only show from the server.
- Read each holder script (`explore read_script`) for: `Parent = nil` instead of `Destroy()`, `Touched` closures that capture their part, caches that only grow, temporary Animators on the server, clones never destroyed.
- Propose the smallest fix (usually a `Destroy()` call) and apply it only after the user agrees; when it isn't clear the instance is unintended, say so. Then measure again and show the count before and after.

## 7. Report

1. The worst view: where, which heading, draw calls and triangles without Shadows, the main passes.
2. The batching numbers (mesh combinations, singletons, transparent non-Glass parts, decals, base materials) and instances.
3. Memory highlights and unparented counts, with what is normal.
4. Options ranked by expected gain, each as a choice for the user, after asking their target when numbers are high.
5. Keep the numbers as a baseline for the next pass.
