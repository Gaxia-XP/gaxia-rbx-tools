--!strict
-- ============================================================
-- CodeMesh (ModuleScript)
-- Location : ServerStorage/CodeModels/CodeMesh (ReplicatedStorage when a game builds shapes itself)
-- Purpose  : Turns shapes written with Sculpt, and their baked shadows, into meshes.
-- API      : CodeMesh.mesh(shape, shade?, name?)  -> (EditableMesh, size, centre): the one to upload
--            CodeMesh.build(shape, shade?, name?) -> (MeshPart, centre): shown without an upload
--            CodeMesh.model(source, shades, name, look?) -> Model: every part of a model, built and placed
--            CodeMesh.assemble(source, name, look, make) -> Model: the same, with parts from `make`
--            CodeMesh.bounds(shape) -> (size, centre)
-- Cost     : building yields; about 0.1 s per 5,000 triangles on a PC. Build once, then clone.
-- Note     : a published game that builds shapes needs "Allow Mesh / Image APIs" switched on.
--            One that uses the uploaded meshes doesn't, and doesn't need this module either.
-- ============================================================
const AssetService = game:GetService("AssetService")
const Sculpt = require(script.Parent.Sculpt)

const SMOOTH = math.cos(math.rad(38)) -- faces meeting at a sharper angle keep a hard edge
const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

type Shape = Sculpt.Shape

-- light bounces about between pale surfaces, so their shadows come out softer and warmer
const function shaded(c: number, k: number): number
	return c * k ^ (1 - 0.5 * c * c)
end

const CodeMesh = {}

--- Size and middle of the points that faces use. Roblox drops the others from an uploaded mesh.
function CodeMesh.bounds(shape: Shape): (Vector3, Vector3)
	local lo, hi = Vector3.one * math.huge, Vector3.one * -math.huge
	for _, face in shape.faces do
		for _, v in face do
			lo, hi = lo:Min(shape.points[v]), hi:Max(shape.points[v])
		end
	end
	return (hi - lo):Max(Vector3.one * 0.05), (lo + hi) / 2
end

