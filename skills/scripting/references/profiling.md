# Profiling frame time

Load when there is a real complaint about frame rate ("stutters at X", "lag on phone", spikes when something spawns), or to measure hot code before and after an optimization. Don't profile by habit.

First rule out the network: a hitch can be latency, not frame time (`studio-tools/references/network-simulator.md`, and check its six settings are 0 before calling a profile clean). For memory growth use `debugging.md` §4; for draw calls and triangles, `building/references/scene-health.md`.

## 1. Cheapest first

1. `playtest profile duration=10` during a running test: FPS and memory over the stretch. Enough to say "it drops to 35 FPS when the boss spawns".
2. Frame times from the player's client, in one `playtest run` (spikes and percentiles, not only an average):

```luau
--!strict
-- playtest run `client_code` (set client_timeout_s to 15): frame times on the player's client.
const RunService = game:GetService("RunService")

const SECONDS = 5
const SPIKE_MS = 50 -- a frame this long is a visible hitch

task.wait(3) -- let the game finish loading first
const frames: { number } = table.create(SECONDS * 120)
const started = os.clock()
while os.clock() - started < SECONDS do
	frames[#frames + 1] = RunService.RenderStepped:Wait() * 1000
end
table.sort(frames)
local spikes = 0
for _, ms in frames do
	if ms >= SPIKE_MS then
		spikes += 1
	end
end
const n = #frames
return string.format("%d frames: median %.1f ms, p95 %.1f ms, worst %.1f ms, %d at %d ms or more",
	n, frames[n // 2 + 1], frames[math.ceil(n * 0.95)], frames[n], spikes, SPIKE_MS)
```

   Drive the slow moment at the same time (`code` spawns the boss, or the client walks to the busy area). Studio runs the client, the server and the editor in one process, so compare numbers from the same machine before and after a change, never against a phone.
3. Named scopes and the MicroProfiler (below) only when you need to know *which code* takes the time.

## 2. Name your hot code

```luau
--!strict
const RunService = game:GetService("RunService")

const enemies: { BasePart } = {}

local function stepEnemies(dt: number): ()
	for i = 1, #enemies do
		const enemy = enemies[i]
		enemy.CFrame += enemy.CFrame.LookVector * (8 * dt)
	end
end

RunService.Heartbeat:Connect(function(dt: number)
	debug.profilebegin("EnemyAI.step") -- shows under this name in the MicroProfiler
	stepEnemies(dt)
	debug.profileend()
end)
```

- The label is a constant string: building it per frame allocates, and every distinct label is a separate timer.
- Every `profilebegin` has exactly one `profileend` on every path. Wrapping a call (as above) keeps early returns inside the function from unbalancing it.
- Without labels, all script time shows as one generic script entry. Labelled scopes keep their names.
- Remove scopes you added only for one investigation; keep the ones on permanently hot loops (they cost little).

## 3. What a capture holds

- **Frames**: each has an id that counts up and an absolute id (the real frame number). A jump in absolute ids is a stitch, where capture was paused and resumed. Give both ids when you point the user at a frame.
- **Timers (scopes)**: engine scopes plus your `debug.profilebegin` ones (present once they ran). Names come from Roblox's tag table: `https://create.roblox.com/docs/performance-optimization/microprofiler/tag-table.md`.
- **Groups**: Physics, Scripts, Network, Render and so on.
- **Threads**: one timeline per OS thread, plus a GPU entry that isn't an OS thread (absent or empty on some platforms).
- **Counters**: one value per frame, in a tree, for memory by category (for example the Luau heap under a `Luau/heap` node), allocations and object counts.
- The profiler keeps at most 256 recent frames, fewer when its buffers fill.

## 4. Reading it right

1. Separate spikes from the steady state. One 600 ms stall wrecks an average: report the median and p95, and list spikes on their own with what ran in them.
2. Scope times include their children. Sum leaves, not parents.
3. The same scope on several threads in one frame has three different totals: the wall span from first start to last end, the time any of them was active, and the sum of all threads' time (which can exceed the frame). Group totals are work volume, not frame length; for "what made the frame long", follow the longest chain on the main thread.
4. A scope that crosses a frame boundary belongs to every frame it overlaps, in proportion. Don't charge all of it to the frame where it ended.
5. GPU timestamps have their own origin and scale: never subtract a CPU time from a GPU time. A frame's GPU start and end can be wrong (even end before start); trust the runs of back-to-back GPU scopes instead, or skip those frames.
6. "GPU-bound" is decided from the GPU thread's scopes. A GPU frame time close to the CPU frame time alone doesn't prove it.

## 5. Reading captures from code (LibMP)

Roblox's LibMP module exposes everything the MicroProfiler shows. Facts for when the user wants a scripted analysis:
- In Studio it is loaded by the string require `@rbx/LibMP`. The gaxia-rbx-tools guard refuses that require as `remote_code` (checked 2026-10-17): tell the user what it is and use it only after they agree. In a game it must be a ModuleScript added to the place (releases at `github.com/Roblox/libmp`).
- `LibMP.Control`: `SetFrameLimit(n)` (max 256; set it before reading, since the game may have set a low one; changing it clears the counters' history), `EnableProfiler(bool)`, `EnableCapture(bool)` (false pauses), `ShowUI(bool)` (Studio only), `CaptureToBufferSync()` → a buffer of the frames held now.
- `LibMP.Session.OpenFromBuffer(buf)` opens a frozen copy: use it from `script run`, not the live data, which changes under you. A dump saved from the profiler's menu (`.gprx`) opens with the same library outside Roblox.
- `Fetch…` methods return plain copied tables; `Get…` return views that the **next** `Get…` or `Fetch…` call invalidates (arrays from `Get…` persist until disposed). Prefer `Fetch…`.
- Sessions, iterators and arrays need `Dispose()`; a growing `LibMP.GetMemUsed()` means something wasn't disposed.
- Lookups: `FindCounterId(mask)` (`*` one level, `**` any depth, a trailing `$` for a leaf, a leading `/` from the root, `|` between alternatives), `FindTimerIds(mask, caseSensitive?)`, `FindThreadIds(mask)`. They are slow: call once and keep the ids.
- Times: `FetchGlobalDesc()` gives `TickToMsCpu` and `TickToMsGpu`; `FetchFrameDesc(id)` gives `TickStartCpu`, `TickEndCpu`, the GPU pair, `IsPaused`, `IsIncomplete`. `GetFrameIdMin()` / `GetFrameIdMax()` bound the range.
- Scopes come from `CreateLogIterator()`, configured with `TimerIds`, `ThreadIds`, `StartFrameId`, `EndFrameId`, `SkipEvents`, `EmitThreadFrameEnd`; `RewindTo(first, last)` then `Step()` until false. A range that starts exactly where the previous one ended keeps the scope stack; start one frame early to warm it up.
- Known gaps: per-instance scope labels aren't exposed, `TimerDesc.IsUserTimer` is always false, `GeneralInfo.PlatformInfoJson` is empty.
- Leave it as you found it: capture back on, frame limit and UI as before.

## 6. Report

What you measured and where (device or Studio, which moment), the numbers before and after, the scopes that took the time, and the change you propose. Measured numbers only: never present a guess as a measurement.
