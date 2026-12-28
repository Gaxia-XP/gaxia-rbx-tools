--!strict
-- ============================================================
-- Check (ModuleScript)
-- Location : ReplicatedStorage/ProceduralKit/Check
-- Purpose  : Builds a ProceduralModel in many sizes and options and reports what went wrong. For Edit
--            mode, before you place the model. It can't judge the look: photograph the smallest, the
--            usual and the largest size as well.
-- API      : Check.run(model, plan) -> Report · Check.text(report) -> string
-- Cost     : one build per size and per option value (about 0.1 s each for ready pieces).
-- ============================================================

--- What to try. `options` = attribute name -> the values to try, one at a time, at the size the model
--- has when you start. `margin` = studs a piece may stick out of the model's Size (default 0.6);
--- `sunk` = studs it may go into the ground besides (default 1).
export type Plan = { sizes: { Vector3 }, options: { [string]: { any } }?, margin: number?, sunk: number? }

--- `problems` is empty when all is well. `unsaved` = pieces whose mesh exists only in this Studio
--- session: they come back empty when the place is opened again, so upload them first.
export type Report = {
	ok: boolean,
	builds: number,
	slowestMs: number,
	mostPieces: number,
	mostTriangles: number,
	unsaved: number,
	problems: { string },
}

const Check = {}

const function describe(size: Vector3): string
	return string.format("%g x %g x %g", size.X, size.Y, size.Z)
end

-- how far a part sticks out of a box of `size` around `centre`, in studs (0 = inside). Below the
-- floor the first `sunk` studs don't count: posts and stones may stand in the ground
const function outside(part: BasePart, centre: CFrame, size: Vector3, sunk: number): number
	const at = centre:ToObjectSpace(part.CFrame)
	const half = part.Size / 2
	const x, y, z = at.XVector * half.X, at.YVector * half.Y, at.ZVector * half.Z
	const reach = x:Abs() + y:Abs() + z:Abs()
	const over = at.Position:Abs() + reach - size / 2
	const above, below = at.Y + reach.Y - size.Y / 2, reach.Y - at.Y - size.Y / 2 - sunk
	return math.max(over.X, over.Z, above, below, 0)
end

--- Builds every size, then every option value at the model's own size, then the same settings twice.
--- The model gets its size and attributes back at the end.
function Check.run(model: ProceduralModel, plan: Plan): Report
	const margin, sunk = plan.margin or 0.6, plan.sunk or 1
	const report: Report = { ok = true, builds = 0, slowestMs = 0, mostPieces = 0, mostTriangles = 0, unsaved = 0, problems = {} }
	const size0, attributes0 = model.Size, model:GetAttributes()

	-- the same flaw in ten builds is one line: the first build that had it, and how many more did
	const first: { [string]: number } = {}
	const again: { [number]: number } = {}
	const function problem(label: string, kind: string, text: string)
		const line = first[kind]
		if line then
			again[line] = (again[line] or 0) + 1
		else
			table.insert(report.problems, `{label}: {text}`)
			first[kind] = #report.problems
		end
	end

	-- one build; returns a line that is the same whenever the result is the same
	const function build(label: string): string
		const started = os.clock()
		-- a new Generator always builds; ForceGeneration does nothing while no value has changed
		const generator = model.Generator
		model.Generator = nil :: any
		model.Generator = generator
		model:WaitForGenerationAsync()
		report.builds += 1
		report.slowestMs = math.max(report.slowestMs, math.round((os.clock() - started) * 1000))
		if model.GenerationError ~= "" then
			problem(label, model.GenerationError, model.GenerationError)
			return ""
		end
		const centre, size = model:GetPivot(), model.Size
		local pieces, triangles, unsaved, worst, worstName, loose = 0, 0, 0, 0, "", 0
		const marks: { string } = {}
		for _, part in model:GetDescendants() do
			if not part:IsA("BasePart") then
				continue
			end
			pieces += 1
			triangles += (part:GetAttribute("Triangles") :: number?) or 0
			if part:IsA("MeshPart") and part.MeshContent.SourceType ~= Enum.ContentSourceType.Uri then
				unsaved += 1
			end
			if not part.Anchored then
				loose += 1
			end
			const over = outside(part, centre, size, sunk)
			if over > 1e5 then -- where Studio puts a part whose numbers came from 0 / 0
				problem(label, `lost {part.Name}`, `{part.Name} is lost far away: a 0 / 0 in the plan?`)
			elseif over > worst then
				worst, worstName = over, part.Name
			end
			const p = centre:PointToObjectSpace(part.Position)
			table.insert(marks, string.format("%s %.2f %.2f %.2f %s", part.Name, p.X, p.Y, p.Z, part.Color:ToHex()))
		end
		if pieces == 0 then
			problem(label, "empty", "nothing was built")
		end
		if loose > 0 then
			problem(label, "loose", `{loose} parts are not anchored`)
		end
		if worst > margin then
			problem(label, `out {worstName}`, string.format("%s sticks out of the Size by %.2f studs", worstName, worst))
		end
		report.mostPieces = math.max(report.mostPieces, pieces)
		report.mostTriangles = math.max(report.mostTriangles, triangles)
		report.unsaved = math.max(report.unsaved, unsaved)
		table.sort(marks)
		return table.concat(marks, "\n")
	end

	for _, size in plan.sizes do
		model.Size = size
		build(describe(size))
	end
	model.Size = size0
	const options: { [string]: { any } } = plan.options or {}
	for name, values in options do
		for _, value in values do
			model:SetAttribute(name, value)
			build(`{name} = {value}`)
		end
		model:SetAttribute(name, attributes0[name])
	end
	if build("as it was") ~= build("the same again") then
		table.insert(report.problems, "the same settings gave two different results: use Random.new(Seed), not math.random")
	end
	for line, count in again do
		report.problems[line] ..= ` (and in {count} more builds)`
	end
	report.ok = #report.problems == 0
	return report
end

--- The report in a few lines, for a console or a message.
function Check.text(report: Report): string
	const lines = {
		`{if report.ok then "OK" else "PROBLEMS"}: {report.builds} builds, slowest {report.slowestMs} ms, up to {report.mostPieces} parts and {report.mostTriangles} triangles`,
	}
	if report.unsaved > 0 then
		table.insert(lines, `{report.unsaved} pieces are not uploaded: they are empty after the place is opened again`)
	end
	for _, problem in report.problems do
		table.insert(lines, `- {problem}`)
	end
	return table.concat(lines, "\n")
end

return table.freeze(Check)
