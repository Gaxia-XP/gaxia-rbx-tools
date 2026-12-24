# Network simulation in a playtest

Load when the user asks to test on a slow or lossy connection ("simulate 4G", "add 200 ms ping", "make it laggy"), or reports something that often comes from latency: input that answers late, hits that don't count, long joins, rubber-banding, errors only on phones.

## 1. The six settings

Studio's network simulator is six numbers on `settings().Network`, the same ones the Device Simulator toolbar's network popover edits:

- `InboundNetworkMinDelayMs`, `InboundNetworkJitterMs`, `InboundNetworkLossPercent`: server → client.
- `OutboundNetworkMinDelayMs`, `OutboundNetworkJitterMs`, `OutboundNetworkLossPercent`: client → server.

Facts:
1. They need plugin security: read and write them with `script run`. They are global to Studio, so values set in Edit apply to the next playtest.
2. Delay and jitter are milliseconds, from 0 to a cap of **500** on builds where the flags `NetworkSimulationParameterizedRanges` and `NetworkSimulationDelayJitterCap500ms` are both on, **1000** otherwise (`settings():GetFFlag(name)` inside `pcall`; a missing flag errors and counts as off).
3. Loss is a **percent from 0 to 0.5**: `0.5` drops one packet in 200, not half of them. 30% loss is impossible here.
4. Out-of-range writes are clamped silently. Check every request against the ranges first and tell the user what can't be done ("the simulator stops at 0.5% loss; apply 0.5%?") instead of quietly applying the clamped value.
5. Values are stored as 32-bit floats: `0.3` reads back as `0.30000001…`. Show two decimals and compare with a tolerance (1e-4).
6. Shaping applies only to a playtest connection (Play, or a Team Test), live, from the next packet. Editing, including a Team Create editing session, is never shaped.
7. The values **persist** across Studio restarts and across places (local Studio settings, not the place file). A place can be shaped already from an earlier session: always read them first.
8. There is no bandwidth limit, and asset downloads and HTTP requests are not slowed. Only latency, jitter and loss.
9. Presets the user saved in the toolbar can't be read from code. Ask them to select it and press Apply (then read the values), or to type the numbers.

Toolbar presets (in / out, as delay ms / jitter ms / loss %):
- Current Device (off): all 0.
- Ideal Fiber (LAN): 8/0/0 · 8/0/0.
- Wired Broadband: 25/3/0 · 25/3/0.
- Home Wi-Fi: 30/12/0.2 · 30/15/0.3.
- Standard Mobile (4G/LTE): 45/20/0.4 · 55/30/0.5.
- Bad Connection (3G): 150/70/0.5 · 180/90/0.5.

"Mobile" or "phone" means 4G; "bad", "slow" or "laggy" means 3G. A number with no direction ("add 300 ms") goes both ways; "300 ms inbound" only that way. An unknown preset name: ask for its values.

## 2. Read, apply, restore

Read the current values (and the cap) before anything else, and keep them as the **starting values**:

```luau
-- script run (Edit): the current simulation values and this Studio's delay cap.
const KNOBS = {
	"InboundNetworkMinDelayMs", "InboundNetworkJitterMs", "InboundNetworkLossPercent",
	"OutboundNetworkMinDelayMs", "OutboundNetworkJitterMs", "OutboundNetworkLossPercent",
}

local function flagOn(name: string): boolean
	const ok, on = pcall(function()
		return settings():GetFFlag(name)
	end)
	return ok and on == true
end

const network = settings().Network :: any
const current: { [string]: number } = {}
for _, knob in KNOBS do
	current[knob] = network[knob]
end
const bothFlags = flagOn("NetworkSimulationParameterizedRanges") and flagOn("NetworkSimulationDelayJitterCap500ms")
return { values = current, delayCapMs = if bothFlags then 500 else 1000 }
```

Apply (the same call restores the starting values, or clears with all zeros):

