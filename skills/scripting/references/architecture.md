# Architecture patterns and the new-system checklist

Load when starting a place's code structure, adding a system that spans client and server, untangling a place full of loose scripts, or deciding where a piece of code belongs.

> Adapted from [roblox-dev](https://github.com/ivar-anon/roblox-dev) by ivar-anon (MIT); see THIRD_PARTY_NOTICES.md.

The scripting skill §1–2 sets the base: where each script type runs, the server decides, contracts first, tags and attributes, one bootstrap per side, require by path, events over polling. This file adds the patterns behind those rules and a checklist for a whole new system.

## 1. The bootstrap: init everything, then start everything

One Script per side requires every service module and runs them in two phases:

- **init** runs for every module before any **start**. It wires dependencies, connects remotes and builds state. It must not yield.
- **start** runs afterwards on its own thread (`task.spawn`). It holds loops and anything that waits.

This removes the "A used B before B was ready" class of bugs without a framework. If the place already uses a framework with its own lifecycle (Knit and similar), follow that one; the two phases are the point, not this loader.

```luau
--!strict
-- ServerScriptService.Main: the server's only Script. Loads ServerScriptService.Services.
const ServerScriptService = game:GetService("ServerScriptService")

--- What a service module returns. Both phases are optional.
type Service = {
	init: (() -> ())?,
	start: (() -> ())?,
}

const folder = ServerScriptService:WaitForChild("Services")
const modules = folder:GetChildren()
const services: { [string]: Service } = {}
const names: { string } = table.create(#modules)

for _, child in modules do
	if child:IsA("ModuleScript") then
		services[child.Name] = require(child) :: Service
		names[#names + 1] = child.Name
	end
end
table.sort(names) -- a fixed order, so a startup bug happens the same way every run

for _, name in names do
	const init = services[name].init
	if init then
		init()
	end
end
for _, name in names do
	const start = services[name].start
	if start then
		task.spawn(start)
	end
end
```

The client side is the same loader over `StarterPlayerScripts` controllers.

## 2. How modules talk

- **Never `_G` or `shared`.** They hide dependencies from the reader and the type checker, and break when load order changes. Require explicitly.
- **A module is a singleton already.** `require` caches: every script that requires the same ModuleScript (on the same side) gets the same table.
- **Separate copies.** Studio's command bar gets its own copy of a module, not the one the running game holds. Don't assume `script run` or `playtest run` code shares the game's copy either. When a test needs live state, read it from instances and attributes the game sets, or check once by printing a field the game itself changed.
- **Cross-system events go through a signal the module exposes** (`Shop.purchased`, Gaxia `Signal`), not by reaching into another module's tables.
- **No require cycles.** A cycle errors at runtime. Move the shared part into a third module, or pass a callback during `init`.

## 3. Remotes as one typed list

- Every remote name lives in one shared list (a ModuleScript in `ReplicatedStorage.Shared`), with its payload type next to it (`strict-typing.md` §2).
- The remotes themselves are created once: in Edit with `instance create` (the scripting skill's Contracts rule), or by the server at startup from that list. Never by the client, and never with `Instance.new("RemoteEvent")` scattered through systems.
- A small wrapper for firing (`Net.fire(name, ...)`) is fine. **Keep each server handler a plain function whose first lines are its guards.** `script lint` reads handlers directly; a registration wrapper that hides them makes those remotes show up in `unresolved_remotes`, unchecked.

## 4. One manager per tagged behavior

World objects with shared behavior (doors, chests, spawners) get a tag and one manager script, never a Script inside each copy.

- Handle all three cases: already tagged at start, tagged later, and untagged or destroyed. With StreamingEnabled, tagged instances stream in and out on the client all the time, so the removed signal is required, not optional.
- Per-instance **data** goes in attributes (`chest:GetAttribute("Tier")`); per-instance **behavior** stays in the manager.
- The tag list is part of the Contracts. Audit it with `explore find` before writing the manager.

```luau
--!strict
-- ServerScriptService.Services.Doors: toggles every part tagged "Door" through its ProximityPrompt.
const CollectionService = game:GetService("CollectionService")

const TAG = "Door"
const connections: { [Instance]: RBXScriptConnection } = {}

local function attach(door: Instance): ()
	if connections[door] or not door:IsA("BasePart") then
		return
	end
	const prompt = door:FindFirstChildWhichIsA("ProximityPrompt")
	if not prompt then
		return
	end
	connections[door] = prompt.Triggered:Connect(function()
		door:SetAttribute("Open", door:GetAttribute("Open") ~= true)
	end)
end

local function detach(door: Instance): ()
	const connection = connections[door]
	if connection then
		connection:Disconnect()
		connections[door] = nil
	end
end

for _, door in CollectionService:GetTagged(TAG) do
	attach(door)
end
CollectionService:GetInstanceAddedSignal(TAG):Connect(attach)
CollectionService:GetInstanceRemovedSignal(TAG):Connect(detach)
```

## 5. Where does this code go?

Beyond the scripting skill's §1 table:

| The code | Home |
|---|---|
| Validates, changes or saves game state | a server service module |
| Draws state, plays effects, reads input | a client controller module |
| Pure logic both sides run (damage formula, level curve) | `ReplicatedStorage.Shared`; the server's result is the real one, the client's copy only predicts |
| Types that cross the boundary | one shared `Types` module |
| Tunable numbers | a shared `Config` module, which every client can read; anything secret goes in `ServerStorage` |
| Per-instance parameters | attributes on the instance |
| Models and sounds the client needs | `ReplicatedStorage`; ones only the server spawns go in `ServerStorage` |

## 6. Keeping it in shape as it grows

- A new feature is a new module in the right place, plus entries in the remote list, the types module and the Contracts. If it needs edits in five unrelated scripts, the boundaries are wrong: fix the structure first (as a proposal, scripting skill §3.4, when it's the user's code).
- Split a script that collects unrelated jobs along the table in §5.
- Build one complete example system first (types, server module, client controller, remotes, validation) and make later systems copy its shape.
- When a system replaces an old one, delete the old path. Two live paths are where duplication bugs come from.

## 7. If the project uses Rojo

A `*.project.json` in the user's repo means Rojo syncs files into Studio. Rojo maps folders to services (usually `src/shared` → `ReplicatedStorage.Shared`, `src/server` → `ServerScriptService`, `src/client` → `StarterPlayerScripts`). Scripts Rojo manages come from the files on disk: an edit made in Studio with `script write` is not saved to those files and is replaced the next time Rojo syncs that file. Ask the user before editing a Rojo-managed script in Studio, and say which files on disk need the same change. Scaffolding a Rojo, Wally or Selene toolchain is outside this plugin's live-Studio workflow.

## 8. Checklist: a new system that spans client and server

Run this when the request is a whole feature (shop, daily rewards, inventory, an ability, a quest). Each line is pass/fail.

**Before writing**
1. Read what exists: `explore tree` of `ServerScriptService`, `ReplicatedStorage` and `StarterPlayerScripts`; `explore grep` for the remote list, a `Types` module, a data layer (ProfileStore, Gaxia `Data`) and a signal library.
2. Match what you found. If the place has a data layer, a `Net` module or Gaxia packages, use them; don't add a parallel one.
3. Ask only the one or two questions whose answers change the code (a price, a cap, a cooldown). Put the rest in `Config` as first-pass numbers and say so.

**The pieces (all of them, in one pass)**
4. **Shared types**: request payloads and the state snapshot the client draws, added to the types module.
5. **Server service** (`init` / `start`):
   - owns all state for the system, keyed by `Player`, cleared on `PlayerRemoving`;
   - every handler runs the guard order from `security.md`, then changes state, then sends the result;
   - saves through the place's data layer, never with DataStore calls inline (`datastores.md`);
   - exposes a small public API (`DailyRewards.grant(player)`) that other systems and test hooks call, so there is one code path.
6. **Client controller**:
   - draws what the server sends and sends requests; it computes nothing that counts;
   - handles late joins: a full snapshot on join, then updates;
   - may react instantly for feel, but rolls back when the server says no.
7. **Registration**: remote names added to the list and created (`instance create`); tags and attributes added to the Contracts; any test hook gated to Studio (`security.md` §5).
8. **Pure logic** (curves, drop tables, price math) in its own shared module, with unit tests (`unit-tests.md`).

**Before reporting**
9. `script lint` on the new scripts: no high issues, or each one explained.
10. One `playtest run` smoke test of the main path and one rejected request (a bad argument is dropped, state unchanged).
11. In the report, two or three lines on the security posture: what the server checks, what an exploiter would try, and why it fails. Name every deliberate cut ("no receipt dedupe yet; needed before this sells for Robux") so it isn't silent.
