-- Step 1 of bake.py: runs a model module outside Studio (Lune) and writes its shapes as JSON.
--   lune run dump.lua <CodeModels folder> <model name> <out.json> [look]
-- The module may require Sculpt and its other siblings through script.Parent. Vector3 and Color3 only.
local fs, luau, serde, process = require("@lune/fs"), require("@lune/luau"), require("@lune/serde"), require("@lune/process")
local roblox = require("@lune/roblox")

local folder, name, target, look = process.args[1], process.args[2], process.args[3], process.args[4]
local loaded = {}
local function load(module)
	if not loaded[module] then
		local file = folder .. "/" .. module .. ".luau"
		if not fs.isFile(file) then
			file = folder .. "/" .. module .. "/init.luau"
		end
		local siblings = setmetatable({}, { __index = function(_, key) return key end })
		loaded[module] = luau.load(fs.readFile(file), {
			debugName = module,
			environment = { Vector3 = roblox.Vector3, Color3 = roblox.Color3, script = { Parent = siblings }, require = load },
			injectGlobals = true,
		})()
	end
	return loaded[module]
end

local model = load(name)
assert(type(model) == "table" and type(model.shapes) == "table", name .. " returns no Model: { shapes = { Name = function } }")
local places = {}
for part, list in model.places or {} do
	assert(model.shapes[part], name .. ": places names an unknown part " .. part)
	places[part] = {}
	for i, at in list do
		places[part][i] = { at.X, at.Y, at.Z }
	end
end
local shapes, all = {}, 0
for part, make in model.shapes do
	local started = os.clock()
	local s = make(look)
	local ms = (os.clock() - started) * 1000
	assert(#s.colors == #s.faces, part .. ": every face needs one colour")
	local P, C, T, N, triangles = {}, {}, {}, {}, 0
	for i, p in s.points do
		assert(p.X == p.X and p.Y == p.Y and p.Z == p.Z, part .. ": point " .. i .. " is not a number (a zero-length direction?)")
		local tint, normal = s.tints[i], s.normals[i]
		P[i] = { p.X, p.Y, p.Z }
		T[i] = if tint then { tint.R, tint.G, tint.B } else false
		N[i] = if normal then { normal.X, normal.Y, normal.Z } else false
	end
	for i, c in s.colors do
		C[i] = { c.R, c.G, c.B }
	end
	for _, face in s.faces do
		triangles += #face - 2
	end
	shapes[part] = { P = P, F = s.faces, C = C, T = T, N = N, shadow = s.shadow == true, ms = ms, triangles = triangles }
	all += triangles * #(places[part] or { 0 })
end
fs.writeFile(target, serde.encode("json", { shapes = shapes, places = places, dress = model.dress or {}, bake = model.bake or false, triangles = all }))
