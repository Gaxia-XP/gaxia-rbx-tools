-- standable_noquery.luau — run with `script run` (Edit mode). Read-only.
-- Lists parts a player can STAND on (CanCollide) that raycasts can't see (CanQuery = false).
-- The anti-cheat ground probe (Blockcast, RespectCanCollide) misses them, so a player standing
-- on one reads as airborne and the next jump is measured from the floor below: HighJump
-- (observed ~11 vs 10.2) and Hover flags in the lobby (obby 2026-10-19: 54 bench seats/backs,
-- shrine braziers, a display mannequin, plus 7 PassStand pedestals). Fix: CanQuery = true
-- (keep OrigCanQuery = false), or CanCollide = false if nobody should stand there.
-- Gate: `count` must be 0 after any world pass that adds collidable decor.
local ROOTS = { workspace }
local out = { count = 0, parts = {} }
for _, root in ROOTS do
	for _, d in root:GetDescendants() do
		if d:IsA("BasePart") and d.CanCollide and not d.CanQuery then
			out.count += 1
			if #out.parts < 80 then
				table.insert(out.parts, string.format("%s top=%.1f", d:GetFullName(), d.Position.Y + d.Size.Y / 2))
			end
		end
	end
end
return out
