# When a hit counts: shots with a flight time, melee swings, hit effects

Load for any attack: a shot, thrown item or spell that flies before it lands, and a melee weapon, claw or punch that winds up and swings before it touches. It covers the server code that deals the damage as well as the client code that draws the attack. Part 1: damage of shots. Part 2: hit effects. Part 3: damage of melee.

Two rules, both on the owner's request (2026-12-22):

1. **Nothing counts as hit until the shot or the weapon reaches the target.** Damage, death, money, slow, burn and every other effect start at the landing, on the server. Never at the click, at the release or at the start of the wind-up.
2. **The hit effect plays on the target, where the target is when the shot lands.**

## 1. Damage lands with the shot (server)

| Wrong | Right |
|---|---|
| `enemy.hp -= damage` in the same step that fires the shot | record the shot with `landAt = now + flight`; apply its damage in the first step where `now >= landAt` |
| one flight time in the client's code, another on the server | one shared value per weapon (`Config.SHOT_FLIGHT`), read by both |
| the client reports that its arrow landed | the server counts the time itself; the client only draws |
| the landing reads the unit's damage | the shot carries its own damage: the unit may merge, move or die while it flies |
| a dead target's damage goes to another enemy | the shot is spent: an enemy that died or got away meanwhile takes nothing |
| every unit keeps firing at an enemy the shots in the air already kill | keep the damage in the air per enemy (`incoming`) and skip an enemy whose `incoming >= hp`; otherwise flight time turns into wasted shots and the units get weaker. With a wind-up, check again at the Release marker: a target that is gone or already covered means pick another one. Leave out a shot that lands only after the enemy reaches the base: it saves nothing |
| shots outlive the round | clear the list when the round ends or the game is destroyed |

An area effect (a bomb, a molotov) picks its victims at the landing, from where they are then, and it still lands when the enemy it was aimed at is gone: store the aimed position with the shot (the module below is for single targets). A burst that deals its damage once deals it when its first bullet lands. A true hitscan weapon (no visible flight) may hit at once.

Land the shots before the "enemy reached the base" check of the same step, so a shot that got there in time counts. The removal reaches the client over the same ordered remote as the shot, so the body falls just after the drawn hit: at a 10 Hz step, 0-0.1 s later.

```luau
--!strict
-- ============================================================
-- ShotLanding (ModuleScript)
-- Location : ServerScriptService/Services/ShotLanding
-- Purpose  : Holds released shots until their flight is over, then deals their damage.
-- API      : ShotLanding.new(onLand) · landing:release(enemyId, damage, flight, now) · landing:step(now)
--            · landing:incoming(enemyId) · landing:clear()
-- Cost     : step is O(shots in the air).
-- ============================================================

type Shot = { enemyId: number, damage: number, landAt: number }

export type ShotLanding = {
	--- Sends a shot on its way. Call it at the clip's Release marker, together with the client's draw event,
	--- after checking that the target is still there and `incoming` doesn't kill it already.
	release: (self: ShotLanding, enemyId: number, damage: number, flight: number, now: number) -> (),
	--- Lands every shot whose flight is over. Call it once per simulation step, before units pick targets.
	step: (self: ShotLanding, now: number) -> (),
	--- Damage in the air at `enemyId`. When it is at least the enemy's health, aim at another one.
	incoming: (self: ShotLanding, enemyId: number) -> number,
	--- Drops every shot: the round ended.
	clear: (self: ShotLanding) -> (),
}

const ShotLanding = {}

--- `onLand` deals the damage. It ignores an id that is gone by now, and returns true when it ended the
--- round: every other shot is dropped then.
function ShotLanding.new(onLand: (enemyId: number, damage: number) -> boolean): ShotLanding
	local shots: { Shot } = {}
	const inAir: { [number]: number } = {}

	return {
		release = function(_self, enemyId, damage, flight, now)
			table.insert(shots, { enemyId = enemyId, damage = damage, landAt = now + flight })
			inAir[enemyId] = (inAir[enemyId] or 0) + damage
		end,
		step = function(_self, now)
			const due: { Shot } = {}
			const flying: { Shot } = {}
			for _, shot in shots do
				table.insert(if now >= shot.landAt then due else flying, shot)
			end
			shots = flying
			for _, shot in due do
				const left = (inAir[shot.enemyId] or 0) - shot.damage
				inAir[shot.enemyId] = if left > 0 then left else nil :: any -- nil drops the key
				if onLand(shot.enemyId, shot.damage) then
					table.clear(shots)
					table.clear(inAir)
					return
				end
			end
		end,
		incoming = function(_self, enemyId)
			return inAir[enemyId] or 0
		end,
		clear = function(_self)
			table.clear(shots)
			table.clear(inAir)
		end,
	}
end

return ShotLanding
```

