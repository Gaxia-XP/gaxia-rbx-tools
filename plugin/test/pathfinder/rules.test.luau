-- Hazard rules (Crew's, spec 8.3) and course membership (the owner's "stay on the course").
local H = require("./harness")
local Hazards = require("../../pathfinder/Hazards")
local Course = require("../../pathfinder/Course")
local check = H.check

for _, name in { "KillPart", "lava_floor", "Spikes3", "LaserBeam", "HAZARD" } do
	check("byName " .. name, Hazards.byName(name))
end
check("byName Platform", not Hazards.byName("Platform"))

for _, name in { "KillBricks", "kill parts", "Hazards", "Lava", "Lasers", "Spike", "killbrick", "Kill Part" } do
	check("byFolder " .. name, Hazards.byFolder(name))
end
for _, name in { "LavaStage", "Stage1", "Killers", "Lava Pit" } do
	check("not byFolder " .. name, not Hazards.byFolder(name))
end

check("scriptKills: Touched sets Health = 0", Hazards.scriptKills("script.Parent.Touched:Connect(function(h) h.Parent.Humanoid.Health = 0 end)"))
check("scriptKills: Touched and TakeDamage", Hazards.scriptKills("part.Touched:Connect(function(hit) hum:TakeDamage(10) end)"))
check("scriptKills: Touched and BreakJoints", Hazards.scriptKills("script.Parent.Touched:Connect(function(h) h.Parent:BreakJoints() end)"))
check("scriptKills: Health=0 at the end", Hazards.scriptKills("p.Touched:Connect(function(h) h.Parent.Humanoid.Health=0"))
check("not scriptKills: Health = 0.5", not Hazards.scriptKills("p.Touched:Connect(function(h) h.Parent.Humanoid.Health = 0.5 end)"))
check("not scriptKills: Health = 100", not Hazards.scriptKills("p.Touched:Connect(function(h) h.Parent.Humanoid.Health = 100 end)"))
check("not scriptKills: Health = 0 with no Touched", not Hazards.scriptKills("game.Players.PlayerAdded:Connect(function(p) hum.Health = 0 end)"))
check("not scriptKills: a Health == 0 test", not Hazards.scriptKills("p.Touched:Connect(function(h) if hum.Health == 0 then print('dead') end end)"))
check("scriptKills: a later Health = 0 after a Health = 0.5", Hazards.scriptKills("p.Touched:Connect(function() h.Health = 0.5 h.Health = 0 end)"))

-- scripts that make their part something Edit mode can't judge (final review I7, spec 8.3 and 8.7): pads,
-- parts that come and go, parts that move. A part that doesn't collide (a pickup, a decoration) is no floor, so
-- its vanishing or moving doesn't matter; a pad matters either way (a speed zone changes the limits)
local kinds = {
	{ "script.Parent.Touched:Connect(function(h) h.Parent.HumanoidRootPart.AssemblyLinearVelocity = Vector3.new(0, 100, 0) end)", "using pads" },
	{ "p.Touched:Connect(function(h) root:ApplyImpulse(Vector3.new(0, 500, 0)) end)", "using pads" },
	{ "p.Touched:Connect(function(h) h.Parent.Humanoid.WalkSpeed = 40 end)", "using pads" },
	{ "p.Touched:Connect(function(h) h.Parent.Humanoid.JumpPower = 120 end)", "using pads" },
	{ "p.Touched:Connect(function(h) h.Parent.HumanoidRootPart.CFrame = target.CFrame end)", "using pads" },
	{ "p.Touched:Connect(function() task.wait(0.5) p.Transparency = 0.5 p.CanCollide = false end)", "timing vanishing parts" },
	{ "while true do task.wait(2) p.CanCollide = not p.CanCollide end", "timing vanishing parts" },
	{ "p.Touched:Connect(function() task.wait(1) p:Destroy() end)", "timing vanishing parts" },
	{ "p.Touched:Connect(function() task.wait(0.3) p.Anchored = false end)", "timing vanishing parts" },
	{ "local T = game:GetService('TweenService') T:Create(p, info, { CFrame = goal }):Play()", "riding moving parts" },
	{ "game:GetService('RunService').Heartbeat:Connect(function(dt) p.CFrame = p.CFrame * CFrame.Angles(0, dt, 0) end)", "riding moving parts" },
	{ "while true do p.Position = a task.wait(1) p.Position = b task.wait(1) end", "riding moving parts" },
}
for _, k in kinds do
	local got = Hazards.unjudgedKind(k[1], true)
	check(`unjudgedKind: {k[2]}: {k[1]}`, got == k[2], got)
