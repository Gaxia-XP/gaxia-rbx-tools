--!strict
-- ============================================================
-- IceDragon (ModuleScript)
-- Location : ReplicatedStorage/IceDragon
-- Purpose  : Plays the dragon's clips and, on this client, the effects and sounds that belong to
--            them. It listens to the Animator, so a clip played by the server gets its effects too.
-- API      : IceDragon.new(model, textures?, crystal?) -> Dragon (waits for the model's parts)
-- Cost     : see Effects; between markers a dragon costs its share of one PreSimulation connection.
-- ============================================================

const ReplicatedStorage = game:GetService("ReplicatedStorage")
const RunService = game:GetService("RunService")

const Gaxia = require(ReplicatedStorage.__GaxPkgs)
const Effects = require(script.Effects)

--- One dragon on this client.
export type Dragon = {
	model: Model,
	effects: Effects.Effects,
	--- Every clip by name: Idle, Walk, Run, TakeOff, Hover, Fly, Glide, Land, Roar, IceBreath,
	--- Claw, Bite, TailSwipe, Hurt, Sleep, Death.
	tracks: { [string]: AnimationTrack },
	--- Fires (clip name, world frame) on the frame an attack is meant to touch: check for a target
	--- there, then call `impact` where it was really touched.
	hit: typeof(Gaxia.Signal.new()),
	--- Plays a clip. A looping clip replaces the looping clip before it; others play on top.
	--- Death stops every other clip and stays down until the next `play`.
	play: (self: Dragon, name: string, fade: number?) -> AnimationTrack,
	--- The burst and sound of an attack that touched something at `position`.
	impact: (self: Dragon, position: Vector3) -> (),
	--- Stops everything and removes the effects; the model stays. Runs by itself when the model is destroyed.
	destroy: (self: Dragon) -> (),
}

type Trove = typeof(Gaxia.Trove.new())
type Hold = (stream: string, on: boolean) -> ()
type Handler = (fx: Effects.Effects, clip: string, hold: Hold, hit: (clip: string, at: CFrame) -> ()) -> ()

const NEAR_FLOOR = 16 -- studs under the body in which a wing beat still stirs the snow
const LYING_STILL = 0.5 -- seconds at the end of Death in which nothing moves any more

local function step(point: string): Handler
	return function(fx: Effects.Effects): ()
		const floor = fx.floor(fx.point(point).Position + Vector3.yAxis * 2, 5)
		if floor then
			fx.fire("Step", floor)
			fx.play("Step")
		end
	end
end

local function slam(fx: Effects.Effects): ()
	const floor = fx.floor(fx.point("Body").Position, NEAR_FLOOR)
	if floor then
		fx.fire("Slam", floor * CFrame.new(0, 0.15, 0))
	end
end

--- Marker name -> what happens. The clips carry the markers.
const handlers: { [string]: Handler } = {
	StepFL = step("PawFL"),
	StepFR = step("PawFR"),
	StepHL = step("PawHL"),
	StepHR = step("PawHR"),
	Flap = function(fx: Effects.Effects, clip: string): ()
		if clip ~= "Fly" then -- at speed the wing-tip trails show the air instead
			fx.fire("Flap")
		end
		fx.play("Flap")
		const floor = fx.floor(fx.point("Body").Position, NEAR_FLOOR)
		if floor then
			fx.fire("Downwash", floor * CFrame.new(0, 0.6, 0))
		end
	end,
	Launch = function(fx: Effects.Effects): ()
		slam(fx)
		fx.play("Whoosh")
	end,
	Land = function(fx: Effects.Effects): ()
		slam(fx)
		fx.play("Thud")
	end,
	Inhale = function(fx: Effects.Effects, _: string, hold: Hold): ()
		hold("Inhale", true)
		fx.play("Inhale")
	end,
	Roar = function(fx: Effects.Effects, _: string, hold: Hold): ()
		hold("Inhale", false)
		fx.fire("Roar")
		hold("RoarStream", true)
		fx.play("Roar")
	end,
	RoarEnd = function(_: Effects.Effects, _: string, hold: Hold): ()
		hold("RoarStream", false)
	end,
	BreathStart = function(fx: Effects.Effects, _: string, hold: Hold): ()
		hold("Inhale", false)
		hold("Breath", true)
		fx.play("Breath")
		fx.play("IceCrack")
	end,
	BreathEnd = function(_: Effects.Effects, _: string, hold: Hold): ()
		hold("Breath", false)
	end,
	Whoosh = function(fx: Effects.Effects, clip: string, hold: Hold): ()
		if clip == "Claw" then
			hold("ClawTrail", true)
		elseif clip == "TailSwipe" then
			hold("TailTrail", true)
		else
			fx.play("Growl")
		end
		fx.play("Whoosh")
	end,
	Hit = function(fx: Effects.Effects, clip: string, _: Hold, hit: (clip: string, at: CFrame) -> ()): ()
		hit(clip, fx.point(if clip == "Claw" then "PawFR" elseif clip == "TailSwipe" then "TailTip" else "Mouth"))
	end,
	SwingEnd = function(_: Effects.Effects, _: string, hold: Hold): ()
		hold("ClawTrail", false)
		hold("TailTrail", false)
	end,
	Hurt = function(fx: Effects.Effects): ()
		fx.fire("Hurt")
		fx.play("Hurt")
	end,
	Breath = function(fx: Effects.Effects): ()
		fx.fire("Snore")
		fx.play("Snore")
	end,
	Cry = function(fx: Effects.Effects): ()
		fx.play("Death")
	end,
	Fall = function(fx: Effects.Effects): ()
		slam(fx)
		fx.play("Thud")
		task.delay(0.7, fx.fire, "Fade", nil)
	end,
}

--- The clips that loop: a track only knows this by itself once its asset has loaded.
const LOOPS: { [string]: boolean } = { Idle = true, Walk = true, Run = true, Hover = true, Fly = true, Glide = true, Sleep = true }

--- What a clip shows for as long as it runs; everything else hangs on the markers.
const WHILE_RUNNING: { [string]: string } = { Fly = "WingTrail", Glide = "WingTrail" }

--- Keeps a fallen dragon down: a clip that ends gives the pose back to the clip below it.
local function holdEnd(track: AnimationTrack): ()
	while track.IsPlaying and (track.Length == 0 or track.TimePosition < track.Length - LYING_STILL) do
		RunService.PreSimulation:Wait()
	end
	if track.IsPlaying then
		track:AdjustSpeed(0)
	end
end

const IceDragon = {}

--- Takes over a dragon model (PrimaryPart "RootPart", MeshPart "Dragon", an Animator, a folder
--- "Animations" of Animation objects named after the clips), and waits for the parts that stream in
--- later. A clip that already runs gets its effects from its next marker on. `textures` and `crystal` are only for the no-upload preview; by default Cues and a MeshPart
--- "Crystal" inside this module are used.
function IceDragon.new(model: Model, textures: { [string]: Content }?, crystal: MeshPart?): Dragon
	const trove = Gaxia.Trove.new()
	const fx = Effects.new(model, trove, textures, crystal or script:FindFirstChild("Crystal") :: MeshPart?)
	const animations = model:WaitForChild("Animations"):GetChildren()
	const animator = model:FindFirstChildWhichIsA("Animator", true) :: Animator
	assert(animator, `{model:GetFullName()} has no Animator`)
	const hit = trove:Add(Gaxia.Signal.new())
	local function onHit(clip: string, at: CFrame): ()
		hit:Fire(clip, at)
	end

	const tracks: { [string]: AnimationTrack } = {}
	const nameOf: { [string]: string } = {} -- animation id -> clip
	--- A track the server plays reaches this client under the name "Animation": only its id says what it is.
	local function clipOf(track: AnimationTrack): string
		const animation = track.Animation
		return (animation and nameOf[animation.AnimationId]) or track.Name
	end

	const heldBy: { [string]: { [AnimationTrack]: boolean } } = {} -- stream -> the tracks that want it on
	local function show(stream: string): ()
		const on = next(heldBy[stream]) ~= nil
		fx.set(stream, on)
		if stream == "Breath" and not on then
			fx.hush("Breath")
		end
	end
	local function holder(track: AnimationTrack): Hold
		return function(stream: string, on: boolean): ()
			const tracksOn = heldBy[stream] or {}
			heldBy[stream] = tracksOn
			tracksOn[track] = if on then true else nil
			show(stream)
		end
	end
	--- Whatever stopped without saying so (while the model was streamed out) lets go of its streams.
	local function release(stopped: AnimationTrack?): ()
		for stream, tracksOn in heldBy do
			for track in tracksOn do
				if track == stopped or not track.IsPlaying then
					tracksOn[track] = nil
				end
			end
			show(stream)
		end
	end

	const hooked: { [AnimationTrack]: Trove } = {}
	const holds: { [AnimationTrack]: Hold } = {}
	local function hook(track: AnimationTrack): ()
		if hooked[track] then
			return
		end
		const links = trove:Extend()
		hooked[track] = links
		const clip = clipOf(track)
		const hold = holder(track)
		holds[track] = hold
		for marker, handler in handlers do
			links:Connect(track:GetMarkerReachedSignal(marker), function(): ()
				if track.WeightTarget > 0.01 then
					handler(fx, clip, hold, onHit)
				end
			end)
		end
		links:Connect(track.Stopped, function(): ()
			release(track)
			if tracks[clip] ~= track then -- not ours: let go of it, AnimationPlayed brings it back
				hooked[track] = nil
				holds[track] = nil
				trove:Remove(links)
			end
		end)
	end
	local function onPlayed(track: AnimationTrack): ()
		hook(track)
		const stream = WHILE_RUNNING[clipOf(track)]
		if stream then
			holds[track](stream, true)
		end
	end

	for _, animation in animations do
		if animation:IsA("Animation") then
			const track = animator:LoadAnimation(animation)
			track.Name = animation.Name
			track.Looped = LOOPS[animation.Name] == true
			nameOf[animation.AnimationId] = animation.Name
			tracks[animation.Name] = track
			hook(track)
		end
	end
	trove:Connect(animator.AnimationPlayed, onPlayed) -- clips the server or other scripts play
	for _, track in animator:GetPlayingAnimationTracks() do -- and those that already run
		onPlayed(track)
	end

	trove:Connect(model.AncestryChanged, function(): ()
		if model:IsDescendantOf(workspace) then
			release()
		end
	end)

	const self = { model = model, effects = fx, tracks = tracks, hit = hit } :: Dragon

	function self.play(_: Dragon, name: string, fade: number?): AnimationTrack
		const track = assert(tracks[name], `the dragon has no clip {name}`)
		const dying = name == "Death"
		for other, playing in tracks do
			if other ~= name and playing.IsPlaying and (dying or other == "Death" or (track.Looped and playing.Looped)) then
				playing:Stop(fade or 0.3)
			end
		end
		if track.Looped and track.IsPlaying then
			return track
		end
		track:Play(fade or 0.15)
		if dying then
			task.spawn(holdEnd, track)
		end
		return track
	end

	function self.impact(_: Dragon, position: Vector3): ()
		fx.fire("Impact", CFrame.new(position))
		fx.play("Shatter")
	end

	local gone = false
	function self.destroy(_: Dragon): ()
		if gone then
			return
		end
		gone = true
		for _, track in tracks do
			track:Stop(0)
		end
		trove:Destroy()
	end
	trove:Connect(model.Destroying, function(): ()
		self:destroy()
	end)

	return self
end

return IceDragon
