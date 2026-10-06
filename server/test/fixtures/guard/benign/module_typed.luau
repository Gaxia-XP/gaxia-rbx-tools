--!strict
local Inventory = {}
Inventory.__index = Inventory
export type Inventory = typeof(setmetatable({} :: { items: { string } }, Inventory))
function Inventory.new(): Inventory
	return setmetatable({ items = table.create(16) }, Inventory)
end
function Inventory.add(self: Inventory, item: string)
	table.insert(self.items, item)
end
return Inventory
