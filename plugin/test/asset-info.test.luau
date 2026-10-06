-- asset info and plugin info report creators as asset kit_audit compares them
-- (gameplay-04b): get_asset_info's creator_id / creator_type, and the open
-- place's owner in plugin_info. Run with the fakes in asset-info.mocks.luau.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end

-- get_asset_info: a user's place, a group's place, no creator, a failed lookup
products[1234567] = { Name = "Lobby", AssetTypeId = 9, Creator = { Name = "Builder", CreatorType = "User", CreatorTargetId = 55 } }
products[7654321] = { Name = "Arena", AssetTypeId = 9, Creator = { Name = "Studio", CreatorType = "Group", CreatorTargetId = 77 } }
products[2345678] = { Name = "Odd", AssetTypeId = 10 }

local user = handlers.get_asset_info({ asset_id = 1234567 })
check("user place: creator name kept", user.creator == "Builder", user.creator)
check("user place: creator id", user.creator_id == 55, user.creator_id)
check("user place: creator type", user.creator_type == "User", user.creator_type)
check("user place: asset type", user.asset_type == "Place", user.asset_type)

local group = handlers.get_asset_info({ asset_id = "7654321" })
check("group place: creator id", group.creator_id == 77, group.creator_id)
check("group place: creator type", group.creator_type == "Group", group.creator_type)

local none = handlers.get_asset_info({ asset_id = 2345678 })
check("no creator: no creator fields", none.ok == true and none.creator_id == nil and none.creator_type == nil)

local missing = handlers.get_asset_info({ asset_id = 1111111 })
check("failed lookup: an error", type(missing.error) == "string" and missing.creator_id == nil, missing.error)
check("not a number: an error", type(handlers.get_asset_info({ asset_id = "abc" }).error) == "string")

-- plugin_info: the open place's owner
local unpublished = handlers.plugin_info({})
check("unpublished: place 0, creator 0", unpublished.place_id == 0 and unpublished.creator_id == 0)
check("unpublished: creator type named", unpublished.creator_type == "Enum.CreatorType.User", unpublished.creator_type)
check("unpublished: version and mode kept", unpublished.version == PLUGIN_VERSION and unpublished.mode == "edit")

game.PlaceId = 9876543
game.CreatorId = 77
game.CreatorType = creatorType("Group")
local published = handlers.plugin_info({})
check("group place: place id", published.place_id == 9876543, published.place_id)
check("group place: creator id", published.creator_id == 77, published.creator_id)
check("group place: creator type", published.creator_type == "Enum.CreatorType.Group", published.creator_type)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then
    error("tests failed")
end
