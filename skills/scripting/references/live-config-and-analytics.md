# Live configs and analytics

Load when a value should change without a server restart (prices, drop rates, boss health, event windows, feature flags), when the user wants an A/B test, or when they ask to add, audit or fix analytics (economy, funnels, custom events, `AnalyticsService`).

Both services are server-only. Publishing a config, starting an experiment, and anything that changes the live economy are the user's actions: ask item by item.

## A. Configs and experiments (ConfigService)

### What belongs in a config

- **Good fits:** values you would tune on live servers or test with an experiment:
  - prices, rewards, drop rates, cooldowns, damage, difficulty;
  - spawn rates and timers;
  - feature on/off flags;
  - event start and end times and multipliers;
  - a cosmetic value when the variant itself is what's being tested.
- **Keep as constants:** values that never get tuned, values that can only change along with code, per-player saved state (DataStores) and secrets.
- If the user wants a value in a config anyway, put it there.
- Each config costs a lookup, up to 5 minutes of delay, and a slot out of 1,000. Spend them on values that earn it.
- gaxia-rbx-tools has no config action. Configs and experiments are created and published in the Creator Hub.

### API facts

- `game:GetService("ConfigService")` works only in server code; a client call errors. Send values to clients over a remote when they need them.
- `GetConfigAsync()` returns one snapshot of all values for everyone. It never enrolls anyone in an experiment.
- `GetConfigForPlayerAsync(player)` returns that player's snapshot. Experiments need it: one call per player, never shared between players.
- `snapshot:GetValue(key)` returns the value, or nil when the key is missing or configs failed to load.
  - On a player snapshot, the **first** `GetValue` of a key enrolls the player in any running experiment on that key.
  - Every later call returns the same arm for the experiment's lifetime.
- Snapshots don't update by themselves.
  - `UpdateAvailable` fires when new values exist.
  - `Refresh()` pulls them in.
  - `GetValueChangedSignal(key)` fires after a refresh that changed that key.
- `ConfigService:SetTestingValue(key, value)` overrides a key on this server for its lifetime (in Studio, for the play session) and fires `UpdateAvailable`. `ClearTestingValue(key)` removes the override.
- `GetConfigAsync` can throw when configs never loaded and Roblox can't be reached.

### Limits

- 1,000 active configs per experience.
- String and JSON values up to 100,000 characters.
- Numbers are doubles, exact for whole numbers up to 2^53.
- A publish reaches running servers within 5 minutes (a 15-minute option exists).
- Staged (unpublished) values show only in Studio play sessions.
- Experiments run 14 to 60 days. In-experience experiments have a control and up to 2 variants; matchmaking experiments allow up to 3 variants.

### Rules

1. Wrap the first load in `pcall`. Keep the game's own constants as the fallback for every key.
2. Read a player snapshot's `GetValue` only where the player actually meets the feature. Reading it on join enrolls players who never see it and dilutes the result.
3. Refresh at safe moments (between rounds, at a menu), not mid-match.
4. When one system's limit depends on a tunable (an anti-cheat cap on points per hour, a shop price check), it reads the same snapshot as the code that pays out.
5. Test with `SetTestingValue` inside the one `playtest run`, and clear it before the run ends.

### Debugging

- **GetValue returns nil.**
  - The key is case-sensitive.
  - The config must be published, not only staged.
  - It must belong to this universe.
  - Check whether the first load threw.
- **A change doesn't show.**
  - Is anything calling `Refresh`?
  - Allow the propagation time.
  - A `SetTestingValue` override may be masking the value.
- **Nobody enrolls.**
  - The code must use `GetConfigForPlayerAsync`, once per player.
  - The experiment must be running, at a rollout above 0%, on the same key.
- **Everyone gets the same arm.** One player snapshot is being shared.

### Example

