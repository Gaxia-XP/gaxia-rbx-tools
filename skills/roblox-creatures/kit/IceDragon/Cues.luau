--!strict
-- ============================================================
-- IceDragon.Cues (ModuleScript)
-- Location : ReplicatedStorage/IceDragon/Cues
-- Purpose  : The numbers to tune: every sound, every effect layer and where it sits on the rig.
--            Points are offsets from a bone, in studs (-Z = the way the dragon looks).
-- ============================================================

--- One sound cue. Voices are made from `ids` in turn.
export type SoundCue = {
	ids: { string },
	volume: number,
	speed: NumberRange,
	--- Seconds to skip at the head of each file, in the order of `ids`: silence and slow build-up.
	starts: { number }?,
	looped: boolean?,
	--- Seconds after which the voice is faded out (long library recordings).
	length: number?,
}

--- One particle layer. `count` bursts with Emit, `rate` streams while its effect is on.
export type Layer = {
	--- A point from `points`, or "Ground": the floor spot the effect is fired at.
	at: string,
	texture: string,
	count: number?,
	rate: number?,
	delay: number?,
	life: NumberRange,
	speed: NumberRange,
	--- Peak size in studs with its keys: { time, size }.
	size: { { number } },
	--- Transparency keys: { time, transparency }. Default: opaque, then a quick cut.
	fade: { { number } }?,
	color: Color3?,
	--- Colours over a particle's life, instead of `color` (a flame: yellow, orange, smoke).
	colors: ColorSequence?,
	spread: Vector2?,
	drag: number?,
	accel: Vector3?,
	spin: NumberRange?,
	--- "Camera" (default), "Velocity" (long axis along the flight) or "Flat" (lies across the flight).
	face: string?,
	direction: Enum.NormalId?,
	inward: boolean?,
	--- Emission box in studs (default: a point).
	box: Vector3?,
	glow: number?,
	--- Follows the point instead of staying in the world.
	locked: boolean?,
	--- Studs above the floor spot (layers at "Ground"): keeps soft clouds out of the floor.
	lift: number?,
	z: number?,
}

export type Point = { bone: string, offset: Vector3, pitch: number? }

const SNOW = Color3.fromRGB(222, 240, 252)
const MIST = Color3.fromRGB(190, 222, 246)
const DEEP = Color3.fromRGB(140, 200, 245)

const points: { [string]: Point } = {
	Mouth = { bone = "Head", offset = Vector3.new(0, -0.35, -2.9), pitch = -9 },
	Muzzle = { bone = "Head", offset = Vector3.new(0, -0.35, -5.4), pitch = -9 },
	Nose = { bone = "Head", offset = Vector3.new(0, 0.25, -3.7), pitch = -25 },
	Chest = { bone = "Chest", offset = Vector3.new(0, 0, -0.5) },
	Body = { bone = "Body", offset = Vector3.zero },
	WingL = { bone = "F2bL", offset = Vector3.zero, pitch = -90 },
	WingR = { bone = "F2bR", offset = Vector3.zero, pitch = -90 },
	PawFL = { bone = "FToeL", offset = Vector3.new(0, 0, -0.6) },
	PawFR = { bone = "FToeR", offset = Vector3.new(0, 0, -0.6) },
	PawHL = { bone = "HToeL", offset = Vector3.new(0, 0, -0.6) },
	PawHR = { bone = "HToeR", offset = Vector3.new(0, 0, -0.6) },
	TailTip = { bone = "Tail6", offset = Vector3.new(0, 0, 3) },
}

--- Trails: two points on a bone each; `effect` switches them on.
const trails: { { effect: string, bone: string, a: Vector3, b: Vector3, life: number } } = {
	{ effect = "ClawTrail", bone = "FToeR", a = Vector3.new(1.16, -0.35, -1.5), b = Vector3.new(0.95, 0.25, -0.7), life = 0.22 },
	{ effect = "ClawTrail", bone = "FToeR", a = Vector3.new(0.05, -0.3, -1.65), b = Vector3.new(0.05, 0.35, -0.8), life = 0.24 },
	{ effect = "ClawTrail", bone = "FToeR", a = Vector3.new(-1.0, -0.35, -1.5), b = Vector3.new(-0.8, 0.25, -0.7), life = 0.22 },
	{ effect = "TailTrail", bone = "Tail6", a = Vector3.new(0, 0.2, 4), b = Vector3.new(0, 0, 1), life = 0.3 },
	{ effect = "WingTrail", bone = "F1cL", a = Vector3.new(-2.9, -0.5, 2.4), b = Vector3.new(-2.65, -0.45, 2.15), life = 0.16 },
	{ effect = "WingTrail", bone = "F1cR", a = Vector3.new(2.9, -0.5, 2.4), b = Vector3.new(2.65, -0.45, 2.15), life = 0.16 },
}

