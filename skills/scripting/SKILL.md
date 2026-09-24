---
name: scripting
description: Luau scripting for Roblox games - where scripts run, client/server architecture, RemoteEvent contracts and validation, module structure, code standards (--!strict, typed functions), data persistence with DataStores, performance patterns, and the write → check → playtest loop with the script and playtest tools. Use for gameplay systems, controllers, and any code; the roblox-scripter and roblox-ui agents preload it.
user-invocable: false
---

# Scripting

Code is done when it runs where it should, trusts nothing from the client, follows the standards below, and a playtest proves it.

## 1. Where scripts run

| Location | Type | Runs |
|---|---|---|
| `ServerScriptService` | Script | server; game logic, data, validation |
| `ServerScriptService.Services` | ModuleScript | server services required by a bootstrap Script |
| `ReplicatedStorage.Modules` | ModuleScript | shared code (config, types, pure helpers) |
| `ReplicatedStorage.Events` | RemoteEvent / RemoteFunction / UnreliableRemoteEvent | client ↔ server messages |
| `StarterPlayer.StarterPlayerScripts` | LocalScript | each client, once |
| `StarterPlayer.StarterCharacterScripts` | LocalScript | each client, every spawn |
| `StarterGui.<Gui>` | LocalScript | the UI's controller |
| `StarterPack` / Tools | Script + LocalScript | tool logic |
| `ReplicatedFirst` | LocalScript | loading screens only |

`script write` warns when a script sits where it won't run (a LocalScript in ServerScriptService, a Script in ReplicatedStorage). Fix every such warning.

## 2. Architecture

- **The server decides.** Currency, damage, inventory, cooldowns, and win conditions live on the server. The client sends *intent* ("I pressed attack"), never results ("I dealt 50 damage").
- **Contracts first.** RemoteEvent names, argument lists, tags, and attributes come from the plan's Contracts; create the Events folder and remotes before the code that uses them (`instance create`).
- **Tags and attributes over hard-coded paths.** Builders tag gameplay objects (`Coin`, `KillBrick`); code does `CollectionService:GetTagged("Coin")` plus `GetInstanceAddedSignal` for ones that appear later. Tunables live in attributes (`part:GetAttribute("Damage")`).
- **One bootstrap per side.** A single server Script requires the service modules and calls `init()`; a single client LocalScript does the same for controllers. No logic spread over dozens of tiny scripts.
- **Events, not polling.** `Touched`, `Changed`, `GetPropertyChangedSignal`, `AttributeChanged`, `Heartbeat` only for real per-frame work.

## 3. Code standards

```luau
--!strict
-- ============================================================
-- CoinService (ModuleScript)
-- Location : ServerScriptService/Services
-- Purpose  : Awards coins for touching tagged coins, once per coin per player.
-- ============================================================

-- Services
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")

-- Constants
local COIN_TAG: string = "Coin"
local RESPAWN_SECONDS: number = 10

-- Types
export type CoinService = { init: () -> () }

local CoinService = {} :: CoinService

-- ── Private ─────────────────────────────────────────────────

local function award(player: Player, coin: BasePart): ()
	local value = coin:GetAttribute("Value")
	local amount = if type(value) == "number" then value else 1
	local stats = player:FindFirstChild("leaderstats")
	local coins = stats and stats:FindFirstChild("Coins") :: IntValue?
	if coins then
		coins.Value += amount
	end
end

-- ── Public ──────────────────────────────────────────────────

function CoinService.init(): ()
	for _, coin in CollectionService:GetTagged(COIN_TAG) do
		-- wire each coin...
	end
end

return CoinService
```

- `--!strict`, a header, typed functions, `SCREAMING_SNAKE_CASE` constants, `-- ── Section ──` separators past ~50 lines.
- `game:GetService`, never `game.X`. `task.wait/spawn/delay`, never the deprecated globals. String interpolation over `..`.
- Generalized iteration (`for _, p in Players:GetPlayers()`). `WaitForChild` on the client for things that replicate in.
- Comments explain *why*.

