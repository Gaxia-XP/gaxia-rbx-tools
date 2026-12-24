--!strict
--[[
PixelFlipbook: puts a pixel-fx flipbook recipe (the `flipbooks` of the generated PixelFxSheets module) on a
ParticleEmitter and bursts it.

Put this ModuleScript in ReplicatedStorage next to PixelFxSheets and require it from client scripts only. The
server never emits particles: it fires an event and each client bursts the emitter itself.

	local PixelFlipbook = require(ReplicatedStorage:WaitForChild("PixelFlipbook"))
	local PixelFxSheets = require(ReplicatedStorage:WaitForChild("PixelFxSheets"))
	local emitter = Instance.new("ParticleEmitter")
	PixelFlipbook.apply(emitter, PixelFxSheets.flipbooks.CoinSpray, {
		speed = NumberRange.new(8, 12), spreadAngle = Vector2.new(30, 30), acceleration = Vector3.new(0, -20, 0),
	})
	emitter.Parent = attachment
	PixelFlipbook.burst(emitter, 12) -- on each hit

What apply() sets (spec 5.4 step 7), then the overrides:
	- texture: Texture, FlipbookLayout Grid2x2/4x4/8x8, FlipbookMode OneShot or Loop, FlipbookFramerate
	  (at most 30, the toolkit's pixel look; a OneShot spreads its cells over the Lifetime and ignores it),
	  FlipbookBlendFrames false (no cross-fade between pixel frames), FlipbookStartRandom.
	- look: LightEmission 0, LightInfluence 0, FacingCamera, no Rotation or RotSpeed, Squash 0,
	  Transparency 0, Size = the recipe's size (a particle draws about twice its Size).
	- timing: Lifetime = the recipe's lifetime.
	- spray defaults: Rate 0 (bursts only), LockedToPart false. Speed, SpreadAngle, Acceleration and Drag
	  are the caller's, per use.

Cost: a few property writes per apply(); burst() is one Emit. It does not pool or budget particles: games
that use roblox-vfx-compose's FxPlayer take the flipbook as a texture role instead. That hand-off
(`--compose-manifest`) carries only the texture id: the compose recipe must copy FlipbookLayout,
FlipbookMode, FlipbookFramerate, Size, Lifetime and the look fields above from PixelFxSheets.flipbooks.<Name>,
and the client must set FlipbookBlendFrames = false on the built emitter (or run apply() on it), because
recipe2luau never sends FlipbookBlendFrames and Roblox cross-fades the cells by default.
]]

--- One flipbook particle recipe (a PixelFxSheets.flipbooks entry): `grid` 2, 4 or 8 cells a side, `fps`
--- cells per second, `size` in studs, `lifetime` in seconds.
export type Recipe = { texture: string, grid: number, oneShot: boolean, fps: number, startRandom: boolean, size: number, lifetime: number }

--- Per-use emitter fields apply() sets after the recipe's; a nil field keeps the recipe's value or the
--- emitter's own.
export type Overrides = { rate: number?, speed: NumberRange?, spreadAngle: Vector2?, acceleration: Vector3?, drag: number?, lifetime: NumberRange?, lockedToPart: boolean? }

const MAX_FRAMERATE = 30 -- cells per second: the toolkit's pixel look, not an engine limit

const LAYOUTS: { [number]: Enum.ParticleFlipbookLayout } = table.freeze({
	[2] = Enum.ParticleFlipbookLayout.Grid2x2,
	[4] = Enum.ParticleFlipbookLayout.Grid4x4,
	[8] = Enum.ParticleFlipbookLayout.Grid8x8,
})

--- Sets the recipe's texture, look and timing fields on `emitter`, then the `overrides`. Errors, before
--- it writes anything, when the recipe's texture is not uploaded (image id "") or its grid is not 2, 4 or 8.
--- Writes properties only; allocates the few ranges and sequences it sets.
local function apply(emitter: ParticleEmitter, recipe: Recipe, overrides: Overrides?): ()
	if recipe.texture == "" then
		error("PixelFlipbook: the texture has no image id (not uploaded: upload it and run record)", 2)
	end
	const layout = LAYOUTS[recipe.grid]
	if layout == nil then
		error(`PixelFlipbook: grid must be 2, 4 or 8, not {recipe.grid}`, 2)
	end
	-- texture
	emitter.Texture = recipe.texture
	emitter.FlipbookLayout = layout
	emitter.FlipbookMode = if recipe.oneShot then Enum.ParticleFlipbookMode.OneShot else Enum.ParticleFlipbookMode.Loop
	emitter.FlipbookFramerate = NumberRange.new(math.min(recipe.fps, MAX_FRAMERATE))
	emitter.FlipbookBlendFrames = false
	emitter.FlipbookStartRandom = recipe.startRandom
	-- look
	emitter.LightEmission = 0
	emitter.LightInfluence = 0
	emitter.Orientation = Enum.ParticleOrientation.FacingCamera
	emitter.Rotation = NumberRange.new(0)
	emitter.RotSpeed = NumberRange.new(0)
	emitter.Squash = NumberSequence.new(0)
	emitter.Transparency = NumberSequence.new(0)
	emitter.Size = NumberSequence.new(recipe.size)
	-- timing
	emitter.Lifetime = NumberRange.new(recipe.lifetime)
	-- spray defaults
	emitter.Rate = 0
	emitter.LockedToPart = false
	if not overrides then
		return
	end
	if overrides.rate ~= nil then
		emitter.Rate = overrides.rate
	end
	if overrides.speed ~= nil then
		emitter.Speed = overrides.speed
	end
	if overrides.spreadAngle ~= nil then
		emitter.SpreadAngle = overrides.spreadAngle
	end
	if overrides.acceleration ~= nil then
		emitter.Acceleration = overrides.acceleration
	end
	if overrides.drag ~= nil then
		emitter.Drag = overrides.drag
	end
	if overrides.lifetime ~= nil then
		emitter.Lifetime = overrides.lifetime
	end
	if overrides.lockedToPart ~= nil then
		emitter.LockedToPart = overrides.lockedToPart
	end
end

--- Emits `count` particles from `emitter` at once (one Emit call).
local function burst(emitter: ParticleEmitter, count: number): ()
	emitter:Emit(count)
end

const PixelFlipbook = {
	apply = apply,
	burst = burst,
}

return PixelFlipbook
