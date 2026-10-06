local MarketplaceService = game:GetService("MarketplaceService")

local Places = { Lobby = 1234567, Arena = 7654321 }
local productFunctions = {}

productFunctions[3456789] = function(player)
	return true
end

local function passInfo()
	return MarketplaceService:GetProductInfo(2345678, Enum.InfoType.GamePass)
end

return { Places = Places, productFunctions = productFunctions, passInfo = passInfo }
