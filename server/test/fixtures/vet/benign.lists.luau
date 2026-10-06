--! clean
--! absent id_allowlist
-- Tables whose names share a word with admin lists but hold products, passes,
-- classes, items, words or UI parts, not people.
local DevProducts = { [1234567890] = 100, [1234567891] = 500 }
local VipPasses = { 12345678 }
local allowedItems = { "Sword", "Shield" }
local bannedWords = { "badword", "otherword" }
local allowedClassNames = { "Part", "MeshPart", "UnionOperation" }
local allowedLanes = { "Left Lane", "Right Lane" }
local Creator = { Title = "Credits", BadgeId = 2000000 }
local playerData = { Name = "Default", Coins = 0 }
local PLAYER_PROPERTY_NAMES = { "WalkSpeed", "JumpPower", "MaxHealth" }
return { DevProducts, VipPasses, allowedItems, bannedWords, allowedClassNames, allowedLanes, Creator, playerData, PLAYER_PROPERTY_NAMES }
