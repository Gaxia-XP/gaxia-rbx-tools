-- Runs a pieces module outside Studio and writes every piece as JSON, for pieces_glb.py.
-- A tool for the Lune runtime, never code for a game: it loads files from the disk.
-- lune run dump_pieces.lua <folder of ProceduralKit> <folder of Sculpt.luau> <PiecesModule> <out.json>
-- Needs Lune (github.com/lune-org/lune). The module may use Vector3, Color3 and CFrame, but nothing
-- else from Roblox: write variety with a formula instead of Random (see StallPieces).
local fs, luau, serde, process = require("@lune/fs"), require("@lune/luau"), require("@lune/serde"), require("@lune/process")
local roblox = require("@lune/roblox")

local kitFolder, sculptFolder, moduleName, target = process.args[1], process.args[2], process.args[3], process.args[4]
if not target then
	error("usage: lune run dump_pieces.lua <folder of ProceduralKit> <folder of Sculpt.luau> <PiecesModule> <out.json>")
end

-- the few instances Pieces touches: a folder that keeps nothing
local function stand(): any
	return {
		FindFirstChild = function() end,
		SetAttribute = function() end,
	}
end

local loaded: { [string]: any } = {}
local function load(name: string): any
	if not loaded[name] then
		local folder = if name == "Sculpt" then sculptFolder else kitFolder
		loaded[name] = luau.load(fs.readFile(`{folder}/{name}.luau`), {
			debugName = name,
			injectGlobals = true,
			environment = {
				Vector3 = roblox.Vector3,
				Color3 = roblox.Color3,
				CFrame = roblox.CFrame,
				Instance = { new = stand },
				-- script.Parent.Assembler and the like become plain names
				script = { Parent = setmetatable({}, { __index = function(_, key) return key end }) },
				require = load,
			},
		})()
	end
	return loaded[name]
end

local pieces, order = {}, 0
local CodeMesh = {}
function CodeMesh.build(shape: any, shade: string, name: string)
	order += 1
	local points, colors, tints, normals = {}, {}, {}, {}
	local lo, hi = shape.points[1], shape.points[1]
	for i, p in shape.points do
		points[i] = { p.X, p.Y, p.Z }
		lo, hi = lo:Min(p), hi:Max(p)
		local tint, normal = shape.tints[i], shape.normals[i]
		tints[i] = if tint then { tint.R, tint.G, tint.B } else false
		normals[i] = if normal then { normal.X, normal.Y, normal.Z } else false
	end
	for i, c in shape.colors do
		colors[i] = { c.R, c.G, c.B }
	end
	pieces[name] = { P = points, F = shape.faces, C = colors, T = tints, N = normals, S = shade, order = order, shadow = shape.shadow == true }
	return stand(), (lo + hi) / 2
end

load(moduleName).build({ Sculpt = load("Sculpt"), CodeMesh = CodeMesh }, stand())
fs.writeFile(target, serde.encode("json", pieces))
print(`{order} pieces -> {target}`)