end
for _, source in {
	"print('hello')",
	"p.CanCollide = true",
	"if p.CanCollide == false then print('off') end",
	"local c = p.CFrame",
	"p.Touched:Connect(function(h) print(h.Name) end)",
	"p.Touched:Connect(function(h) h.Parent.Humanoid.Health = 0 end)", -- a kill: a hazard (scriptKills)
} do
	local got = Hazards.unjudgedKind(source, true)
	check(`not unjudgedKind: {source}`, got == nil, got)
end
check(
	"unjudgedKind: a coin that vanishes on touch doesn't collide: nothing",
	Hazards.unjudgedKind("p.Touched:Connect(function() coins += 1 p:Destroy() end)", false) == nil
)
check(
	"unjudgedKind: a spinning decoration that doesn't collide: nothing",
	Hazards.unjudgedKind("while true do p.CFrame *= CFrame.Angles(0, 0.1, 0) task.wait() end", false) == nil
)
check(
	"unjudgedKind: a speed zone that doesn't collide is still a pad",
	Hazards.unjudgedKind("p.Touched:Connect(function(h) h.Parent.Humanoid.WalkSpeed = 40 end)", false) == "using pads"
)

local function facts(over: { [string]: any })
	local f = { name = "Part", folders = { "Stage1" }, attribute = false, tags = {}, scripts = {} }
	for k, val in over do
		f[k] = val
	end
	return f
end
check("isHazard: nothing", not Hazards.isHazard(facts({})))
check("isHazard: by name", Hazards.isHazard(facts({ name = "KillPart" })))
check("isHazard: by folder", Hazards.isHazard(facts({ folders = { "Obby", "KillBricks" } })))
check("isHazard: by attribute", Hazards.isHazard(facts({ attribute = true })))
check("isHazard: by tag", Hazards.isHazard(facts({ tags = { "Lava" } })))
check("isHazard: by script", Hazards.isHazard(facts({ scripts = { "script.Parent.Touched:Connect(function(h) h.Parent.Humanoid.Health = 0 end)" } })))

local function same(a: { { string } }, b: { { string } }): boolean
	if #a ~= #b then
		return false
	end
	for i = 1, #a do
		if table.concat(a[i], ".") ~= table.concat(b[i], ".") then
			return false
		end
	end
	return true
end
local function show(roots: { { string } }): string
	local out = {}
	for _, r in roots do
		table.insert(out, table.concat(r, "."))
	end
	return table.concat(out, ", ")
end
local r = Course.defaultRoots({ "Workspace", "Obby", "Stage1", "Finish" }, true)
check("defaultRoots: the top-level folder holding the goal", same(r, { { "Workspace", "Obby" } }), show(r))
r = Course.defaultRoots({ "Workspace", "Finish" }, false)
check("defaultRoots: a goal directly in Workspace", same(r, { { "Workspace" } }), show(r))
r = Course.defaultRoots(nil, false)
check("defaultRoots: a point goal", same(r, { { "Workspace" } }), show(r))
r = Course.defaultRoots({ "Workspace", "Obby", "Finish" }, false)
check("defaultRoots: the top isn't a Folder or Model", same(r, { { "Workspace" } }), show(r))

local obby = { { "Workspace", "Obby" } }
check("contains: inside the course", Course.contains(obby, { "Workspace", "Obby", "A" }))
check("contains: the Baseplate is outside", not Course.contains(obby, { "Workspace", "Baseplate" }))
check("contains: Terrain is outside", not Course.contains(obby, { "Workspace", "Terrain" }))
check("contains: whole names only", not Course.contains(obby, { "Workspace", "ObbyX", "A" }))
check("contains: the root itself", Course.contains(obby, { "Workspace", "Obby" }))
check("contains: Workspace holds everything", Course.contains({ { "Workspace" } }, { "Workspace", "Baseplate" }) and Course.contains({ { "Workspace" } }, { "Workspace", "Terrain" }))
check("contains: a named Terrain root", Course.contains({ { "Workspace", "Obby" }, { "Workspace", "Terrain" } }, { "Workspace", "Terrain" }))

H.done()
