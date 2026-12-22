# Hit effects on moving targets

Load when a shot, thrown item or spell flies for a while and an effect plays where it lands.

**Rule: a hit effect plays on the target, where the target is when the shot lands.** Never at a position saved when the shot was fired. The target keeps moving while the shot flies: an enemy at 6 studs/s is 1.5 studs away after a 0.25 s arrow, so the burst pops in the empty air beside it.

| Wrong | Right |
|---|---|
| `const to = root.Position` at fire time, then `task.delay(0.25, burst, to)` | keep the target's id; look its position up again on every step and once more at the landing |
| a tween to a fixed end point: it can't be re-aimed | move the shot in one shared loop that re-reads the target (below) |
| only the burst is corrected | the shot homes too; otherwise the arrow lands in one place and the burst plays in another |
| the burst stays in the world while the target walks out of it | for bursts over about 0.1 s: emit from an attachment on the target's root, `LockedToPart = true` |
| holding on to the target's Model | hold its id: a pooled model may already be another enemy. When the id is gone, use the last position seen |

A burst of shots looks the target up for each bullet. The server's damage timing doesn't change: this is client drawing only.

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

## Check

- Test on a target that **walks at its real speed**, at the longest range. An anchored dummy hides this bug: every burst lands on it.
- Freeze the frame after the landing: the burst's centre is on the body. In code, the distance from the burst to the target's root at that moment is under 0.3 studs.
- Repeat with a target that dies, and one that is removed, while the shot is in the air: the burst plays where it was last seen, never on another enemy.
