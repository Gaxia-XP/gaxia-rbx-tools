--!strict
-- ============================================================
-- Assembler (ModuleScript)
-- Location : ReplicatedStorage/ProceduralKit/Assembler
-- Purpose  : The part every generator shares. It clones ready mesh pieces into the model a
--            ProceduralModel is building, stretches and colours them, and keeps count.
-- API      : Assembler.new(params, target, pieces) -> Build { put, beam, size, solid, finish }
--            Assembler.fit(length, each, least?, odd?) -> (count, width of each)
-- Axes     : Roblox's (y up, front = -Z). The origin is the middle of the floor of the model's Size.
-- Cost     : about 0.1 ms per piece, plus one frame every 120 pieces.
-- ============================================================

--- What a Generator's OnGenerate gets from Roblox. Attributes are the generator's own.
export type Params = { Size: Vector3, Pause: (any) -> () }

--- One build in progress.
export type Build = {
	--- Adds `piece` with its origin at `at`. `stretch` multiplies its size on its own axes.
	--- `color` recolours it; only pieces made in white take a colour cleanly.
	put: (piece: string, at: CFrame, stretch: Vector3?, color: Color3?) -> MeshPart,
	--- Lays a bar-like piece (long along X) from one point to another. `high` defaults to `thick`.
	beam: (piece: string, from: Vector3, to: Vector3, thick: number, color: Color3?, high: number?) -> MeshPart,
	--- How big a piece was made, so a generator doesn't repeat numbers from its pieces module.
	size: (piece: string) -> Vector3,
	--- An invisible part that players and rays hit: the pieces themselves have no collision.
	solid: (at: CFrame, size: Vector3) -> Part,
	--- Call it last: writes the counts to the child `Log`, where Check and people can read them.
	finish: () -> (),
}

const PAUSE_EVERY = 120 -- pieces between two pauses; a build that never pauses is stopped by Roblox
const QUARTER = CFrame.Angles(0, math.pi / 2, 0)

const Assembler = {}

--- How many things of width `each` fill `length`, and how wide each one ends up. The count is
--- rounded, so with two or more nothing is stretched past a quarter. `odd` keeps the count odd
--- (stripes that must end in the colour they started with).
function Assembler.fit(length: number, each: number, least: number?, odd: boolean?): (number, number)
	local count = math.max(least or 1, math.round(length / each))
	if odd and count % 2 == 0 then
		count += 1
	end
	return count, length / count
end

--- Starts a build. `pieces` is the folder a pieces module made (every piece carries the attributes
--- At and Triangles).
function Assembler.new(params: Params, target: Instance, pieces: Instance): Build
	const started = os.clock()
	const base = CFrame.new(0, -params.Size.Y / 2, 0)
	const known: { [string]: MeshPart } = {}
	const offsets: { [string]: Vector3 } = {}
	const weights: { [string]: number } = {}
	local count, triangles = 0, 0

	const function find(piece: string): MeshPart
		const seen = known[piece]
		if seen then
			return seen
		end
		const part = pieces:FindFirstChild(piece)
		if not part or not part:IsA("MeshPart") then
			error(`no piece "{piece}" in {pieces:GetFullName()}: run its pieces module again`, 0)
		end
		known[piece] = part
		offsets[piece] = (part:GetAttribute("At") :: Vector3?) or Vector3.zero
		weights[piece] = (part:GetAttribute("Triangles") :: number?) or 0
		return part
	end

	const function put(piece: string, at: CFrame, stretch: Vector3?, color: Color3?): MeshPart
		const from = find(piece)
		const k = stretch or Vector3.one
		const part = from:Clone()
		part.Size = from.Size * k
		part.CFrame = base * at * CFrame.new(offsets[piece] * k)
		if color then
			part.Color = color
		end
		part.Parent = target
		count += 1
		triangles += weights[piece]
		if count % PAUSE_EVERY == 0 then
			params:Pause()
		end
		return part
	end

	const function beam(piece: string, from: Vector3, to: Vector3, thick: number, color: Color3?, high: number?): MeshPart
		const made = find(piece).Size
		const along = to - from
		-- a bar that stands upright has no "up" of its own to look along
		const up = if math.abs(along.Unit.Y) > 0.99 then Vector3.zAxis else Vector3.yAxis
		const turn = CFrame.lookAt((from + to) / 2, to, up) * QUARTER
		return put(piece, turn, Vector3.new(along.Magnitude / made.X, (high or thick) / made.Y, thick / made.Z), color)
	end

	const function size(piece: string): Vector3
		return find(piece).Size
	end

	const function solid(at: CFrame, extent: Vector3): Part
		const part = Instance.new("Part")
		part.Name = "Solid"
		part.Anchored, part.CanTouch, part.CastShadow, part.Transparency = true, false, false, 1
		part.Size = extent
		part.CFrame = base * at
		part.Parent = target
		return part
	end

	const function finish()
		-- attributes set on `target` itself are thrown away, so they go on a child
		const log = Instance.new("Configuration")
		log.Name = "Log"
		log:SetAttribute("Pieces", count)
		log:SetAttribute("Triangles", triangles)
		log:SetAttribute("Ms", math.round((os.clock() - started) * 1000))
		log.Parent = target
	end

	return { put = put, beam = beam, size = size, solid = solid, finish = finish }
end

return table.freeze(Assembler)
