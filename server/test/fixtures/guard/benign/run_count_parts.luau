--! mode run
local n = 0
for _, d in workspace:GetDescendants() do
	if d:IsA("BasePart") then
		n += 1
	end
end
return n
