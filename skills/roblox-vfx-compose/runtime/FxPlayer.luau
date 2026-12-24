--!strict
--[[
FxPlayer: the client runtime for effects built by recipe2luau.py (ReplicatedStorage.VFX.<name>).

Put this ModuleScript in ReplicatedStorage and require it from client scripts only. The server never
emits particles: it fires an event (for example Rolled {owner, tier, source, at}) and each client plays
the effect itself (PLAYBOOK 3.3, 3.8).

	local FxPlayer = require(ReplicatedStorage.FxPlayer)
	FxPlayer.preload({ "burst_reward_candy" })
	local handle = FxPlayer.play("burst_reward_candy", CFrame.new(-16, 10.81, -8), {
		tier = "Epic", isOwner = true, dimUp = false,
	})
	-- a loop or a hold keeps running until handle:stop()

What play() does, in order (U10.1-U10.3, PLAYBOOK 3.3, 3.8, X4, R4):
	1. Clones the template locally (never replicated) and keeps the `<Layer>@<Tier>` variant of the tier
	   being played in place of its base layer; layers whose FxTiers exclude the tier are removed.
	2. Skips layers by Viewers ("all", "owner", "spectators", "owner_ui") and by place: a layer built
	   with FxPlaces plays only when opts.place is one of them (X5: the places an anchor takes). While
	   CandyDim is up (opts.dimUp) a world effect never plays on the owner's client (X4), unless it was
	   built with dim.
	3. Under reduced motion skips Motion layers (flash, rays, confetti) and follows the recipe's
	   reduced_motion ("off" plays nothing, "hero_only" keeps the focal layer, "static" freezes UI motion,
	   "keep" plays everything).
	4. Budget guard: a running estimate of live particles on screen (EmitCount + Rate x window). Over
	   1,500 it drops Priority 3 layers, then Priority 2; never the focal layer.
	5. Scales by popScale (U4.3 `s`): Size keys, Speed, Acceleration, attachment offsets, beam widths and
	   curves, mesh sizes. Lifetime, Drag, Rate, rotation and colour stay fixed.
	6. Places the clone at the anchor (CFrame, BasePart, Attachment, or a BillboardGui: its adornee's
	   position plus its StudsOffsetWorldSpace and its camera-space StudsOffset; a GuiObject for a UI
	   effect). A host built with facing "camera" takes CFrame.new(anchor) * camera.CFrame.Rotation at
	   fire time.
	   A moving anchor (opts.follow, or an anchor kind "follow"/"character") is followed from one
	   RenderStepped connection per effect, disconnected at cleanup. A host facing "world" or "camera"
	   follows the anchor's position only: a spinning anchor (the altar dice) does not spin the effect.
	7. Fires: :Emit(EmitCount) after EmitDelay; Rate layers on for EmitDuration or Duration (or until
	   stop), each copy of a loop layer FxPhase / Rate later than the first, so copies do not pulse
	   together (TM5); a loop with no EmitCount also emits 1 when its copy turns on (the engine's own
	   first particle comes 1 / Rate later); beams and trails on at StartDelay and off at EndDelay (default 0.25 s); lights on for Duration
	   (default 0.3 s); mesh tweens from the FxTween attributes; UI layers from their FxUi keys.
	8. Cleans up at max(EmitDelay + Lifetime.Max, EndDelay, Duration, tween ends) + 0.2 s: every emitter,
	   beam, trail and light is switched off first, then the clone is destroyed. Nothing is left enabled.
	   handle:stop() on a UI effect fades its layers out over UI_EXIT_FADE first (a held layer never
	   cuts off).

Per frame there are no table or closure allocations: UI keys are cached in arrays at play time, and the
only per-frame work is one pivot update for a followed anchor and number writes for UI layers.

Test hook: FxPlayer.setTestHook(fn) receives (effect, layer, scheduledSeconds, actualSeconds) for every
:Emit, to check that emits land within one frame of the plan (PLAYBOOK 7 item 9: 1/30 s).

Slow motion for captures: FxPlayer.timeScale (default 1) below 1 plays every effect started afterwards
slower by that factor: delays, on-times, tweens, UI keys and cleanup stretch by 1 / timeScale, and every
emitter's TimeScale, every trail's Lifetime and every beam's TextureSpeed follow. A capture tool grabs
frames from the slowed effect; a frame's effect time = wall time since play x timeScale. The test hook
reports effect seconds. Keep it at 1 in a game.
]]

local ContentProvider = game:GetService("ContentProvider")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local FxPlayer = {}

