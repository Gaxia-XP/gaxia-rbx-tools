--!strict
-- ============================================================
-- FencePieces (ModuleScript)
-- Location : ReplicatedStorage/ProceduralKit/FencePieces
-- Purpose  : The smallest example: the 2 pieces of a picket fence. Copy this file to start your own.
-- API      : FencePieces.build(tools, parent?) -> the folder "FenceKit"
-- Colours  : both pieces are white, so the generator gives them any colour.
-- ============================================================
const Pieces = require(script.Parent.Pieces)

const V3 = Vector3.new
const WHITE = Color3.new(1, 1, 1)

const FencePieces = {}

--- Makes the folder "FenceKit" under `parent` (default: beside this module) and returns it.
function FencePieces.build(tools: Pieces.Tools, parent: Instance?): Folder
	const Sculpt = tools.Sculpt
	const maker = Pieces.new(tools, parent or script.Parent :: Instance, "FenceKit")
	const GROUND = { -40, -40, -4, 40, 40, 0 }

	-- shapes are written with the front at +Y and up at +Z
	maker.piece("Picket", { GROUND }, function(s)
		Sculpt.slab(s, V3(0, 0.07, 1.6), -Vector3.xAxis, Vector3.zAxis, Sculpt.roundRect(0.5, 3.2, 0.24, 4), Vector3.zero, 0.14, 0.05, 4, WHITE)
	end)
	maker.piece("Rail", {}, function(s)
		Sculpt.sweep(s, { V3(-1, 0, 0), V3(1, 0, 0) }, { V3(0.2, 0.3, 0), V3(0.2, 0.3, 0) }, Vector3.yAxis, { n = 2, k = 2, cap = 0.05, round = 0.28, color = WHITE })
	end)
	return maker.finish()
end

return table.freeze(FencePieces)
