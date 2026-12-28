--!strict
--!native
--!optimize 2
-- ============================================================
-- SoftLight (ModuleScript)
-- Location : ReplicatedStorage/ProceduralKit/SoftLight
-- Purpose  : Soft shadows worked out in code for a shape of ANY size, so a resizable model needs no
--            Blender bake. The model is described to the light as a few plain boxes.
-- API      : SoftLight.bake(shape, boxes, pause, fade?) -> string, one letter per point (CodeMesh reads it).
-- Units    : studs, Roblox axes (y up). `boxes` = { lo, hi, lo, hi, ... }.
-- Cost     : about 10 ms per 1,000 points with 12 boxes.
-- ============================================================
const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
const RAYS, REACH, STRENGTH = 32, 5, 0.9

const dx, dy, dz = table.create(RAYS, 0), table.create(RAYS, 0), table.create(RAYS, 0)
for i = 1, RAYS do
	const y = 1 - 2 * (i - 0.5) / RAYS
	const r, a = math.sqrt(1 - y * y), i * 2.399963
	dx[i], dy[i], dz[i] = r * math.cos(a), y, r * math.sin(a)
end

const SoftLight = {}

-- share of the sky that boxes hide from p, seen along n (0 = open, 1 = shut in)
const function hidden(px: number, py: number, pz: number, nx: number, ny: number, nz: number, b: { number }): number
	local shut, all = 0, 0
	for i = 1, RAYS do
		const x, y, z = dx[i], dy[i], dz[i]
		const w = nx * x + ny * y + nz * z
		if w <= 0 then
			continue
		end
		all += w
		local near = REACH
		for k = 1, #b, 6 do
			local t0, t1 = -1e9, near
			const ax, bx = (b[k] - px) / x, (b[k + 3] - px) / x
			t0, t1 = math.max(t0, math.min(ax, bx)), math.min(t1, math.max(ax, bx))
			const ay, by = (b[k + 1] - py) / y, (b[k + 4] - py) / y
			t0, t1 = math.max(t0, math.min(ay, by)), math.min(t1, math.max(ay, by))
			const az, bz = (b[k + 2] - pz) / z, (b[k + 5] - pz) / z
			t0, t1 = math.max(t0, math.min(az, bz)), math.min(t1, math.max(az, bz))
			if t0 > 0 and t0 < t1 then -- a ray that starts inside a box ignores it
				near = t0
			end
		end
		shut += w * (1 - near / REACH)
	end
	return if all > 0 then shut / all else 0
end

--- Light for every point of `shape` (0 = dark, 63 = lit), in the order of its points.
--- `fade` (ground shadows): studs over which the shadow dies out at the shape's rim.
--- `pause` is called every 1,000 points: a generator that never pauses is stopped ("Script timeout").
function SoftLight.bake(shape: any, boxes: { Vector3 }, pause: () -> (), fade: number?): string
	const points: { Vector3 }, faces: { { number } } = shape.points, shape.faces
	const b: { number } = {}
	for _, v in boxes do
		b[#b + 1], b[#b + 2], b[#b + 3] = v.X, v.Y, v.Z
	end
	const normals = table.create(#points, Vector3.zero)
	for _, f in faces do
		const a = points[f[1]]
		local n = Vector3.zero
		for i = 2, #f - 1 do
			n += (points[f[i]] - a):Cross(points[f[i + 1]] - a)
		end
		for _, v in f do
			normals[v] += n
		end
	end
	local lo, hi = points[1], points[1]
	if fade then
		for _, p in points do
			lo, hi = lo:Min(p), hi:Max(p)
		end
	end
	const out = table.create(#points, "")
	for i, p in points do
		if i % 1000 == 0 then
			pause()
		end
		const sum = normals[i]
		const n = if fade then Vector3.yAxis elseif sum.Magnitude > 1e-9 then sum.Unit else Vector3.yAxis
		const q = p + n * 0.04
		local light = 1 - STRENGTH * hidden(q.X, q.Y, q.Z, n.X, n.Y, n.Z, b)
		if fade then
			const rim = math.min(p.X - lo.X, hi.X - p.X, p.Z - lo.Z, hi.Z - p.Z) / fade
			const t = math.clamp(rim, 0, 1)
			light = 1 - (1 - light) * t * t * (3 - 2 * t) * 0.8
		else
			light *= 0.92 + 0.08 * n.Y
		end
		const k = math.floor(math.clamp(light, 0, 1) * 63 + 0.5) + 1
		out[i] = string.sub(DIGITS, k, k)
	end
	return table.concat(out)
end

return table.freeze(SoftLight)