export type PlayOptions = {
	tier: string?, -- "Common" | "Rare" | "Epic" | "Legendary" | "Mythic" | "Press"
	isOwner: boolean?, -- this client is the effect owner (the roller)
	dimUp: boolean?, -- CandyDim is up on this client (X4)
	reduced: boolean?, -- reduced motion for this play (defaults to FxPlayer.reducedMotion)
	popScale: number?, -- U4.3 scale factor s (1 = as authored)
	camera: Camera?, -- camera for facing "camera" hosts (default Workspace.CurrentCamera)
	follow: boolean?, -- follow a moving BasePart / Attachment / GuiObject anchor every frame
	bind: { [string]: BasePart }?, -- real parts for the recipe's existing parts (FxExisting), by name
	place: string?, -- the place the anchor takes now (anchor.modes); layers with FxPlaces play only in theirs
	parent: Instance?, -- where a world clone goes (default Workspace)
	uiParent: Instance?, -- where a UI effect goes (a ScreenGui or GuiObject)
	uiHeightPx: number?, -- H in pixels for a UI effect (default: the anchor GuiObject's height)
}

export type Anchor = CFrame | BasePart | Attachment | BillboardGui | GuiObject

export type Handle = {
	name: string,
	done: boolean,
	stop: (self: Handle) -> (),
}

type Layer = {
	inst: Instance,
	name: string,
	priority: number,
	focal: boolean,
	estimate: number,
}

type UiTrack = {
	gui: GuiObject,
	scale: UIScale?,
	delay: number,
	life: number,
	hold: boolean,
	spin: number,
	pulse: number,
	settle: number,
	rot0: number,
	sizeT: { number },
	sizeV: { number },
	trT: { number },
	trV: { number },
	image: ImageLabel?,
}

type UiFade = { stopAt: number } -- seconds since the play started; -1 while the effect runs

type Active = {
	name: string,
	root: Instance,
	uiHost: GuiObject?,
	estimate: number,
	conn: RBXScriptConnection?,
	done: boolean,
	handle: Handle?,
}

FxPlayer.ROOT_NAME = "VFX"
FxPlayer.SCREEN_BUDGET = 1500 -- R12 / PLAYBOOK 3.8: live particles on screen
FxPlayer.CLEANUP_MARGIN = 0.2 -- seconds (PLAYBOOK 3.8; S5 item 6)
FxPlayer.reducedMotion = false -- the client's REDUCED_MOTION constant
FxPlayer.UI_PULSE_AMP = 0.03 -- a held UI layer's breathing (FxUiPulseHz): +-3 % of its final size [Choice]
FxPlayer.UI_EXIT_FADE = 0.3 -- seconds a UI effect takes to fade out after handle:stop() [Choice]
FxPlayer.timeScale = 1 -- look-dev captures only: 0.1 plays effects started afterwards 10x slower (see the header)

local liveEstimate = 0
local active: { [Active]: boolean } = {}
local warned: { [string]: boolean } = {}
local testHook: ((effect: string, layer: string, scheduled: number, actual: number) -> ())? = nil

local EASE_STYLE: { [string]: Enum.EasingStyle } = {
	Linear = Enum.EasingStyle.Linear,
	Quad = Enum.EasingStyle.Quad,
	Cubic = Enum.EasingStyle.Cubic,
	Quart = Enum.EasingStyle.Quart,
	Quint = Enum.EasingStyle.Quint,
	Sine = Enum.EasingStyle.Sine,
	Back = Enum.EasingStyle.Back,
	Expo = Enum.EasingStyle.Exponential,
	Exponential = Enum.EasingStyle.Exponential,
	Elastic = Enum.EasingStyle.Elastic,
	Bounce = Enum.EasingStyle.Bounce,
	Circular = Enum.EasingStyle.Circular,
}
local EASE_DIR: { [string]: Enum.EasingDirection } = {
	In = Enum.EasingDirection.In,
	Out = Enum.EasingDirection.Out,
	InOut = Enum.EasingDirection.InOut,
}

-- ---------------------------------------------------------------------------------------------
-- small readers
-- ---------------------------------------------------------------------------------------------
local function numAttr(inst: Instance, key: string, default: number): number
	local v = inst:GetAttribute(key)
	if type(v) == "number" then
		return v
	end
	return default
end

local function strAttr(inst: Instance, key: string): string?
	local v = inst:GetAttribute(key)
	if type(v) == "string" then
		return v
	end
	return nil
end

local function warnOnce(key: string, msg: string)
	if not warned[key] then
		warned[key] = true
		warn("[FxPlayer] " .. msg)
	end
end

local function templateRoot(): Instance?
	return ReplicatedStorage:FindFirstChild(FxPlayer.ROOT_NAME)
end

local function isLayer(inst: Instance): boolean
	return inst:GetAttribute("FxLayer") ~= nil
end

local function tierListed(list: string, tier: string): boolean
	for item in string.gmatch(list, "[^,]+") do
		if item == tier then
			return true
		end
	end
	return false
end

local function easing(spec: string): (Enum.EasingStyle, Enum.EasingDirection)
	local styleName, dirName = string.match(spec, "^(%a+)%s*(%a*)$")
	local style = EASE_STYLE[styleName or "Linear"] or Enum.EasingStyle.Linear
	local dir = EASE_DIR[dirName ~= "" and dirName or "Out"] or Enum.EasingDirection.Out
	return style, dir
end

-- a NumberSequence attribute as two arrays (cached once per play: no per-frame allocation)
local function keyArrays(v: any): ({ number }, { number })
	local ts: { number } = {}
	local vs: { number } = {}
	if typeof(v) == "NumberSequence" then
		for i, kp in (v :: NumberSequence).Keypoints do
			ts[i] = kp.Time
			vs[i] = kp.Value
		end
	end
	return ts, vs
end

local function evalKeys(ts: { number }, vs: { number }, t: number, default: number): number
	local count = #ts
	if count == 0 then
		return default
	end
	if t <= ts[1] then
		return vs[1]
	end
	for i = 2, count do
		if t <= ts[i] then
			local t0, t1 = ts[i - 1], ts[i]
			local u = if t1 > t0 then (t - t0) / (t1 - t0) else 0
			return vs[i - 1] + (vs[i] - vs[i - 1]) * u
		end
	end
	return vs[count]
end

-- ---------------------------------------------------------------------------------------------
-- per-layer numbers
-- ---------------------------------------------------------------------------------------------
local function layerEstimate(inst: Instance): number
	if inst:IsA("ParticleEmitter") then
		local e = inst :: ParticleEmitter
		local count = numAttr(e, "EmitCount", 0)
		local window = numAttr(e, "EmitDuration", numAttr(e, "Duration", 0))
		local life = e.Lifetime.Max
		local stream = 0
		if e.Rate > 0 then
			stream = e.Rate * (if window > 0 then math.min(window, life) else life)
		end
		return count + stream
	end
	return 0
end

-- seconds after the trigger when the layer is finished (math.huge for a loop or a hold)
local function layerEnd(inst: Instance): number
	local delay = numAttr(inst, "EmitDelay", 0)
	if inst:IsA("ParticleEmitter") then
		local e = inst :: ParticleEmitter
		local mode = strAttr(e, "FxMode")
		local window = numAttr(e, "EmitDuration", numAttr(e, "Duration", 0))
		if mode == "loop" and window <= 0 then
			return math.huge
		end
		return delay + window + e.Lifetime.Max
	elseif inst:IsA("Beam") then
		return math.max(numAttr(inst, "EndDelay", 0.25), numAttr(inst, "Duration", 0))
	elseif inst:IsA("Trail") then
		return math.max(numAttr(inst, "EndDelay", 0.25), numAttr(inst, "Duration", 0)) + (inst :: Trail).Lifetime
	elseif inst:IsA("Light") then
		return delay + numAttr(inst, "Duration", 0.3)
	elseif inst:IsA("GuiObject") then
		if inst:GetAttribute("FxUiHold") == true then
			return math.huge
		end
		return numAttr(inst, "FxUiDelay", 0) + numAttr(inst, "FxUiLifetime", 1)
	else
		local finish = delay + numAttr(inst, "Duration", 0)
		for i = 1, numAttr(inst, "FxTweenCount", 0) do
			if inst:GetAttribute(("FxTween%dLoop"):format(i)) == true then
				return math.huge
			end
			local e = delay + numAttr(inst, ("FxTween%dDelay"):format(i), 0) + numAttr(inst, ("FxTween%dTime"):format(i), 0)
			finish = math.max(finish, e)
		end
		return finish + numAttr(inst, "TimeBeforeReset", 0)
	end
end

-- ---------------------------------------------------------------------------------------------
-- clone preparation
-- ---------------------------------------------------------------------------------------------
local function resolveTiers(clone: Instance, tier: string?)
	local variants: { Instance } = {}
	local replaced: { [Instance]: { [string]: boolean } } = {}
	for _, d in clone:GetDescendants() do
		local of = d:GetAttribute("FxTierOf")
		if type(of) == "string" then
			table.insert(variants, d)
			local parent = d.Parent
			if parent ~= nil and d:GetAttribute("FxTier") == tier then
				local set = replaced[parent] or {}
				set[of] = true
				replaced[parent] = set
			end
		end
	end
	for _, v in variants do
		if v:GetAttribute("FxTier") ~= tier then
			v:Destroy()
		end
	end
	for parent, set in replaced do
		for of in set do
			local base = parent:FindFirstChild(of)
			if base ~= nil and base:GetAttribute("FxTierOf") == nil then
				base:Destroy()
			end
		end
	end
end

local function viewerAllowed(viewers: string?, isOwner: boolean): boolean
	if viewers == "owner" or viewers == "owner_ui" then
		return isOwner
	elseif viewers == "spectators" then
		return not isOwner
	end
	return true
end

local function collectLayers(clone: Instance): { Layer }
	local out: { Layer } = {}
	for _, d in clone:GetDescendants() do
		if isLayer(d) then
			table.insert(out, {
				inst = d,
				name = strAttr(d, "FxLayer") or d.Name,
				priority = numAttr(d, "Priority", 2),
				focal = d:GetAttribute("FxFocal") == true,
				estimate = layerEstimate(d),
			})
		end
	end
	return out
end

local function scaleNumberSequence(ns: NumberSequence, s: number): NumberSequence
	local kps = {}
	for i, kp in ns.Keypoints do
		kps[i] = NumberSequenceKeypoint.new(kp.Time, kp.Value * s, kp.Envelope * s)
	end
	return NumberSequence.new(kps)
end

-- U4.3: Size keys, Speed, Acceleration, offsets, beam widths and curves, mesh sizes scale by s
local function applyScale(clone: Instance, s: number)
	if math.abs(s - 1) < 1e-4 then
		return
	end
	for _, d in clone:GetDescendants() do
		if d:IsA("ParticleEmitter") then
			d.Size = scaleNumberSequence(d.Size, s)
			d.Speed = NumberRange.new(d.Speed.Min * s, d.Speed.Max * s)
			d.Acceleration = d.Acceleration * s
		elseif d:IsA("Attachment") then
			d.Position = d.Position * s
		elseif d:IsA("Beam") then
			d.Width0 *= s
			d.Width1 *= s
			d.CurveSize0 *= s
			d.CurveSize1 *= s
		elseif d:IsA("BasePart") and d:GetAttribute("FxExisting") ~= true then
			if d:GetAttribute("FxTweenCount") ~= nil then
				d.Size = d.Size * s
				local rest = d:GetAttribute("FxRestSize")
				if typeof(rest) == "Vector3" then
					d:SetAttribute("FxRestSize", rest * s)
				end
				for i = 1, numAttr(d, "FxTweenCount", 0) do
					local key = ("FxTween%dTo"):format(i)
					local to = d:GetAttribute(key)
					if d:GetAttribute(("FxTween%dProp"):format(i)) == "Size" and typeof(to) == "Vector3" then
						d:SetAttribute(key, to * s)
					end
				end
			end
		end
	end
end

local function bindExisting(clone: Instance, bind: { [string]: BasePart }?)
	if bind == nil then
		return
	end
	for _, d in clone:GetDescendants() do
		if d:IsA("BasePart") and d:GetAttribute("FxExisting") == true then
			local real: BasePart? = bind[d.Name]
			if real ~= nil then
				for _, child in d:GetChildren() do
					child.Parent = real -- attachments keep their local CFrame on the real part
				end
			end
		end
	end
end

local function anchorCFrame(anchor: Anchor, camera: Camera?): CFrame
	if typeof(anchor) == "CFrame" then
		return anchor :: CFrame
	elseif typeof(anchor) == "Instance" then
		local inst = anchor :: Instance
		if inst:IsA("BasePart") then
			return inst.CFrame
		elseif inst:IsA("Attachment") then
			return inst.WorldCFrame
		elseif inst:IsA("BillboardGui") then
			-- the billboard's centre: its adornee (or parent), StudsOffsetWorldSpace, and StudsOffset in camera space
			local at = inst.Adornee or inst.Parent
			local pos = Vector3.zero
			if at ~= nil and at:IsA("BasePart") then
				pos = at.Position
			elseif at ~= nil and at:IsA("Attachment") then
				pos = at.WorldPosition
			end
			pos += inst.StudsOffsetWorldSpace
			if camera ~= nil then
				pos += camera.CFrame:VectorToWorldSpace(inst.StudsOffset)
			end
			return CFrame.new(pos)
		end
	end
	return CFrame.new()
end

-- ---------------------------------------------------------------------------------------------
-- firing
-- ---------------------------------------------------------------------------------------------
local function fireEmitter(effect: string, e: ParticleEmitter, t0: number, slow: number)
	local delay = numAttr(e, "EmitDelay", 0)
	local count = numAttr(e, "EmitCount", 0)
	local window = numAttr(e, "EmitDuration", 0)
	local duration = numAttr(e, "Duration", 0)
	local mode = strAttr(e, "FxMode")
	local layerName = strAttr(e, "FxLayer") or e.Name
	if count > 0 then
		task.delay(delay * slow, function()
			if e.Parent == nil then
				return
			end
			e:Emit(count)
			local hook = testHook
			if hook then
				hook(effect, layerName, delay, (os.clock() - t0) / slow)
			end
		end)
	end
	local onFor = if window > 0 then window else duration
	if (window > 0) or (e.Rate > 0 and (mode == "loop" or mode == "spurt" or count == 0)) then
		-- TM5: copy i of n of one loop layer starts i / n of an emission period late (FxPhase = i / n)
		local start = delay + (if e.Rate > 0 then numAttr(e, "FxPhase", 0) / e.Rate else 0)
		task.delay(start * slow, function()
			if e.Parent ~= nil then
				e.Enabled = true
				-- the engine's first Rate particle comes 1 / Rate after Enabled (2 s at Rate 0.5): a loop with no
				-- EmitCount shows one at once, and each copy still keeps its FxPhase offset
				if mode == "loop" and count == 0 then
					e:Emit(1)
				end
			end
		end)
		if onFor > 0 then
			task.delay((start + onFor) * slow, function()
				e.Enabled = false
			end)
		end
	end
end

local function fireWindow(inst: Instance, slow: number)
	-- a Beam or a Trail: on at StartDelay, off at EndDelay (default 0.25 s) or StartDelay + Duration
	local start = numAttr(inst, "StartDelay", numAttr(inst, "EmitDelay", 0))
	local finish = numAttr(inst, "EndDelay", 0.25)
	local duration = numAttr(inst, "Duration", 0)
	if duration > 0 and inst:GetAttribute("EndDelay") == nil then
		finish = start + duration
	end
	local strip = inst :: any
	task.delay(start * slow, function()
		if inst.Parent ~= nil then
			strip.Enabled = true
		end
	end)
	task.delay(finish * slow, function()
		strip.Enabled = false
	end)
end

local function fireLight(light: Light, slow: number)
	local delay = numAttr(light, "EmitDelay", 0)
	task.delay(delay * slow, function()
		if light.Parent ~= nil then
			light.Enabled = true
		end
	end)
	task.delay((delay + numAttr(light, "Duration", 0.3)) * slow, function()
		light.Enabled = false
	end)
end

local function tweenTarget(inst: Instance, prop: string): { Instance }
	local out: { Instance } = {}
	if prop == "Decal.Transparency" then
		for _, c in inst:GetChildren() do
			if c:IsA("Decal") then
				table.insert(out, c)
			end
		end
	else
		table.insert(out, inst)
	end
	return out
end

local function fireTweens(inst: Instance, pivot: CFrame, slow: number)
	local base = numAttr(inst, "EmitDelay", 0)
	local frame = inst:GetAttribute("FxFrame")
	local pos0 = inst:GetAttribute("FxPos0")
	local rot0 = inst:GetAttribute("FxRot0")
	if inst:IsA("Highlight") then
		task.delay(base * slow, function()
			if inst.Parent ~= nil then
				(inst :: Highlight).Enabled = true
			end
		end)
	end
	for i = 1, numAttr(inst, "FxTweenCount", 0) do
		local prop = strAttr(inst, ("FxTween%dProp"):format(i)) or "Transparency"
		local to = inst:GetAttribute(("FxTween%dTo"):format(i))
		local time = numAttr(inst, ("FxTween%dTime"):format(i), 0)
		local delay = base + numAttr(inst, ("FxTween%dDelay"):format(i), 0)
		local loop = inst:GetAttribute(("FxTween%dLoop"):format(i)) == true
		local style, dir = easing(strAttr(inst, ("FxTween%dEasing"):format(i)) or "Linear")
		local goal: { [string]: any } = {}
		local target = inst
		if prop == "Orientation" and inst:IsA("BasePart") and typeof(to) == "Vector3" and typeof(frame) == "CFrame" then
			local p0 = if typeof(pos0) == "Vector3" then pos0 else Vector3.zero
			local r = to :: Vector3
			if loop then
				-- a continuous spin: one full turn per cycle so the repeat is seamless
				local r0 = if typeof(rot0) == "Vector3" then rot0 else Vector3.zero
				local dps = if time > 0 then (r.Y - r0.Y) / time else 0
				local turn = if dps >= 0 then 360 else -360
				r = r0 + Vector3.new(0, turn, 0)
				time = if dps ~= 0 then math.abs(360 / dps) else 1
			end
			goal.CFrame = pivot * frame * CFrame.new(p0) * CFrame.fromOrientation(math.rad(r.X), math.rad(r.Y), math.rad(r.Z))
		elseif prop ~= "Orientation" then
			goal[string.match(prop, "[^.]+$") or prop] = to
		else
			continue
		end
		local info = TweenInfo.new(time * slow, style, dir, if loop then -1 else 0, false, delay * slow)
		for _, t in tweenTarget(target, prop) do
			local ok, tween = pcall(TweenService.Create, TweenService, t, info, goal)
			if ok then
				tween:Play()
			else
				warnOnce("tween:" .. prop, ("cannot tween %s on %s"):format(prop, t:GetFullName()))
			end
		end
	end
end

local function uiTrack(g: GuiObject, reducedStatic: boolean): UiTrack
	local sizeT, sizeV = keyArrays(g:GetAttribute("FxUiSize"))
	local trT, trV = keyArrays(g:GetAttribute("FxUiTransparency"))
	local rotMin = numAttr(g, "FxUiRotMin", 0)
	local rotMax = numAttr(g, "FxUiRotMax", rotMin)
	local track: UiTrack = {
		gui = g,
		scale = g:FindFirstChild("FxScale") :: UIScale?,
		delay = numAttr(g, "FxUiDelay", 0),
		life = math.max(numAttr(g, "FxUiLifetime", 1), 1e-3),
		hold = g:GetAttribute("FxUiHold") == true,
		spin = if reducedStatic then 0 else numAttr(g, "FxUiSpin", 0),
		pulse = if reducedStatic then 0 else numAttr(g, "FxUiPulseHz", 0),
		settle = 1,
		rot0 = rotMin + (rotMax - rotMin) * math.random(),
		sizeT = sizeT,
		sizeV = sizeV,
		trT = trT,
		trV = trV,
		image = if g:IsA("ImageLabel") then g else nil,
	}
	-- the pulse starts once the size keys settle (the first key after which the size stays at its last value)
	for i = #sizeV, 2, -1 do
		track.settle = sizeT[i]
		if sizeV[i - 1] ~= sizeV[#sizeV] then
			break
		end
		track.settle = sizeT[i - 1]
	end
	if reducedStatic and #sizeV > 0 then
		-- the static halo rule: show the final size, no growth
		track.sizeT = { 0 }
		track.sizeV = { sizeV[#sizeV] }
	end
	g.Visible = false
	return track
end

local function stepUi(track: UiTrack, elapsed: number, fade: number)
	local local_t = elapsed - track.delay
	local gui = track.gui
	if local_t < 0 then
		gui.Visible = false
		return
	end
	local t = local_t / track.life
	if t > 1 then
		if not track.hold then
			gui.Visible = false
			return
		end
		t = 1
	end
	gui.Visible = true
	local scale = track.scale
	if scale ~= nil and #track.sizeT > 0 then
		local s = evalKeys(track.sizeT, track.sizeV, t, 1)
		local held = local_t - track.settle * track.life
		if track.pulse > 0 and held > 0 then
			-- a held layer breathes after its entrance keys (ROLL-SPEC 4.2 icon pulse)
			s *= 1 + FxPlayer.UI_PULSE_AMP * math.sin(2 * math.pi * track.pulse * held)
		end
		scale.Scale = s
	end
	local image = track.image
	if image ~= nil and (#track.trT > 0 or fade < 1) then
		-- fade: 1 while the effect runs, down to 0 over UI_EXIT_FADE after handle:stop()
		image.ImageTransparency = 1 - (1 - evalKeys(track.trT, track.trV, t, 0)) * fade
	end
	gui.Rotation = track.rot0 + track.spin * local_t
end

local function switchOff(root: Instance)
	for _, d in root:GetDescendants() do
		if d:IsA("ParticleEmitter") or d:IsA("Beam") or d:IsA("Trail") or d:IsA("Light") then
			(d :: any).Enabled = false
		end
	end
end

local function finish(state: Active)
	if state.done then
		return
	end
	state.done = true
	local conn = state.conn
	if conn ~= nil then
		conn:Disconnect()
		state.conn = nil
	end
	switchOff(state.root)
	local ui = state.uiHost
	if ui ~= nil then
		ui:Destroy()
	end
	state.root:Destroy()
	liveEstimate = math.max(0, liveEstimate - state.estimate)
	active[state] = nil
	local h = state.handle
	if h ~= nil then
		h.done = true
	end
end

-- ---------------------------------------------------------------------------------------------
-- public API
-- ---------------------------------------------------------------------------------------------

--[[ Preloads the textures and meshes of the named templates (ContentProvider:PreloadAsync) in a
coroutine, so the first view is sharp (R4). Logs once when done. ]]
function FxPlayer.preload(names: { string })
	task.spawn(function()
		local root = templateRoot()
		if root == nil then
			warnOnce("root", ("ReplicatedStorage.%s is missing: build the effects first"):format(FxPlayer.ROOT_NAME))
			return
		end
		local list: { Instance } = {}
		for _, name in names do
			local t = root:FindFirstChild(name)
			if t ~= nil then
				table.insert(list, t)
			else
				warnOnce("missing:" .. name, ("no template %s to preload"):format(name))
			end
		end
		local started = os.clock()
		ContentProvider:PreloadAsync(list)
		print(("[FxPlayer] preloaded %d effects in %.2f s"):format(#list, os.clock() - started))
	end)
end

--[[ Records (effect, layer, scheduled s, actual s) for every :Emit; nil switches it off. ]]
function FxPlayer.setTestHook(fn: ((effect: string, layer: string, scheduled: number, actual: number) -> ())?)
	testHook = fn
end

--[[ The live-particle estimate of every effect this module is playing. ]]
function FxPlayer.liveEstimate(): number
	return liveEstimate
end

--[[ Plays one effect. Returns a handle (handle:stop() ends a loop or a hold), or nil when nothing plays
for this viewer (viewers, X4, reduced motion or a missing template). ]]
function FxPlayer.play(name: string, anchor: Anchor, opts: PlayOptions?): Handle?
	local o: PlayOptions = opts or {}
	local root = templateRoot()
	local template = if root ~= nil then root:FindFirstChild(name) else nil
	if template == nil then
		warnOnce("missing:" .. name, ("no template %s.%s"):format(FxPlayer.ROOT_NAME, name))
		return nil
	end
	local tier = o.tier
	local isOwner = o.isOwner == true
	local reduced = if o.reduced ~= nil then o.reduced else FxPlayer.reducedMotion
	local isUi = template:IsA("Folder")
	local rm = strAttr(template, "FxReducedMotion") or "off"

	-- X4: no world layer on the owner's client while CandyDim is up
	if not isUi and isOwner and o.dimUp == true and template:GetAttribute("FxDim") ~= true then
		return nil
	end
	if reduced and rm == "off" then
		return nil
	end

	local clone = template:Clone()
	resolveTiers(clone, tier)

	-- per-layer gates
	local layers = collectLayers(clone)
	local kept: { Layer } = {}
	for _, layer in layers do
		local inst = layer.inst
		local drop = false
		local tiers = strAttr(inst, "FxTiers")
		local places = strAttr(inst, "FxPlaces")
		if tiers ~= nil and tier ~= nil and not tierListed(tiers, tier) then
			drop = true
		elseif places ~= nil and o.place ~= nil and not tierListed(places, o.place) then
			drop = true -- X5: this layer does not fit the place the anchor takes now
		elseif not viewerAllowed(strAttr(inst, "Viewers"), isOwner) then
			drop = true
		elseif reduced then
			local motion = strAttr(inst, "Motion")
			if motion == "flash" or motion == "rays" or motion == "confetti" then
				drop = true
			elseif (rm == "hero_only" or (rm == "static" and not isUi)) and not layer.focal then
				drop = true
			end
		end
		if drop then
			inst:Destroy()
		else
			table.insert(kept, layer)
		end
	end
	-- a layer inside a dropped holder went with it (Destroy takes the subtree): it is not kept, so a play with nothing
	-- left returns nil and the caller's fallback runs, instead of an empty host
	local alive: { Layer } = {}
	for _, layer in kept do
		if layer.inst:IsDescendantOf(clone) then
			table.insert(alive, layer)
		end
	end
	kept = alive

	-- budget guard: drop Priority 3, then 2; never the focal layer
	local total = 0
	for _, layer in kept do
		total += layer.estimate
	end
	for _, level in { 3, 2 } do
		if liveEstimate + total <= FxPlayer.SCREEN_BUDGET then
			break
		end
		local survivors: { Layer } = {}
		for _, layer in kept do
			if layer.priority >= level and not layer.focal then
				total -= layer.estimate
				layer.inst:Destroy()
			else
				table.insert(survivors, layer)
			end
		end
		kept = survivors
	end
	if #kept == 0 then
		clone:Destroy()
		return nil
	end

	applyScale(clone, o.popScale or 1)

	-- slow motion for captures (FxPlayer.timeScale < 1): wall times stretch by `slow`, the engine's own clocks follow
	local timeScale = math.clamp(FxPlayer.timeScale, 0.01, 1)
	local slow = 1 / timeScale
	if timeScale < 1 then
		for _, d in clone:GetDescendants() do
			if d:IsA("ParticleEmitter") then
				d.TimeScale *= timeScale
			elseif d:IsA("Trail") then
				d.Lifetime *= slow
			elseif d:IsA("Beam") then
				d.TextureSpeed *= timeScale
			end
		end
	end

	local state: Active = { name = name, root = clone, estimate = total, done = false }
	local camera: Camera? = o.camera or Workspace.CurrentCamera
	local tracks: { UiTrack } = {}
	local uiFade: UiFade = { stopAt = -1 }
	local startedAt = os.clock()
	local pivot = CFrame.new()

	if isUi then
		local host: GuiObject? = nil
		for _, c in clone:GetChildren() do
			if c:IsA("GuiObject") then
				host = c
				break
			end
		end
		if host == nil then
			clone:Destroy()
			return nil
		end
		local hostGui = host :: GuiObject
		local unit = numAttr(hostGui, "FxUnitPx", 100)
		local heightPx = o.uiHeightPx
		if heightPx == nil and typeof(anchor) == "Instance" and (anchor :: Instance):IsA("GuiObject") then
			heightPx = (anchor :: GuiObject).AbsoluteSize.Y
		end
		local hostScale = hostGui:FindFirstChild("FxScale")
		if hostScale ~= nil and hostScale:IsA("UIScale") then
			hostScale.Scale = (heightPx or unit) / unit * (o.popScale or 1)
		end
		hostGui.Parent = o.uiParent
		state.uiHost = hostGui
		for _, layer in kept do
			if layer.inst:IsA("GuiObject") then
				table.insert(tracks, uiTrack(layer.inst :: GuiObject, reduced and rm == "static"))
			end
		end
		local function place()
			if typeof(anchor) == "Instance" and (anchor :: Instance):IsA("GuiObject") then
				local a = anchor :: GuiObject
				local parentGui = hostGui.Parent
				local origin = Vector2.zero
				-- a ScreenGui counts too: an IgnoreGuiInset layer starts at (0, -inset) in AbsolutePosition space
				-- (measured in Play: (0, -58)), while an anchor in an inset layer starts at 0, so without its origin
				-- the effect lands one top-bar inset too high (Edit mode has no inset and hides it)
				if parentGui ~= nil and parentGui:IsA("GuiBase2d") then
					origin = (parentGui :: GuiBase2d).AbsolutePosition
				end
				local centre = a.AbsolutePosition + a.AbsoluteSize * 0.5 - origin
				hostGui.Position = UDim2.fromOffset(centre.X, centre.Y)
			end
		end
		place()
		local follow = o.follow == true
		state.conn = RunService.RenderStepped:Connect(function()
			local elapsed = (os.clock() - startedAt) * timeScale
			if follow then
				place()
			end
			local fade = 1
			if uiFade.stopAt >= 0 then
				fade = math.clamp(1 - (elapsed - uiFade.stopAt) / FxPlayer.UI_EXIT_FADE, 0, 1)
			end
			for _, track in tracks do
				stepUi(track, elapsed, fade)
			end
		end)
	else
		local model = clone :: Model
		local cf = anchorCFrame(anchor, camera)
		local facing = strAttr(model, "FxFacing") or "anchor"
		if facing == "camera" and camera ~= nil then
			pivot = CFrame.new(cf.Position) * camera.CFrame.Rotation
		elseif facing == "world" then
			pivot = CFrame.new(cf.Position)
		else
			pivot = cf
		end
		model:PivotTo(pivot)
		bindExisting(model, o.bind)
		model.Parent = o.parent or Workspace
		local kind = strAttr(model, "FxAnchorKind")
		local moving = typeof(anchor) == "Instance" and (o.follow == true or kind == "follow" or kind == "character")
		if moving then
			local offset = cf:ToObjectSpace(pivot)
			state.conn = RunService.RenderStepped:Connect(function()
				local now = anchorCFrame(anchor, camera)
				if facing == "camera" and camera ~= nil then
					model:PivotTo(CFrame.new(now.Position) * camera.CFrame.Rotation)
				elseif facing == "world" then
					model:PivotTo(CFrame.new(now.Position))
				else
					model:PivotTo(now * offset)
				end
			end)
		end
	end

	-- fire
	local t0 = os.clock()
	local lastEnd = 0
	for _, layer in kept do
		local inst = layer.inst
		if inst:IsA("ParticleEmitter") then
			fireEmitter(name, inst, t0, slow)
		elseif inst:IsA("Beam") or inst:IsA("Trail") then
			fireWindow(inst, slow)
		elseif inst:IsA("Light") then
			fireLight(inst, slow)
		elseif inst:IsA("BasePart") or inst:IsA("Highlight") then
			fireTweens(inst, pivot, slow)
		end
		lastEnd = math.max(lastEnd, layerEnd(inst))
	end

	liveEstimate += total
	active[state] = true
	local handle: Handle = {
		name = name,
		done = false,
		stop = function(self: Handle)
			if state.done then
				return
			end
			switchOff(state.root)
			local tail = 0
			for _, d in state.root:GetDescendants() do
				if d:IsA("ParticleEmitter") then
					tail = math.max(tail, d.Lifetime.Max * slow)
				end
			end
			if state.uiHost ~= nil and uiFade.stopAt < 0 then
				uiFade.stopAt = (os.clock() - startedAt) * timeScale -- the UI layers fade out; they never cut off
				tail = math.max(tail, FxPlayer.UI_EXIT_FADE * slow)
			end
			task.delay(tail + FxPlayer.CLEANUP_MARGIN, finish, state)
		end,
	}
	state.handle = handle
	if lastEnd < math.huge then
		task.delay(lastEnd * slow + FxPlayer.CLEANUP_MARGIN, finish, state)
	end
	return handle
end

--[[ Stops every effect this module is playing (switches everything off, then cleans up). ]]
function FxPlayer.stopAll()
	for state in active do
		local h = state.handle
		if h ~= nil then
			h:stop()
		else
			finish(state)
		end
	end
end

return FxPlayer