```luau
--!strict
-- ============================================================
-- Tunables (ModuleScript)
-- Location : ServerScriptService/Tunables
-- Purpose  : Live numbers from ConfigService, with the game's constants as fallback.
-- API      : Tunables.get(key) -> number
-- Cost     : the first require yields once (GetConfigAsync); get never yields.
-- ============================================================

const ConfigService = game:GetService("ConfigService")

-- every key the game reads, with the value used when configs are missing
const DEFAULTS: { [string]: number } = table.freeze({
	BossHealth = 500,
	CoinDropChance = 0.25,
})

local snapshot: ConfigSnapshot? = nil

local function load(): ()
	const ok, result = pcall(function(): ConfigSnapshot
		return ConfigService:GetConfigAsync()
	end)
	if not ok then
		warn(`Tunables: configs unavailable, using defaults: {result}`)
		return
	end
	snapshot = result
	result.UpdateAvailable:Connect(function()
		-- a round-based game refreshes between rounds instead
		result:Refresh()
	end)
end

export type Tunables = {
	--- The live number for `key`, or its default when the key is missing or not a number.
	get: (key: string) -> number,
}

const Tunables: Tunables = {
	get = function(key: string): number
		const value = if snapshot then snapshot:GetValue(key) else nil
		if typeof(value) == "number" then
			return value
		end
		return DEFAULTS[key] or 0
	end,
}

load()
return Tunables
```

## B. Analytics (AnalyticsService)

### Before anything

- Events are sent only from server code in a **published** game. Studio playtests and client calls do nothing, so a playtest can't confirm an event. Tell the user this first.
- **Audit mode** ("what should I track?") is read-only and ends with a plan.
- **Instrument mode** ("add analytics") runs the audit, shows the plan, waits for the user's OK, then edits.
- If the request is unclear, audit and stop.

### Audit

1. **Existing calls.** `explore grep` for `AnalyticsService`, `LogEconomyEvent`, `LogOnboardingFunnelStepEvent`, `LogFunnelStepEvent`, `LogCustomEvent`. Extend their naming rather than duplicating it, and flag conflicts.
2. **Find the game's systems.**
   - `explore tree` on `ServerScriptService`, `ReplicatedStorage` and `StarterPlayer`.
   - `explore find` for folders like Shop, Quest, Tutorial, Round, Match, Currency, Inventory, Ability, Reward.
   - Note which side each script runs on. Only server code can log.
3. **Grep for triggers.**
   - currency writes: `leaderstats`, `Coins`, `Gems`, `Cash`, `SetAttribute`;
   - purchases: `ProcessReceipt`, `PromptProductPurchase`, `PromptGamePassPurchase`;
   - shops: `Shop`, `Buy`, `Purchase`;
   - rewards: `Reward`, `DailyLogin`, `Streak`;
   - onboarding: `Tutorial`, `Onboarding`, `FTUE`;
   - rounds: `Round`, `Match`;
   - losses: `Died`, `KillBrick`, `Eliminat`, `GameOver`, `Fail`;
   - activity: `Quest`, `Mission`, `Ability`, `Tool.Activated`, `ProximityPrompt`.
4. **Read each hit** with `explore read_script` and classify it. Then look at the whole game: what is the player trying to do, and where do they succeed, fail or quit?
   - A missing pattern is a signal too. No loss hits means no loss event.
   - A tycoon's key moment is a purchase or rebirth, a racer's is the finish or a DNF, a puzzle's is solved or abandoned.

### Choosing events

- **Pick one type per trigger:**
  1. Economy, if a tracked resource is gained or spent.
  2. Otherwise a funnel, if it is a step where drop-off matters.
  3. Otherwise a custom event.
- One trigger, one event; a second one earns its place only by recording what the first cannot: a value distribution, a different breakdown, a duration or an outcome. Write down why.
- **Never re-log what Roblox's dashboards already track:**
  - DAU, new users, session length, CCU;
  - D1/D7/D30 retention and cohorts;
  - Robux revenue, payer conversion, ARPPU and ARPDAU;
  - per-product, per-pass, avatar item and subscription sales;
  - acquisition sources, including teleports;
  - crashes, frame rate and performance;
  - script errors.
