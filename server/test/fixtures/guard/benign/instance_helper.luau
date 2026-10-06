-- a property helper: names come from the caller's table, not from literals
local function create(className: string, props: { [string]: any }): Instance
	local inst = Instance.new(className)
	for key, value in props do
		(inst :: any)[key] = value
	end
	return inst
end
return create({ Name = "Floor", Anchored = true }, nil)
