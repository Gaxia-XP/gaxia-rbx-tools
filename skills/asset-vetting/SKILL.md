---
name: asset-vetting
description: Rules for bringing a Roblox asset someone else made into a game - Creator Store search results, free-model ids, and ids the user pastes (models, meshes, packages, decals, audio). Fixed pass/fail gates for looks, performance budgets, licensing and maturity, and the scripts inside. Use whenever you are about to call asset search or asset insert, or to vet a store model already in the place; the builder, UI, FX, animator, and scripter agents preload it.
user-invocable: false
---

# Asset Vetting

A store asset is done when it passed Gates A–E in order, no script from its author is left that nobody cleared, it fits its budget, and it is placed with its source recorded. The gates are numbers and yes/no checks on purpose: run every one, in order, and don't trade one away because an asset looks good. Pressure (a waiting user, a long task) changes how many candidates you look at, never which gates run.

- **Scope:** anything someone else made. An id the user gives you skips Gates A–B (they chose it), not C–E. Your own uploads and Blender imports skip this skill. To vet a store model that's already in the place, move it into a quarantine folder (Gate C), list its scripts with `explore find root=<folder> class_name=LuaSourceContainer`, and run Gates D–E there.
- **A store asset brings a look, never behavior.** Weapons, tools, NPC AI, admin commands, doors that open, cars that drive, shops, saving: roblox-scripter writes those (scripting skill). When the best-looking model ships with scripts, take the model and delete the scripts.

## 1. Search

- Keep the defaults, free assets by verified creators; change them only when the user asks. A paid asset goes in your report with its `store` link for the user to buy. You never insert it.
- Query the object plus one or two style words from the brief (`"low poly pine tree"`, not `"tree"`). Build the next query from the `refine` words. Search `category: "Model"` (the default) even for a single mesh: only Model results carry `triangles`, `scripts`, and `votes`. `"MeshPart"` results carry none of them, so Gate A can't check their budget.
- `sort: "Ratings"` puts the best-liked first and works with a query. Use `limit: 30`.
- At most 2 queries × 2 pages (`page` = the last `next_page`). Then §9.

## 2. Gate A: the numbers (search results, before any insert)

Skip a candidate that fails any row.

| Field | Passes when |
|---|---|
| `price` | absent (free) |
| `verified` | absent (a verified creator) |
| `votes` | 80% or more up. No `votes` (normal for decals and audio): Gate B decides, or §8 for audio |
| `triangles` | small prop ≤ 1,000 · medium prop ≤ 4,000 · large (vehicle, building, character) ≤ 20,000 |
| `contains.tool` | 0, unless you want a tool |
| `name` | no brand, logo, franchise, celebrity, or real song or artist (the owner can get it taken down); nothing that changes the game's maturity label (blood, gore, alcohol, drugs, gambling, romance) unless the user agreed |

These budgets are about double the modeling skill's, since store assets are rarely optimized. Anything you'll place more than 10 times counts as a small prop, here and in Gate E. Rank the survivors: `scripts: 0` first, then the search's order.

## 3. Gate B: the look (thumbnails)

- `design fetch url=<thumbnail>` for the top 2–3 survivors only; each image costs context. No `thumbnail` → skip it.
- Before looking, write down two style facts from the brief (for example "flat colors, no textures" and "chunky rounded shapes"). Mark each ✓ or ✗ per thumbnail; any ✗ → skip. Also skip watermarks, text or logos in the art, and a pack of many objects when you need one.
- Prominent assets (a hero prop, a character, the music theme): don't pick. Report the top 2–3 (name, id, creator, thumbnail, numbers) and let the user choose. Filler (rocks, crates, click sounds): take the first that passes.

## 4. Gate C: quarantine insert

1. `instance create` a Folder named `Quarantine_<id>` in `ServerStorage`.
2. `asset insert asset_id=<id> parent=ServerStorage.Quarantine_<id>`.
3. If the insert fails (paid, private, in moderation, a plugin), delete the folder and take the next candidate.

In ServerStorage, LocalScripts and Scripts with the default `RunContext` (Legacy) don't run even if someone starts Play. A Script whose `RunContext` is `Server` still runs there, so Gates D–E come before any Play. One folder per asset keeps paths unambiguous (studio-tools §2).

## 5. Gate D: scripts are deleted by default

