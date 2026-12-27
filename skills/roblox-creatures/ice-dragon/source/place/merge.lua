-- Runs in lune on the PC, never in Studio (so .lua, not .luau). lune run merge <in.rbxl> <gaxia payload.rbxm> <out.rbxl>: puts the Gaxia packages into the built place
local fs, roblox, process = require("@lune/fs"), require("@lune/roblox"), require("@lune/process")
local game = roblox.deserializePlace(fs.readFile(process.args[1]))
for _, root in roblox.deserializeModel(fs.readFile(process.args[2]))[1]:GetChildren() do
	local where = ({ __GaxPkgs = "ReplicatedStorage", __GaxPkgs_Server = "ServerStorage", Gaxia_ServerBootstrap = "ServerScriptService" })[root.Name]
	root.Parent = if where then game:GetService(where) else game:GetService("StarterPlayer"):FindFirstChildOfClass("StarterPlayerScripts")
	print("placed", root.Name)
end
fs.writeFile(process.args[3], roblox.serializePlace(game))
