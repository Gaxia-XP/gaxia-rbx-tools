# Dash (and any short burst of movement)

A dash that goes the same way every time and never throws the character into the air. Measured in a real game (Cooking Battle, 2026-12-26: 60 studs/s for 0.2 s, about 14 studs with the coasting).

**Use `Gaxia.Dash` when the place has it** (the module `ReplicatedStorage.__GaxPkgs.Client.DashController`; bundles from `1.0.0+2c57923` on):

```lua
-- client; true when a dash started
local started = Gaxia.Dash.Start(direction, { Speed = 60, Time = 0.2 }) -- direction nil: where the player steers
```

It follows rules 1 to 3 below, slides along walls, and adds `Gaxia.Dash.Stop()` and `Gaxia.Dash.IsDashing()`. It has no cooldown: rule 4 and "Starting it" stay your code. The playbook is `gaxia-packages/playbooks/game/dash-and-cartoon-effects.md`. An older Gaxia lacks it: use the module below, and don't add both. The measurements on this page were made with the module below.

Neither is for places on Server Authority: there the movement belongs in the shared simulation (`server-authority.md`). Check Roblox's Character Controller Library before you write your own there.

## Who does what

| Side | Job |
|---|---|
| The player's client | starts the push the moment the button is pressed, times it, slows it before obstacles, ends it |
| The server | decides whether the use counts: alive, right class or item, cooldown over; sets the cooldown (an attribute the client reads); tells everyone else to play the effect |

The client simulates its own character, so a push made by the server is only a wish that arrives late and leaves at another moment:

| Measured | Server makes and removes the push | Client runs it |
|---|---|---|
| Smooth client | 13.6 to 14.6 studs | 14.1 to 14.3 |
| Client hangs 0.18 s during the dash | 8.6 to 10.1 | 14.1 to 14.3 |
| Simulated 4G | 13.3 to 15.5 | 14.1 to 14.3 |
| Straight at a counter 2 studs away | hopped in 3 of 21 (up to 2.2 studs) | 0 of 35 |

## The four rules

1. **Count simulated time, not the clock.** One frame simulates about 0.067 s at most, however long the client hung. `task.delay(0.2)` therefore ends the push early. Subtract the `dt` of `RunService.PreSimulation`. The dash still ends on a whole step: at 15 frames a second that is up to 2 studs either way.
2. **Slow down before the obstacle.** Capping the force only makes hops rarer, and stopping at contact was still too late (one hop of 3.8 studs). `Blockcast` ahead on every step and let the speed into the surface be at most `gap * 20` studs/s. Take only that part away, and the character slides along a wall it meets at an angle.
3. **Cap the force** (`MaxForce = AssemblyMass * 2400`). Under about 600 the Humanoid's own braking wins; unlimited, the solver throws the character.
4. **A press that started no dash must not cost the cooldown.** A press just before the cooldown ends is too early for the client, but reaches the server after it. Tell the server that nothing started, and let it refuse. Until the server has answered, start no second dash.

## The module, for a place whose Gaxia has no `Dash`

