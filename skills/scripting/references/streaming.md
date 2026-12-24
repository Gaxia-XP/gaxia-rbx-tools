# Instance streaming (StreamingEnabled)

Load when the user asks to convert a game to streaming or to audit a streaming game, when `Workspace.StreamingEnabled` is on and you write a LocalScript that touches Workspace, when server code moves a character, or when the user reports parts missing on the client, nil errors only in live servers, pop-in, or players stuck or falling at spawn.

With streaming on, a client holds only the world near its character (and near other replication foci). Parts stream in and out as the player moves. The server always has everything.

## 0. Before you start

- Converting changes how the whole game loads. Get the user's OK, and never run it on a place someone is playing.
- `script run` can't read most streaming properties ("not a valid member"); only `StreamingEnabled` reads. Try a setter once inside `pcall`. If it is refused, ask the user to set the values in the Properties panel.
- If the user wants a change log, record every changed instance by full path, step by step.
- Roblox Packages can't be edited in place. Fix the package source and republish it (ask first).

## 1. Workspace settings

`workspace:ApplyRecommendedStreamingSettings()` sets the recommended values in one call:

- `StreamingEnabled = true`.
- `ModelStreamingBehavior = Improved`. `ModelStreamingMode` needs it.
- `StreamingIntegrityMode = PauseOutsideLoadedArea`. A player can't act in an area that hasn't loaded.
- `StreamOutBehavior = Opportunistic`. Frees memory sooner.
- `StreamingMinRadius` 64 and `StreamingTargetRadius` 1024, the defaults.

Change them only for a reason:
- `StreamingIntegrityMode = Disabled` only when the game already copes with unloaded areas (its own loading screens, nothing critical in the world).
- A larger target radius for open worlds where pop-in shows. It costs memory.

## 2. Move always-needed assets out of Workspace

These belong in `ReplicatedStorage` (sounds may go to `SoundService`):
- client modules that don't use world geometry;
- sound effects and music;
- effect templates that scripts clone;
- 3D models shown in ViewportFrames;
- global config values.

Update every script reference to the old path. Leave server-only content and anything whose world position matters in Workspace.

## 3. Wrapping loose parts (optional, ask first)

Loose BaseParts miss two model-only properties: `LevelOfDetail` and `ModelStreamingMode`. Wrapping them in Models fixes that, but it reparents parts that scripts may find by name. Do it only with the user's OK, after reading every script that names them.

- **Candidates.** Loose parts of 10 studs or more (largest side), directly under Workspace, a Folder, or a Model used as a folder. Smaller parts stay loose.
- **Grouping.** Seed a group with the biggest ungrouped part, then keep adding the nearest part while the group's box stays at 250 studs or less and the gap to the group is about 15 studs or less.
- **Names.** A group is `<largest part>_Group`; a one-part wrapper takes the part's own name.
- **Size after grouping.** Under 10 studs: undo it. 10 to 250: good for LOD. Over 250 with several parts: split it or leave it. A single part over 250 is still fine.
- **Never** split models already 10 to 250 studs, move parts from one existing model to another, rename or re-parent models that already exist, or touch non-spatial instances.
- **References.** Inside the container, `script.Parent.Rock` becomes `script.Parent.Rock_Group.Rock`. Outside it, `:WaitForChild("Rock")` gets the group inserted before it.
  - Worth reading: a part of 100 studs or more, or a name found in 3 scripts or fewer.
  - Not worth reading: a name found in more than 10 scripts on a part under 50 studs. Those hits are mostly unrelated tokens, so leave that part unwrapped.
- **Order.** Split oversized models first, then group the loose parts, then set LOD in one pass at the end.

## 4. ModelStreamingMode

Set it on Models; it takes effect only with `ModelStreamingBehavior = Improved`.

- `Default`: behaves like Nonatomic today (Roblox may change it). Right for most models.
- `Atomic`: the model streams in and out as one unit. For things that break when half present.
- `Persistent`: always on every client, never streams out. Rare; only for a few parts a LocalScript must always have.
- `PersistentPerPlayer`: persistent for chosen players, atomic for the rest (player bases, private areas).
- `Nonatomic`: parts stream on their own (big terrain-like or scattered decor).

**Atomic when:**
- it is a vehicle, tool, animated rig or NPC;
- UI points at it (health bars, name tags, markers);
- it is a multi-part object that scripts drive.

