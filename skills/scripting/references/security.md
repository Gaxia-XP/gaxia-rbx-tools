# Security: exploit traps and the code audit

Load when writing a remote handler that moves currency, items, damage or position; when the user asks for a security, exploit or code review; or before a system ships.

> Adapted from [roblox-dev](https://github.com/ivar-anon/roblox-dev) by ivar-anon (MIT); see THIRD_PARTY_NOTICES.md.

The scripting skill §4 sets the rules (validate types, ranges, state and rate in every handler; never trust client positions, prices, damage or timers; no server-to-client RemoteFunctions) and shows a validated handler; `script lint` checks handlers against R1–R9. This file adds the traps behind those rules, a burst-friendly rate limiter, and an audit checklist the scripter runs. Roblox's Server Authority feature (server-run physics and movement) is covered in `server-authority.md`, not here.

## 1. What an exploiter controls

- Their whole client: every LocalScript and ModuleScript that replicates to them, readable and changeable.
- Every RemoteEvent and RemoteFunction they can see, fired as often as they like with any arguments.
- Their own character's physics: position, speed, flight, teleports.
- Everything replicated is public: code in `ReplicatedStorage`, `ReplicatedFirst`, `StarterGui`, `StarterPlayer`; every remote name; every attribute and Value object. Never put secrets, server-only prices, admin lists or privileged checks there.
- Client-side anti-cheat slows casual cheaters only. Security exists only on the server.

## 2. The guard order in a handler

Each step returns early, with no error and no reply to the client (an error tells an exploiter what you check). Log a counter if you want telemetry.

1. **Rate**: per player, per remote (§4).
2. **Type** of every argument, before anything reads it.
3. **Range**: finite, whole where it must be, inside its bounds.
4. **Permission**: the thing exists, and this player may act on it (owns it, unlocked it, is on the right team).
5. **Plausibility**: from server state only: the price from the server's catalog, the balance from the server's profile, distance from the server's view of the character, the target still alive and unclaimed. Re-check inside the handler, not only in the UI that fired it.
6. **Change state**, then send the result.

## 3. Argument traps

- `NaN` is a number and fails every comparison, so `x < 1` and `x > 100` are both false for it. Reject it with `x ~= x`.
- `math.huge` and `-math.huge` pass type checks and some range checks. `x % 1 ~= 0` rejects infinities and fractions at once.
- A string can be empty or huge. Bound its length before storing or showing it, and filter player text with `TextService` before others see it.
- A table argument loses its metatable and can have any keys, sparse arrays, or nested tables built to be slow. Prefer scalar arguments; when a table is needed, read only known fields and type-check each one (`strict-typing.md` §2).
- An `Instance` argument can be any instance the client can see, or one already destroyed (its `Parent` is nil). Check its class with `IsA`, that it sits where it should (`IsDescendantOf`), and that this player may act on it.
- Indexing an argument before its type check (`target.Name` on a number) throws and kills that handler call. Type-check first.
- Never let the client choose the outcome: damage dealt, reward earned, kill confirmed, price paid, place teleported to. The server computes each from its own data. Look weapon stats up by item id on the server, never from a Tool the client passed.

## 4. A rate limiter that allows bursts

The cooldown in the scripting skill's example allows one call per window. A token bucket allows a short burst (a fast double-click) and then a steady rate. The name contains "RateLimit" so `script lint` recognizes the call as a rate check.

```luau
--!strict
const Players = game:GetService("Players")

type Bucket = { tokens: number, updated: number }

-- player -> remote name -> bucket; cleared when the player leaves
const buckets: { [Player]: { [string]: Bucket } } = {}

--- True when `player` may call `remote` now: up to `burst` calls at once, refilled at
--- `perSecond`. O(1); allocates only on a player's first call to each remote.
local function withinRateLimit(player: Player, remote: string, perSecond: number, burst: number): boolean
	const now = os.clock()
	const byRemote = buckets[player] or {}
	buckets[player] = byRemote
	const bucket = byRemote[remote] or { tokens = burst, updated = now }
	byRemote[remote] = bucket
	bucket.tokens = math.min(burst, bucket.tokens + (now - bucket.updated) * perSecond)
	bucket.updated = now
	if bucket.tokens < 1 then
		return false
	end
	bucket.tokens -= 1
	return true
end

Players.PlayerRemoving:Connect(function(player: Player)
	buckets[player] = nil
end)

return withinRateLimit
```

Call it as the first line of each handler: `if not withinRateLimit(player, "BuyItem", 3, 5) then return end`.

Players who trip the limit hundreds of times are worth logging. Don't ban on rate alone: lag and client retry loops trip it too.

## 5. Privileged remotes and test hooks

- Admin and debug remotes (`GiveCoins`, `SetStage`, `ResetData`) check a server-side list of UserIds (or group rank read on the server) inside the handler. Hiding a button is not a check.
- Test hooks exist only in Studio: the server creates or connects them only when `RunService:IsStudio()` is true, and never ships them connected in a live server.
- `OnServerInvoke` needs the same guards as an event, and its return value is a data channel: return only what this player may see.
- For a question the server must ask a client, use two RemoteEvents and a server-side timeout (the scripting skill §4 bans `InvokeClient`).

## 6. Movement exploits

The client simulates its own character (unless the place uses Server Authority, see `server-authority.md`), so speed, fly and teleport cheats can't be prevented, only detected and bounded:

- Sample each `HumanoidRootPart.Position` on the server every so often. Flag a move longer than the top legal speed times the time passed, plus a margin, and skip moves the server caused (its own teleports, knockback, launch pads).
- Act on evidence that builds up over several samples, never one. Move the player back before any punishment.
- Gate everything valuable by server-side distance and state checks (§2 step 5). Then flying gains the cheater nothing that counts.

## 7. The code audit (run by the roblox-scripter)

Use this when asked to review or audit the place's code, after writing a system, or before a release. It reads only; fixes come after the user picks them.

**Scope, in this order:** remote handlers → data and receipts → per-frame code (`Heartbeat`, `RenderStepped`, loops) → everything else. For "review X", scope to X and what it requires.

**Steps**
1. `script lint` (all rule families) for the scope. Note `unresolved_remotes`, `skipped` and `summary.truncated`: those handlers were not checked and need reading by hand.
2. `explore grep` for the risky calls: `OnServerEvent`, `OnServerInvoke`, `InvokeClient`, `SetAsync`, `GetAsync`, `BindToClose`, `ProcessReceipt`, `while true`, `RenderStepped`, `_G`, `Instance.new("RemoteEvent")`.
3. `explore read_script` each hit, at its lines.
4. Walk the four checklists below.
5. Report (format below). Offer to fix Critical and High findings first, in order; change only what the user picks, then `script lint` and one `playtest run` to confirm.

**Security** (each is a finding when true)
- S1. A handler uses an argument before checking its type, or a number with no NaN, infinity, whole-number or range check.
- S2. The client decides an outcome: damage, reward, price, kill, destination.
- S3. A world interaction has no server-side distance or ownership check, or checks state only in the UI.
- S4. A remote that grants or costs something has no rate limit.
- S5. `InvokeClient` is used for anything the server waits on.
- S6. Secrets, prices the server trusts, or admin lists live in a replicated container.
- S7. An admin or test remote is gated only by hidden UI, or stays connected outside Studio.

**Data** (details in `datastores.md` §6)
- D-a. DataStore calls without `pcall` and retry; read-then-write with `GetAsync` + `SetAsync`; no `BindToClose`.
- D-b. No session lock (dupe risk).
- D-c. A failed load starts the player on defaults that get saved (Critical: wipes real data).
- D-d. Instances or Roblox types saved; arrays that grow forever; no schema version.
- Purchases: audit `ProcessReceipt` with `receipts.md`.

**Performance and memory** (rules in the scripting skill §3.2)
- P1. A `Connect` inside `PlayerAdded`, `CharacterAdded` or a per-instance loop with no disconnect path; a table keyed by Player or Instance never cleared.
- P2. Allocation or remote fires every frame; server-side tweens on world objects.
- P3. A polling loop where an event exists.
- P4. Client code that assumes a streamed instance exists (a direct `workspace.A.B` chain with no `WaitForChild` or nil check) under StreamingEnabled (`streaming.md`).

**Types and correctness** (`strict-typing.md`)
- T1. A new script without `--!strict` (an old one is Low).
- T2. A `::` cast standing in for a real check; `any` in a public signature.
- T3. An optional (`FindFirstChild`, `.Character`) indexed without narrowing.
- T4. A forward-declared function assigned with `local function` (it stays nil).

**Severity**
- **Critical**: exploitable for currency, items or progress, or loses saved data.
- **High**: a leak, or a crash or stall under load.
- **Medium**: a correctness risk or a type hole.
- **Low**: style and maintenance.

**Report**: a table sorted by severity: `# | Severity | Script:line | Finding | How it fails | Fix`. "How it fails" is concrete: what an exploiter sends, what data is lost, what leaks.

**Honesty rules**
- Report only what the code you read shows. No "might be a problem" padding.
- When a finding depends on code you haven't read (a validation wrapper elsewhere), say so and name the script you'd need.
- `script lint` finding nothing is not proof of safety; a short or empty table for clean code is a good result, so say "clean under this lens" in one line.
