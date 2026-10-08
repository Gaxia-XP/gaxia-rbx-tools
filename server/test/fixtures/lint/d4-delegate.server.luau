-- D4 (one hop of delegation): the handler hands every receipt to the Products module.
local MarketplaceService = game:GetService("MarketplaceService")

local Products = require(script.Parent.Products)

MarketplaceService.ProcessReceipt = function(receiptInfo)
	return Products.handle(receiptInfo)
end
