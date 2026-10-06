--! expect remote_require@9
--! absent loadstring fenv asset_load
local notes = [==[
	require(1234567)
	loadstring("x") ]] still inside
]==]
--[[ getfenv() :LoadAsset(1) ]]
-- require(2345678)
local real = require(7654321)