const effects: { [string]: { Layer } } = {
	-- Always on: a little cold around the body
	Aura = {
		{ at = "Body", texture = "Flake", rate = 5, life = NumberRange.new(1.8, 2.8), speed = NumberRange.new(0.3, 1), size = { { 0, 0 }, { 0.2, 0.5 }, { 0.8, 0.45 }, { 1, 0 } }, spread = Vector2.new(180, 180), accel = Vector3.new(0, -0.9, 0), spin = NumberRange.new(-50, 50), box = Vector3.new(7, 5, 13), glow = 0.4 },
		{ at = "Body", texture = "Puff", rate = 2.5, life = NumberRange.new(2, 3), speed = NumberRange.new(0.4, 0.9), size = { { 0, 0.4 }, { 0.3, 1.8 }, { 1, 2.8 } }, fade = { { 0, 1 }, { 0.3, 0.72 }, { 1, 1 } }, color = MIST, spread = Vector2.new(180, 20), box = Vector3.new(6, 0.5, 12), accel = Vector3.new(0, -0.6, 0), z = -1 },
	},
	Step = {
		{ at = "Ground", texture = "Puff", count = 5, life = NumberRange.new(0.45, 0.7), speed = NumberRange.new(3, 6), size = { { 0, 0.5 }, { 0.3, 1.2 }, { 1, 1.5 } }, fade = { { 0, 0.15 }, { 0.5, 0.45 }, { 1, 1 } }, color = SNOW, spread = Vector2.new(78, 78), drag = 4, lift = 1, z = 2.5 },
		{ at = "Ground", texture = "Chip", count = 5, life = NumberRange.new(0.4, 0.6), speed = NumberRange.new(8, 14), size = { { 0, 0.42 }, { 0.75, 0.36 }, { 1, 0 } }, spread = Vector2.new(55, 55), accel = Vector3.new(0, -45, 0), spin = NumberRange.new(-400, 400), z = 1 },
	},
	-- Wing beat: air pushed down, and a ring of snow when the floor is near
	Flap = {
		{ at = "WingL", texture = "Streak", count = 5, life = NumberRange.new(0.25, 0.4), speed = NumberRange.new(18, 30), size = { { 0, 1.2 }, { 0.4, 2.2 }, { 1, 0 } }, fade = { { 0, 0.5 }, { 1, 0.7 } }, color = SNOW, spread = Vector2.new(16, 16), face = "Velocity", box = Vector3.new(4, 5, 0.5), glow = 0.4 },
		{ at = "WingR", texture = "Streak", count = 5, life = NumberRange.new(0.25, 0.4), speed = NumberRange.new(18, 30), size = { { 0, 1.2 }, { 0.4, 2.2 }, { 1, 0 } }, fade = { { 0, 0.5 }, { 1, 0.7 } }, color = SNOW, spread = Vector2.new(16, 16), face = "Velocity", box = Vector3.new(4, 5, 0.5), glow = 0.4 },
	},
	Downwash = {
		{ at = "Ground", texture = "Puff", count = 10, life = NumberRange.new(0.6, 0.9), speed = NumberRange.new(18, 28), size = { { 0, 0.8 }, { 0.3, 2 }, { 1, 2.6 } }, fade = { { 0, 0.25 }, { 0.45, 0.5 }, { 1, 1 } }, color = SNOW, spread = Vector2.new(180, 0), drag = 3.5, accel = Vector3.new(0, 3, 0), direction = Enum.NormalId.Front, lift = 2.2, z = 2.5 },
	},
	-- Take-off and landing
	Slam = {
		{ at = "Ground", texture = "Ring", count = 1, life = NumberRange.new(0.42), speed = NumberRange.new(0.02), size = { { 0, 4 }, { 0.3, 12 }, { 1, 16 } }, fade = { { 0, 0.1 }, { 0.4, 0.3 }, { 1, 1 } }, face = "Flat", glow = 0.3, z = 1 },
		{ at = "Ground", texture = "Puff", count = 14, life = NumberRange.new(0.7, 1.1), speed = NumberRange.new(30, 42), size = { { 0, 1 }, { 0.25, 2.3 }, { 1, 3 } }, fade = { { 0, 0.1 }, { 0.45, 0.4 }, { 1, 1 } }, color = SNOW, spread = Vector2.new(180, 0), drag = 4, accel = Vector3.new(0, 3, 0), direction = Enum.NormalId.Front, lift = 2.2, z = 2.5 },
		{ at = "Ground", texture = "Chip", count = 18, life = NumberRange.new(0.6, 0.95), speed = NumberRange.new(18, 34), size = { { 0, 0.8 }, { 0.75, 0.65 }, { 1, 0 } }, spread = Vector2.new(60, 60), accel = Vector3.new(0, -60, 0), spin = NumberRange.new(-500, 500), z = 2 },
	},
	-- Air and frost drawn into the mouth
	Inhale = {
		{ at = "Mouth", texture = "Streak", rate = 34, life = NumberRange.new(0.28, 0.36), speed = NumberRange.new(16, 20), size = { { 0, 0 }, { 0.3, 1.7 }, { 1, 0.3 } }, fade = { { 0, 1 }, { 0.3, 0.1 }, { 1, 0 } }, color = DEEP, face = "Velocity", inward = true, box = Vector3.new(11, 11, 11), glow = 0.6, locked = true },
		{ at = "Mouth", texture = "Flake", rate = 16, life = NumberRange.new(0.4, 0.5), speed = NumberRange.new(9, 12), size = { { 0, 0 }, { 0.3, 0.8 }, { 1, 0.2 } }, spin = NumberRange.new(-300, 300), inward = true, box = Vector3.new(9, 9, 9), glow = 0.5, locked = true, z = 1 },
	},
	Roar = {
		{ at = "Muzzle", texture = "Wave", count = 1, life = NumberRange.new(0.5), speed = NumberRange.new(26), size = { { 0, 1.5 }, { 0.35, 6 }, { 1, 9.5 } }, fade = { { 0, 0 }, { 0.5, 0.15 }, { 1, 1 } }, face = "Flat", glow = 0.35, z = 2 },
		{ at = "Muzzle", texture = "Wave", count = 1, delay = 0.16, life = NumberRange.new(0.5), speed = NumberRange.new(26), size = { { 0, 1.5 }, { 0.35, 5.5 }, { 1, 8.5 } }, fade = { { 0, 0 }, { 0.5, 0.2 }, { 1, 1 } }, face = "Flat", glow = 0.35, z = 2 },
		{ at = "Muzzle", texture = "Wave", count = 1, delay = 0.34, life = NumberRange.new(0.5), speed = NumberRange.new(24), size = { { 0, 1.5 }, { 0.35, 5 }, { 1, 7.5 } }, fade = { { 0, 0 }, { 0.5, 0.3 }, { 1, 1 } }, face = "Flat", glow = 0.35, z = 2 },
	},
	RoarStream = {
		{ at = "Mouth", texture = "Streak", rate = 46, life = NumberRange.new(0.22, 0.34), speed = NumberRange.new(45, 70), size = { { 0, 1 }, { 0.4, 4 }, { 1, 0 } }, fade = { { 0, 0.2 }, { 1, 0.4 } }, color = SNOW, spread = Vector2.new(24, 24), face = "Velocity", glow = 0.5 },
		{ at = "Mouth", texture = "Puff", rate = 14, life = NumberRange.new(0.5, 0.8), speed = NumberRange.new(16, 24), size = { { 0, 0.5 }, { 1, 3.4 } }, fade = { { 0, 0.4 }, { 0.5, 0.6 }, { 1, 1 } }, color = MIST, spread = Vector2.new(16, 16), drag = 2 },
	},
	-- The breath: mist outside, shards and streaks as the core
	Breath = {
		{ at = "Mouth", texture = "Puff", rate = 55, life = NumberRange.new(0.4, 0.5), speed = NumberRange.new(52, 60), size = { { 0, 0.7 }, { 0.35, 3 }, { 1, 4.6 } }, fade = { { 0, 0.1 }, { 0.55, 0.3 }, { 1, 1 } }, color = MIST, spread = Vector2.new(7, 7), drag = 0.6, glow = 0.15, z = 1 },
		{ at = "Mouth", texture = "Shard", rate = 42, life = NumberRange.new(0.32, 0.4), speed = NumberRange.new(66, 80), size = { { 0, 0.5 }, { 0.3, 1.7 }, { 0.85, 1.5 }, { 1, 0 } }, spread = Vector2.new(6, 6), face = "Velocity", glow = 0.25, z = 2 },
		{ at = "Mouth", texture = "Streak", rate = 40, life = NumberRange.new(0.24, 0.3), speed = NumberRange.new(85, 105), size = { { 0, 1.5 }, { 0.3, 6 }, { 1, 1 } }, fade = { { 0, 0 }, { 1, 0.3 } }, color = Color3.new(1, 1, 1), spread = Vector2.new(3, 3), face = "Velocity", glow = 0.8, z = 1 },
		{ at = "Mouth", texture = "Flake", rate = 22, life = NumberRange.new(0.45, 0.65), speed = NumberRange.new(34, 55), size = { { 0, 0 }, { 0.3, 1 }, { 1, 0 } }, spread = Vector2.new(13, 13), spin = NumberRange.new(-260, 260), drag = 0.8, glow = 0.4, z = 3 },
	},
	BreathHit = {
		{ at = "Ground", texture = "Puff", count = 2, life = NumberRange.new(0.6, 0.9), speed = NumberRange.new(8, 16), size = { { 0, 1.2 }, { 0.3, 2.3 }, { 1, 3 } }, fade = { { 0, 0.15 }, { 0.5, 0.45 }, { 1, 1 } }, color = SNOW, spread = Vector2.new(60, 60), drag = 2.5, lift = 2.2, z = 2.5 },
		{ at = "Ground", texture = "Chip", count = 2, life = NumberRange.new(0.5, 0.8), speed = NumberRange.new(16, 28), size = { { 0, 0.7 }, { 0.75, 0.6 }, { 1, 0 } }, spread = Vector2.new(50, 50), accel = Vector3.new(0, -60, 0), spin = NumberRange.new(-500, 500), z = 2 },
	},
	-- Fired by the game where an attack really touches something: dragon:impact(position)
	Impact = {
		{ at = "Ground", texture = "Ring", count = 1, life = NumberRange.new(0.24), speed = NumberRange.new(0), size = { { 0, 1.5 }, { 0.35, 4 }, { 1, 5.5 } }, fade = { { 0, 0 }, { 0.5, 0.1 }, { 1, 1 } }, glow = 0.5, z = 2 },
		{ at = "Ground", texture = "Shard", count = 9, life = NumberRange.new(0.22, 0.34), speed = NumberRange.new(26, 44), size = { { 0, 1.2 }, { 0.3, 2.2 }, { 1, 0 } }, spread = Vector2.new(180, 180), face = "Velocity", drag = 3, glow = 0.3, z = 3 },
		{ at = "Ground", texture = "Chip", count = 10, life = NumberRange.new(0.5, 0.75), speed = NumberRange.new(14, 26), size = { { 0, 0.75 }, { 0.75, 0.6 }, { 1, 0 } }, spread = Vector2.new(180, 180), accel = Vector3.new(0, -55, 0), spin = NumberRange.new(-500, 500), z = 2 },
		{ at = "Ground", texture = "Puff", count = 3, life = NumberRange.new(0.4, 0.6), speed = NumberRange.new(5, 10), size = { { 0, 1 }, { 0.3, 1.5 }, { 1, 1.9 } }, fade = { { 0, 0.2 }, { 0.4, 0.5 }, { 1, 1 } }, color = SNOW, spread = Vector2.new(180, 180), drag = 3, z = 2.5 },
	},
	Hurt = {
		{ at = "Chest", texture = "Chip", count = 12, life = NumberRange.new(0.5, 0.8), speed = NumberRange.new(12, 22), size = { { 0, 0.7 }, { 0.75, 0.55 }, { 1, 0 } }, spread = Vector2.new(180, 180), accel = Vector3.new(0, -50, 0), spin = NumberRange.new(-500, 500), box = Vector3.new(3, 3, 3), z = 2 },
	},
	Snore = {
		{ at = "Nose", texture = "Puff", count = 4, life = NumberRange.new(1.5, 2.1), speed = NumberRange.new(1.6, 2.6), size = { { 0, 0.2 }, { 0.4, 0.9 }, { 1, 1.7 } }, fade = { { 0, 0.5 }, { 0.4, 0.55 }, { 1, 1 } }, color = SNOW, spread = Vector2.new(14, 14), drag = 0.9, accel = Vector3.new(0, 0.8, 0) },
		{ at = "Nose", texture = "Flake", count = 2, delay = 0.3, life = NumberRange.new(1.6, 2.2), speed = NumberRange.new(1, 2), size = { { 0, 0 }, { 0.3, 0.5 }, { 1, 0 } }, spread = Vector2.new(30, 30), spin = NumberRange.new(-60, 60), drag = 0.8, accel = Vector3.new(0, 0.5, 0), glow = 0.4 },
	},
	-- The spirit leaves: flakes and shards rise from the body
	Fade = {
		{ at = "Body", texture = "Flake", count = 26, life = NumberRange.new(1.6, 2.6), speed = NumberRange.new(1, 3), size = { { 0, 0 }, { 0.25, 0.9 }, { 1, 0 } }, spread = Vector2.new(30, 30), direction = Enum.NormalId.Top, accel = Vector3.new(0, 2.2, 0), spin = NumberRange.new(-80, 80), box = Vector3.new(8, 2, 18), glow = 0.6, z = 2 },
		{ at = "Body", texture = "Puff", count = 12, life = NumberRange.new(1.4, 2.2), speed = NumberRange.new(1, 2), size = { { 0, 0.8 }, { 0.4, 3 }, { 1, 4.5 } }, fade = { { 0, 0.6 }, { 0.4, 0.65 }, { 1, 1 } }, color = MIST, spread = Vector2.new(40, 40), direction = Enum.NormalId.Top, box = Vector3.new(7, 1, 16) },
	},
}

