--! expect indirect_require@8 indirect_require@14 indirect_require@20 indirect_require@25 indirect_require@31
-- Shapes that look like a guarded loader but don't prove an instance reaches require.
local fake = { GetChildren = function()
	return { 1234567 }
end }
local list = fake
for _, v in list:GetChildren() do
	pcall(require, v)
end

for _, m in script:GetChildren() do
	local function load(m)
		-- m here is whatever the caller passes
		return pcall(require, m)
	end
	load(2345678)
end
local function tryLoad(x)
	if pcall(function() return x:IsA("ModuleScript") end) or true then
		return pcall(require, x)
	end
end
local function later(y)
	if false then y:IsA("ModuleScript") end
	return pcall(require, y)
end
local function maybe(z, ready)
	if ready and z:IsA("ModuleScript") then
		print("ready")
	end
	return pcall(require, z)
end
return { tryLoad, later, maybe }
