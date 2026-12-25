--!strict
-- ============================================================
-- IceDragon (ModuleScript)
-- Location : ReplicatedStorage/IceDragon
-- Purpose  : Plays the dragon's clips and, on this client, the effects and sounds that belong to
--            them. It listens to the Animator, so a clip played by the server gets its effects too.
-- API      : IceDragon.new(model, textures?, crystal?) -> Dragon
-- Cost     : see Effects; between markers a dragon costs one PreSimulation connection.
-- ============================================================

const ReplicatedStorage = game:GetService("ReplicatedStorage")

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
	play: (self: Dragon, name: string, fade: number?) -> AnimationTrack,
	--- The burst and sound of an attack that touched something at `position`.
	impact: (self: Dragon, position: Vector3) -> (),
	--- Stops everything and removes the effects; the model stays.
	destroy: (self: Dragon) -> (),
}

type Handler = (fx: Effects.Effects, clip: string, hit: (clip: string, at: CFrame) -> ()) -> ()

const NEAR_FLOOR = 16 -- studs under the body in which a wing beat still stirs the snow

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
	Inhale = function(fx: Effects.Effects): ()
		fx.set("Inhale", true)
		fx.play("Inhale")
	end,
	Roar = function(fx: Effects.Effects): ()
		fx.set("Inhale", false)
		fx.fire("Roar")
		fx.set("RoarStream", true)
		fx.play("Roar")
	end,
	RoarEnd = function(fx: Effects.Effects): ()
		fx.set("RoarStream", false)
	end,
	BreathStart = function(fx: Effects.Effects): ()
		fx.set("Inhale", false)
		fx.set("Breath", true)
		fx.play("Breath")
		fx.play("IceCrack")
	end,
	BreathEnd = function(fx: Effects.Effects): ()
		fx.set("Breath", false)
		fx.hush("Breath")
	end,
	Whoosh = function(fx: Effects.Effects, clip: string): ()
		if clip == "Claw" then
			fx.set("ClawTrail", true)
		elseif clip == "TailSwipe" then
			fx.set("TailTrail", true)
		else
			fx.play("Growl")
		end
		fx.play("Whoosh")
	end,
	Hit = function(fx: Effects.Effects, clip: string, hit: (clip: string, at: CFrame) -> ()): ()
		hit(clip, fx.point(if clip == "Claw" then "PawFR" elseif clip == "TailSwipe" then "TailTip" else "Mouth"))
	end,
	SwingEnd = function(fx: Effects.Effects): ()
		fx.set("ClawTrail", false)
		fx.set("TailTrail", false)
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

--- What a clip switches on; all of it goes off when the clip stops early (stun, death).
const streamsOf: { [string]: { string } } = {
	Roar = { "Inhale", "RoarStream" },
	IceBreath = { "Inhale", "Breath" },
	Claw = { "ClawTrail" },
	TailSwipe = { "TailTrail" },
}

const NO_STREAMS: { string } = {}

const IceDragon = {}

--- Takes over a dragon model (PrimaryPart "RootPart", MeshPart "Dragon", an Animator, a folder
--- "Animations" of Animation objects named after the clips). `textures` and `crystal` are only for
--- the no-upload preview; by default Cues and the model's own "Crystal" are used.
function IceDragon.new(model: Model, textures: { [string]: Content }?, crystal: MeshPart?): Dragon
	const trove = Gaxia.Trove.new()
	const animator = model:FindFirstChildWhichIsA("Animator", true) :: Animator
	const fx = Effects.new(model, trove, textures, crystal or model:FindFirstChild("Crystal") :: MeshPart?)
	const hit = Gaxia.Signal.new()
	local function onHit(clip: string, at: CFrame): ()
		hit:Fire(clip, at)
	end

	const hooked: { [AnimationTrack]: boolean } = {}
	local function hook(track: AnimationTrack): ()
		if hooked[track] then
			return
		end
		hooked[track] = true
		const clip = track.Name
		for marker, handler in handlers do
			trove:Connect(track:GetMarkerReachedSignal(marker), function(): ()
				if track.WeightTarget > 0.01 then
					handler(fx, clip, onHit)
				end
			end)
		end
		trove:Connect(track.Stopped, function(): ()
			for _, name in streamsOf[clip] or NO_STREAMS do
				fx.set(name, false)
			end
			if clip == "IceBreath" then
				fx.hush("Breath")
			end
		end)
		if clip == "Fly" or clip == "Glide" then
			trove:Connect(track:GetPropertyChangedSignal("IsPlaying"), function(): ()
				fx.set("WingTrail", track.IsPlaying)
			end)
		end
	end

	const tracks: { [string]: AnimationTrack } = {}
	for _, animation in (model:FindFirstChild("Animations") :: Folder):GetChildren() do
		if animation:IsA("Animation") then
			const track = animator:LoadAnimation(animation)
			track.Name = animation.Name
			track.Looped = LOOPS[animation.Name] == true
			tracks[animation.Name] = track
			hook(track)
		end
	end
	trove:Connect(animator.AnimationPlayed, hook) -- clips the server or other scripts play

	const self = { model = model, effects = fx, tracks = tracks, hit = hit } :: Dragon

	function self.play(_: Dragon, name: string, fade: number?): AnimationTrack
		const track = assert(tracks[name], `the dragon has no clip {name}`)
		if track.Looped then
			for other, playing in tracks do
				if other ~= name and playing.IsPlaying and playing.Looped then
					playing:Stop(fade or 0.3)
				end
			end
			if track.IsPlaying then
				return track
			end
		end
		track:Play(fade or 0.15)
		return track
	end

	function self.impact(_: Dragon, position: Vector3): ()
		fx.fire("Impact", CFrame.new(position))
		fx.play("Shatter")
	end

	function self.destroy(_: Dragon): ()
		for _, track in tracks do
			track:Stop(0)
		end
		trove:Destroy()
	end

	return self
end

return IceDragon
