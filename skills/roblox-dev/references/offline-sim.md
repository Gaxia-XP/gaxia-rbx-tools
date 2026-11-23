# Offline simulation of a game service (Lune)

Run the **real** service file outside Studio, with mocked Roblox APIs and virtual time. First used on 2026-11-16 (obby-for-robux, three mini game services): it found races that reading the code did not (two warps of one player in flight, a warp that landed after GO, a countdown called off while its only player was being warped back), and it proved a lag-tolerant server check with numbers before the owner played once.

## When to use it

- **Play is not allowed**: the owner is in the live game. Studio Play loads the real save and the session lock kicks the live client (check `Get-Process RobloxPlayerBeta` first).
- **Timing matters**: a race needs hundreds of offsets and both scheduler orders, not one Play run.
- **2+ players** are needed and only one tester exists.
- **A numeric claim** needs proof ("honest players are never flagged", "the last one is always the only winner").

It does not replace the owner's Play test (see Limits).

## Set-up

- Lune 0.11.1 parses `const`: `~/.rokit/tool-storage/lune-org/lune/0.11.1/lune.exe run <file>`. Older Lune (0.10.5) does not.
- `require("@lune/roblox")` gives real `Vector3`, `CFrame`, `Color3` and `Enum`. Lune has no `Random`: bring a small seeded generator with `NextInteger` and `NextNumber`.
- Read the sources from the project's script mirror (`src/`), and keep a copy of each file from before the fix: the old file is part of every test.
- Write harnesses in the scratchpad, never in the project.

## The kit

Frames of `1 / fps` seconds. `fps = 128` is a binary fraction, so every time value is exact. `task.wait(n)` resumes on the first frame at which `n` seconds have passed, like the engine's Heartbeat wait. Tested: the self-test at its end finds the early-clear race of a toy service.

```lua
local luau = require("@lune/luau")
local roblox = require("@lune/roblox")

--- lifo = true resumes tasks that are due in the same frame in reverse order.
local function newWorld(fps: number, lifo: boolean?)
	local W = { frame = 0, queue = {}, seq = 0, errors = {}, calls = {} }
	local function now(): number
		return W.frame / fps
	end
	local function frames(seconds: number?): number
		return math.max(1, math.ceil((seconds or 0) * fps - 1e-9))
	end
	local function push(due: number, co: thread, args)
		W.seq += 1
		table.insert(W.queue, { due = due, seq = W.seq, co = co, args = args })
	end
	local function resume(co: thread, ...)
		local ok, err = coroutine.resume(co, ...)
		if not ok then
			table.insert(W.errors, { t = now(), err = tostring(err) })
		end
	end
	local task = {}
	function task.wait(seconds: number?): number
		local start = W.frame
		push(W.frame + frames(seconds), coroutine.running(), nil)
		coroutine.yield()
		return (W.frame - start) / fps
	end
	function task.spawn(f, ...)
		local co = if type(f) == "thread" then f else coroutine.create(f)
		resume(co, ...)
		return co
	end
	function task.defer(f, ...)
		local co = coroutine.create(f)
		push(W.frame, co, table.pack(...))
		return co
	end
	function task.delay(seconds: number?, f, ...)
		local co = coroutine.create(f)
		push(W.frame + frames(seconds), co, table.pack(...))
		return co
	end
	function W.step()
		W.frame += 1
		while true do
			local due, rest = {}, {}
			for _, item in W.queue do
				table.insert(if item.due <= W.frame then due else rest, item)
			end
			if #due == 0 then
				break
			end
			W.queue = rest
			table.sort(due, function(a, b)
				if a.due ~= b.due then
					return a.due < b.due
				end
				return if lifo then a.seq > b.seq else a.seq < b.seq
			end)
			for _, item in due do
				if item.args then
					resume(item.co, table.unpack(item.args, 1, item.args.n))
				else
					resume(item.co)
				end
			end
		end
	end
	function W.advance(seconds: number)
		for _ = 1, math.ceil(seconds * fps - 1e-9) do
			W.step()
		end
	end
	function W.record(kind: string, data)
		table.insert(W.calls, { t = now(), kind = kind, data = data })
	end
	W.now, W.task = now, task
	return W
end

--- Loads real source text as a ModuleScript would run it. Lune adds the standard globals.
local function loadModule(W, source: string, name: string, globals, modules)
	local env = {
		task = W.task,
		os = { clock = function(): number
			return 5000 + W.now() -- another origin than the server time, on purpose
		end },
		require = function(token)
			return modules[token] or error(`no mock for a module required by {name}`)
		end,
		Vector3 = roblox.Vector3,
		CFrame = roblox.CFrame,
		Color3 = roblox.Color3,
		Enum = roblox.Enum,
		warn = function(...)
			W.record("warn", table.concat({ ... }, " "))
		end,
	}
	for key, value in globals do -- game, workspace, script, Random, typeof
		env[key] = value
	end
	return luau.load(source, { debugName = name, environment = env })()
end
```

## Rules for the harness

1. **Mock the engine, never the game.** The harness gives a scheduler, instances with attributes (`FindFirstChild`, `WaitForChild`, `GetAttribute`, `SetAttribute`, `IsA`, `GetChildren`), a `Players` service with `GetPlayers` and a `PlayerRemoving` signal, players with `Character`, `Parent` and attributes, and `workspace:GetServerTimeNow()`. No line of the service's logic is copied.
2. **Other services are stubs that record.** `Pay`, `Warp`, `SessionLog.event`, `Notify`: each writes one record with the virtual time. Every check reads these records and the table the service returned.
3. **Model every call that yields.** A warp is a stream wait of 0 to 5 s that then moves the player, returns false, throws, or moves and "does not hold". Port the real function's order of steps exactly, and port it again when that function changes.
4. **Scripted players** move through a frame callback: stand, fall into the pit at t, leave the server at t, die at t.
5. **The old file must fail.** Run the copy from before the fix through the same scenario. A scenario that passes on both files proves nothing.
6. **Sweep the races.** Both scheduler orders (fifo, lifo), 100 to 200 start offsets across the tick period, and frame jitter. The 2 s delay against the 10 Hz tick was lost in 2 to 66 of 400 runs depending on the order.
7. **Fuzz with invariants**, 1,000+ random games: never two warps of one player in flight, no player moved while playing, nothing left in a table for a player who left, the service back in Idle. Then **mutate the source** (remove the guard) and see the invariant fail: an invariant that cannot fail checks nothing.
8. **One function only**: cut it out of the file by its text and load it with its upvalues as arguments. For a server check of replicated players, feed it the player as the server sees them: the true position `delay` seconds ago, sampled at the tick rate.

## Limits (the owner's Play test still covers these)

- No physics or collision: where a character stands is scripted.
- No replication or streaming: the stream wait is a number you pick.
- No client UI, no camera, no input.
- The mock's order of same-frame tasks is a model. Run both orders and trust only what holds in both.

## Agents

One simulation agent and one reviewer per service, plus one reviewer across the services. Give each the before copies, the diff, and the owner's decisions (so they are not reported as defects). After the fixes, run a second, smaller round on the fix itself: the first round's fixes had several minor findings of their own.

- Tell every agent to copy the files it needs into a frozen folder first and to report their hashes: other sessions export the mirror again during a long run (files vanish for a moment, unrelated files change).
- Ask for the report in the structured result. A subagent may write scripts and their outputs, but not a report file.
- From the second round on, list what is known and left open on purpose, or every agent reports it again.
- Stop when a round finds nothing inside the lines it was asked to check.
