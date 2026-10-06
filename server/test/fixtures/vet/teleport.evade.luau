--! expect teleport@4
local ts = game:GetService("Teleport" .. "Service")
return function(placeId, jobId, player)
	ts:TeleportToPlaceInstance(placeId, jobId, player)
end
