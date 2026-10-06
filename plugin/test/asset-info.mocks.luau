-- Fakes for the asset info tests (asset-info.test.luau): locals declared
-- before handlers.get_asset_info and handlers.plugin_info are cut in, so that
-- code calls them. `products[id]` is what GetProductInfoAsync returns for an
-- id (nil: it errors), and `game` is the open place.
local handlers: any = {}
local products: { [number]: any } = {}
local MarketplaceService = {
    GetProductInfoAsync = function(_self: any, id: number, _infoType: any): any
        local info = products[id]
        if info == nil then
            error("HTTP 400 (Bad Request)")
        end
        return info
    end,
    GetProductInfo = function(_self: any, id: number, _infoType: any): any
        local info = products[id]
        if info == nil then
            error("HTTP 400 (Bad Request)")
        end
        return info
    end,
}
local Enum: any = {
    InfoType = { Asset = "Asset", Bundle = "Bundle" },
    AssetType = {
        GetEnumItems = function(_self: any): { any }
            return { { Name = "Model", Value = 10 }, { Name = "Place", Value = 9 } }
        end,
    },
}
-- an enum item as tostring shows it
local function creatorType(name: string): any
    return setmetatable({ Name = name }, { __tostring = function(): string
        return "Enum.CreatorType." .. name
    end })
end
local game: any = { Name = "Test Place", PlaceId = 0, CreatorId = 0, CreatorType = creatorType("User") }
local PLUGIN_VERSION = "0.0.0-test"
local studioLabel = "Test Place"
local function studioMode(): string
    return "edit"
end