```luau
--!strict
-- Dash: pushes this player's own character along the ground. A client module (StarterPlayerScripts).
const Players = game:GetService("Players")
const RunService = game:GetService("RunService")

-- the most the push may speed the character up (studs/s^2); less than about 600 can't beat the Humanoid's own braking
const ACCELERATION = 2400
-- the speed into an obstacle, per stud left to it (1/s)
const APPROACH = 20
-- the gap that counts as touching, in studs
const TOUCHING = 0.1

local stop: (() -> ())? = nil

-- Pushes this player's character along the level direction `dir` at `speed` studs/s for `duration` simulated seconds.
-- False when it can't be pushed now.
return function(dir: Vector3, speed: number, duration: number): boolean
	const character = Players.LocalPlayer.Character
	if not character then return false end
	const hum = character:FindFirstChildOfClass("Humanoid")
	const root = hum and hum.RootPart
	if not hum or not root or hum.Health <= 0 or root.Anchored then return false end
	if stop then stop() end

	const params = RaycastParams.new()
	params.FilterDescendantsInstances = { character }
	params.RespectCanCollide = true
	params.CollisionGroup = root.CollisionGroup
	-- a little smaller than the root: a cast doesn't see what its box already touches
	const box = root.Size - Vector3.one * TOUCHING

	const attachment = Instance.new("Attachment")
	attachment.Name = "DashAttachment"
	const push = Instance.new("LinearVelocity")
	push.Attachment0 = attachment
	push.RelativeTo = Enum.ActuatorRelativeTo.World
	-- only the ground plane: gravity and the floor still hold the character down
	push.VelocityConstraintMode = Enum.VelocityConstraintMode.Plane
	push.PrimaryTangentAxis = Vector3.xAxis
	push.SecondaryTangentAxis = Vector3.zAxis
	push.ForceLimitMode = Enum.ForceLimitMode.Magnitude
	push.MaxForce = root.AssemblyMass * ACCELERATION

	const function Aim(dt: number)
		-- a long step must not carry the character past what the cast saw
		const approach = math.min(APPROACH, 0.8 / dt)
		local velocity = dir * speed
		-- twice: the way along one obstacle can lead into another (a corner)
		for _ = 1, 2 do
			if velocity.Magnitude < 1 then break end
			const hit = workspace:Blockcast(root.CFrame, box, velocity.Unit * (velocity.Magnitude / approach + TOUCHING), params)
			if not hit then break end
			const flat = Vector3.new(hit.Normal.X, 0, hit.Normal.Z)
			if flat.Magnitude < 0.1 then break end
			const normal = flat.Unit
			const into = -velocity:Dot(normal)
			const gap = hit.Distance * -velocity.Unit:Dot(normal) - TOUCHING
			velocity += normal * math.max(0, into - math.max(0, gap) * approach)
		end
		push.PlaneVelocity = Vector2.new(velocity.X, velocity.Z)
	end
	Aim(1 / 60)
	push.Parent = attachment
	attachment.Parent = root

	local left = duration
	local stepped: RBXScriptConnection
	const function End()
		stepped:Disconnect()
		attachment:Destroy()
		stop = nil
	end
	stepped = RunService.PreSimulation:Connect(function(dt: number)
		-- whole steps only: the last one counts when at least half of it is due
		if left < dt / 2 or hum.Health <= 0 or not root:IsDescendantOf(workspace) then
			End()
			return
		end
		left -= dt
		Aim(dt)
	end)
	stop = End
	return true
end
```

`RespectCanCollide` and the root's `CollisionGroup` make the cast see what the body would hit, and nothing else. The cast is as tall as the root: something solid but lower than the root's underside is not seen.

## Starting it

`Dash(…)` is the module above. With Gaxia, write `Gaxia.Dash.Start(flatLook, { Speed = stats.Speed, Time = stats.Duration })` in its place; the rest is the same.

```lua
-- client: the button
local askedAt = -math.huge -- a dash that started and the server hasn't answered yet
player:GetAttributeChangedSignal("AbilityReadyAt"):Connect(function() askedAt = -math.huge end)

local function press()
	local waitingForServer = os.clock() - askedAt < 5
	local started = isReady() and not waitingForServer and Dash(flatLook, stats.Speed, stats.Duration)
	if started then askedAt = os.clock() end -- before the remote: a second press must not dash again
	AbilityRemote:FireServer(started)
end

-- server: movement is not its job, the cooldown is
if not started or now < readyAt or humanoid.Health <= 0 then refuse(player) return end
player:SetAttribute("AbilityReadyAt", now + stats.Cooldown)
```

- `isReady` compares `workspace:GetServerTimeNow()` with the attribute; the wait for the server ends when the attribute changes, or after 5 s (a refused use changes nothing).
- Don't raise `WalkSpeed` for the dash: it reaches the client late, stays a moment too long and gives a player holding the stick extra distance.
- A speed or teleport check must allow the dash. Gaxia's needs two fast samples 0.5 s apart and a jump of 50 studs, so 14 studs in 0.2 s passes. Longer or repeated dashes: allow them on the server while the ability runs.
- A cheater can move without the button either way: the cooldown protects the ability's effects, the speed check the movement (`security.md`).

## Testing it

- Wait until the client steps under 0.02 s before you measure: while joining it runs at 15 to 20 frames a second.
- Stand the character at the start point on the client; a `PivotTo` from the server can arrive after the dash began.
- Record every `PostSimulation` step: farthest distance, highest rise, speed at the end.
- Cases: open floor 4 times, 4 times with a busy loop of 0.18 s on the client, straight and at 45 degrees into each kind of obstacle from 2 studs away (3 times or more: hops are random), outer walls and corners, simulated 4G.