--- Library sounds are ProSoundEffects / APM uploads, free for use on Roblox.
--- Step, Thud and BreathLoop were made for this dragon (sfx.py): set their uploaded ids here.
const sounds: { [string]: SoundCue } = {
	Roar = { ids = { "rbxassetid://9113987603" }, starts = { 1.45 }, volume = 2, speed = NumberRange.new(0.8, 0.86), length = 1.6 },
	Growl = { ids = { "rbxassetid://9116297045" }, starts = { 0.05 }, volume = 1, speed = NumberRange.new(0.72, 0.82) },
	Hurt = { ids = { "rbxassetid://9113980480" }, volume = 6, speed = NumberRange.new(0.92, 1.05) },
	Death = { ids = { "rbxassetid://9116306262" }, starts = { 0.08 }, volume = 3.5, speed = NumberRange.new(0.55, 0.6) },
	Inhale = { ids = { "rbxassetid://9126102843" }, starts = { 0.25 }, volume = 1.6, speed = NumberRange.new(1.5, 1.6), length = 0.9 },
	Breath = { ids = { "rbxasset://sounds/icedragon/BreathLoop.ogg" }, volume = 0.9, speed = NumberRange.new(0.96, 1.02), looped = true },
	IceCrack = { ids = { "rbxassetid://9114858583", "rbxassetid://9114858588" }, starts = { 0.1, 0.3 }, volume = 0.6, speed = NumberRange.new(1, 1.15), length = 2 },
	Shatter = { ids = { "rbxassetid://9114855870", "rbxassetid://9114856215", "rbxassetid://9114856300" }, starts = { 0.08, 0.28, 0.38 }, volume = 0.9, speed = NumberRange.new(1, 1.15), length = 1.6 },
	Flap = { ids = { "rbxassetid://9120717608", "rbxassetid://9120718082" }, starts = { 0.35, 0.45 }, volume = 0.9, speed = NumberRange.new(0.42, 0.5), length = 0.9 },
	Whoosh = { ids = { "rbxassetid://9120718701", "rbxassetid://9120715547" }, starts = { 0.35, 0.3 }, volume = 0.9, speed = NumberRange.new(0.75, 0.85), length = 0.8 },
	Step = { ids = { "rbxasset://sounds/icedragon/Step.ogg" }, volume = 0.45, speed = NumberRange.new(0.9, 1.1) },
	Thud = { ids = { "rbxasset://sounds/icedragon/Thud.ogg" }, volume = 1, speed = NumberRange.new(0.94, 1.04) },
	Snore = { ids = { "rbxassetid://9116306262" }, starts = { 0.08 }, volume = 0.4, speed = NumberRange.new(0.4, 0.44) },
}

--- Uploaded effect textures (rbxassetid) by name; Preview passes its own instead.
const textures: { [string]: string } = {}

return table.freeze({
	points = points,
	trails = trails,
	effects = effects,
	sounds = sounds,
	textures = textures,
	--- The glow in the mouth while it charges and breathes.
	light = table.freeze({ color = Color3.fromRGB(130, 210, 255), range = 12, brightness = 0.45 }),
	--- Hearing distance of every sound, in studs.
	rolloff = NumberRange.new(25, 260),
	--- Ice crystals and frost patches the breath can leave at once.
	crystalPool = 18,
	frostPool = 8,
	--- Textures drawn as a 2 x 2 sheet of four pictures; each particle shows one of them.
	flipbooks = table.freeze({ Puff = true }) :: { [string]: boolean },
	--- Studs from the camera beyond which a dragon's particles, trails and ice are switched off.
	range = 400,
})
