--! expect string_reverse@5
local function flip(s)
	local out = ""
	for i = 1, #s do
		out = s:sub(i, i) .. out
	end
	return out
end
return flip
