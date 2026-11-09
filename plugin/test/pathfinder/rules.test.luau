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