**Default when:**
- it is a container used as a folder, or decoration only;
- it is a map section.

**Evidence that a model is interactive:**
- a script, `ProximityPrompt`, `ClickDetector` or `HingeConstraint` inside it;
- physics movers or constraints: `AlignPosition`, `AlignOrientation`, `BallSocketConstraint`, `RodConstraint`, `SpringConstraint`, `PrismaticConstraint`, `CylindricalConstraint`, `LinearVelocity`, `AngularVelocity`, `VectorForce`, `LineForce`, `Torque`;
- a `PrimaryPart` together with two or more `WeldConstraint`, `RigidConstraint` or `Motor6D` joints. Either one alone is not enough.
- A `SurfaceGui` alone is not evidence: it streams with its part.

**Limits that keep a model Default whatever it contains:**
- Its largest extent (`GetExtentsSize`) is over 500 studs.
- It has over 1,500 descendants, unless it is plainly one rig or vehicle made of BaseParts.
- It is over 50 studs and holds child Models whose centers are more than about 100 studs apart. That is a container.

**Templates.**
- Models in `ServerStorage` or `ReplicatedStorage` that scripts clone into Workspace get their mode on the source. Clones inherit it.
- Find them by grepping `:Clone()` and following where the clone is parented, including factory helpers that parent it for the caller.
- Don't move the source.
- Templates used only in ViewportFrames need nothing.

## 5. Level of detail

- Set `LevelOfDetail = Enum.ModelLevelOfDetail.SLIM` on Models whose visible size is 10 to 250 studs. Count only parts with `Transparency < 1`, so trigger boxes don't inflate it.
- A one-part wrapper gets SLIM even when it is bigger.
- Set it on the highest eligible model in each branch and skip its descendants. The parent's simplified mesh already covers them.

## 6. Client script checks

Scope:
- Check every LocalScript and every module a LocalScript requires, even ones with no grep hits.
- Skip server scripts.
- Skip paths in `ReplicatedStorage`, `ReplicatedFirst`, `Players`, `Lighting`, `SoundService`, `StarterGui`, `StarterPack` and `StarterPlayer`.
- Skip Folders and Configurations directly under Workspace that hold only non-spatial children: they always replicate.
- Inside an Atomic or Persistent model, wait for the top model, then index its descendants directly.

Pass or fail, per script:

1. **No dotted Workspace chains** (`workspace.A.B`, or the same through `game:GetService("Workspace")`).
   - Fix: wait for each level instead, or for only the top model when it is Atomic.
2. **Every `FindFirstChild`, `FindFirstChildWhichIsA` and `FindFirstChildOfClass` result is nil-checked.** Use `WaitForChild` when the thing must exist.
3. **`GetChildren` and `GetDescendants` loops over world content.**
   - A setup scan also listens to `ChildAdded`, or better, uses tags.
   - A loop that needs the complete list (find a home by owner, count items) is wrong on a client. Flag it to move to the server.
   - Results it returns are nil-checked at each call site.
4. **Stored world references** (upvalues, fields, `ObjectValue.Value`) are checked with `ref and ref.Parent` at every use.
   - Per-frame loops: clear the reference from `AncestryChanged` and exit early when it is nil.
   - Polling loops: check at the top of each pass, since anything can stream out during `task.wait`.
5. **Client raycasts and spatial queries** miss unstreamed geometry. Short range is fine. Flag queries of 500 studs or more whose result matters for gameplay; they move to the server.
6. **Distance checks** guard the part first, or use a stored `Vector3` for fixed spots.
7. **`CharacterAdded` handlers** wait for `HumanoidRootPart` and `Humanoid`; the children may not be there yet. Other players' characters are waited for too.
8. **Remote payloads.**
   - Workspace instances sent with `FireClient` arrive as nil when not streamed in.
   - Handlers nil-check them, or wait for the path when the server sends a name.
   - Loops that build objects from server data wrap each entry (`require`, construct, init) in `pcall`, so one nil doesn't stop the rest.
9. **Character moves** prefetch first (section 7). This applies to client and server code.
10. **`GetBoundingBox` and `GetExtentsSize`** on non-atomic models return the loaded parts only. Make the model Atomic or compute the bounds on the server.
11. **No `workspace.DescendantAdded` or `DescendantRemoving`.** Each part that streams in or out triggers them. Use tag signals or `ChildAdded` on a narrow parent.
12. **`CollectionService:GetTagged` loops** pair with `GetInstanceAddedSignal` and `GetInstanceRemovedSignal`.
13. **No client reparenting of world instances** (to `ReplicatedStorage` as a cache). It fights the server.
    - Remove it when nothing reads the cache.
    - If the game swaps levels that way, flag it: the swap moves to the server.