```luau
-- script run (Edit): write the values, then read each back. Bad Connection (3G) here.
const TARGET: { [string]: number } = {
	InboundNetworkMinDelayMs = 150, InboundNetworkJitterMs = 70, InboundNetworkLossPercent = 0.5,
	OutboundNetworkMinDelayMs = 180, OutboundNetworkJitterMs = 90, OutboundNetworkLossPercent = 0.5,
}

const network = settings().Network :: any
const clamped: { string } = {}
for knob, value in TARGET do
	network[knob] = value
	const stored = network[knob] :: number
	if math.abs(stored - value) > 1e-4 then -- more than float rounding: the engine clamped it
		table.insert(clamped, `{knob} stored as {stored}`)
	end
end
return if #clamped == 0 then "applied" else table.concat(clamped, "; ")
```

**Ending.** The values outlive the session, so never leave them changed silently:
- After a measuring session, stop the test and ask: restore the starting values (offer this first when they weren't 0), clear to 0, or keep the last preset. Until the user answers, change nothing and say what is applied now.
- When the user's request was only "apply 4G", it stays applied: say so, and that "reset" clears it.
- "Reset", "turn it off" → write zeros at once. "Restore", "put it back" → the starting values. Read back after either.

## 3. Measuring with gaxia-rbx-tools

Plan: baseline under Ideal Fiber, then the preset that matches the report (default Bad Connection), with the same probe. Check `studio who` first: no test running, the user isn't playing.

**Round trip of a server-validated action.** One `playtest run`: the server `code` makes an echo remote, the `client_code` times trips through it. Both exist only during the test, so nothing is left in the place.

```luau
--!strict
-- playtest run `code` (server): an echo remote for the client's probe.
const ReplicatedStorage = game:GetService("ReplicatedStorage")

const probe = Instance.new("RemoteEvent")
probe.Name = "MCPNetProbe"
probe.OnServerEvent:Connect(function(player: Player, trial: unknown)
	probe:FireClient(player, trial, workspace:GetServerTimeNow()) -- echo with the server clock
end)
probe.Parent = ReplicatedStorage
return "echo ready"
```

```luau
--!strict
-- playtest run `client_code` (client_timeout_s 30): 10 round trips through the echo.
const Players = game:GetService("Players")
const ReplicatedStorage = game:GetService("ReplicatedStorage")

const TRIALS = 10
const GAP = 0.25 -- seconds between trials
const probe = ReplicatedStorage:WaitForChild("MCPNetProbe", 10) :: RemoteEvent?
if not probe then
	return "no echo remote: the server code didn't run"
end

const sentAt: { number } = table.create(TRIALS, 0)
const sentServerTime: { number } = table.create(TRIALS, 0)
const roundTrips: { number } = table.create(TRIALS)
const upTrips: { number } = table.create(TRIALS)
const connection = probe.OnClientEvent:Connect(function(trial: number, serverTime: number)
	roundTrips[#roundTrips + 1] = (os.clock() - sentAt[trial]) * 1000
	upTrips[#upTrips + 1] = (serverTime - sentServerTime[trial]) * 1000 -- an estimate: two clocks
end)

task.wait(2) -- let the connection settle
for trial = 1, TRIALS do
	sentServerTime[trial] = workspace:GetServerTimeNow()
	sentAt[trial] = os.clock()
	probe:FireServer(trial)
	task.wait(GAP)
end
task.wait(2) -- the last echoes
connection:Disconnect()

table.sort(roundTrips)
table.sort(upTrips)
local function median(list: { number }): number
	return if #list > 0 then list[(#list + 1) // 2] else -1
end
return string.format("round trip median %.0f ms, worst %.0f ms, %d of %d came back; client to server about %.0f ms; GetNetworkPing %.0f ms",
	median(roundTrips), roundTrips[#roundTrips] or -1, #roundTrips, TRIALS, median(upTrips),
	(Players.LocalPlayer :: Player):GetNetworkPing() * 1000)
```

- That round trip is the least any server-validated action (buy, open, hit confirm) can take; the game's own handlers add to it.
- Times within one side (`os.clock`) are exact to about one frame. Splits across client and server use `workspace:GetServerTimeNow()` and are **estimates**. Differences under one frame (~16 ms at 60 FPS) mean nothing.
- Studio's own ping stat (`Stats.PerformanceStats.Ping`) needs plugin security and reads -1 from a LocalScript, so `client_code` can't use it.

**The game's own action.** In `client_code`, trigger the real input (the button's handler, or the remote the game fires) and time until the value the server changes shows on the client (a leaderstat, an attribute, a label's text), checking once per `RenderStepped`. Measure the instant local feedback too, if the game has some: the gap between the two is the lag players feel. Make every trial repeatable (enough currency, cooldowns over).

**Movement.** In `client_code`, move the character with `Humanoid:Move` for about 1.5 s and record its position every frame with `workspace:GetServerTimeNow()`; the server `code` records the same character's position on its side. Compare:
- input → client moves: should stay 1–3 frames under every preset (the client predicts its own character); if it grows with the delay, movement waits for the server;
- input → server sees the move ≈ the one-way delay plus a physics buffer: server hit checks, triggers and anti-cheat act that late;
- the gap between the two traces, in studs, is about WalkSpeed × lag (16 studs/s × 0.3 s ≈ 5 studs): how far server-side checks are off;
- a position that jumps on the client, or an offset that stays after stopping, is the server correcting the player (rubber-banding).

**Join time.** Shaping slows joining's round trips, not downloads: compare the time to the game's "ready" moment (loading screen gone, HUD shown) under baseline and preset.

**Console.** After each shaped run, the run's `errors` or `playtest console channels=["Error","Warning"]`: `attempt to index nil`, `Infinite yield possible`, remote queue warnings.

`playtest run` drives one player. Player-versus-player lag (both players' delays add up) needs Studio's multi-client test, which the user starts.

## 4. Symptom → cause in code → fix

Read the scripts the symptom points to and tie the cause to a measured number.

- **Late feedback after input** (double clicks, duplicate purchases). Look for UI, sound or animation changed only in `OnClientEvent`, after `InvokeServer` returns, or on a replicated value, and controls with no pending state. Fix: instant local feedback, then reconcile with the server's answer; disable or debounce while a request is in flight; a RemoteEvent instead of a waiting RemoteFunction when the client doesn't need the answer.
- **Hits not registering.** The server checks against where *it* sees the target, one divergence away from the attacker's screen. Look for server distance checks tighter than the measured gap (`(a - b).Magnitude < 4` against 5 studs measured), server raycasts from late positions, server `Touched` hitboxes on fast weapons. Fix: detect on the client and validate on the server with a tolerance at least the worst measured gap, or rewind targets by the attacker's ping.
- **Long joins.** Startup code that waits for the server one step at a time multiplies the round trip (10 chained `InvokeServer` × 400 ms = 4 s). Look in ReplicatedFirst and startup scripts for chained `InvokeServer`, `WaitForChild` chains, data asked piece by piece. Fix: one batched request or data pushed by the server (attributes, values on the player), independent requests in parallel, let the player in while the rest loads.
- **Rubber-banding.** The server overwrites a position the client predicted. Look for server code setting character CFrames or calling `PivotTo`, speed or teleport checks with tight thresholds (latency bunches movement updates), `SetNetworkOwner` changes. Fix: thresholds that tolerate the measured lag, correct only real violations, stable ownership for vehicles and physics parts.
- **Errors only on slow connections.** Client code indexes instances that haven't replicated yet, or a startup request races the server's setup. Fix: `WaitForChild` with a timeout for replicated instances, handle late data, one "ready" signal instead of timing.

## 5. Report

- The values applied (read back), and the cap when it mattered.
- **Measured** numbers next to the baseline: round trip, client → server estimate, the game action, movement gaps. The configured in + out delay is a theory, never "measured".
- The cause in code (script and line) with the number that proves it, and the proposed fix. Apply a fix only after the user agrees, then measure again.
- What is applied now, and the restore / clear / keep question (§2).
