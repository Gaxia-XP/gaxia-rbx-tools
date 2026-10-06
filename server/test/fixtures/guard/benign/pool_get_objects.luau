-- an object pool whose method is called GetObjects
local Pool = {}
Pool.__index = Pool
function Pool.new()
	return setmetatable({ items = {} }, Pool)
end
function Pool:GetObjects()
	return self.items
end
local pool = Pool.new()
for _, part in pool:GetObjects() do
	part.Transparency = 1
end
