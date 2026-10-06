local Admins = { "BuilderOne", "BuilderTwo", "BuilderThree" }

local function isAdmin(player)
	return table.find(Admins, player.Name) ~= nil
end

return isAdmin
