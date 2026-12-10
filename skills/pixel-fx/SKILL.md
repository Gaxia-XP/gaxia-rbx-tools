---
name: pixel-fx
description: Use when a Roblox game needs a pixelfx effect (the patch-gg/pixelfx library of 244 pixel-art effects) or a custom effect written in its style, as a sprite sheet on a Pixelated ImageLabel or as a particle flipbook on a ParticleEmitter; triggers pixelfx, pixel effect, pixel art VFX, sprite sheet, flipbook, crit hit, hit spark, torch, coin spray, เอฟเฟกต์พิกเซล, สไปรต์, สไปรต์ชีต, ฟลิปบุ๊ก, เอฟเฟกต์ pixel art. Not for hand-drawn textures (roblox-vfx-art) or multi-layer composed effects (roblox-vfx-compose).
---

# pixel-fx: pixelfx effects as Roblox sprites and flipbooks

**Core principle.** Find an effect, look at it, then export it correctly by construction: straight alpha (no dark dust), no side over 1024 px, crisp nearest-neighbour pixels on particles, the pivot carried through. One CLI does the whole path, so the next pixel game repeats it in a few commands. Nothing is uploaded without the owner's OK for that upload.

The effects come from [pixelfx](https://github.com/patch-gg/pixelfx) (MIT, pinned commit `5294518`), fetched on first use and never vendored (credits in `THIRD_PARTY_NOTICES.md`). Its look is the owner's exception to the house pixel style: `audio-vfx/references/style-pixel.md`, "pixelfx exception".

## 1. Who does what

- **The main session runs the CLI.** It needs Node 18+ and `git` (for the first `setup`), and writes files into the game's repo. `roblox-fx` has no shell, so it never runs it.
- **`roblox-fx` places and tunes** what the CLI produced: it requires the modules, attaches sprites, applies recipes, and sets the spray (speed, spread, count) per use.
- **Upload** goes through the `asset upload` tool, only after the owner's OK for that upload. A group-owned game needs a group-owned upload (section 5).
- Never run pixelfx's own `serve.mjs`, `build-gallery.mjs`, `index.mjs`, any npm or npx command, or its "publish on Patch" step. The CLI does not need them.

Setup: `SK` = the folder that holds this skill (the parent of the base directory shown when it loads). `PX="node $SK/pixel-fx/scripts/pixelfx-rbx.mjs"`. Run it from the game's repo root: the default outputs are `art/pixel-fx/` there.

## 2. Sprite or flipbook

| | Sprite | Flipbook |
|---|---|---|
| What | A sheet on a Pixelated `ImageLabel`, stepped by `ImageRectOffset` (in a `BillboardGui`, `SurfaceGui` or `ScreenGui`) | A square power-of-two texture on a `ParticleEmitter` (`FlipbookLayout` Grid2x2, Grid4x4, Grid8x8) |
| Use for | One effect at one spot: hits, torches, spinning pickups, level-ups, UI bursts | Sprays of many small particles: coin showers, sparks, dust puffs, where spread, speed and count matter |
| Quality | Every frame, full quality, 1 art pixel = 1 image pixel | Only small effects are crisp (nearest-neighbour ×k, k at least 2); a big one is refused and sent to sprite |
| Runtime | `PixelSprite.attach` | `PixelFlipbook.apply` and `burst` |

A persistent single looping effect at one spot is a sprite, never a flipbook: particle Lifetime is capped (about 20 s), so a looping flipbook would pop. Details and rules: `references/carriers.md`.

"Body" effects paint pixelfx's stock 24x38 dummy into their frames (all `status` effects, some `spawn`, `ice`, `scifi`). `find` flags them `body` and `export` refuses them unless `--allow-body`, which bakes the dummy in.

## 3. Workflow

1. **Setup (once per machine).** `$PX setup` clones the pinned pixelfx and makes a disposable stage copy. It reports whether ffmpeg exists (GIF previews need it). `--pixelfx <dir>` or `PIXELFX_DIR` points at an existing clone instead.
2. **Find.** `$PX find <words…>` prints `id  loop|once  WxH  frames@fps  body|-  flipbook:crisp|soft|no  description`. `flipbook:` is a rough hint from the untrimmed canvas (`export` trims first and decides); pick the carrier from section 2.
3. **Preview.** `$PX preview impacts/crit-hit [--palette #1b1b3a,#ffffff] [--opts JSON] [--fps N] [--seed N] [--gif]` writes a contact sheet PNG (and a GIF with ffmpeg) into `art/pixel-fx/preview/`. Show it to the owner; recolour or change options until they like it. `--palette` takes two or more hex colours (`#rgb` or `#rrggbb`), dark to bright.
4. **Export.** `$PX export <effect> --target sprite|flipbook|both [--name Name] [--palette …] [--opts …] [--fps N] [--frames 4|16|64] [--anchor pivot|center] [--allow-body] [--allow-soft] [--compose-manifest path]`. It writes the PNG pages to `art/pixel-fx/sheets/`, updates `art/pixel-fx/manifest.json` and regenerates `art/pixel-fx/PixelFxSheets.luau`. `--target both` names the flipbook `<Name>Flipbook`. It refuses a page file name another asset already owns (`Burst_p1.png` of a multi-page `Burst`, or `burst.png` next to `Burst.png`): pass another `--name`. A flipbook that cannot reach k = 2 fails with "too big for a crisp flipbook": export a sprite, or pass `--allow-soft` (k = 1, marked `soft`, Roblox will filter it).
5. **Owner OK, then upload each page.** Ask the owner to approve the upload (file names and count). Then `asset upload file=<page PNG> name=<Name>` per page. Each returns a Decal id and the Image id.
6. **Measure the served size** in Studio with the snippet below (`script run`) and keep the result. A sheet over 1024 px is silently scaled, and the cells then slice wrong.
7. **Record.** `$PX record --name <Name> --page 1 --decal <id> --image <id> --served 1024x512 [--compose-manifest <the path given to export>]` per page. It fails when the measured size differs from the file's, and rewrites `PixelFxSheets.luau` with the image ids; with `--compose-manifest` it also puts the flipbook's image id into that compose manifest (export cannot: the page was not uploaded yet). An unmeasured page records `servedSize: null`, and every later `export` and `record` warns that its served size is not verified.
8. **Install the three modules** under `ReplicatedStorage`: copy `$SK/pixel-fx/runtime/PixelSprite.luau` and `PixelFlipbook.luau` plus the game's generated `art/pixel-fx/PixelFxSheets.luau` (a Rojo game puts them in `src/`; otherwise `script write`). Name the ModuleScripts `PixelSprite`, `PixelFlipbook`, `PixelFxSheets`.
9. **Play.** `roblox-fx` or the scripter requires them from client code (section 4), then `view screenshot` and a Play test: crisp, no dark fringe, plays once or loops as intended.

Other commands: `$PX new <dir>/<category>/<name> [--loop]` and `$PX check <effect>` for a custom effect (`references/authoring.md`); `$PX calibrate [--grid 2|4|8] [--side 256|512|1024]` writes a numbered flipbook for checking cell order. Exit codes: 0 ok, 1 refused or a check failed, 2 usage error. `PIXELFX_DEBUG=1` adds stacks. Two runs on one machine take turns on the pinned stage (a lock next to it): a run waits up to 2 minutes, then names the run holding it.

Re-exporting an unchanged sheet keeps its upload ids (same sha256: no re-upload). A changed sheet clears them with a warning; an uploaded image cannot be replaced, so the rebuild is a new asset.

### Measuring the served size

Run in Edit mode with `script run`, once per page, with that page's image id. It returns `WxH`; pass it to `record --served`.

```luau
--!strict
-- Measures the size Roblox serves for an uploaded image (script run, Edit mode).
const IMAGE_ID = "rbxassetid://0" -- the page's Image id from `asset upload`

--- Reads the image's size through an EditableImage; nil when Roblox refuses the asset.
local function viaEditableImage(id: string): Vector2?
	const ok, image = pcall(function()
		return game:GetService("AssetService"):CreateEditableImageAsync(Content.fromUri(id))
	end)
	if not ok then
		return nil
	end
	const editable = image :: EditableImage
	const size = editable.Size
	editable:Destroy()
	return size
end

--- Fallback: a Pixelated ImageLabel's ContentImageSize after the image has loaded.
local function viaImageLabel(id: string): Vector2
	const label = Instance.new("ImageLabel")
	label.Image = id
	game:GetService("ContentProvider"):PreloadAsync({ label })
	-- ContentImageSize is missing from luau-lsp's Roblox definitions
	const size = (label :: any).ContentImageSize :: Vector2
	label:Destroy()
	return size
end

const size = viaEditableImage(IMAGE_ID) or viaImageLabel(IMAGE_ID)
return `{size.X}x{size.Y}`
```

If neither method measures it, record without `--served`: `export` and `record` keep warning that the page is unverified. Sheets are 1024 or less by construction, so this is a warning, not a stop.

## 4. Using the modules

Both modules are client-only. The server never draws: it fires an event and each client plays the effect itself. A sprite pages' `images` hold `rbxassetid://` strings; a page that is not uploaded yet is `""` and `attach` and `apply` error on it by name.

`PixelSprite`: `attach(host, def, opts?)` returns a player with `play()`, `stop()` and `destroy()`. The host is a `BasePart` or `Attachment` (a camera-facing `BillboardGui`, sized in studs by `opts.pxStuds`, `opts.front` studs toward the camera) or a `GuiObject` (an `ImageLabel` sized by `opts.pxSize` screen pixels per art pixel). One shared Heartbeat drives every playing sprite; a one-shot hides itself at its end. Attach once and `play()` again on each event instead of attaching per hit. `PixelSprite.preload(defs)` loads the pages so the first play does not pop in.

```luau
--!strict
--[[
CritHitClient: a LocalScript in StarterPlayerScripts. The server fires CritHit with the monster's part;
this client plays the pixel-fx sprite on it. Replace the event and sheet names with the game's own.
]]
const ReplicatedStorage = game:GetService("ReplicatedStorage")

const PixelSprite = require(ReplicatedStorage:WaitForChild("PixelSprite")) :: any
const PixelFxSheets = require(ReplicatedStorage:WaitForChild("PixelFxSheets")) :: any

const critHit = PixelFxSheets.sprites.CritHit -- a sprite asset exported as `--name CritHit`
const FRONT_STUDS = 0.6 -- toward the camera, so the sprite is not inside the body

task.spawn(PixelSprite.preload, { critHit })

-- One player per monster part, made on its first hit and replayed after.
local players: { [BasePart]: any } = {}

const hitEvent = ReplicatedStorage:WaitForChild("CritHit") :: RemoteEvent
hitEvent.OnClientEvent:Connect(function(part: BasePart): ()
	local player = players[part]
	if player == nil then
		player = PixelSprite.attach(part, critHit, { pxStuds = PixelFxSheets.pxStuds, front = FRONT_STUDS })
		players[part] = player
		part.Destroying:Connect(function(): ()
			players[part] = nil
		end)
	end
	player:play()
end)
```

`PixelFlipbook`: `apply(emitter, recipe, overrides?)` sets the texture, layout, mode, framerate, look and timing from the recipe and leaves the spray to the caller (`overrides`: `rate`, `speed`, `spreadAngle`, `acceleration`, `drag`, `lifetime`, `lockedToPart`). `burst(emitter, count)` is one `Emit`. It does not pool or budget particles; a game that uses roblox-vfx-compose's `FxPlayer` takes the flipbook as a texture role instead (`--compose-manifest`).

The compose hand-off carries **only the texture id**. The compose recipe's layer must copy the rest from `PixelFxSheets.flipbooks.<Name>`: `FlipbookLayout` Grid{grid}x{grid}, `FlipbookMode` (OneShot when `oneShot`), `FlipbookFramerate` = `fps`, `Size` = `size`, `Lifetime` = `lifetime`, and the look (`LightEmission` 0, `LightInfluence` 0, FacingCamera, `Rotation`, `RotSpeed` and `Squash` 0). `recipe2luau` never sends `FlipbookBlendFrames` and Roblox cross-fades cells by default, which blurs pixel art: the client must set `FlipbookBlendFrames = false` on the built emitter (or run `PixelFlipbook.apply` on it).

```luau
--!strict
--[[
CoinSprayClient: a LocalScript in StarterPlayerScripts. One emitter is made once at the spawn point;
every Sprayed event bursts it. Replace the event, attachment and recipe names with the game's own.
]]
const ReplicatedStorage = game:GetService("ReplicatedStorage")
const Workspace = game:GetService("Workspace")

const PixelFlipbook = require(ReplicatedStorage:WaitForChild("PixelFlipbook")) :: any
const PixelFxSheets = require(ReplicatedStorage:WaitForChild("PixelFxSheets")) :: any

const COINS_PER_BURST = 12

const spawnPoint = Workspace:WaitForChild("CoinSpawn") :: Attachment

const emitter = Instance.new("ParticleEmitter")
PixelFlipbook.apply(emitter, PixelFxSheets.flipbooks.CoinSpray, {
	speed = NumberRange.new(8, 12),
	spreadAngle = Vector2.new(30, 30),
	acceleration = Vector3.new(0, -20, 0),
})
emitter.Parent = spawnPoint

const sprayed = ReplicatedStorage:WaitForChild("Sprayed") :: RemoteEvent
sprayed.OnClientEvent:Connect(function(): ()
	PixelFlipbook.burst(emitter, COINS_PER_BURST)
end)
```

A sprite on a `GuiObject` host (a UI burst) is the same `attach`, with `{ pxSize = 4 }` instead of `pxStuds`.

## 5. Rules

- **Never upload without the owner's OK for that upload.** Say which files and how many.
- **Group-owned games.** User-owned images do not load in a group-owned game. Before the first upload, check the place's owner with `script run` (`return game.CreatorType.Name .. " " .. game.CreatorId`). If it is a Group, the environment must be `ROBLOX_OPEN_CLOUD_CREATOR_TYPE=Group` with the group's id in `ROBLOX_OPEN_CLOUD_CREATOR_ID`; if it is not, stop and tell the owner what to set instead of making a user-owned asset. The env names are in `skills/orchestrator/references/multi-studio.md`.
- **Pixel size.** `pxStuds` (default 0.145 stud per art pixel, so the 38 px stock dummy is about a 5.5-stud avatar) lives in the manifest once per game; change it there and re-run `export` or `record` to regenerate the module. Sprites and flipbooks both follow the new value (the module computes each flipbook's `size` from it).
- **House look.** For a game whose style guide wants 12 fps and the master palette, export with `--fps 12` and `--palette` (see the pixelfx exception in `style-pixel.md`).
- **Do not run** the roblox-vfx-art gates (T1, T2, PX.ink, PX.margin) on pixel-fx sheets: the CLI's own limits replace them.
- Custom effects, the authoring loop and what the pinned tree allows: `references/authoring.md`. The flipbook recipe, sizing and what Studio measured: `references/carriers.md`.
