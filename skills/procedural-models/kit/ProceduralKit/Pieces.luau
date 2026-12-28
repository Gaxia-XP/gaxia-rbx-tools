--!strict
-- ============================================================
-- Pieces (ModuleScript)
-- Location : ReplicatedStorage/ProceduralKit/Pieces
-- Purpose  : Makes the folder of ready pieces that a generator puts together. Each piece is
--            sculpted once, with soft shadows painted in, in Studio's Edit mode.
-- API      : Pieces.new(tools, parent, name) -> Maker { piece, ground, finish }
--            Pieces.uploaded(model) -> a stand-in for CodeMesh that takes the uploaded meshes
-- Axes     : shapes and boxes are written like Sculpt's: front = +Y, up = +Z, studs.
-- Cost     : about 15 ms per piece of 400 triangles. Run it once, never inside a generator.
-- ============================================================
const SoftLight = require(script.Parent.SoftLight)

--- The two modelling modules, handed in by the caller. They ship with the skill mesh-modeling.
--- `Sculpt` makes shapes, `CodeMesh` turns a shape into a MeshPart.
export type Tools = {
	Sculpt: any,
	CodeMesh: { build: (shape: any, shade: string?, name: string?) -> (MeshPart, Vector3) },
}

--- A box that throws shadow on a piece: { x0, y0, z0, x1, y1, z1 }.
export type Box = { number }

--- One folder of pieces in the making.
export type Maker = {
	--- Sculpts one piece. `make` fills an empty shape, with the piece's own origin at 0, 0, 0.
	--- `around` = what stands next to it in the finished model, as plain boxes seen from that origin.
	piece: (name: string, around: { Box }, make: (shape: any) -> ()) -> (),
	--- A soft shadow on the floor: w wide, d deep, dying out over `fade` studs at the rim. It is called
	--- "Ground" unless you name it.
	ground: (w: number, d: number, fade: number, around: { Box }, name: string?) -> (),
	--- Puts the finished folder into the parent. An older one with the same name goes away.
	finish: () -> Folder,
}

const LIMIT = 20_000 -- triangles one MeshPart can hold

const Pieces = {}

const function nothing() end

-- from { front = +Y, up = +Z } to the corners SoftLight reads (y up, front = -Z)
const function corners(boxes: { Box }): { Vector3 }
	const out = table.create(#boxes * 2)
	for _, b in boxes do
		table.insert(out, Vector3.new(b[1], b[3], -b[5]))
		table.insert(out, Vector3.new(b[4], b[6], -b[2]))
	end
	return out
end

--- Starts a folder `name` of pieces under `parent`.
function Pieces.new(tools: Tools, parent: Instance, name: string): Maker
	const Sculpt, CodeMesh = tools.Sculpt, tools.CodeMesh
	const folder = Instance.new("Folder")
	folder.Name = name
	local total = 0

	const function add(piece: string, shape: any, shade: string)
		if folder:FindFirstChild(piece) then
			error(`two pieces called "{piece}" in {name}`, 0)
		end
		local triangles = 0
		for _, face in shape.faces :: { { number } } do
			triangles += #face - 2
		end
		if triangles > LIMIT then
			error(`{piece}: {triangles} triangles, a MeshPart holds {LIMIT}. Cut it in two`, 0)
		end
		const part, centre = CodeMesh.build(shape, shade, piece)
		part.CFrame = CFrame.identity
		part:SetAttribute("At", centre)
		part:SetAttribute("Triangles", triangles)
		part.Parent = folder
		total += triangles
	end

	const function piece(pieceName: string, around: { Box }, make: (shape: any) -> ())
		const shape = Sculpt.newShape()
		make(shape)
		add(pieceName, shape, SoftLight.bake(shape, corners(around), nothing))
	end

	const function ground(w: number, d: number, fade: number, around: { Box }, pieceName: string?)
		const shape = Sculpt.ground(-w / 2, -d / 2, w / 2, d / 2, 0.4)
		add(pieceName or "Ground", shape, SoftLight.bake(shape, corners(around), nothing, fade))
	end

	const function finish(): Folder
		const old = parent:FindFirstChild(name)
		if old then
			old:Destroy()
		end
		folder:SetAttribute("Triangles", total)
		folder.Parent = parent
		return folder
	end

	return { piece = piece, ground = ground, finish = finish }
end

--- Use the result as `tools.CodeMesh` once the pieces are uploaded: the same pieces module then
--- fills its folder with the uploaded meshes in `model` (found by name), and each one's offset is
--- worked out from its shape as before. Errors when a mesh is missing or came back in another size.
function Pieces.uploaded(model: Instance): { build: (shape: any, shade: string?, name: string?) -> (MeshPart, Vector3) }
	const function build(shape: any, _shade: string?, name: string?): (MeshPart, Vector3)
		const from = model:FindFirstChild(name or "", true)
		if not from or not from:IsA("MeshPart") then
			error(`no uploaded mesh called "{name}" in {model:GetFullName()}`, 0)
		end
		const points = shape.points :: { Vector3 }
		local lo, hi = points[1], points[1]
		for _, p in points do
			lo, hi = lo:Min(p), hi:Max(p)
		end
		const size = (hi - lo):Max(Vector3.one * 0.05)
		if (from.Size - size).Magnitude > 0.05 + 0.02 * size.Magnitude then
			error(`{name} came back {from.Size}, its shape is {size}: check the scale and the axes of the upload`, 0)
		end
		const part = from:Clone()
		part.Size, part.Color, part.Material = size, Color3.new(1, 1, 1), Enum.Material.SmoothPlastic
		part.Anchored, part.CanCollide, part.CanTouch, part.CanQuery, part.Massless = true, false, false, false, true
		if shape.shadow then
			part.CastShadow, part.Transparency = false, 0.02 -- a fully solid part ignores see-through points
		end
		return part, (lo + hi) / 2
	end
	return { build = build }
end

return table.freeze(Pieces)
