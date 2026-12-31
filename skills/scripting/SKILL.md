---
name: scripting
description: Luau scripting for Roblox games - where scripts run, client/server architecture, the code rules (typed APIs and doc comments for autocomplete; performance first - const, sized tables, reuse and pooling, buffers, Parallel Luau, Gaxia packages; performance proposals for the user's existing code), RemoteEvent validation, DataStores, and the write → check → playtest loop. Use for gameplay systems, controllers, and any code that ships in a game; the scripter, UI, animator, and FX agents preload it.
user-invocable: false
---

# Scripting

Code is done when it runs where it should, trusts nothing from the client, follows the standards below, and a playtest proves it.

**References, loaded only when the task needs them** (`references/`):

| Load | When |
|---|---|
| `performance.md` | hot code, pools, buffers, Parallel Luau, measuring (§3.2) |
| `strict-typing.md` | `--!strict` errors, typing a module's API, generics and type packs |
| `architecture.md` | starting a project or a new system, where code should live, a new-system checklist |
| `security.md` | auditing remotes and server trust (§4 is the short form) |
| `server-authority.md` | the game uses or moves to Server Authority (`AuthorityMode = Server`); mispredictions, rollbacks, doubled effects |
| `datastores.md` | data persistence beyond §5: session locking, migrations, ordered stores, limits |
| `receipts.md` | auditing Developer Product receipts, "paid but got nothing" or "got it twice", before a launch |
| `streaming.md` | StreamingEnabled is on or coming; client code touching Workspace; server code moving characters; pop-in or nil-on-client bugs |
| `input-actions.md` | controls, keybinds, gamepad or touch support, remapping, or converting ContextActionService / UserInputService code |
| `dash.md` | a dash, lunge or dodge: `Gaxia.Dash`, or a ready module where the place's Gaxia lacks it; uneven distance, late start, the character hops at a wall |
| `live-config-and-analytics.md` | values that change without a restart, A/B tests, adding or auditing analytics |
| `permissions-and-open-cloud.md` | before an upload, publish, product change, DataStore, MemoryStore or HTTP call; on any 401, 403, scope or capability error |
| `unit-tests.md` | unit tests asked for, or pure logic changed (economy math, curves, drop tables, validation) |
| `debugging.md` | the code and console can't explain a bug (timing, fast-changing state, locals at an error: `playtest debug`), or memory grows over a long session |
| `profiling.md` | a real frame-rate complaint, or hot code to measure before and after an optimization |
| `engine-docs.md` | you need an exact API name, signature or limit, or Studio says "not a valid member" |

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
- **An attack deals its damage at the contact.** Anything that flies (arrow, bullet, spell, potion) hurts, slows or burns its target when it reaches it, never when it is fired; a sword, claw or punch when the swing touches, never at the click or on entering the attack range. The server waits out the flight, or the wind-up and swing, that the client draws: `audio-vfx/references/projectile-hits.md` parts 1 and 3.
- **Contracts first.** RemoteEvent names, argument lists, tags, and attributes come from the plan's Contracts; create the Events folder and remotes before the code that uses them (`instance create`).
- **Tags and attributes over hard-coded paths.** Builders tag gameplay objects (`Coin`, `KillBrick`); code does `CollectionService:GetTagged("Coin")` plus `GetInstanceAddedSignal` for ones that appear later. Tunables live in attributes (`part:GetAttribute("Damage")`).
- **One bootstrap per side.** A single server Script requires the service modules and calls `init()`; a single client LocalScript does the same for controllers. No logic spread over dozens of tiny scripts.
- **Require by path.** `require(script.Parent.Util)`, `require(ReplicatedStorage.Shared.Util)`, a loop over `:GetChildren()`, or a `./` / `@self` string. A require by asset id, or by a number, `.Value`, attribute or parameter that could hold one, is refused as `remote_code` (studio-tools §14), and so is `loadstring`; `LoadAsset` and `GetObjects` are refused as `asset_fetch` (insert assets with `asset insert`).
- **Events, not polling.** `Touched`, `Changed`, `GetPropertyChangedSignal`, `AttributeChanged`, `Heartbeat` only for real per-frame work.

## 3. Code rules

Every script that ships in the user's game follows these rules. They rank: **correct and secure → fast and lean → easy to read**. Performance beats readability; types and comments carry the readability. One-off `script run` code (setup, inspection) only has to be correct.

### 3.1 Types and comments: autocomplete and understanding

- `--!strict` in every script. Annotate every function's parameters and return type, and give every data table a type (`type Enemy = { health: number, target: Model? }`) so Studio autocompletes its fields.
- A ModuleScript returns a typed table and `export type`s what callers use. No `any` in a public signature: it switches autocomplete off. Cast with `::` only where an engine API returns a wider type.
- A header on every script: name, location, purpose, public API, and cost when it matters.
- A `---` doc comment above every public function and exported type: what it does, its parameters, what it returns, and its cost ("O(n) over active enemies; allocates nothing").
- Inline comments say *why*, above all where an optimization makes the code less obvious (`-- one params object reused by every raycast`).
- Descriptive names (`remainingAmmo`, not `ra`); short names only for loop indices and math.

### 3.2 Performance: speed and memory

Hot code (per frame, per projectile, per player per tick, loops over many instances) gets optimized hard; the cheap habits apply everywhere. Measure before and after anything non-trivial (`references/performance.md` → Measuring).

**Declarations**
- `const` for every binding that is never reassigned: services, cached instances, config values, frozen tables, the module table. The compiler rejects a reassignment, so the binding can't change by mistake. It runs no faster than a `local` that is never reassigned (Luau folds constant values for both); the gain is safety and intent. `local` only for what changes. If `script write` reports a syntax error at `const`, that Studio build predates it: use `local` for that script.
- Cache what costs a lookup: services, instances found by path, `FindFirstChild` results, attributes read every frame. Don't cache builtins (`math.floor`, `table.insert`): Luau resolves and fast-calls them already.

**Allocation and memory**
- Size tables once: `table.create(n)` when the count is known (`table.create(n, 0)` to fill), and build a record with one literal holding all its fields: `const enemy = { health = 100, target = nil }`, not `{}` followed by `enemy.health = 100`. The literal is sized for its fields up front, so the table never grows and rehashes while it is filled. Never reserve "just in case" capacity.
- Reuse instead of re-creating: `table.clear` a scratch table and refill it; create `RaycastParams`, `OverlapParams`, and `TweenInfo` once per configuration; pool instances and effects that are created often (Gaxia `Pool`, or pre-cloned instances you rotate through).
- Share, don't copy: pass references to read-only data, `table.freeze` it so sharing is safe, and copy (`table.clone`) only data you mutate.
- Nothing allocates in hot paths: no closures, varargs, temporary tables, string building, or `Instance.new`/`Clone` per frame. `Vector3` math allocates nothing; `CFrame` math does.
- `buffer` for large or dense data: grids, voxel maps, replays, packed network messages, save blobs, sized exactly with `buffer.create(bytes)`. Many booleans (hundreds or more: visited cells, unlocked items, per-tile flags) pack one bit each, 0 = false and 1 = true, read and written with `bit32`; numbers go in the smallest type that holds their range (`writeu8`, `writei16`, `writef32`); strings go in with `buffer.writestring` behind a length. Not for single values or small records: one boolean, number, or string is cheapest as a plain value, and a buffer adds its own allocation and a read call per access.
- Clean up: each `Connect` has a `Disconnect`, each created instance a `Destroy`, per-player and per-round state is cleared on leave and round end (Gaxia `Trove` groups this). Caches keyed by instances use weak keys (`setmetatable({}, { __mode = "k" })`).
- Build long strings with `table.concat` or a `buffer`, not `..` in a loop.

**CPU**
- Events, not polling. One `Heartbeat` connection updating an array of objects, not a connection per object; move many parts with one `workspace:BulkMoveTo`.
- Debounce `Touched` per player; never `while true do` without a yield. `RenderStepped` only for the camera and visuals that must update before the frame renders (it delays the frame); `Heartbeat` for the rest.
- Early-out before expensive calls; compare squared distances (`d:Dot(d) < r * r`).
- Spread big jobs over frames with a time budget (about 2 ms per frame) instead of freezing one frame.
- Math-heavy hot modules: `--!native` (native code that uses your type annotations) and `--!optimize 2`; keep them only where a measurement shows a gain, since native code costs memory.
- Parallel Luau for heavy, independent work (many NPC paths, terrain generation, large raycast batches): scripts under an `Actor`, `task.desynchronize()` for the computation, `task.synchronize()` before writing to the DataModel, `SharedTable` for shared data. Messaging between actors has a cost, so give each one a large chunk of work.

**Engine and network**
- New instances: set properties first, `Parent` last. Turn off what a part doesn't use (`CanTouch`, `CanQuery`, `CanCollide`, `CastShadow`).
- Find things by tag (`CollectionService`), not by scanning `GetDescendants()`; use spatial queries (`GetPartBoundsInRadius`, `Raycast`) instead of distance loops over everything.
- Send less over remotes: small payloads (ids, numbers, packed buffers), only what changed, throttled; `UnreliableRemoteEvent` for frequent cosmetic updates.

Patterns with code for each rule: `references/performance.md` (sized tables, reuse, pools, one update loop, time slicing, buffers, network packing, Parallel Luau, measuring).

### 3.3 Libraries: Gaxia packages, always

Two mandatory rules (their full text: the `gaxia-packages` skill, "The two rules"; load it before the first script, with its playbooks and API): **Gaxia Packages is the main library of every game**, and **a reusable system it lacks is added to it**. A plan or brief that doesn't name Gaxia doesn't change that.

- **Install before the first script:** `script install_gaxia`. It changes nothing when the place already has the bundled version; on `GAXIA_PRESENT` use the Gaxia that is there (old places may still have it as `Gaxia_Packages`) and replace it only when the user says so.
- **Require exactly:** `const Gaxia = require(game:GetService("ReplicatedStorage").__GaxPkgs)` (any side); `const GaxiaServer = require(game:GetService("ServerStorage").__GaxPkgs_Server)` (server), or the same through a `const ReplicatedStorage = game:GetService("ReplicatedStorage")` alias declared above. No `.init`, no `:: any`.
- **Gaxia for every job it covers:** `Signal`, `Trove` (cleanup), `Promise`, `Pool` (object pooling), `Scheduler` (`After`, `Every`, `Debounce`, `Throttle`), `Spring` (`Spring.Bouncy` overshoots, for squash and wobble), `Raycaster`, `Net` (remotes), `Serializer`, `Bench`, `Perf`; on the client `Dash`, `Effects` (`ShowWord` floating words, `ShowLanding` a ring where something lands), `Sound` (music with its own volume and speed per track); on the server `Data` (player data), `Economy`, `Cooldown`, `VFX` (pooled effects), `SFX`, `Monetization`, and the rest of `playbooks/api/INDEX.md`. Search the index before writing a helper; use only names it lists.
- **No second library and no hand-rolled copy** of something Gaxia has: no other Signal, Promise, cleanup, pool, data store wrapper, or `ProcessReceipt`. Gaxia already bundles ZonePlus, ProfileStore and sleitnick's and evaera's libraries behind its own API.
- **A job Gaxia doesn't cover:** write it in two halves, a general module that knows nothing of this game and the game's own rules that call it. The general half then goes into Gaxia Packages: `gaxia-packages/references/add-to-gaxia.md` says what belongs there and how. It may be a well-known open-source library: pin the version, check its license allows the use, and read its code before the first Play (free models and packages have hidden backdoors in the past). Say in your report which systems you wrote or added, each library's version, and which of them go into Gaxia.
- **Only the user's own words** let you write without it. `GAXIA_MISSING` from `script write` means that the place has none: install it, or with those words `script install_gaxia skip="<their words>"`, and say so in the report. A game that already has its own code or framework without Gaxia: fix it as it is, and ask the user before you add a new system.

### 3.4 Improving the user's existing code

When you read the user's code and spot a clear performance win (allocation in a hot loop, polling, a connection per object, an O(n²) scan, remote spam, a leak), don't rewrite it unasked and don't stay silent. Finish your task, then add **Performance proposals** to your report, one line each: where (path and line), what's slow, the fix, the expected gain (measured when you can), and the risk. The orchestrator asks the user; refactor only what they approve, keep behavior identical, and measure before and after.

### 3.5 Example

```luau
--!strict
--!optimize 2
-- ============================================================
-- CoinSpinner (ModuleScript)
-- Location : ReplicatedStorage/Modules/CoinSpinner
-- Purpose  : Spins and bobs every part tagged "Coin", on each client.
-- API      : CoinSpinner.start() · CoinSpinner.stop()
-- Cost     : one Heartbeat connection and one BulkMoveTo per frame for all coins;
--            the per-frame work creates only the coins' CFrames.
-- ============================================================

const CollectionService = game:GetService("CollectionService")
const RunService        = game:GetService("RunService")

const COIN_TAG   = "Coin"
const SPIN_RATE  = math.rad(90) -- radians per second
const BOB_HEIGHT = 0.4 -- studs
const BOB_SPEED  = math.pi -- radians per second: one bob every 2 s

--- Public API of this module.
export type CoinSpinner = {
	--- Starts animating every tagged coin, including coins tagged later. Safe to call twice.
	start: () -> (),
	--- Stops animating and puts every coin back where it started.
	stop: () -> (),
}

-- Parallel arrays: BulkMoveTo takes one list of parts and one of CFrames.
local parts: { BasePart } = {}
local rests: { CFrame } = {}
local targets: { CFrame } = {}
const indexOf: { [BasePart]: number } = {}
const connections: { RBXScriptConnection } = table.create(3)
local elapsed = 0

local function track(instance: Instance): ()
	if not instance:IsA("BasePart") or indexOf[instance] then
		return
	end
	const n = #parts + 1
	parts[n] = instance
	rests[n] = instance.CFrame
	targets[n] = instance.CFrame
	indexOf[instance] = n
end

-- Swap-remove: O(1), no shifting.
local function untrack(instance: Instance): ()
	const i = indexOf[instance :: BasePart]
	if not i then
		return
	end
	const last = #parts
	if i ~= last then
		parts[i], rests[i], targets[i] = parts[last], rests[last], targets[last]
		indexOf[parts[i]] = i
	end
	parts[last], rests[last], targets[last] = nil, nil, nil
	indexOf[instance :: BasePart] = nil
end

local function step(dt: number): ()
	elapsed += dt
	const spin = CFrame.Angles(0, elapsed * SPIN_RATE, 0)
	const bob = Vector3.yAxis * (math.sin(elapsed * BOB_SPEED) * BOB_HEIGHT)
	for i = 1, #parts do
		targets[i] = (rests[i] + bob) * spin
	end
	workspace:BulkMoveTo(parts, targets, Enum.BulkMoveMode.FireCFrameChanged)
end

const CoinSpinner: CoinSpinner = {
	start = function(): ()
		if #connections > 0 then
			return
		end
		const tagged = CollectionService:GetTagged(COIN_TAG)
		parts, rests, targets = table.create(#tagged), table.create(#tagged), table.create(#tagged)
		for _, coin in tagged do
			track(coin)
		end
		connections[1] = CollectionService:GetInstanceAddedSignal(COIN_TAG):Connect(track)
		connections[2] = CollectionService:GetInstanceRemovedSignal(COIN_TAG):Connect(untrack)
		connections[3] = RunService.Heartbeat:Connect(step)
	end,
	stop = function(): ()
		for _, connection in connections do
			connection:Disconnect()
		end
		table.clear(connections)
		workspace:BulkMoveTo(parts, rests, Enum.BulkMoveMode.FireCFrameChanged)
		table.clear(parts)
		table.clear(rests)
		table.clear(targets)
		table.clear(indexOf)
	end,
}

return CoinSpinner
```

Layout: a block of related one-line declarations (services, `require`s, constants) is laid out as one shape, in one of two ways. Either align the `=` in one column with spaces, as the example does, or order the lines by length, longest to shortest or shortest to longest. Keep one way per block. Don't run a formatter such as StyLua over these files: it undoes the alignment.

The rest of the house style: `SCREAMING_SNAKE_CASE` constants; `game:GetService`, never `game.X`; `task.wait/spawn/delay`, never the deprecated globals; string interpolation for messages; generalized iteration (`for _, p in Players:GetPlayers()`); `WaitForChild` on the client for things that replicate in; `-- ── Section ──` separators past ~50 lines.

## 4. Security (anti-exploit)

Every `OnServerEvent` / `OnServerInvoke` validates:
1. **Types** of every argument (`typeof(x) == "Instance" and x:IsA("BasePart")`, `type(n) == "number" and n == n`).
2. **Ranges** (amount 1–100, index within the list).
3. **State**: the player owns the thing, has the currency, is alive, is in range (`(hrp.Position - target.Position).Magnitude < 12`).
4. **Rate**: a per-player cooldown table; drop requests that come too fast.

Never trust client-side positions, prices, damage, or timers. Don't use RemoteFunctions server → client (a client can hang the server).

A validated handler: typeof guards with early returns, an allow-list, a clamp and a per-player cooldown.

```luau
--!strict
-- ServerScriptService.PotionShop
const Players = game:GetService("Players")
const ReplicatedStorage = game:GetService("ReplicatedStorage")

const BuyPotion = ReplicatedStorage:WaitForChild("Remotes"):WaitForChild("BuyPotion") :: RemoteEvent

-- the only potions a client may name, and their prices
const PRICES: { [string]: number } = table.freeze({ Speed = 25, Jump = 40 })
const MAX_AMOUNT = 10
const COOLDOWN = 0.5

const lastBuy: { [Player]: number } = {}

BuyPotion.OnServerEvent:Connect(function(player: Player, potion: unknown, amount: unknown)
	-- rate: one request per COOLDOWN seconds
	const now = os.clock()
	const last = lastBuy[player]
	if last and now - last < COOLDOWN then
		return
	end
	lastBuy[player] = now

	-- types, then the allow-list
	if typeof(potion) ~= "string" then
		return
	end
	if typeof(amount) ~= "number" or amount ~= amount then
		return
	end
	const price = PRICES[potion]
	if not price then
		return
	end
	-- range: a whole number from 1 to MAX_AMOUNT
	const count = math.clamp(math.floor(amount), 1, MAX_AMOUNT)

	-- state: the player can pay
	const leaderstats = player:FindFirstChild("leaderstats")
	const coins = if leaderstats then leaderstats:FindFirstChild("Coins") else nil
	if not coins or not coins:IsA("IntValue") then
		return
	end
	const cost = price * count
	if coins.Value < cost then
		return
	end
	coins.Value -= cost
	const owned = player:GetAttribute(`{potion}Potions`)
	player:SetAttribute(`{potion}Potions`, (if typeof(owned) == "number" then owned else 0) + count)
end)

Players.PlayerRemoving:Connect(function(player: Player)
	lastBuy[player] = nil
end)
```

`script lint` checks every remote handler in the place against these rules (R1–R9: types, allow-lists, ranges, client-chosen targets, cooldowns, client-only role checks, paid grants without a receipt, InvokeClient). It reports "N issues found" with each rule's line, and `script write` / `script edit` warn on the high ones in what they write. It is a heuristic, not a proof: 0 issues doesn't mean the handler is safe. Where a finding is wrong for the code, `-- lint-allow R3` on that line (or the handler's first line) accepts it.

## 5. Data (DataStores) and purchases

- Load on `PlayerAdded`, save on `PlayerRemoving` and in `game:BindToClose`.
- **BindToClose waits for every save.** There is no `return` or `break` in its player loop: one player without data must not stop the others' saves. Saves started with `task.spawn` are counted, and the callback waits until the count is back to 0 (example below).
- Wrap every call in `pcall`, retry with backoff, and never overwrite good data with defaults after a failed load (mark the session as unloaded instead).
- `UpdateAsync` over `SetAsync` when values can race. Keep one key per player (`"Player_" .. userId`) with a versioned table.
- **Session locking**: one server at a time owns a player's data. Use a ProfileStore-style session library, or write a lock field (`game.JobId` and a time) through `UpdateAsync` and refuse to load while another server holds it. Without a lock, a fast rejoin can load stale data, and the last save wins.
- **An OrderedDataStore only as a mirror**: player state lives in a standard DataStore. An OrderedDataStore holds a copy written from it (`SetAsync`, read with `GetSortedAsync`) for leaderboards, never the only copy.
- Keep data code in ServerScriptService or ServerStorage. ReplicatedStorage is copied to every client.
- DataStores work in Studio only when the place is published and "Studio Access to API Services" is on; otherwise code must degrade gracefully (warn once, keep playing).
- Never `require` DataStore modules from `script run` (Edit mode): it hangs. Test them with `playtest run`.

Purchases go through `MarketplaceService.ProcessReceipt`, on the server only. A LocalScript's ProcessReceipt never runs, and currency a client adds is neither saved nor trusted.
- **One ProcessReceipt per place.** Only the last assignment is kept, so a second script's assignment silently drops the first one's products. One server script owns it and dispatches every product id.
- **PurchaseId dedupe, persisted before PurchaseGranted.** Record the PurchaseId in saved data in the same step as the grant: an `UpdateAsync` keyed by it, or the player's profile data, then save. Return `PurchaseGranted` only once that save succeeded. A table in memory forgets on a crash or a server hop, and Roblox retries receipts.
- **NotProcessedYet on unknown products, failures and missing players.** A product id with no branch, a failed grant or save, and a player who left all return `NotProcessedYet`, so Roblox retries them. Never fall through to a default `PurchaseGranted`.

The place's one receipt handler: a product table, the PurchaseId recorded through `UpdateAsync` together with the grant, and `NotProcessedYet` for everything else.

```luau
--!strict
-- ServerScriptService.Receipts: the place's only ProcessReceipt. Each PurchaseId is
-- recorded in the PurchaseHistory store by the same UpdateAsync that grants it.
const MarketplaceService = game:GetService("MarketplaceService")
const DataStoreService = game:GetService("DataStoreService")
const Players = game:GetService("Players")

const purchaseHistory = DataStoreService:GetDataStore("PurchaseHistory")

-- product id -> its grant, which returns false when it can't grant now; an id missing here is never granted
const PRODUCTS: { [number]: (Player) -> boolean } = table.freeze({
	[123456] = function(player: Player): boolean
		const leaderstats = player:FindFirstChild("leaderstats")
		const coins = if leaderstats then leaderstats:FindFirstChild("Coins") else nil
		if not coins or not coins:IsA("IntValue") then
			return false
		end
		coins.Value += 100
		return true
	end,
})

--- Grants one receipt at most once, however often Roblox retries it. Yields (UpdateAsync).
local function processReceipt(receiptInfo: { [string]: any }): Enum.ProductPurchaseDecision
	const player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
	const grant = PRODUCTS[receiptInfo.ProductId]
	if not player or not grant then
		-- a player who left, or a product this place doesn't handle: Roblox retries it later
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	const key = `{receiptInfo.PlayerId}_{receiptInfo.PurchaseId}`
	const ok, granted = pcall(function()
		return purchaseHistory:UpdateAsync(key, function(alreadyGranted: boolean?): boolean?
			if alreadyGranted then
				return true
			end
			-- nil cancels the write, so a failed grant leaves no record and is retried
			return if grant(player) then true else nil
		end)
	end)
	if not ok or not granted then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

MarketplaceService.ProcessReceipt = processReceipt
```

A shutdown save that waits for every player's save:

```luau
--!strict
-- ServerScriptService.SaveOnClose: saves every loaded player when the server closes.
-- Each save runs on its own thread; BindToClose returns only when all of them are done.
const Players = game:GetService("Players")
const DataStoreService = game:GetService("DataStoreService")

const playerData = DataStoreService:GetDataStore("PlayerData")

type SaveData = { coins: number }

-- set once a player's data loaded; a player missing here is never saved over
const loaded: { [Player]: SaveData } = {}

--- Saves one player's data, retrying up to 3 times. Yields.
local function save(player: Player)
	const data = loaded[player]
	if not data then
		return
	end
	for attempt = 1, 3 do
		const ok = pcall(function()
			playerData:UpdateAsync(`Player_{player.UserId}`, function(): SaveData
				return data
			end)
		end)
		if ok then
			return
		end
		task.wait(attempt)
	end
end

game:BindToClose(function()
	local pending = 0
	for _, player in Players:GetPlayers() do
		pending += 1
		task.spawn(function()
			save(player)
			pending -= 1
		end)
	end
	while pending > 0 do
		task.wait()
	end
end)
```

`script lint` checks the place for these too. The receipts family covers:
- D1: a second ProcessReceipt owner;
- D2: receipts or currency in client code;
- D3: no persisted PurchaseId;
- D4: a default PurchaseGranted;
- D13: a prompted product no branch handles;
- R5.

The data family covers:
- D6: an OrderedDataStore as the main store;
- D7: a save with no loaded flag;
- D8: a BindToClose that returns early or doesn't wait;
- D9: no pcall;
- D10: data code in ReplicatedStorage;
- D11: no session lock.

Its `receipt_map` lists the handlers and which prompted ids they handle, and `datastores` lists every store. `script write` and `script edit` warn on D1, D2, D4 and D8 in what they write, and `monetize check` adds the `receipt_map`.

## 6. The loop: find → write → check → run

1. **Find** existing code: `explore grep pattern=…`, then `explore read_script` at those lines. It reads what the editor shows, unsaved typing included, and returns the script's `hash`. Pass that `hash` as `expected_hash` when you write or edit the script (each `script write` item takes its own). If you don't, the server fills in the last hash this session saw for that path. That hash is shared by every agent in the session, so a subagent working alongside others always passes the `hash` it read itself. Never overwrite a script you haven't read.
2. **Write**: `script write items=[{path, source, type}]` creates or replaces several scripts in one call; `script edit path=… edits=[{find, replace}]` changes part of a long script and returns the lines around the edit. Both refuse code with syntax errors (the error comes back with the offending lines) and warn about misplaced scripts and deprecated calls. Every write returns the new `hash` (pass it to the next edit) and `previous_hash`.
   - **`source_conflict`**: the script changed after you read it. The user may have typed in it (unsaved typing in an open tab counts), another agent may have written it, or a `script run` changed it. Nothing was written. `differing` lists the changed lines, or `around` shows the current text when the old one isn't cached. Run `explore read_script` again and redo your change on that text. `expected_hash_source` says whose hash it was: `argument` (yours), `session` (the server filled it in), `read` (the script changed while the call was writing it) or `snapshot` (a revert without a hash). To replace the user's copy anyway, only when they want that, pass the conflict's `current_hash` as `expected_hash`. `force: true` writes past syntax errors and skips the session's hash, but a hash you pass is always checked.
   - **A `find` that misses** returns `near`: the 3 closest lines (or blocks, for a multi-line `find`) with their line numbers. Fix the `find` from them. When the text differs from exactly one place only in spaces, tabs or indentation, the edit is applied there in the file's own indentation and the result says `matched: ["whitespace"]`.
   - **Going back**: `script revert path=… to_hash=…` puts back a text the plugin read or wrote this Studio session, such as the `previous_hash` of your last write. It is guarded like a write; with no hash from you or the session, the script must still hold a text the plugin read or wrote. On `source_conflict`, pass its `current_hash` as `expected_hash` to revert over the newer text. `instance undo` puts script text back too, but it takes the newest step in Studio, whatever that is: use `script revert` for one script.
3. **Check** risky snippets first with `script check source=…`. After writing, `script typecheck paths=[…]` on the folders you changed: fix its type errors (studio-tools §10 has what it can and can't see).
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

## 7. Done checklist

- [ ] Scripts sit where they run; no `script write` warnings left.
- [ ] §3.1: `--!strict`, typed public API with `export type`s, a header, and `---` doc comments on public functions.
- [ ] §3.2: `const` for never-reassigned bindings; sized tables; no allocation, polling, or per-object connections in hot paths; cleanup for every connection and created instance.
- [ ] §3.3: `script install_gaxia` run; Gaxia used for every job it covers, with names from its API index; no `gaxia` notice left in a tool result unless the user chose it; each system Gaxia lacks is named in the report with where it goes (Gaxia or the game).
- [ ] §3.4: performance proposals for the user's existing code are in the report, not applied unasked.
- [ ] Remotes, tags, and attributes match the Contracts exactly.
- [ ] Every server handler validates types, ranges, state, and rate.
- [ ] DataStore calls wrapped, retried, and saved on leave and shutdown.
- [ ] A `playtest run` smoke test passed; its summary is in the report.
