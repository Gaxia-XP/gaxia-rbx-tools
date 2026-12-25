--!strict
--!optimize 2
-- ============================================================
-- IceDragon.Effects (ModuleScript)
-- Location : ReplicatedStorage/IceDragon/Effects
-- Purpose  : Builds every emitter, trail, light, ice crystal and sound of one dragon once, then
--            fires them. Client only: nothing here touches gameplay.
-- API      : Effects.new(model, trove, textures?) -> Effects (see the type)
-- Cost     : about 45 emitters, 6 trails and 26 pooled parts per dragon, made up front.
--            Firing allocates nothing but tweens; the breath peaks near 130 live particles.
-- ============================================================

const RunService = game:GetService("RunService")
const TweenService = game:GetService("TweenService")
const ReplicatedStorage = game:GetService("ReplicatedStorage")

const Gaxia = require(ReplicatedStorage.__GaxPkgs)
const Cues = require(script.Parent.Cues)

type Trove = typeof(Gaxia.Trove.new())
type Burst = { emitter: ParticleEmitter, count: number, delay: number }
type Voices = { list: { Sound }, next: number, cue: Cues.SoundCue }

--- The effects of one dragon.
export type Effects = {
	--- Bursts every layer of `name`; layers at "Ground" appear at `where`, turned by its rotation.
	fire: (name: string, where: CFrame?) -> (),
	--- Switches the streams, trails and lights of `name` on or off.
	set: (name: string, on: boolean) -> (),
	--- Plays a sound cue; the next voice in turn, pitch varied a little.
	play: (name: string) -> (),
	--- Fades a looped cue out.
	hush: (name: string) -> (),
	--- The floor under `position` (at most `reach` studs down), or nil.
	floor: (position: Vector3, reach: number) -> CFrame?,
	--- World frame of a point on the animated rig (-Z = where it aims).
	point: (name: string) -> CFrame,
}

const PARKED = CFrame.new(0, -5_000, 0)
const RISE = TweenInfo.new(0.16, Enum.EasingStyle.Back, Enum.EasingDirection.Out)
const SINK = TweenInfo.new(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.In)
const THAW = TweenInfo.new(1.2, Enum.EasingStyle.Linear, Enum.EasingDirection.Out, 0, false, 1.3)
const BREATH_STEP = 0.075 -- seconds between two ground hits of the breath
const BREATH_REACH = 75 -- studs
const NO_EMITTERS: { ParticleEmitter } = {}
const NO_TRAILS: { Trail } = {}