## 4. Security (anti-exploit)

Every `OnServerEvent` / `OnServerInvoke` validates:
1. **Types** of every argument (`typeof(x) == "Instance" and x:IsA("BasePart")`, `type(n) == "number" and n == n`).
2. **Ranges** (amount 1–100, index within the list).
3. **State**: the player owns the thing, has the currency, is alive, is in range (`(hrp.Position - target.Position).Magnitude < 12`).
4. **Rate**: a per-player cooldown table; drop requests that come too fast.

Never trust client-side positions, prices, damage, or timers. Don't use RemoteFunctions server → client (a client can hang the server).

## 5. Data (DataStores)

- Load on `PlayerAdded`, save on `PlayerRemoving` and in `game:BindToClose` (loop over players, `task.wait` for the saves).
- Wrap every call in `pcall`, retry with backoff, and never overwrite good data with defaults after a failed load (mark the session as unloaded instead).
- `UpdateAsync` over `SetAsync` when values can race. Keep one key per player (`"Player_" .. userId`) with a versioned table.
- DataStores work in Studio only when the place is published and "Studio Access to API Services" is on; otherwise code must degrade gracefully (warn once, keep playing).
- Never `require` DataStore modules from `script run` (Edit mode): it hangs. Test them with `playtest run`.

## 6. Performance

- Debounce touches (`if debounce[player] then return end`), disconnect connections you no longer need, `Destroy()` what you create.
- No `while true do` without a yield; prefer events. Per-frame work on the client (`RunService.RenderStepped` only for camera/visuals).
- Cache `GetService` and frequently used instances at the top; avoid `FindFirstChild` chains in hot loops.
- Replicate less: send ids, not whole tables; use `UnreliableRemoteEvent` for cosmetic high-frequency updates.

## 7. The loop: find → write → check → run

1. **Find** existing code: `explore grep pattern=…`, then `explore read_script` at those lines. Never overwrite a script you haven't read.
2. **Write**: `script write items=[{path, source, type}]` creates or replaces several scripts in one undo step; `script edit path=… edits=[{find, replace}]` changes part of a long script and returns the lines around the edit. Both refuse code with syntax errors (the error comes back with the offending lines) and warn about misplaced scripts and deprecated calls.
3. **Check** risky snippets first with `script check source=…`.
4. **Run**: `playtest run code=…` with assertions that return a one-line summary:

```luau
local Players = game:GetService("Players")
local player = Players:GetPlayers()[1] or Players.PlayerAdded:Wait()
local stats = player:WaitForChild("leaderstats", 5)
assert(stats, "leaderstats missing")
local coins = stats:FindFirstChild("Coins") :: IntValue
assert(coins, "Coins missing")
local before = coins.Value
local coin = workspace.Gameplay.Collectibles:FindFirstChildWhichIsA("BasePart")
assert(coin, "no coin")
local hrp = (player.Character or player.CharacterAdded:Wait()):WaitForChild("HumanoidRootPart") :: BasePart
hrp.CFrame = coin.CFrame -- arrange; the Tester verifies real input separately
task.wait(0.5)
return `coins {before} -> {coins.Value}`
```

   Read `success`, `value`, and `errors`; `playtest console channels=["Error","Warning"]` for anything else. Keep `timeout` tight (5–15 s).
5. **Fix and rerun** until clean. If other agents are editing the same Studio, don't start Play: hand the test code back instead.

`script run` (Edit mode) is for one-off setup or inspection; `return` values come back as JSON.

## 8. Done checklist

- [ ] Scripts sit where they run; no `script write` warnings left.
- [ ] Remotes, tags, and attributes match the Contracts exactly.
- [ ] Every server handler validates types, ranges, state, and rate.
- [ ] DataStore calls wrapped, retried, and saved on leave and shutdown.
- [ ] A `playtest run` smoke test passed; its summary is in the report.
