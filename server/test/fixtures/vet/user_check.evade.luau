--! expect user_check@3 user_check@6
local function isBoss(plr)
	return "SomeBuilder" == plr.Name
end
local function isOwner(p)
	return 87654321 == p.UserId
end
return isBoss, isOwner
