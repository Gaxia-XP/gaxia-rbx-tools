# Player data: the details

Load when writing or reviewing a save system by hand (no ProfileStore or Gaxia `Data`), changing a saved data shape, or chasing lost or duplicated progress.

> Adapted from [roblox-dev](https://github.com/ivar-anon/roblox-dev) by ivar-anon (MIT); see THIRD_PARTY_NOTICES.md.

The scripting skill §5 holds the core rules and two examples: load on join and save on leave and in `BindToClose` (waiting for every save), `pcall` with retry, never overwriting good data after a failed load, `UpdateAsync` over `SetAsync`, one versioned key per player, a session lock, OrderedDataStore only as a mirror, data code server-side, and receipts. This file adds what those rules leave out. **A session library (ProfileStore, Gaxia `Data`) does all of this already**: use one when the place has it, and treat this file as what to check in a hand-written one.

## 1. The profile lifecycle

- Join: claim the lock and load in one `UpdateAsync` (§2), migrate (§3), keep the result in memory.
- Play: gameplay reads and changes **only the in-memory table**. One module owns saving; no other code calls DataStores.
- Autosave every 30–60 s, staggered per player (offset by `UserId % interval`) so a full server doesn't save on one tick. Each autosave refreshes the lock time.
- Leave: a final save that also clears the lock.
- Shutdown: `BindToClose` saves every remaining player in parallel and releases each lock. The engine waits about 30 s in total, so stop waiting at about 25 s. Stopping a Studio playtest waits for this too; keep the wait short there (`RunService:IsStudio()`).

## 2. The session lock in practice

- The saved table has a lock field: the owning server's `game.JobId` and the time it was last refreshed.
- Claiming: inside `UpdateAsync`, if another server's lock is fresh, write nothing (return `nil`) and don't load. If it's stale (older than about twice the autosave interval) or it's yours, write your lock and load.
- Locked by another server: retry a few times a few seconds apart (that server may be mid-save), then kick with a friendly message ("Your data is still saving. Rejoin in a moment.").
- **Never let the player play on default data after a failed or refused load.** Their next save would overwrite the real data. Kick, or keep them playing with saving switched off and a visible notice.
- A crashed server's lock goes stale on its own, because nobody refreshes it.
- In Studio `game.JobId` is an empty string, so every Studio session counts as the same server. Studio Play with API access on reads and writes the real saved data.

```luau
--!strict
const DataStoreService = game:GetService("DataStoreService")

const store = DataStoreService:GetDataStore("PlayerData")
const LOCK_STALE_AFTER = 120 -- seconds: about twice the autosave interval

type Saved = { version: number, coins: number, lockJob: string?, lockTime: number? }

--- Claims a player's data for this server. Returns it, or nil when another server holds a
--- fresh lock or the call failed; the caller kicks in both cases. Yields.
local function claim(userId: number): Saved?
	local claimed: Saved? = nil
	const ok = pcall(function()
		store:UpdateAsync(`Player_{userId}`, function(old: Saved?): Saved?
			const now = os.time()
			const data: Saved = old or { version = 1, coins = 0 }
			const heldElsewhere = data.lockJob ~= nil and data.lockJob ~= game.JobId
			if heldElsewhere and now - (data.lockTime or 0) < LOCK_STALE_AFTER then
				claimed = nil
				return nil -- nil cancels the write: the other server keeps its lock
			end
			data.lockJob = game.JobId
			data.lockTime = now
			claimed = data
			return data
		end)
	end)
	return if ok then claimed else nil
end

print(claim(1))
```

The transform can run more than once (Roblox retries it when another write lands first), so it sets `claimed` on every run and does nothing else outside its own value.

## 3. Versions and migrations

Saved data outlives the code that wrote it. Version it from the first release.

- Every save has a `version`. On load, run each migration step from the saved version up to the current one, inside the same `UpdateAsync` that claims the lock.
- A version with no step is an error: refuse the load (kick) rather than half-upgrade the data.
- **A version newer than this server knows** means a newer server saved it during an update. Don't load it and never save over it: kick with "Server updating, please rejoin."
- Old and new servers run side by side during an update. Never remove or rename a field without a migration step.
- New players get data from a function that returns a fresh literal. A shared default table, or a shallow `table.clone` of one with nested tables, leaks the same inventory table to every new player.

```luau
--!strict
const CURRENT_VERSION = 3

-- Step n upgrades data saved at version n to version n + 1, in place.
const STEPS: { [number]: (data: { [string]: any }) -> () } = {
	[1] = function(data)
		data.coins = data.gold or 0 -- v1 called the currency "gold"
		data.gold = nil
	end,
	[2] = function(data)
		data.dailyStreak = 0
	end,
}

--- Fresh data for a new player: a new table every call, never shared.
local function newProfile(): { [string]: any }
	return { version = CURRENT_VERSION, coins = 0, dailyStreak = 0, inventory = {} }
end

--- Upgrades saved data to CURRENT_VERSION. Returns nil when it can't: a missing step, or data
--- from a newer server. Never yields, so it is safe inside an UpdateAsync transform.
local function migrate(data: { [string]: any }): { [string]: any }?
	local version = if typeof(data.version) == "number" then data.version else 1
	if version > CURRENT_VERSION then
		return nil
	end
	while version < CURRENT_VERSION do
		const step = STEPS[version]
		if not step then
			return nil
		end
		step(data)
		version += 1
	end
	data.version = version
	return data
end

print(migrate({ version = 1, gold = 50 }), migrate({ version = 9 }), newProfile().version)
```

## 4. Limits and throttles

- **One write per key every 6 seconds.** Writes to the same key faster than that are throttled. One key per player, saved by autosave, never written in a loop or on every coin pickup.
- **Request budget.** `DataStoreService:GetRequestBudgetForRequestType(Enum.DataStoreRequestType.UpdateAsync)` says how many calls are left. Check it before non-critical writes (stats, logs) and defer them when it's low.
- **Retry with backoff.** Double the wait each attempt (1, 2, 4 … capped around 16 s), and log each failure with `warn`.
- **4 MB per key** (4,194,304 characters of JSON). Profiles rarely get near it, but unbounded arrays do: match history, logs, gift lists. Cap or rotate them.
- **Never yield inside an `UpdateAsync` transform.** Compute the new value from the old one synchronously and return it.

## 5. What can be saved

Only what JSON can hold: strings, numbers, booleans, and tables that are either arrays or string-keyed maps.

- No Instances, and no Roblox types: convert `Vector3` to `{ x, y, z }`, `CFrame` to its 12 components (`CFrame:GetComponents()`), `Color3` to a hex string (`Color3:ToHex()`), an `EnumItem` to its `Name`.
- No mixed tables (an array part and string keys together), no non-string keys in a map, no cycles.
- No `nil` holes in arrays: everything after the first hole is lost. Compact arrays before saving.
- Never save the `leaderstats` folder or other Instances. Save the plain table and rebuild the display from it.

## 6. Review checklist

Each line fails the save system when it's true:

1. A `SetAsync` writes player data, or a `GetAsync` is followed by a `SetAsync` on the same key.
2. A save runs on a gameplay event (each pickup, each kill) instead of the autosave.
3. There is no `BindToClose`, or it doesn't wait for its saves (`script lint` D8).
4. Data loads with no lock check (D11).
5. A failed or refused load lets the player play, and their data is saved later (D7).
6. One key holds every player's data, or a profile has an array that grows forever.
7. Instances, Roblox types or mixed tables reach a save.
8. The saved data has no `version`, or a field was renamed with no migration step.
9. A value the client sent goes into the profile without the checks in `security.md`.
