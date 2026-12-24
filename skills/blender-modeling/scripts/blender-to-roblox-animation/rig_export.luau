--!strict
-- ============================================================
-- rig_export (code for `script run`, Edit mode)
-- Location : none; paste it into `script run` after editing the two constants
-- Purpose  : Describes a jointed rig for rig_build.py: every part's Size and its
--            CFrame relative to the root part, and every joint (Motor6D, or the
--            AnimationConstraint joints of Studio's current R15 rigs) with its
--            Part0, Part1, C0 and C1. Run it with the rig at rest (no animation playing).
-- Returns  : a JSON string; paste it into rig_build.py as RIG_JSON.
-- ============================================================

const HttpService = game:GetService("HttpService")

const RIG_NAME = "Rig" -- the rig Model, a child of Workspace
const ROOT_NAME = "HumanoidRootPart" -- its root part (a custom rig: the anchored base part)

const rig = assert(workspace:FindFirstChild(RIG_NAME), "rig not found") :: Model
const root = assert(rig:FindFirstChild(ROOT_NAME, true), "root part not found") :: BasePart

--- A CFrame as 12 numbers (position, then the rotation matrix by rows), rounded to 1e-5.
local function components(cf: CFrame): { number }
	const out = { cf:GetComponents() }
	for i, v in out do
		out[i] = math.round(v * 1e5) / 1e5
	end
	return out
end

type Joint = { name: string, p0: string, p1: string, c0: { number }, c1: { number } }

const parts: { [string]: { size: { number }, cf: { number } } } = {}
const joints: { Joint } = {}
for _, d in rig:GetDescendants() do
	if d:IsA("BasePart") then
		parts[d.Name] = { size = { d.Size.X, d.Size.Y, d.Size.Z }, cf = components(root.CFrame:ToObjectSpace(d.CFrame)) }
	elseif d:IsA("Motor6D") then
		const p0, p1 = d.Part0, d.Part1
		if p0 and p1 then
			table.insert(joints, { name = d.Name, p0 = p0.Name, p1 = p1.Name, c0 = components(d.C0), c1 = components(d.C1) })
		end
	elseif d:IsA("AnimationConstraint") then
		-- C0 and C1 of an AnimationConstraint joint are its two attachments' CFrames
		const a0, a1 = d.Attachment0, d.Attachment1
		const p0 = if a0 then a0.Parent else nil
		const p1 = if a1 then a1.Parent else nil
		if a0 and a1 and p0 and p1 then
			table.insert(joints, { name = d.Name, p0 = p0.Name, p1 = p1.Name, c0 = components(a0.CFrame), c1 = components(a1.CFrame) })
		end
	end
end

return HttpService:JSONEncode({ root = ROOT_NAME, parts = parts, motors = joints })
