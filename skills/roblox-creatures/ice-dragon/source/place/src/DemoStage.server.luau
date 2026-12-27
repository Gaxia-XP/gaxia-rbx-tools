--!strict
-- DemoStage (Script, ServerScriptService): snow field, a spawn in front of the dragon, soft daylight.

const Lighting = game:GetService("Lighting")

local function part(name: string, size: Vector3, position: Vector3, color: Color3, material: Enum.Material): Part
	const p = Instance.new("Part")
	p.Name, p.Size, p.Position, p.Color, p.Material = name, size, position, color, material
	p.Anchored = true
	p.TopSurface, p.BottomSurface = Enum.SurfaceType.Smooth, Enum.SurfaceType.Smooth
	p.Parent = workspace
	return p
end

part("Snow", Vector3.new(600, 4, 600), Vector3.new(0, -2, 0), Color3.fromRGB(128, 150, 180), Enum.Material.SmoothPlastic)
const spawn = Instance.new("SpawnLocation")
spawn.Size, spawn.Position, spawn.Anchored = Vector3.new(6, 0.2, 6), Vector3.new(0, 0.1, -34), true
spawn.CFrame = CFrame.new(0, 0.1, -34) * CFrame.Angles(0, math.pi, 0)
spawn.Color, spawn.Material, spawn.Duration = Color3.fromRGB(150, 170, 198), Enum.Material.SmoothPlastic, 0
spawn.Parent = workspace

const atmosphere = Instance.new("Atmosphere")
atmosphere.Density, atmosphere.Color, atmosphere.Decay = 0.15, Color3.fromRGB(199, 216, 236), Color3.fromRGB(150, 172, 205)
atmosphere.Haze = 0.6
atmosphere.Parent = Lighting
