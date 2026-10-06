local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Modules = ReplicatedStorage:WaitForChild("Modules")
local Signal = require(Modules.Signal)
local Util = require(script.Parent.Util)
local Shared = require(game.ReplicatedStorage.Shared.Util)
local Cast = require(script.Parent.Cast :: ModuleScript)
return { Signal, Util, Shared, Cast }
