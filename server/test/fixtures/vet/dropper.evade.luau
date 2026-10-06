--! expect dropper@5
local sss = game:GetService("ServerScriptService")
local item = script.Item:Clone()
item.Parent = sss
game:GetService("Debris"):AddItem(script, 2)
