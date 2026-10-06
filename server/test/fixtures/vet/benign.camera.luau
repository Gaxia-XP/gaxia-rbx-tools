--! clean
-- A camera controller module laid out the way PlayerModule's camera code is:
-- child modules required by path, settings read from UserGameSettings.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local UserInputService = game:GetService("UserInputService")
local UserGameSettings = UserSettings():GetService("UserGameSettings")

local BaseCamera = require(script:WaitForChild("BaseCamera"))
local Zoom = require(script:WaitForChild("ZoomController", 5))
local Keyboard = require(script.Parent:WaitForChild("Keyboard"))

local CameraModule = {}
CameraModule.__index = CameraModule

local MIN_ZOOM = 0.5
local MAX_ZOOM = 400

function CameraModule.new()
	local self = setmetatable({}, CameraModule)
	self.activeController = nil
	self.zoom = Zoom.new(MIN_ZOOM, MAX_ZOOM)
	self.lastInputType = UserInputService:GetLastInputType()
	UserGameSettings:GetPropertyChangedSignal("ComputerCameraMovementMode"):Connect(function()
		self:refresh()
	end)
	RunService:BindToRenderStep("cameraRenderUpdate", Enum.RenderPriority.Camera.Value, function(dt)
		self:update(dt)
	end)
	return self
end

function CameraModule:refresh()
	local controllers = { Classic = BaseCamera, Keyboard = Keyboard }
	local mode = UserGameSettings.ComputerCameraMovementMode.Name
	self.activeController = (controllers[mode] or BaseCamera).new()
end

function CameraModule:update(dt)
	local camera = workspace.CurrentCamera
	local player = Players.LocalPlayer
	if self.activeController and camera and player then
		local cf, focus = self.activeController:Update(dt)
		camera.CFrame = cf
		camera.Focus = focus
	end
end

return CameraModule.new()
