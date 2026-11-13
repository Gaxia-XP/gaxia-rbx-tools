--!strict
-- The course (owner's rule: stay on it; leave it only when there is no other way, and say where and why).
-- A course is a list of roots, each an ancestry from Workspace down ({"Workspace", "Obby"}); a part belongs
-- to the course when a root is a whole-name prefix of its ancestry.
local Course = {}

-- The default course: the top-level Folder or Model under Workspace that holds the goal, or all of
-- Workspace when the goal sits directly in it, isn't under a Folder or Model, or is a point.
function Course.defaultRoots(goalAncestry: { string }?, topIsContainer: boolean): { { string } }
	if goalAncestry and #goalAncestry >= 3 and topIsContainer then
		return { { "Workspace", goalAncestry[2] } }
	end
	return { { "Workspace" } }
end

function Course.contains(roots: { { string } }, ancestry: { string }): boolean
	for _, root in roots do
		if #ancestry >= #root then
			local match = true
			for i, name in root do
				if ancestry[i] ~= name then
					match = false
					break
				end
			end
			if match then
				return true
			end
		end
	end
	return false
end

return Course
