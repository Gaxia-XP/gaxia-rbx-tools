--! expect http_request@4 http_request@5
local Net = game:GetService("HttpService")
local address = "https://example.com/" .. "payload"
local text = Net:GetAsync(address)
local reply = Net.RequestAsync(Net, { Url = address })
print(text, reply)
