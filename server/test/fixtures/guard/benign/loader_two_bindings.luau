local folder = script:FindFirstChild("Modules")
if not folder then
	folder = script.Parent.Modules
end
for _, m in ipairs(folder:GetChildren()) do
	require(m)
end
