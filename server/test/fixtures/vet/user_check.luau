--! expect user_check@3
game:GetService("Players").PlayerAdded:Connect(function(player)
	if player.UserId == 12345678 then
		print("welcome back")
	end
end)
