--!strict
-- ============================================================
-- FenceGenerator (ModuleScript, the Generator of a ProceduralModel)
-- Location : ReplicatedStorage/ProceduralKit/FenceGenerator
-- Purpose  : A picket fence from 2 x 2 x 0.5 studs up. Longer means more pickets. Copy this file to start your own.
-- Needs    : the folder "FenceKit" beside it (FencePieces.build).
-- Axes     : y up, front = -Z, the floor at y = 0.
-- ============================================================
const Assembler = require(script.Parent.Assembler)

const V3, CF = Vector3.new, CFrame.new

const FenceGenerator = {}

--- The options and their defaults. Changing one on the model builds it again.
FenceGenerator.Attributes = { Paint = Color3.fromRGB(255, 246, 228), Seed = 1 }

type Params = { Size: Vector3, Attributes: typeof(FenceGenerator.Attributes), Pause: (any) -> () }

--- Roblox calls this whenever the size or an option changes.
function FenceGenerator.OnGenerate(params: Params, target: Instance)
	const kit = (script.Parent :: Instance):FindFirstChild("FenceKit")
	if not kit then
		error("no FenceKit beside FenceGenerator: run FencePieces.build first", 0)
	end
	const build = Assembler.new(params, target, kit)
	const size = params.Size:Max(V3(2, 2, 0.5)) -- the smallest size that works
	const W, H = size.X, size.Y

	-- the plan: every number follows from the size
	const count, each = Assembler.fit(W, 0.75, 2)
	const tall = H / build.size("Picket").Y
	const random = Random.new(params.Attributes.Seed) -- the same Seed gives the same fence
	for i = 1, count do
		build.put("Picket", CF(-W / 2 + each * (i - 0.5), 0, 0), V3(1, tall * random:NextNumber(0.96, 1), 1), params.Attributes.Paint)
	end
	for _, y in { H * 0.25, H * 0.7 } do
		build.beam("Rail", V3(-W / 2, y, 0.15), V3(W / 2, y, 0.15), 0.2, params.Attributes.Paint, 0.3)
	end
	build.solid(CF(0, H / 2, 0), V3(W, H, 0.4))
	build.finish()
end

return FenceGenerator