## 2. The hit effect plays on the target (client)

Never at a position saved when the shot was fired. The target keeps moving while the shot flies: an enemy at 6 studs/s is 1.5 studs away after a 0.25 s arrow, so the burst pops in the empty air beside it.

| Wrong | Right |
|---|---|
| `const to = root.Position` at fire time, then `task.delay(0.25, burst, to)` | keep the target's id; look its position up again on every step and once more at the landing |
| a tween to a fixed end point: it can't be re-aimed | move the shot in one shared loop that re-reads the target (below) |
| only the burst is corrected | the shot homes too; otherwise the arrow lands in one place and the burst plays in another |
| the burst stays in the world while the target walks out of it | for bursts over about 0.1 s: emit from an attachment on the target's root, `LockedToPart = true` |
| holding on to the target's Model | hold its id: a pooled model may already be another enemy. When the id is gone, use the last position seen |

A burst of shots looks the target up for each bullet. This part only draws; `seconds` is the same flight time the server waits (part 1).

```luau
--!strict
-- ============================================================
-- HomingShots (ModuleScript)
-- Location : StarterPlayer/StarterPlayerScripts/HomingShots
-- Purpose  : Flies shots to moving targets and says where each one landed.
-- API      : HomingShots.fire(part, seconds, positionOf, onHit)
-- Cost     : one Heartbeat for every shot in the air; one CFrame per shot per frame.
-- ============================================================

const RunService = game:GetService("RunService")

type Shot = {
	part: BasePart,
	from: Vector3,
	aim: Vector3, -- where the target was last seen
	elapsed: number,
	seconds: number,
	positionOf: () -> Vector3?,
	onHit: (at: Vector3) -> (),
}

const shots: { Shot } = {}

const HomingShots = {}

--- Flies the anchored `part` from where it stands to its target in `seconds`, then destroys it and calls `onHit`.
--- `positionOf` looks the target up by id and returns nil once it is gone; the shot then lands where it was last seen.
function HomingShots.fire(part: BasePart, seconds: number, positionOf: () -> Vector3?, onHit: (at: Vector3) -> ()): ()
	const from = part.Position
	table.insert(shots, {
		part = part,
		from = from,
		aim = positionOf() or from,
		elapsed = 0,
		seconds = seconds,
		positionOf = positionOf,
		onHit = onHit,
	})
end

RunService.Heartbeat:Connect(function(dt: number)
	for i = #shots, 1, -1 do
		const shot = shots[i]
		shot.elapsed += dt
		shot.aim = shot.positionOf() or shot.aim
		if shot.elapsed >= shot.seconds then
			shots[i] = shots[#shots]
			shots[#shots] = nil
			shot.part:Destroy()
			shot.onHit(shot.aim) -- the target's position now, not at fire time
			continue
		end
		const at = shot.from:Lerp(shot.aim, shot.elapsed / shot.seconds)
		if (shot.aim - at).Magnitude > 0.01 then
			shot.part.CFrame = CFrame.lookAt(at, shot.aim)
		end
	end
end)

return HomingShots
```

## 3. Melee: damage lands when the weapon touches (server)

