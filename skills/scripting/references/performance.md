# Performance patterns

Patterns behind the code rules in the scripting skill (§3.2). Each one is a complete snippet you can adapt. Hot code is anything that runs per frame, per projectile, per player per tick, or over many instances.

## Measuring

Measure before optimizing anything non-trivial, and after, with the same test.

- **Micro-benchmarks** (pure Luau), with Gaxia when the place has it:

  ```luau
  --!strict
  const ReplicatedStorage = game:GetService("ReplicatedStorage")
  const Gaxia = require(ReplicatedStorage.Gaxia_Packages.init)

  const COUNT = 10_000
  const result = Gaxia.Bench.Compare({
  	label = "grow",
  	fn = function()
  		const t = {}
  		for i = 1, COUNT do
  			t[i] = i
  		end
  	end,
  }, {
  	label = "table.create",
  	fn = function()
  		const t = table.create(COUNT)
  		for i = 1, COUNT do
  			t[i] = i
  		end
  	end,
  }, 200)
  print(`{result.faster} wins by {result.ratio}x`)
  ```

  Without Gaxia, time a loop yourself:

  ```luau
  --!strict
  --- Average milliseconds per call of `fn` over `iterations` runs (after one warm-up call).
  local function bench(fn: () -> (), iterations: number): number
  	fn()
  	const start = os.clock()
  	for _ = 1, iterations do
  		fn()
  	end
  	return (os.clock() - start) * 1000 / iterations
  end

  print(bench(function()
  	local _ = table.create(1000, 0)
  end, 500))
  ```

  Run benchmarks with `script run` (pure code) or inside `playtest run` (code that needs a running game).
- **Frame cost** in a running game: wrap hot code in `debug.profilebegin("CoinSpinner.step")` … `debug.profileend()` so it shows up by name in the MicroProfiler, and read FPS and memory with `playtest profile`.
- **Memory**: `playtest profile` before and after spawning 100 of the thing; the difference per thing should be what you expect.

## Sized tables and records

```luau
--!strict
export type Enemy = { id: number, health: number, speed: number, target: Model? }

--- Builds `count` enemies. The array is sized once, and each record is one literal,
--- so the compiler allocates its fields in one go.
local function spawnEnemies(count: number): { Enemy }
	const enemies = table.create(count)
	for i = 1, count do
		enemies[i] = { id = i, health = 100, speed = 16, target = nil }
	end
	return enemies
end

const ORIGIN = table.freeze({ 0, 0, 0 }) -- shared read-only data: pass it around, never copy it
print(#spawnEnemies(3), ORIGIN[1])
```

## Reuse instead of re-creating

```luau
--!strict
-- One RaycastParams for every scan, and one scratch array reused by every call.
const params = RaycastParams.new()
params.FilterType = Enum.RaycastFilterType.Exclude
const hits: { RaycastResult } = table.create(16)

--- Casts from each origin and returns the hits. The returned array is reused by the
--- next call: read it right away, or `table.clone` it to keep it.
local function scan(origins: { Vector3 }, direction: Vector3, ignore: { Instance }): { RaycastResult }
	params.FilterDescendantsInstances = ignore
	table.clear(hits)
	for _, origin in origins do
		const hit = workspace:Raycast(origin, direction, params)
		if hit then
			hits[#hits + 1] = hit
		end
	end
	return hits
end

print(#scan({ Vector3.new(0, 50, 0) }, Vector3.new(0, -100, 0), {}))
```

## Pools

Instances that are created and destroyed often (projectiles, hit effects, damage numbers) come from a pool.

```luau
--!strict
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const Gaxia = require(ReplicatedStorage.Gaxia_Packages.init)

const PARKED = CFrame.new(0, 10_000, 0) -- far above the map; parts wait here between uses
const bulletTemplate = ReplicatedStorage.Templates.Bullet :: BasePart
const effects = workspace:WaitForChild("Effects")

const bullets = Gaxia.Pool.new(function(): any
	const bullet = bulletTemplate:Clone()
	bullet.Anchored = true
	bullet.CFrame = PARKED
	bullet.Parent = effects -- parented once; moving it later is cheaper than re-parenting
	return bullet
end, function(bullet: any): ()
	(bullet :: BasePart).CFrame = PARKED
end)
bullets.PreWarm(32) -- the first burst doesn't pay for creation

--- Shows a bullet at `at` for `seconds`, then returns it to the pool.
local function flash(at: CFrame, seconds: number): ()
	const bullet = bullets.Get() :: BasePart
	bullet.CFrame = at
	task.delay(seconds, bullets.Return, bullet) -- passes the argument: no closure per call
end

flash(CFrame.new(0, 5, 0), 0.5)
```

Without Gaxia, rotate through a few pre-made instances. Sounds work well this way:

```luau
--!strict
const ReplicatedStorage = game:GetService("ReplicatedStorage")

const VOICES = 4 -- how many hits can overlap
const template = ReplicatedStorage.Sounds.Hit :: Sound
const holder = workspace:WaitForChild("Arena") :: BasePart
const voices: { Sound } = table.create(VOICES)
for i = 1, VOICES do
	const sound = template:Clone()
	sound.Parent = holder
	voices[i] = sound
end
local nextVoice = 1

--- Plays the hit sound on the next free voice, with a small pitch change. Allocates nothing.
local function playHit(): ()
	const sound = voices[nextVoice]
	nextVoice = nextVoice % VOICES + 1
	sound.PlaybackSpeed = 0.95 + math.random() * 0.1
	sound:Play()
end

playHit()
```