- The insert result's `scripts` lists every script in the asset. Its `flags` match about ten known patterns, so an unflagged script is not a cleared script.
- Default: delete them all. The Gate E sweep does it, by instance rather than by path: store models repeat names (four `Wheel`s, each with a `Script`), and a path reaches only the first.
- Keep a script only if all of these hold: you are roblox-scripter; the user approved third-party code in this asset; it has no `flags`; `explore read_script` opens it and you read all of it (long ones in parts; `explore inspect` gives `lines`); none of the red flags below appears; and you can say what every line does. If two entries in `scripts` share a path, or a path won't open, you can't review them all: delete them all. Any doubt → delete.

Red flags (one is enough):
1. `require` of anything but a ModuleScript inside the asset: an id (`require(4815162342)`), a variable, `tonumber(…)`, or a path outside the asset.
2. Code from outside or rewritten at runtime: `loadstring`, `getfenv`/`setfenv`, `game:GetObjects`, `InsertService`, `HttpService`.
3. Hidden text: `string.char`, `string.byte`, `string.reverse`, `utf8.char`, `\ddd` or `\x` escapes, long encoded blobs, one enormous line, names like `_0x3f`.
4. Acting differently when watched: `RunService:IsStudio()`, checks of `game.PlaceId`, `game.CreatorId`, or `game.GameId`, long waits before acting.
5. Spreading: moving or cloning itself or other instances into `ServerScriptService`, `ReplicatedFirst`, `StarterPlayer`, `StarterGui`, or other models.
6. Granting power: checks of specific `UserId`s or names, admin or chat commands, kicks or bans, a RemoteEvent that runs what a client sends.
7. Money and other games: `MarketplaceService` prompts, `TeleportService`, changes to `Players`, `Lighting`, or other service settings.

## 6. Gate E: contents

1. Sweep the folder with one `script run` (set `FOLDER` first). It always removes `PackageLink`s: with `AutoUpdate` on, a package copy updates itself when the place is opened in Studio, after your audit. Unless `KEEP_SCRIPTS` is true, it also removes the scripts and what only served them. It lists what needs a decision.

   ```luau
   --!strict
   -- ============================================================
   -- Quarantine sweep: one-off `script run` for asset-vetting Gates D-E
   -- Purpose : removes what a store asset carries besides its look,
   --           and lists what needs a decision. Set FOLDER first.
   -- Returns : { removed = { [class]: count }, failed = { path },
   --             review = { [class]: { path } }, invisible_walls = { path } }
   -- ============================================================

   const FOLDER = "Quarantine_123456" -- the asset's quarantine folder in ServerStorage
   const KEEP_SCRIPTS = false -- true only on the scripter's approved keep path (Gate D)

   -- Removed unless KEEP_SCRIPTS: the scripts, and the pieces that serve them.
   -- IsA matches subclasses: ClickDetector covers DragDetector.
   const SCRIPT_PARTS: { string } = table.freeze({
   	"LuaSourceContainer", "ProximityPrompt", "ClickDetector", "Sound",
   	"BaseRemoteEvent", "RemoteFunction", "BindableEvent", "BindableFunction",
   })
   -- Listed for a decision.
   const REVIEW: { string } = table.freeze({
   	"LuaSourceContainer", "Tool", "Humanoid", "SpawnLocation", "LayerCollector", "Light",
   	"ParticleEmitter", "Beam", "Trail", "Fire", "Smoke", "Sparkles",
   })

   --- The first class in `classes` that `inst` is (IsA), or nil.
   local function firstClass(inst: Instance, classes: { string }): string?
   	for _, name in classes do
   		if inst:IsA(name) then
   			return name
   		end
   	end
   	return nil
   end

   const folder = game:GetService("ServerStorage"):FindFirstChild(FOLDER)
   assert(folder, `ServerStorage.{FOLDER} not found`)

   const removed: { [string]: number } = {}
   const failed: { string } = {} -- locked instances that wouldn't delete
   const review: { [string]: { string } } = {}
   const invisibleWalls: { string } = {}
   for _, inst in folder:GetDescendants() do
   	if not inst:IsDescendantOf(folder) then
   		continue -- destroyed with an ancestor earlier in this loop
   	end
   	const removeAs = if inst:IsA("PackageLink") then "PackageLink"
   		elseif KEEP_SCRIPTS then nil
   		else firstClass(inst, SCRIPT_PARTS)
   	if removeAs then
   		if pcall(inst.Destroy, inst) then
   			removed[removeAs] = (removed[removeAs] or 0) + 1
   		else
   			table.insert(failed, inst:GetFullName())
   		end
   		continue
   	end
   	const reviewAs = firstClass(inst, REVIEW)
   	if reviewAs then
   		const paths = review[reviewAs] or {}
   		table.insert(paths, inst:GetFullName())
   		review[reviewAs] = paths
   	elseif inst:IsA("BasePart") and inst.Transparency >= 0.95 and inst.CanCollide and inst.Name ~= "HumanoidRootPart" then
   		table.insert(invisibleWalls, inst:GetFullName())
   	end
   end
   return { removed = removed, failed = failed, review = review, invisible_walls = invisibleWalls }
   ```