Nothing flies, but the weapon still travels: wind-up, then swing. The clip's `Hit` marker (the strike's end) holds both in one number. Melee differs from a shot in one way: a shot is locked on its target at the release, a swing hits whoever is in reach **at the contact**, so stepping away works.

| Wrong | Right |
|---|---|
| `TakeDamage` in the handler of the click, or as soon as an NPC is in attack range | wait `hitAt` seconds, then deal the damage |
| a guessed delay | `hitAt` = the clip's `Hit` marker ÷ its play speed, one value per weapon in the shared config. Roblox's own tool slash is down at 0.2 s (R6 and R15) |
| the target is picked when the swing starts | pick it at the contact, from where everyone is then |
| the hit lands although the attacker died, was stunned or put the weapon away | check the attacker again at the contact |
| a fast clicker stacks hits | the cooldown starts with the swing and is longer than `hitAt` |
| an NPC's hit comes without a warning | play its wind-up on every client: that is the player's time to dodge. For a hit on a spot (a slam, a falling rock) also `Gaxia.Effects.ShowLanding(point, hitAt, { Radius = reach })` there: its ring closes at the contact (older Gaxia: a ring of your own) |

The client sends "I swing" when the swing starts and plays the clip at once; the server times the contact. With that, a cheater can't skip the wind-up, and the health drops just after the blade arrives, not before. Sending the request at the client's `Hit` marker instead (the `animation` skill's example) also lands at the contact, but then the server only knows the cooldown. Use one or the other: `Melee.swing` behind a request sent at the marker waits the wind-up twice.

```luau
--!strict
-- ServerScriptService.Services.Melee: deals a swing's damage at the contact, not at its start.

--- One melee weapon. `hitAt` is the clip's Hit marker divided by its play speed.
export type Weapon = { damage: number, reach: number, hitAt: number }

const Melee = {}

--- Call it once the swing is accepted (alive, weapon held, cooldown used). `canStillHit` is asked at the contact: the
--- weapon is still held, the attacker isn't stunned, the round still runs.
--- `findTarget` picks from who is in reach then. O(1) here, plus `findTarget`.
function Melee.swing(
	attacker: Model,
	weapon: Weapon,
	canStillHit: () -> boolean,
	findTarget: (from: CFrame, reach: number) -> Humanoid?,
	deal: (target: Humanoid, damage: number) -> ()
): ()
	task.delay(weapon.hitAt, function()
		const humanoid = attacker:FindFirstChildOfClass("Humanoid")
		if not humanoid or humanoid.Health <= 0 or not attacker:IsDescendantOf(workspace) or not canStillHit() then
			return -- the swing was cut short
		end
		const target = findTarget(attacker:GetPivot(), weapon.reach)
		if target then
			deal(target, weapon.damage)
		end
	end)
end

return Melee
```

A long sweep that hits several enemies picks them all at the contact, each at most once per swing. When a player can be hurt and AntiCheat is installed, `RegisterDamage` goes inside `deal`, right before `TakeDamage`: it is valid for 1 second only.

## Check

- Log the health at the release and on every step after it: it stays the same until the flight time has passed, then drops once. Test each weapon, at the real step rate.
- Kill an enemy with the shot: death and money come at the landing. Trash or merge the unit while its shot flies: the damage still lands, with the old value.
- Let the target reach the base while the shot flies, and end the round with shots in the air: no other enemy is hurt and nothing lands afterwards.
- Fire a volley at a crowd of one-shot enemies: one shot per enemy, none wasted.
- Melee: the health is unchanged halfway through the swing and drops at the contact. Then repeat four times and expect no damage: the target steps out of reach, the attacker dies, the attacker is stunned, the weapon is put away, each during the swing.
- Test on a target that **walks at its real speed**, at the longest range. An anchored dummy hides this bug: every burst lands on it.
- Freeze the frame after the landing: the burst's centre is on the body. In code, the distance from the burst to the target's root at that moment is under 0.3 studs.
- Repeat with a target that dies, and one that is removed, while the shot is in the air: the burst plays where it was last seen, never on another enemy.
