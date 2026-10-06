-- code inside a level-2 long string and a comment is text, not code
local notes = [==[
	require(1234567)
	loadstring("x") ]] still inside
]==]
--[[ game:GetObjects("rbxassetid://123456") ]]
print(#notes)
