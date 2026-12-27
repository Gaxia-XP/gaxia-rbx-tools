--!strict
-- ============================================================
-- Workshop (ModuleScript)
-- Location : ServerStorage/CodeModels/Workshop
-- Purpose  : The Studio side of a code model, in Edit mode: look at it, upload it once, and put the
--            uploaded one together. Game scripts never need it.
-- API      : Workshop.preview(name, at?, look?)       -> report. Shown from memory, nothing uploaded
--            Workshop.upload(name, owner, look?)      -> report. ASK THE OWNER FIRST; call again while `left` > 0
--            Workshop.finished(name, at?, look?)      -> report. The model from its uploaded meshes
-- Run      : `script run`: return require(game.ServerStorage.CodeModels.Workshop).preview("FatCat")
-- State    : an uploaded part's asset id is kept as an attribute on the model's module
--            ("Mesh_Body" = "<asset id> <fingerprint> <owner>"), so it is saved with the place.
-- ============================================================
const AssetService = game:GetService("AssetService")
const Sculpt = require(script.Parent.Sculpt)

export type Owner = { type: "User" | "Group", id: number }
export type Report = { [string]: any }

const FOLDER = "CodeModelsPreview"
const BUDGET = 18 -- seconds of uploads per call: Studio's tools stop waiting for a call that takes much longer

-- Everything a job needs, from a fresh copy: Studio keeps the first version of a module it required.
type Bench = { home: Instance, source: Sculpt.Model, shades: { [string]: string }, codeMesh: any, look: string? }

const Workshop = {}

const function open(name: string, look: string?): Bench
	const home = script.Parent:FindFirstChild(name)
	assert(home and home:IsA("ModuleScript") and home:FindFirstChild("Shade"), `no model "{name}" with a Shade beside Workshop`)
	const copy = script.Parent:Clone()
	const module = copy:FindFirstChild(name) :: any
	-- pcall, so a model that doesn't run says which one it is.
	const ran, model = pcall(require, module)
	assert(ran, `{name} doesn't run: {model}`)
	const shaded, shades = pcall(require, module.Shade)
	assert(shaded, `{name}/Shade doesn't run: {shades}`)
	const built, codeMesh = pcall(require, copy:FindFirstChild("CodeMesh") :: any)
	assert(built, `CodeMesh doesn't run: {codeMesh}`)
	const source: Sculpt.Model = model
	assert(not look or (source.looks and table.find(source.looks, look)), `{name} has no look "{look}"`)
	return { home = home, source = source, shades = shades, codeMesh = codeMesh, look = look }
end

-- The first look is the default one, so it goes without a name.
const function labelled(bench: Bench, name: string, joint: string): string
	const looks = bench.source.looks
	return if bench.look and looks and looks[1] ~= bench.look then `{name}{joint}{bench.look}` else name
end

const function triangles(shape: Sculpt.Shape): number
	local n = 0
	for _, face in shape.faces do
		n += #face - 2
	end
	return n
end

