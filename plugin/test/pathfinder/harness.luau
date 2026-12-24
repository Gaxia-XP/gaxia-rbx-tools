-- Test helpers for the pathfinder core's CLI tests (plugin/test/pathfinder/*.test.luau).
-- Same output as the plugin's chunk tests: FAIL lines, then "N passed, M failed".
local H = {}

local passed, failed = 0, 0

function H.check(name: string, cond: any, detail: any?)
	if cond then
		passed += 1
	else
		failed += 1
		print("FAIL " .. name .. (if detail ~= nil then ": " .. tostring(detail) else ""))
	end
end

-- |a - b| <= tol (default 0.01); false when a is nil.
function H.near(a: number?, b: number, tol: number?): boolean
	return a ~= nil and math.abs(a - b) <= (tol or 0.01)
end

function H.done()
	print(string.format("%d passed, %d failed", passed, failed))
	if failed > 0 then
		error("tests failed")
	end
end

return H