## Spreading work over frames

```luau
--!strict
const BUDGET = 0.002 -- seconds of work per frame

--- Calls `work` on every item, yielding whenever this frame's budget is used up.
local function forEachSliced<T>(items: { T }, work: (T) -> ()): ()
	local start = os.clock()
	for i = 1, #items do
		work(items[i])
		if os.clock() - start > BUDGET then
			task.wait()
			start = os.clock()
		end
	end
end

forEachSliced(workspace:GetChildren(), function(child: Instance)
	child:SetAttribute("Scanned", true)
end)
```

## Buffers

A 256 × 256 height map as a buffer takes 64 KB. As a table of 65,536 numbers it takes about 1 MB (16 bytes per slot), and the collector has to scan it.

```luau
--!strict
const WIDTH, DEPTH = 256, 256
const heights = buffer.create(WIDTH * DEPTH) -- one byte per cell, 0-255

--- Stores the height (0-255) of cell (x, z); both are 0-based.
local function setHeight(x: number, z: number, height: number): ()
	buffer.writeu8(heights, z * WIDTH + x, height)
end

--- Returns the height of cell (x, z).
local function getHeight(x: number, z: number): number
	return buffer.readu8(heights, z * WIDTH + x)
end

setHeight(10, 20, 42)
print(getHeight(10, 20), DEPTH)
```

Pack frequent network updates into one buffer (remotes send buffers compactly):

```luau
--!strict
const ReplicatedStorage = game:GetService("ReplicatedStorage")

const RECORD = 14 -- u16 id + 3 × f32 position
const EnemyPositions = ReplicatedStorage.Events.EnemyPositions :: UnreliableRemoteEvent

--- Packs ids and positions into one message: 14 bytes per enemy.
local function pack(ids: { number }, positions: { Vector3 }): buffer
	const count = #ids
	const message = buffer.create(count * RECORD)
	for i = 1, count do
		const offset = (i - 1) * RECORD
		const position = positions[i]
		buffer.writeu16(message, offset, ids[i])
		buffer.writef32(message, offset + 2, position.X)
		buffer.writef32(message, offset + 6, position.Y)
		buffer.writef32(message, offset + 10, position.Z)
	end
	return message
end

--- Reads a packed message back; `apply` gets each id and position.
local function unpack(message: buffer, apply: (id: number, position: Vector3) -> ()): ()
	for offset = 0, buffer.len(message) - RECORD, RECORD do
		apply(buffer.readu16(message, offset), Vector3.new(
			buffer.readf32(message, offset + 2),
			buffer.readf32(message, offset + 6),
			buffer.readf32(message, offset + 10)
		))
	end
end

EnemyPositions:FireAllClients(pack({ 1, 2 }, { Vector3.zero, Vector3.one }))
unpack(pack({ 7 }, { Vector3.one }), function(id: number, position: Vector3)
	print(id, position)
end)
```

## Parallel Luau

For heavy, independent work: put the worker Script under an `Actor`, send it a large batch, compute in parallel, and write to the DataModel only after `task.synchronize()`.

```luau
--!strict
-- ServerScriptService/Vision/Worker1 (Actor) › See (Script). Clone the Actor for more workers.
const actor = script:GetActor()
assert(actor, "See must sit under an Actor")

const params = RaycastParams.new()
params.FilterType = Enum.RaycastFilterType.Exclude

actor:BindToMessageParallel("Check", function(npcs: { Instance }, target: BasePart)
	-- Parallel phase: raycasts and math only, no writes to the DataModel.
	params.FilterDescendantsInstances = npcs -- the batch itself: NPCs don't block each other
	const visible = table.create(#npcs, false)
	for i, npc in npcs do
		const head = npc:FindFirstChild("Head") :: BasePart?
		if head then
			const hit = workspace:Raycast(head.Position, target.Position - head.Position, params)
			visible[i] = hit ~= nil and hit.Instance == target
		end
	end
	task.synchronize() -- serial phase: writes are safe now
	for i, npc in npcs do
		npc:SetAttribute("SeesTarget", visible[i])
	end
end)
```

The dispatcher splits the NPCs into one batch per worker and sends each batch with `actor:SendMessage("Check", batch, target)`. Arguments are copied into the worker, so send a few large batches rather than many small ones.

## Cleanup

```luau
--!strict
const Players = game:GetService("Players")
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const RunService = game:GetService("RunService")
const Gaxia = require(ReplicatedStorage.Gaxia_Packages.init)

-- Weak keys: an entry disappears once its character is gone.
const lastHitAt: { [Model]: number } = setmetatable({}, { __mode = "k" }) :: any

Players.PlayerAdded:Connect(function(player: Player)
	player.CharacterAdded:Connect(function(character: Model)
		const trove = Gaxia.Trove.new()
		trove:AttachToInstance(character) -- cleans everything below when the character goes
		trove:Connect(RunService.Heartbeat, function()
			lastHitAt[character] = lastHitAt[character] or 0
		end)
	end)
end)
```