-- Changes when anything the mesh is made of changes: an old upload is then out of date.
const function fingerprint(shape: Sculpt.Shape, shade: string?): string
	local h = 7
	const function mix(x: number)
		h = (h * 48271 + math.round(x * 1000) + 1e6) % 2147483647
	end
	const function mixColour(c: Color3)
		mix(c.R)
		mix(c.G)
		mix(c.B)
	end
	for i, p in shape.points do
		mix(p.X)
		mix(p.Y)
		mix(p.Z)
		const tint = shape.tints[i]
		if tint then
			mix(i)
			mixColour(tint)
		end
		const normal = shape.normals[i]
		if normal then
			mix(-i)
			mix(normal.X)
			mix(normal.Y)
			mix(normal.Z)
		end
	end
	for f, face in shape.faces do
		mixColour(shape.colors[f])
		mix(#face)
		for _, corner in face do
			mix(corner)
		end
	end
	for i = 1, #(shade or "") do
		mix(string.byte(shade :: string, i))
	end
	return string.format("%x", h)
end

-- The id a part was uploaded under and its owner ("User 123"), or why there is none.
const function uploaded(bench: Bench, part: string, shape: Sculpt.Shape): (number?, string)
	const kept = bench.home:GetAttribute(labelled(bench, `Mesh_{part}`, "_"))
	if type(kept) ~= "string" then
		return nil, "not uploaded"
	end
	const id, of, owner = string.match(kept, "^(%d+) (%x+) (%a+ %d+)$")
	if of ~= fingerprint(shape, bench.shades[part]) then
		return nil, "changed since its upload"
	end
	return tonumber(id), owner :: string
end

const function show(model: Model, at: Vector3?)
	const folder = workspace:FindFirstChild(FOLDER) or Instance.new("Folder")
	folder.Name = FOLDER
	folder.Parent = workspace
	const old = folder:FindFirstChild(model.Name)
	if old then
		old:Destroy()
	end
	model:PivotTo(CFrame.new(at or Vector3.zero))
	model.Parent = folder
end

--- Builds the model from memory in Workspace.CodeModelsPreview, in place of the last one.
--- It is gone after a Studio restart, and players don't see it.
function Workshop.preview(name: string, at: Vector3?, look: string?): Report
	const bench = open(name, look)
	const started = os.clock()
	const parts: { [string]: number } = {}
	local total = 0
	const model: Model = bench.codeMesh.assemble(bench.source, labelled(bench, name, ""), look, function(part: string, shape: Sculpt.Shape): (MeshPart, Vector3)
		parts[part] = triangles(shape)
		total += parts[part]
		return bench.codeMesh.build(shape, bench.shades[part], part)
	end)
	show(model, at)
	return { path = model:GetFullName(), triangles = total, parts = parts, seconds = math.round((os.clock() - started) * 100) / 100 }
end

--- Uploads every part that `owner` doesn't have yet, or that has changed, as a Mesh asset of `owner`.
--- Stops at the first refusal. Ids are kept on the model's module, so calling again goes on.
--- An upload can't be taken back: get the owner's yes for these parts, this account and its privacy first.
function Workshop.upload(name: string, owner: Owner, look: string?): Report
	const bench = open(name, look)
	const kinds = { User = Enum.AssetCreatorType.User, Group = Enum.AssetCreatorType.Group }
	assert(type(owner) == "table" and kinds[owner.type] and type(owner.id) == "number", 'say who owns the meshes: { type = "User" or "Group", id = 123 }')
	const account = `{owner.type} {owner.id}`
	const started = os.clock()
	const done: { [string]: number }, kept: { [string]: number } = {}, {}
	local left = 0
	for part, maker in bench.source.shapes do
		const shape = maker(look)
		const known, of = uploaded(bench, part, shape)
		if known and of == account then
			kept[part] = known
			continue
		end
		if os.clock() - started > BUDGET then
			left += 1
			continue
		end
		const mesh: EditableMesh = bench.codeMesh.mesh(shape, bench.shades[part], part)
		const ok, result, id = pcall(function(): (any, any)
			return (AssetService :: any):CreateAssetAsync(mesh, Enum.AssetType.Mesh, {
				Name = labelled(bench, name, "") .. part,
				Description = `{part} of {name}, made in code`,
				CreatorId = owner.id,
				CreatorType = kinds[owner.type],
			})
		end)
		mesh:Destroy()
		if not ok or result ~= Enum.CreateAssetResult.Success then
			return { error = if ok then tostring(result) else result, stopped_at = part, uploaded = done, kept = kept }
		end
		done[part] = id
		bench.home:SetAttribute(labelled(bench, `Mesh_{part}`, "_"), `{id} {fingerprint(shape, bench.shades[part])} {account}`)
	end
	return { uploaded = done, kept = kept, left = left }
end

--- Puts the model together from its uploaded meshes, in Workspace.CodeModelsPreview. Move it to where
--- the game keeps it: it needs none of this code. Refuses while a part is missing, out of date or another
--- owner's than the rest.
function Workshop.finished(name: string, at: Vector3?, look: string?): Report
	const bench = open(name, look)
	const missing: { [string]: string }, owners: { [string]: string } = {}, {}
	local first: string? = nil
	local mixed = false
	for part, maker in bench.source.shapes do
		const id, state = uploaded(bench, part, maker(look))
		if not id then
			missing[part] = state
			continue
		end
		owners[part] = state
		first = first or state
		mixed = mixed or state ~= first
	end
	if next(missing) then
		return { error = "upload these first", parts = missing }
	end
	if mixed then
		return { error = "the parts belong to different owners: upload again for one of them", parts = owners }
	end
	const ids: { [string]: number } = {}
	const model: Model = bench.codeMesh.assemble(bench.source, labelled(bench, name, ""), look, function(part: string, shape: Sculpt.Shape): (MeshPart, Vector3)
		const id = uploaded(bench, part, shape) :: number
		ids[part] = id
		const made = AssetService:CreateMeshPartAsync(Content.fromAssetId(id), {
			CollisionFidelity = Enum.CollisionFidelity.Box,
			RenderFidelity = Enum.RenderFidelity.Automatic,
		})
		const _, centre = bench.codeMesh.bounds(shape)
		return made, centre
	end)
	show(model, at)
	return { path = model:GetFullName(), ids = ids }
end

return table.freeze(Workshop)
