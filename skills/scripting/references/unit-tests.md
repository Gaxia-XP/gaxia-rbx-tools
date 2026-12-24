# Unit tests for ModuleScripts

Load when the user asks for unit tests, more coverage, or a failing test fixed, or when pure logic changed (economy math, level curves, drop tables, validation).

> Parts adapted from [roblox-dev](https://github.com/ivar-anon/roblox-dev) by ivar-anon (MIT); see THIRD_PARTY_NOTICES.md. Those parts are marked (MIT).

## 1. What can be unit tested

- Only ModuleScripts. A Script or LocalScript can't be called on its own; when its logic needs tests, propose moving that logic into a ModuleScript (in your report, not unasked).
- A unit test runs one module alone: no real DataStores, HttpService, remotes, other players, waits or clock. Those become stubs (§4).
- **Pure core, thin shell (MIT).** Damage formulas, drop and pity tables, economy math, level curves and validation predicates live in modules that touch no Roblox API: numbers and tables in, numbers and tables out. Services, instances and remotes stay a thin layer that playtests cover.
- Randomness is injected (`rng: () -> number`): tests pass a seeded `Random.new(1)`-backed function, the game passes `math.random`.
- Test first where silent bugs cost most (MIT): money math, data migrations (each step against a saved example profile), drop and pity tables, validation predicates.

## 2. Detect the project's framework first

1. `explore grep` for `JestGlobals`, `TestEZ`, `TestBootstrap`, `.spec`, `describe(`.
2. A framework is there: follow it. Same spec naming, same place for specs, its own runner. Never install packages (Wally or otherwise). A framework that is referenced but missing is reported, and you stop.
3. Nothing found: use the small harness in §5.

How the same check reads in each:
- equal: Jest-Lua `expect(a).toBe(b)`, TestEZ `expect(a).to.equal(b)`;
- deep equal: Jest-Lua `expect(a).toEqual(b)`, TestEZ compares fields one by one;
- float: Jest-Lua `expect(a).toBeCloseTo(b)`, TestEZ asserts the difference;
- error: Jest-Lua `expect(fn).toThrow()`, TestEZ `expect(fn).to.throw()`;
- truthy / falsy: Jest-Lua `toBeTruthy()` / `toBeFalsy()`, TestEZ `to.be.ok()` / `to.never.be.ok()`.

Running an existing framework: its runner usually needs a running game, so call it inside `playtest run` `code` (a server Script body): TestEZ is `TestBootstrap:run({ <spec folders> })`, Jest-Lua is the project's own `runCLI` script. Results come back in the run's `logs`.

## 3. Write tests from the contract, not from the output

- Decide what a function *should* return from, in this order: doc comments and types, the function and parameter names, how its callers use it, what the user or the design says. Read the body to find inputs and branches, never to decide what is correct.
- A test that fails because the module is wrong is a finding. Report it as **suspected bug: input / expected / actual**. Never change the expected value to match, never weaken or delete the case to go green.
- When nothing settles the contract, say what is ambiguous and ask. Don't invent one.
- One behaviour per case, Arrange → Act → Assert, named by behaviour ("refunds nothing for an empty cart", not "test refund").
- Fresh state in every case; no case depends on another's leftovers or on order.
- Cover the normal path, the edges (nil, empty, 0, negative, huge, duplicates) and the error path (bad input fails the documented way).
- Loops over a range beat single values for formulas (MIT): check every level from 2 to 50 against its neighbours, not just level 10.
- No `os.time`, `os.clock`, `math.random`, `task.wait` in cases: inject or seed them.
- Test the public API only. A case that asserts nothing gets deleted.

## 4. Stubs and module state

- Prefer modules that take their dependencies as arguments or through `new(deps)`, so a case passes a stub.
- A stub is a plain table with the methods the module calls, recording its calls when that matters:

```luau
--!strict
type Store = {
	GetAsync: (self: Store, key: string) -> unknown,
	SetAsync: (self: Store, key: string, value: unknown) -> (),
}

--- A DataStore stand-in: answers reads from `data`, records every write in `writes`.
local function fakeStore(data: { [string]: unknown }): (Store, { string })
	const writes: { string } = {}
	const store: Store = {
		GetAsync = function(_self: Store, key: string): unknown
			return data[key]
		end,
		SetAsync = function(_self: Store, key: string, value: unknown): ()
			table.insert(writes, key)
			data[key] = value
		end,
	}
	return store, writes
end

const store, writes = fakeStore({ Player_1 = 50 })
store:SetAsync("Player_2", 10)
print(store:GetAsync("Player_1"), #writes)
```

- `require` caches one result per ModuleScript instance for the whole VM. Module-level state therefore carries over between cases and between runs: give stateful modules a constructor or a `reset()` the case calls first.
- `script run` shares one cache across calls (the plugin's). After a module is edited, `require(module)` there still returns the old copy: require a **clone** of the folder that holds it (§5 does this).
- **The command-bar trap (MIT).** Code run from the Studio command bar, a plugin, or `script run` gets its own module instance, separate from the one the running game uses. Changing it changes nothing in the game. State-dependent checks go through the game itself: `playtest run` `code`, which runs as a server Script in the play session, or QA remotes (§7).

## 5. Harness when no framework exists

Specs sit next to their module as `<Module>.spec` (a ModuleScript). A spec requires nothing: it returns one function, and the runner calls it with the module under test (`subject`, freshly required), `test` and `check`:

```luau
--!strict
-- LevelCurve.spec (ModuleScript), next to ReplicatedStorage.Modules.LevelCurve
type Check = {
	equal: (actual: unknown, expected: unknown) -> (),
	throws: (fn: () -> ()) -> (),
}

return function(LevelCurve: any, test: (name: string, body: () -> ()) -> (), check: Check)
	-- Level 1 needs no experience.
	test("starts at level 1 with 0 xp", function()
		check.equal(LevelCurve.levelFor(0), 1)
	end)

	-- Each level starts exactly at its threshold, one point below is still the level before.
	test("thresholds agree with levelFor", function()
		for level = 2, 50 do
			const xp = LevelCurve.xpFor(level)
			check.equal(LevelCurve.levelFor(xp), level)
			check.equal(LevelCurve.levelFor(xp - 1), level - 1)
		end
	end)

	-- Negative experience is a caller bug and must error.
	test("rejects negative xp", function()
		check.throws(function()
			LevelCurve.levelFor(-1)
		end)
	end)
end
```

The runner is a `script run` body, not saved in the place. It clones each spec's folder, so every run sees the current source, and returns the totals:

```luau
-- script run (Edit): runs every <Module>.spec under ROOTS and returns the totals.
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const ServerStorage = game:GetService("ServerStorage")

const ROOTS = { ReplicatedStorage, ServerStorage }
const FILTER = "" -- run only specs whose name contains this

local function show(v: unknown): string
	return if type(v) == "string" then string.format("%q", v) else tostring(v)
end

const check = table.freeze({
	equal = function(actual: unknown, expected: unknown): ()
		if actual ~= expected then
			error(`expected {show(expected)}, got {show(actual)}`, 2)
		end
	end,
	throws = function(fn: () -> ()): ()
		if pcall(fn) then
			error("expected an error, the call returned", 2)
		end
	end,
})

const totals = { passed = 0, failed = {} :: { string } }
for _, root in ROOTS do
	for _, spec in root:GetDescendants() do
		if not (spec:IsA("ModuleScript") and string.sub(spec.Name, -5) == ".spec" and string.find(spec.Name, FILTER, 1, true)) then
			continue
		end
		const parent = spec.Parent :: Instance
		if parent:IsA("ServiceProvider") or parent.Parent == game then
			table.insert(totals.failed, `{spec.Name}: put it in a folder next to its module, not directly in a service`)
			continue
		end
		const folder = parent:Clone() -- fresh copies of the spec and the module it tests
		const copy = folder:FindFirstChild(spec.Name) :: ModuleScript
		const subjectCopy = folder:FindFirstChild(string.sub(spec.Name, 1, -6)) :: ModuleScript?
		const loaded, body, subject = pcall(function()
			assert(subjectCopy, "no module with the spec's name next to it")
			return require(copy), require(subjectCopy)
		end)
		if not loaded or type(body) ~= "function" then
			table.insert(totals.failed, `{spec.Name}: didn't load ({body})`)
		else
			body(subject, function(name: string, case: () -> ())
				const ok, err = pcall(case)
				if ok then
					totals.passed += 1
				else
					table.insert(totals.failed, `{spec.Name} > {name}: {err}`)
				end
			end, check)
		end
		folder:Destroy()
	end
end
return totals
```

- Add `near`, `same` (deep equal) and the like to `check` only when a spec needs them.
- A case that never yields and never ends wedges Studio: no unbounded loops in cases. Keep a whole run under ~30 s.
- A module that requires other folders by absolute path gets those from the cache (old copies after an edit). Clone that folder too, or test it in `playtest run`.
- DataStore, MemoryStore and HTTP modules hang in `script run`: test them only inside `playtest run`, with stubs where you can.
- Pass = `#failed == 0`. Report the counts and list suspected bugs apart from broken tests.

## 6. TestService (Roblox's built-in runner)

- Tests are Scripts named `<Script>_Test` directly under `TestService`; `TestService:RunAsync()` runs them, with `TestService.Timeout` in seconds. It needs a running game.
- `TestService.ExecuteWithStudioRun` was false when checked (2026-10-17), so these don't run on the user's own Play.
- Use it only when the project already does, or the user asks. Check for existing `_Test` names before creating any instance; never make duplicate names under one parent.

## 7. Reaching game states quickly: QA remotes (MIT)

For bugs that need a state (a level, an item, a currency amount), build a server-side `CheatCommands` module instead of grinding:
- The gate is in **every handler, on the server**: `RunService:IsStudio()` or an allow-list of developer UserIds. Hiding a cheat button on the client protects nothing; any client can fire any remote.
- Handlers call the same system APIs real gameplay calls (`Economy.addCoins(player, n)`), never raw data, or the cheat tests a path players never take.
- Cover: grant and remove currency and items, set progression, trigger rare events (pity thresholds, level-ups), spawn and clear enemies, god mode, and reset the profile to defaults.
- Adding QA remotes to a game is the user's call: propose it in your report.

## 8. Multiplayer behaviour (MIT)

`playtest run` drives one player. These need Studio's Test tab → Clients and Servers (2+ players), started by the user:
- State not replicated, remotes assuming one player, UI showing one player's data to another.
- Join order both ways, and the late joiner: every system needs a "full snapshot on join" path, not only change events.
- Leave and rejoin in the middle of a trade, a round, an open shop: cleanup and session locks break there.
- With StreamingEnabled, walk far away and back: does the system survive its parts streaming out?

## 9. Order of work

1. Detect (§2) → 2. read the module and its existing tests → 3. list the behaviours and edges not covered (if coverage is already fine, say so and stop) → 4. write specs → 5. run → 6. a failure: decide whether the test misreads the contract (fix the test) or the module breaks it (report, and fix only when that's in scope and the contract is confirmed) → 7. rerun with `FILTER` set to the failing spec → 8. report counts, suspected bugs, and anything left failing with what you tried.

When you build a gameplay system, include specs for the pure logic in it (MIT).