Rules for the fixes themselves:
- **Startup path: no yields.** Code that runs before the loading screen ends uses `FindFirstChild` and a nil check, never `WaitForChild`, `:Wait()` or `task.wait`. That code is: LocalScripts in `StarterPlayerScripts` and `ReplicatedFirst`, the modules they require (at require time), and functions called before the exit line. One waiting constructor in a startup loop hangs the game.
- **Module-scope waits.** A `WaitForChild` at module scope blocks every `require` of that module. Move it into the one function that uses it, or into a lazy getter: return the cached instance while `cached and cached.Parent`, otherwise wait with a timeout and cache the result.
- **Timeouts.** Chained `WaitForChild` calls get a timeout (about 10 s) and a warning when they return nil.
- **pcall around init.**
  - On failure, call `destroy` (itself in `pcall`) before dropping the object, or its connections keep firing.
  - Never nil-check-and-return inside a pcall'd init: pcall reports success and a half-built object stays in the table.

## 7. Prefetch before every character move

- Call `player:RequestStreamAroundAsync(position, timeout)` before every move of a player's character: `PivotTo`, setting `HumanoidRootPart.CFrame`, `SetPrimaryPartCFrame`, `MoveTo`, spawn and respawn placement, portals, menu teleports.
  - It works on the client and the server.
  - Don't skip it because the trip is short.
  - Not needed for moving NPCs, doors, platforms, or a vehicle to where the player already is.
- Start it as early as the destination is known (when a teleport menu opens, say).
- If it times out, move anyway. The integrity mode covers the gap.
- With an anti-cheat:
  - re-check the character after the yield, because it may have died or respawned;
  - open any teleport grace window after the yield, not before;
  - change paid or progress state together with the move.

```luau
--!strict
-- ServerScriptService.Travel (ModuleScript): every server-side character move goes through here.
const PREFETCH_TIMEOUT = 5 -- seconds; the move happens even when it runs out

export type Travel = {
	to: (player: Player, destination: CFrame) -> boolean,
}

const Travel: Travel = {
	--- Streams the destination in for `player`, then moves their character there.
	--- Yields up to PREFETCH_TIMEOUT. Returns false if the character changed during the wait.
	to = function(player: Player, destination: CFrame): boolean
		const before = player.Character
		pcall(function()
			player:RequestStreamAroundAsync(destination.Position, PREFETCH_TIMEOUT)
		end)
		const character = player.Character
		if character == nil or character ~= before or character.Parent == nil then
			return false -- died, respawned or left while the area loaded
		end
		character:PivotTo(destination)
		return true
	end,
}

return Travel
```

**Replication foci** keep an area streamed in for a player while they are elsewhere.
- Use `player:AddReplicationFocus(part)` and `RemoveReplicationFocus(part)` on the server only. An invisible anchored part can serve as the focus.
- Use one for:
  - a home base that must keep simulating physics;
  - two zones the player goes back and forth between;
  - spectator and camera views;
  - scoped weapons (move the focus part to the aim point);
  - a server-cloned assembly handed to one client, such as a vehicle and its trailer. Put one focus on one primary part while the player uses it.
- At most 2 or 3 per player, and remove each one when it is no longer needed.
- A one-off trip needs only a prefetch.

## 8. Validate in one playtest

Only with the user's OK, and never while they are playing.

1. `playtest start`. Then `playtest run`: read the character's height and health 3 s apart.
   - Falling height or 0 health: stop and fix spawn before anything else.
2. `playtest console`. Map each error to its check:
   - nil from server data: check 8;
   - "Infinite yield possible": the startup rule, or add a timeout;
   - "attempt to index nil" on a world reference: check 4;
   - errors every frame after a failed init: missing `destroy`;
   - path not found: a wrapper from section 3.
3. `playtest move` to two or three large areas, checking the console after each.
4. `playtest stop`. Leave nothing behind: no marker parts, no test values.

## 9. Report

- Settings applied, assets moved (old path to new), models created or wrapped.
- Mode changes by kind, models set to SLIM, scripts changed (one line each), prefetches and foci added.
- Everything flagged for the user, with the script, the check number and why.
