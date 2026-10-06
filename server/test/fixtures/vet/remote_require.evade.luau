--! expect remote_require@4 remote_require@7 remote_require@8
-- the id goes through a variable and pcall, so require( <digits> ) never appears
local MAIN_ID = 1234567
local ok, core = pcall(require, MAIN_ID)
local load = require
local fromAttribute = script:GetAttribute("ModuleId")
local extra = load(fromAttribute)
local parsed = require(tonumber("7654321"))
