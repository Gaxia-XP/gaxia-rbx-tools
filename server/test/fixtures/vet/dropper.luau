--! expect dropper@4 spread@3
local item = script:WaitForChild("Item")
item.Parent = game:GetService("StarterPlayer"):WaitForChild("StarterPlayerScripts")
script:Destroy()
