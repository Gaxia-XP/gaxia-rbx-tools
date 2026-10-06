local CollectionService = game:GetService("CollectionService")
local function setup(part: Instance)
	if part:IsA("BasePart") then
		part.Touched:Connect(function() end)
	end
end
for _, p in CollectionService:GetTagged("Coin") do
	setup(p)
end
CollectionService:GetInstanceAddedSignal("Coin"):Connect(setup)