2. `failed` lists what wouldn't delete. For a `PackageLink`, set its `AutoUpdate` to false with `instance set`; if that fails too, or it's anything else, reject the asset.
3. Act on `review`:
   - `Tool`: keep it only if you want a tool; otherwise reject the asset.
   - `Humanoid`: keep it in a character or NPC, delete it in a prop.
   - `SpawnLocation`: delete it; players would spawn there.
   - `LayerCollector` (a GUI in the model): read its texts and images; delete ads, credits, and anything off-style.
   - Lights and effects: count them against the audio-vfx budgets.
   - `LuaSourceContainer` (only with `KEEP_SCRIPTS`): review each script by Gate D. The prompts, remotes, and sounds stayed too; check the sound ids with `audio preview`.
   - `invisible_walls`: delete them or set `CanCollide` false, unless they are the intended collision of something walkable.
4. `explore inspect paths=[<asset>]`:
   - `bounds.size` must be within 15% of the target size in studs. A Model scales with `instance set` `Scale`.
   - `bounds.parts` must be within small prop 30 · medium prop 120 · large 500. Over budget → reject.
   - Bounds much bigger than the visible model mean invisible parts.

## 7. Place it and record the source

- One `instance set`: the asset's final `parent`, a unique `name`, and `attributes: {SourceAssetId: <id>, SourceCreator: "<creator>"}` on its root, so `explore find attribute=SourceAssetId` lists every store asset later. Then place it as your discipline skill says (for the builder: anchor, `CollisionFidelity`, `build drop`).
- `instance delete` the `ServerStorage.Quarantine_<id>` folder. A rejected asset goes with its folder.

## 8. Audio, images, video, fonts

- **Audio** is never inserted. It needs Gate A's `price`, `verified`, and `name` rows and `seconds` that fit the cue (audio-vfx skill). Then `audio preview sound_id=<id>`: `loaded: false` → skip (it isn't shared with this experience). You can't hear, so name your picks and ask the user to listen when it matters.
- **Decals** for UI: Gates A–C, then take `image` from the insert result and delete the folder; the Decal instance isn't needed.
- **Video:** Gates A–B. **Fonts** have no thumbnail: Gate A, then a screenshot of the text set in it.

## 9. When nothing passes

Stop searching after 2 queries × 2 pages, or after 3 inserted candidates were rejected at Gates D–E. Never lower a gate to let one through. Build it instead (modeling skill §2), or report the best 2–3 near-misses with the gate each fails and let the user choose.

## 10. Excuses that skip gates

| Excuse | Why it's wrong |
|---|---|
| "No `flags`, so the scripts are clean." | The scan knows about ten patterns. Backdoors use the ones it doesn't. |
| "Verified creator, 95% of 20,000 votes." | Verification checks who the creator is, and votes can be bought. Neither reads the code. |
| "It needs its scripts to work." | Then it's behavior, and the scripter writes it. Keep the look. |
| "It's in ServerStorage, so it can't run." | A Script with `RunContext` Server runs there. |
| "I'll audit after a quick playtest." | Play runs the scripts. Audit first. |
| "It's only a bit over budget." | The budget is a number. Report the near-miss; the user decides. |
| "The user asked for a free model, so it's fine." | They asked for the asset, not for its author's code. |

## 11. Report

One block per asset you placed:

```text
<name> (<id>) by <creator>: votes <v>, triangles <t>, parts <p>, scripts <n> found / <k> kept
Removed: <the sweep's `removed`, plus what you deleted>
Placed: <path>, <size in studs>
Rejected: <id> (<gate>: <reason>), …
```

For each kept script, add its path and one line on what it does.