- **Three things look like duplicates but aren't:**
  - an Economy `Source` with transaction type `IAP` (it records what the player received for the Robux);
  - onboarding step 1 on join (the funnel's anchor);
  - custom events whose value distribution is the point.
- **Loss events** only when the game has a loss branch: combat, platformer, survival, PvP, mission fail, race DNF.
  - Use one `Loss` event with a `Cause` field, or `Death` when every loss is a death.
  - Games without failure (puzzle, tycoon, simulator, social) track an outcome event instead.

### API facts

- **`LogEconomyEvent`**
  - Arguments: `(player, flowType, currency, amount, endingBalance, transactionType, itemSku?, customFields?)`.
  - `flowType` is `Enum.AnalyticsEconomyFlowType.Source` (gain) or `Sink` (spend).
  - `amount` is always positive. `endingBalance` is the balance after the change.
  - `transactionType` is a string: the `.Name` of `Enum.AnalyticsEconomyTransactionType` (`IAP`, `TimedReward`, `Onboarding`, `Shop`, `Gameplay`, `ContextualPurchase`) or your own. The dashboard shows the top 20.
  - `itemSku` names the item. Without it, the dashboard shows "N/A"; the top 100 are shown.
- **`LogOnboardingFunnelStepEvent(player, step, stepName?, customFields?)`**: the one-time first-session funnel. Each step counts once per player.
- **`LogFunnelStepEvent(player, funnelName, funnelSessionId, step, stepName?, customFields?)`**: repeating funnels.
  - Give every pass a session id, or the passes merge.
  - Use a GUID per shop visit, `userId:itemId` for a long upgrade, or `userId:matchId` for a match.
- **`LogCustomEvent(player, eventName, value?, customFields?)`**: the value defaults to 1, which makes it a counter.
- **Custom fields**
  - Keys are `Enum.AnalyticsCustomFieldKeys.CustomField01.Name`, `02` and `03`. Other keys are ignored.
  - Values are strings; `"Class - Warrior"` style reads well on the dashboard.
  - A funnel segments by the fields on its first step.
- **Limits**
  - 120 + 20 × CCU events per minute; extra events are dropped without notice;
  - 10 currencies and 10 funnels (onboarding is one of them);
  - 100 steps per funnel;
  - 100 custom event names;
  - 3 fields per event;
  - 8,000 field-value combinations, after which values group as "Other";
  - data is kept 90 days after the last event.

### Rules for the code

1. Log after the change succeeds: after the grant, the save, or a `ProcessReceipt` grant that is about to return Granted. Never on the button click.
2. Read `endingBalance` after the write.
3. Keep currency names stable. Split one currency with a field (`XP` plus a `Class` field), not `WarriorXP` and `MageXP`.
4. **Funnel steps.**
   - Each step is a player action or milestone (opened the shop, started the mission, claimed the reward).
   - Engine events make poor steps (spawned, countdown ended, teleported in, streaming ready): nearly everyone passes them.
   - Onboarding anchors step 1 on join, then jumps to the first real milestone.
5. **Step numbers.** Never renumber them: append new steps. Logging step 3 auto-completes steps 1 and 2, so log every step on purpose.
6. **Client-only logic** gets a thin server gateway: a RemoteEvent whose handler validates type, step range and rate (scripting skill §4), and derives the step from server state where it can.
7. **High-frequency counters** (kills, shots) add up per player and flush about every 30 s and on `PlayerRemoving`.
8. **One place for the calls.** Route them through one server module (for example `ServerScriptService.Analytics`), so the schema lives in one place. Edit one script at a time with `script edit`, then re-read it.

### The plan (audit output)

Every section is required ("None" when empty): existing calls; what the place has (currencies, shops, products, tutorials, rounds); proposed events by type, each with trigger `path:line`, names, step or transaction type, and fields; the duplicate check (against each other and the dashboards); gateways to add; the budget against the caps; open questions for the user.

### Check after shipping

1. `script run` can `require` the new modules to confirm they load. Don't require anything that touches DataStores.
2. Ask the user to publish and play one normal session.
3. In the Creator Dashboard, Analytics (Economy, Funnels or Custom), the "View Events" panel should show the events within about a minute. Charts fill in after about 24 hours.
4. If nothing shows:
   - the place wasn't published;
   - the call runs on a client;
   - or the Error Report page lists a runtime error (a bad enum, a negative amount, a missing player).
