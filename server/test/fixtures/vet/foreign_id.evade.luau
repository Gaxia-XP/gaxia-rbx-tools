--! expect foreign_id@4
--! absent hardcoded_id
-- An id only used as a table key: it never reaches a teleport or a purchase here.
local Products = { COINS_PRODUCT_ID = 2345678 }
local handlers = {}
handlers[Products.COINS_PRODUCT_ID] = function(player)
	return player
end
return handlers
