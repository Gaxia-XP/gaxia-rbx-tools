-- A ProfileStore-style loader, written for these tests: a session per player, ended on
-- leave and at shutdown, and the place's one ProcessReceipt, which records each PurchaseId
-- in the profile and saves it before PurchaseGranted.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local ProfileLite = require(game:GetService("ServerStorage").ProfileLite)

local TEMPLATE = { Coins = 0, Purchases = {} }
local PURCHASE_HISTORY = 50
local profiles = {}

local PRODUCTS = {
	[123456] = function(profile)
		profile.Data.Coins += 100
	end,
	[1234567] = function(profile)
		profile.Data.Coins += 1000
	end,
}

Players.PlayerAdded:Connect(function(player)
	local profile = ProfileLite.StartSessionAsync("Player_" .. player.UserId, TEMPLATE)
	if not profile then
		player:Kick("Your data couldn't load. Please rejoin.")
		return
	end
	if not player:IsDescendantOf(Players) then
		profile:EndSession()
		return
	end
	profiles[player] = profile
end)

Players.PlayerRemoving:Connect(function(player)
	local profile = profiles[player]
	if profile then
		profile:EndSession()
		profiles[player] = nil
	end
end)

local function processReceipt(receipt)
	local player = Players:GetPlayerByUserId(receipt.PlayerId)
	if not player then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local profile = profiles[player]
	if not profile then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local purchases = profile.Data.Purchases
	if table.find(purchases, receipt.PurchaseId) then
		return Enum.ProductPurchaseDecision.PurchaseGranted
	end
	local grant = PRODUCTS[receipt.ProductId]
	if not grant then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local ok = pcall(grant, profile)
	if not ok then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	table.insert(purchases, receipt.PurchaseId)
	if #purchases > PURCHASE_HISTORY then
		table.remove(purchases, 1)
	end
	profile:Save()
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

MarketplaceService.ProcessReceipt = processReceipt

game:BindToClose(function()
	for player, profile in profiles do
		profile:EndSession()
		profiles[player] = nil
	end
end)