--- The shape as an EditableMesh around its own middle, its size, and where that middle was.
--- Errors when `shade` was baked for another version of the shape. O(faces); destroy the mesh after use.
function CodeMesh.mesh(shape: Shape, shade: string?, name: string?): (EditableMesh, Vector3, Vector3)
	const points, faces, colors, tints, exact = shape.points, shape.faces, shape.colors, shape.tints, shape.normals
	if shade and #shade ~= #points then
		error(`{name or "shape"}: {#points} points but {#shade} shadow values; bake again`)
	end
	const size, centre = CodeMesh.bounds(shape)
	const mesh = AssetService:CreateEditableMesh()
	if not mesh then
		error("no memory left for EditableMesh")
	end
	-- face normals (their length = twice the area, so big faces weigh more), and faces per point
	const normals = table.create(#faces, Vector3.zero)
	const units = table.create(#faces, Vector3.yAxis)
	const touching: { { number } } = table.create(#points)
	for i = 1, #points do
		touching[i] = {}
	end
	for f, face in faces do
		local n = Vector3.zero
		const a = points[face[1]]
		for i = 2, #face - 1 do
			n += (points[face[i]] - a):Cross(points[face[i + 1]] - a)
		end
		normals[f] = n
		if n.Magnitude > 1e-9 then
			units[f] = n.Unit
		end
		for _, v in face do
			table.insert(touching[v], f)
		end
	end

	const vertexIds, light = table.create(#points, 0), table.create(#points, 1)
	for i, p in points do
		if #touching[i] > 0 then -- a soft body can leave a few points that no face uses
			vertexIds[i] = mesh:AddVertex(p - centre)
		end
		if shade then
			light[i] = ((string.find(DIGITS, string.sub(shade, i, i), 1, true) or 64) - 1) / 63
		end
	end

	const colorIds: { [string]: number } = {}
	for f, face in faces do
		const n = #face
		const corner, tint = table.create(n, 0), table.create(n, 0)
		for i, v in face do
			local sum = Vector3.zero
			for _, g in touching[v] do
				if units[g]:Dot(units[f]) > SMOOTH then
					sum += normals[g]
				end
			end
			corner[i] = mesh:AddNormal(exact[v] or if sum.Magnitude > 1e-9 then sum.Unit else units[f])
			const c, k = tints[v] or colors[f], light[v]
			const key = `{v}_{c}`
			local id = colorIds[key]
			if not id then
				id = if shape.shadow then mesh:AddColor(c, 1 - k) else mesh:AddColor(Color3.new(shaded(c.R, k), shaded(c.G, k), shaded(c.B, k)), 1)
				colorIds[key] = id
			end
			tint[i] = id
		end
		for i = 2, n - 1 do
			const t = mesh:AddTriangle(vertexIds[face[1]], vertexIds[face[i]], vertexIds[face[i + 1]])
			mesh:SetFaceNormals(t, { corner[1], corner[i], corner[i + 1] })
			mesh:SetFaceColors(t, { tint[1], tint[i], tint[i + 1] })
		end
	end

	return mesh, size, centre
end

--- The settings of a part that shows a shape: white, so the shape's own colours show, and no
--- collision (put an invisible box around the model where players must stop).
function CodeMesh.dress(part: MeshPart, size: Vector3, name: string?, look: Sculpt.Dress?, shadow: boolean?): ()
	const o: Sculpt.Dress = look or {}
	part.Size = size
	part.Name = name or "CodeMesh"
	part.Anchored, part.CanCollide, part.CanTouch, part.CanQuery, part.Massless = true, false, false, false, true
	part.Color = Color3.new(1, 1, 1)
	part.Material = (Enum.Material :: any)[o.material or "SmoothPlastic"]
	part.Reflectance = o.reflectance or 0
	part.Transparency = o.transparency or if shadow then 0.02 else 0 -- a fully solid part ignores see-through points
	part.CastShadow = o.castShadow ~= false and not shadow
end

--- Builds the MeshPart from memory, without an upload. It lasts for this session only.
function CodeMesh.build(shape: Shape, shade: string?, name: string?): (MeshPart, Vector3)
	const mesh, size, centre = CodeMesh.mesh(shape, shade, name)
	-- a fixed-size copy takes much less of the client's memory budget
	const fixed = AssetService:CreateEditableMeshAsync(Content.fromObject(mesh), { FixedSize = true })
	mesh:Destroy()
	const part = AssetService:CreateMeshPartAsync(Content.fromObject(fixed), {
		CollisionFidelity = Enum.CollisionFidelity.Box,
		RenderFidelity = Enum.RenderFidelity.Automatic,
	})
	CodeMesh.dress(part, size, name, nil, shape.shadow)
	return part, centre
end

--- Puts a model together: every part from `make`, dressed and at its places. The model stands on
--- y = 0 around x = z = 0 and faces -Z; its pivot is there too, so PivotTo sets its feet down.
--- Each part's own pivot is its place: a wheel turns on its axle.
function CodeMesh.assemble(source: Sculpt.Model, name: string, look: string?, make: (part: string, shape: Shape) -> (MeshPart, Vector3)): Model
	const model = Instance.new("Model")
	model.Name = name
	model.WorldPivot = CFrame.identity
	for partName, maker in source.shapes do
		const shape = maker(look)
		const part, centre = make(partName, shape)
		CodeMesh.dress(part, CodeMesh.bounds(shape), partName, if source.dress then source.dress[partName] else nil, shape.shadow)
		part.PivotOffset = CFrame.new(-centre)
		const places: { Vector3 } = if source.places and source.places[partName] then source.places[partName] else { Vector3.zero }
		for i, place in places do
			const copy = if i == 1 then part else part:Clone()
			copy.CFrame = CFrame.new(place + centre)
			copy.Parent = model
		end
	end
	return model
end

--- Builds a whole model from memory, without an upload. `shades` = its Shade module.
--- Yields. For prototypes and for shapes that change while the game runs; call it on the client.
function CodeMesh.model(source: Sculpt.Model, shades: { [string]: string }, name: string, look: string?): Model
	return CodeMesh.assemble(source, name, look, function(part: string, shape: Shape): (MeshPart, Vector3)
		return CodeMesh.build(shape, shades[part], part)
	end)
end

return table.freeze(CodeMesh)
