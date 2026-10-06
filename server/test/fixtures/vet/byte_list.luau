--! expect byte_list@2
local codes = "72,101,108,108,111,32,87,111,114,108,100"
local out = {}
for n in codes:gmatch("%d+") do
	table.insert(out, string.char(tonumber(n)))
end
print(table.concat(out))