local function sequence(keys: { { number } }): NumberSequence
	const points = table.create(#keys) :: { NumberSequenceKeypoint }
	for index, key in keys do
		points[index] = NumberSequenceKeypoint.new(key[1], key[2])
	end
	if keys[#keys][1] < 1 then
		points[#points + 1] = NumberSequenceKeypoint.new(1, keys[#keys][2])
	end
	return NumberSequence.new(points)
end

local function invisiblePart(name: string, size: Vector3): Part
	const part = Instance.new("Part")
	part.Name = name
	part.Size = size
	part.Transparency = 1
	part.Anchored = true
	part.CanCollide, part.CanQuery, part.CanTouch, part.CastShadow = false, false, false, false
	part.CFrame = PARKED
	return part
end

local function buildEmitter(name: string, layer: Cues.Layer, texture: Content): ParticleEmitter
	const emitter = Instance.new("ParticleEmitter")
	emitter.Name = `{name}_{layer.texture}`
	emitter.Enabled = false
	emitter.TextureContent = texture
	if layer.texture == "Puff" then
		emitter.FlipbookLayout = Enum.ParticleFlipbookLayout.Grid2x2
		emitter.FlipbookMode = Enum.ParticleFlipbookMode.Random
		emitter.FlipbookFramerate = NumberRange.new(0)
		emitter.FlipbookStartRandom = true
	end
	emitter.Rate = layer.rate or 0
	emitter.Lifetime = layer.life
	emitter.Speed = layer.speed
	emitter.Size = sequence(layer.size)
	emitter.Transparency = sequence(layer.fade or { { 0, 0 }, { 0.8, 0 }, { 1, 1 } })
	emitter.Color = layer.colors or ColorSequence.new(layer.color or Color3.new(1, 1, 1))
	emitter.SpreadAngle = layer.spread or Vector2.zero
	emitter.Drag = layer.drag or 0
	emitter.Acceleration = layer.accel or Vector3.zero
	emitter.LightEmission = layer.glow or 0
	emitter.LightInfluence = 0
	emitter.ZOffset = layer.z or 0
	emitter.LockedToPart = layer.locked == true
	emitter.EmissionDirection = layer.direction or Enum.NormalId.Front
	if layer.face == "Velocity" then
		emitter.Orientation = Enum.ParticleOrientation.VelocityParallel
		emitter.Rotation = NumberRange.new(-90) -- the engine flies a picture sideways; ours point up
	elseif layer.face == "Flat" then
		emitter.Orientation = Enum.ParticleOrientation.VelocityPerpendicular
		emitter.Rotation = NumberRange.new(0, 360)
	else
		emitter.Rotation = NumberRange.new(0, 360)
		emitter.RotSpeed = layer.spin or NumberRange.new(-20, 20)
	end
	if layer.box then
		emitter.Shape = if layer.inward then Enum.ParticleEmitterShape.Sphere else Enum.ParticleEmitterShape.Box
		emitter.ShapeInOut = if layer.inward
			then Enum.ParticleEmitterShapeInOut.Inward
			else Enum.ParticleEmitterShapeInOut.Outward
		emitter.ShapeStyle = if layer.inward
			then Enum.ParticleEmitterShapeStyle.Surface
			else Enum.ParticleEmitterShapeStyle.Volume
	end
	return emitter
end

const Module = {}

--- Builds the effects of `model`. `textures` replaces the uploaded ids in Cues (used by the preview);
--- `crystal` is the ice crystal mesh. Everything made here is cleaned up with `trove`.
function Module.new(model: Model, trove: Trove, textures: { [string]: Content }?, crystal: MeshPart?): Effects
	const mesh = model:FindFirstChild("Dragon") :: MeshPart
	const rootPart = model.PrimaryPart :: BasePart
	const folder = trove:Add(Instance.new("Folder") :: Instance)
	folder.Name = "IceDragonEffects"
	const params = RaycastParams.new()
	params.FilterDescendantsInstances = { model, folder }
	params.FilterType = Enum.RaycastFilterType.Exclude

	if not textures and next(Cues.textures) == nil then
		warn("IceDragon.Cues.textures is empty: upload the effect pictures and set their ids, or no particle shows")
	end
	local function textureOf(name: string): Content
		if textures and textures[name] then
			return textures[name]
		end
		return if Cues.textures[name] then Content.fromUri(Cues.textures[name]) else Content.none
	end

	-- Hosts: one small invisible part per point and box size, moved onto the animated bone every frame
	const bones: { Bone } = {}
	const offsets: { CFrame } = {}
	const hosts: { BasePart } = {}
	const frames: { CFrame } = {}
	const indexOf: { [string]: number } = {}
	const pointBone: { [string]: Bone } = {}
	const pointOffset: { [string]: CFrame } = {}
	for name, point in Cues.points do
		const bone = mesh:FindFirstChild(point.bone, true)
		assert(bone and bone:IsA("Bone"), `the dragon has no bone {point.bone}`)
		pointBone[name] = bone
		pointOffset[name] = CFrame.new(point.offset) * CFrame.Angles(math.rad(point.pitch or 0), 0, 0)
	end
	local function hostFor(point: string, box: Vector3?): BasePart
		const key = `{point}_{box or Vector3.zero}`
		const known = indexOf[key]
		if known then
			return hosts[known]
		end
		const host = invisiblePart(key, box or Vector3.one * 0.05)
		const index = #hosts + 1
		indexOf[key] = index
		hosts[index] = host
		bones[index] = pointBone[point]
		offsets[index] = pointOffset[point]
		frames[index] = PARKED
		host.Parent = folder
		return host
	end

	const ground: { [string]: BasePart } = {}
	const bursts: { [string]: { Burst } } = {}
	const streams: { [string]: { ParticleEmitter } } = {}
	const trailsOf: { [string]: { Trail } } = {}
	for name, layers in Cues.effects do
		const burstList: { Burst }, streamList: { ParticleEmitter } = {}, {}
		for _, layer in layers do
			const emitter = buildEmitter(name, layer, textureOf(layer.texture))
			if layer.at == "Ground" then
				const host: BasePart = ground[name] or invisiblePart(`Ground_{name}`, Vector3.one * 0.05)
				host.Parent = folder
				ground[name] = host
				emitter.EmissionDirection = layer.direction or Enum.NormalId.Top
				if layer.lift then
					const above = Instance.new("Attachment")
					above.Position = Vector3.new(0, layer.lift, 0)
					above.Parent = host
					emitter.Parent = above
				else
					emitter.Parent = host
				end
			else
				emitter.Parent = hostFor(layer.at, layer.box)
			end
			if layer.count then
				burstList[#burstList + 1] = { emitter = emitter, count = layer.count, delay = layer.delay or 0 }
			else
				streamList[#streamList + 1] = emitter
			end
		end
		bursts[name], streams[name] = burstList, streamList
	end
	for _, info in Cues.trails do
		const bone = mesh:FindFirstChild(info.bone, true) :: Bone
		const host = invisiblePart(`Trail_{info.bone}`, Vector3.one * 0.05)
		const index = #hosts + 1
		hosts[index], bones[index], offsets[index], frames[index] = host, bone, CFrame.identity, PARKED
		const a, b = Instance.new("Attachment"), Instance.new("Attachment")
		a.Position, b.Position = info.a, info.b
		a.Parent, b.Parent = host, host
		const trail = Instance.new("Trail")
		trail.Attachment0, trail.Attachment1 = a, b
		trail.TextureContent = textureOf("Sweep")
		trail.TextureMode = Enum.TextureMode.Stretch
		trail.Lifetime = info.life
		trail.LightEmission, trail.LightInfluence = 0.4, 0
		trail.Transparency = NumberSequence.new(if info.effect == "WingTrail" then 0.45 else 0, 1)
		trail.WidthScale = NumberSequence.new(1, 0.35)
		trail.FaceCamera = info.effect ~= "TailTrail"
		trail.Enabled = false
		trail.Parent = host
		host.Parent = folder
		const list: { Trail } = trailsOf[info.effect] or {}
		list[#list + 1] = trail
		trailsOf[info.effect] = list
	end

	const light = Instance.new("PointLight")
	light.Color = Cues.light.color
	light.Range, light.Brightness, light.Enabled = Cues.light.range, Cues.light.brightness, false
	light.Parent = hostFor("Mouth")

	-- Ice left behind by the breath: crystals and frost patches, reused oldest first
	const crystals: { MeshPart } = {}
	if crystal then
		for index = 1, Cues.crystalPool do
			const copy = crystal:Clone()
			copy.CFrame = PARKED
			copy.CastShadow = false
			copy.Parent = folder
			crystals[index] = copy
		end
	end
	const patches: { { part: Part, decal: Decal, tween: Tween } } = {}
	for index = 1, Cues.frostPool do
		const part = invisiblePart("Frost", Vector3.new(1, 0.05, 1))
		const decal = Instance.new("Decal")
		decal.Face = Enum.NormalId.Top
		decal.TextureContent = textureOf("Frost")
		decal.Parent = part
		part.Parent = folder
		patches[index] = { part = part, decal = decal, tween = TweenService:Create(decal, THAW, { Transparency = 1 }) }
	end
	local nextCrystal, nextPatch = 1, 1
	local function freeze(at: CFrame, away: Vector3): ()
		if #crystals > 0 then
			const part = crystals[nextCrystal]
			nextCrystal = nextCrystal % #crystals + 1
			const scale = 1.1 + math.random() * 1.1
			const size = (crystal :: MeshPart).Size * scale
			part.Size = size
			-- leans away from the dragon, like ice pushed up by the blast
			const lean = CFrame.fromAxisAngle(Vector3.yAxis:Cross(away).Unit, math.rad(12 + math.random() * 22))
			const up = lean * CFrame.Angles(0, math.random() * 6.28, 0)
			const base = CFrame.new(at.Position + Vector3.new(math.random() * 5 - 2.5, 0, math.random() * 5 - 2.5)) * up
			part.CFrame = base * CFrame.new(0, -size.Y * 0.7, 0)
			TweenService:Create(part, RISE, { CFrame = base * CFrame.new(0, size.Y * 0.3, 0) }):Play()
			const token = os.clock()
			part:SetAttribute("Token", token)
			task.delay(1.6 + math.random() * 0.6, function(): ()
				if part:GetAttribute("Token") == token then
					TweenService:Create(part, SINK, { CFrame = base * CFrame.new(0, -size.Y * 0.7, 0) }):Play()
				end
			end)
		end
	end
	local function frost(at: CFrame, width: number): ()
		const patch = patches[nextPatch]
		nextPatch = nextPatch % #patches + 1
		patch.tween:Cancel()
		patch.part.Size = Vector3.new(width, 0.05, width)
		-- each patch a little higher than the last, so that overlapping ones don't flicker
		patch.part.CFrame = at * CFrame.new(0, 0.02 + nextPatch * 0.012, 0) * CFrame.Angles(0, math.random() * 6.28, 0)
		patch.decal.Transparency = 0.35
		patch.tween:Play()
	end

	-- Sounds sit on the body and are heard in 3D
	const voices: { [string]: Voices } = {}
	for name, cue in Cues.sounds do
		const list: { Sound } = {}
		for index = 1, if cue.looped then 1 else math.max(3, #cue.ids) do
			const sound = Instance.new("Sound")
			sound.Name = name
			sound.SoundId = cue.ids[(index - 1) % #cue.ids + 1]
			sound.Volume = cue.volume
			sound.Looped = cue.looped == true
			sound.RollOffMode = Enum.RollOffMode.InverseTapered
			sound.RollOffMinDistance, sound.RollOffMaxDistance = Cues.rolloff.Min, Cues.rolloff.Max
			sound.Parent = rootPart
			trove:Add(sound)
			list[index] = sound
		end
		voices[name] = { list = list, next = 1, cue = cue }
	end

	const self = {} :: Effects

	function self.floor(position: Vector3, reach: number): CFrame?
		const hit = workspace:Raycast(position, Vector3.yAxis * -reach, params)
		if not hit then
			return nil
		end
		const look = rootPart.CFrame.LookVector
		return CFrame.fromMatrix(hit.Position, hit.Normal:Cross(look).Unit * -1, hit.Normal)
	end

	function self.point(name: string): CFrame
		return pointBone[name].TransformedWorldCFrame * pointOffset[name]
	end

	function self.fire(name: string, where: CFrame?): ()
		const host = ground[name]
		if host and where then
			host.CFrame = where
		end
		for _, burst in bursts[name] do
			if burst.delay > 0 then
				task.delay(burst.delay, burst.emitter.Emit, burst.emitter, burst.count)
			else
				burst.emitter:Emit(burst.count)
			end
		end
	end

	local breathing = false
	local sinceHit = 0
	function self.set(name: string, on: boolean): ()
		const emitters: { ParticleEmitter } = streams[name] or NO_EMITTERS
		const trails: { Trail } = trailsOf[name] or NO_TRAILS
		for _, emitter in emitters do
			emitter.Enabled = on
		end
		for _, trail in trails do
			trail.Enabled = on
		end
		if name == "Breath" then
			breathing = on
			sinceHit = -0.3 -- the first shards need this long to reach the floor
		end
		if name == "Breath" or name == "Inhale" then
			light.Enabled = on
		end
	end

	function self.play(name: string): ()
		const set = voices[name]
		const index = set.next
		const sound = set.list[index]
		set.next = set.next % #set.list + 1
		const cue = set.cue
		sound.PlaybackSpeed = cue.speed.Min + math.random() * (cue.speed.Max - cue.speed.Min)
		sound.Volume = cue.volume
		sound.TimePosition = if cue.starts then cue.starts[(index - 1) % #cue.ids + 1] else 0
		sound:Play()
		if cue.length then
			TweenService
				:Create(sound, TweenInfo.new(0.35, Enum.EasingStyle.Linear, Enum.EasingDirection.Out, 0, false, cue.length), { Volume = 0 })
				:Play()
		end
	end

	function self.hush(name: string): ()
		for _, sound in voices[name].list do
			TweenService:Create(sound, TweenInfo.new(0.35), { Volume = 0 }):Play()
			task.delay(0.36, sound.Stop, sound)
		end
	end

	trove:Connect(RunService.PreSimulation, function(dt: number): ()
		for index, bone in bones do
			frames[index] = bone.TransformedWorldCFrame * offsets[index]
		end
		workspace:BulkMoveTo(hosts, frames, Enum.BulkMoveMode.FireCFrameChanged)
		if breathing then
			sinceHit += dt
			if sinceHit >= BREATH_STEP then
				sinceHit = 0
				const mouth = self.point("Mouth")
				const hit = workspace:Raycast(mouth.Position, mouth.LookVector * BREATH_REACH, params)
				if hit then
					const at = CFrame.new(hit.Position)
					self.fire("BreathHit", at)
					if hit.Normal.Y > 0.7 then
						freeze(at, (mouth.LookVector * Vector3.new(1, 0, 1)).Unit)
						if math.random() < 0.45 then
							frost(at, 9 + math.random() * 5)
						end
					end
				end
			end
		end
	end)

	folder.Parent = workspace
	self.set("Aura", true)
	return self
end

return Module
