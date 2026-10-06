local HttpService = game:GetService("HttpService")
local data = { id = HttpService:GenerateGUID(false), score = 10 }
local text = HttpService:JSONEncode(data)
local back = HttpService:JSONDecode(text)
print(back.score)
