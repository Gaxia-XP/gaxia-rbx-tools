-- Script hash guard helpers (studio-infra-03): the FNV-1a hash, CRLF
-- normalisation, the snapshot LRU, the differing-lines diff, conflict
-- payloads, whitespace matches and near-miss ranking. Plain Luau.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end

-- FNV-1a 32-bit vectors
check("fnv empty", fnv1a("") == "811c9dc5", fnv1a(""))
check("fnv a", fnv1a("a") == "e40c292c", fnv1a("a"))
check("fnv foobar", fnv1a("foobar") == "bf9cf968", fnv1a("foobar"))
-- Across the 4096-byte chunks: the same as a byte-at-a-time FNV-1a that
-- shifts with arithmetic instead of bit32.lshift.
local function slowFnv(s: string): string
    local h = 2166136261
    for i = 1, #s do
        h = bit32.bxor(h, string.byte(s, i))
        h = ((h % 256) * 16777216 + h * 403) % 4294967296 -- (h << 24) mod 2^32 + h * 403
    end
    return string.format("%08x", h)
end
local long = string.rep("local x = someFunction(arg1, arg2) -- comment\n", 400) .. "end"
check("fnv long text matches byte at a time", fnv1a(long) == slowFnv(long), `{fnv1a(long)} vs {slowFnv(long)}`)
check("fnv long text length", #long > 3 * 4096)
check("fnv reference agrees on the vectors", slowFnv("foobar") == "bf9cf968" and slowFnv("a") == "e40c292c")
check("fnv 8 lowercase hex", string.match(fnv1a(long), "^[0-9a-f]+$") ~= nil and #fnv1a(long) == 8)

-- CRLF normalisation
check("crlf to lf", lfText("a\r\nb\r\n") == "a\nb\n")
check("lone cr kept", lfText("a\rb") == "a\rb")
check("crlf hashes like lf", fnv1a(lfText("local a = 1\r\nreturn a")) == fnv1a("local a = 1\nreturn a"))

-- Snapshot LRU: entry and byte bounds
local cache = newSnapshotCache(3, 100)
cache.put("P", "h1", "one")
cache.put("P", "h2", "two")
cache.put("P", "h3", "three")
cache.put("P", "h4", "four")
local n, bytes = cache.size()
check("lru entry cap", n == 3 and cache.get("P", "h1") == nil, n)
check("lru bytes counted", bytes == #"two" + #"three" + #"four", bytes)
check("lru keeps newer", cache.get("P", "h2") == "two" and cache.get("P", "h4") == "four")
-- h2 was just used, so h3 is now the oldest.
cache.put("Q", "h5", "five")
check("lru drops least recently used", cache.get("P", "h3") == nil and cache.get("P", "h2") == "two")
cache.put("P", "h2", "two")
n = cache.size()
check("lru same key stored once", n == 3, n)
check("lru hashes per path, newest first", table.concat(cache.hashes("P"), ",") == "h2,h4", table.concat(cache.hashes("P"), ","))
local small = newSnapshotCache(32, 100)
small.put("P", "a", string.rep("x", 60))
small.put("P", "b", string.rep("y", 50))
n, bytes = small.size()
check("lru byte cap evicts", n == 1 and bytes == 50 and small.get("P", "a") == nil, `{n} {bytes}`)
small.put("P", "c", string.rep("z", 101))
n, bytes = small.size()
check("lru skips a text over the byte cap", n == 1 and bytes == 50 and small.get("P", "c") == nil)
check("lru real bounds", (function()
    local big = newSnapshotCache(32, 2 * 1024 * 1024)
    for i = 1, 40 do
        big.put("S", tostring(i), string.rep("a", 100 * 1024))
    end
    local count, used = big.size()
    return count == 20 and used == 20 * 100 * 1024 and big.get("S", "40") ~= nil and big.get("S", "20") == nil
end)())

-- differing lines
local function find(list, line)
    for _, e in list do
        if e.line == line then
            return e
        end
    end
    return nil
end
local d = differingLines("local a = 1\nreturn a", "local a = 2\nreturn a")
local d1 = find(d, 1)
check("diff changed line", d1 and d1.now == "local a = 2" and d1.was == "local a = 1")
local d2 = find(d, 2)
check("diff context line", d2 and d2.now == "return a" and d2.was == nil)
local hundred = {}
for i = 1, 100 do
    hundred[i] = `line {i}`
end
local before = table.concat(hundred, "\n")
hundred[50] = "changed"
d = differingLines(before, table.concat(hundred, "\n"))
check("diff 3 lines of context", #d == 7 and d[1].line == 47 and d[7].line == 53, #d)
check("diff marks only the change", find(d, 50).was == "line 50" and find(d, 49).was == nil and find(d, 51).was == nil)
hundred[50] = "line 50"
hundred[10] = "ten"
hundred[90] = "ninety"
d = differingLines(before, table.concat(hundred, "\n"))
check("diff two changes keep apart", #d == 14 and find(d, 30) == nil and find(d, 10).was == "line 10" and find(d, 90).now == "ninety", #d)
d = differingLines("a\nb", "a\nb\nc")
check("diff added line", find(d, 3) and find(d, 3).now == "c" and find(d, 3).was == false)
d = differingLines("a\nb\nc", "a\nb")
check("diff removed line", find(d, 3) and find(d, 3).now == false and find(d, 3).was == "c")
local all = {}
for i = 1, 100 do
    all[i] = `other {i}`
end
d = differingLines(before, table.concat(all, "\n"))
check("diff capped at 40", #d == 40, #d)

-- conflict payloads: differing when the expected text is cached, around otherwise
local h1 = fnv1a("local a = 1\nreturn a")
scriptSnapshots.put("Workspace.S", h1, "local a = 1\nreturn a")
local c = conflictResult("Workspace.S", "local a = 2\nreturn a", h1, "session", nil)
check("conflict fields", c.error == "source_conflict" and c.current_hash == fnv1a("local a = 2\nreturn a") and c.expected_hash == h1 and c.expected_hash_source == "session" and type(c.hint) == "string")
check("conflict differing from cache", c.differing and find(c.differing, 1).now == "local a = 2" and c.around == nil)
local thirty = {}
for i = 1, 30 do
    thirty[i] = `l{i}`
end
c = conflictResult("Workspace.T", table.concat(thirty, "\n"), "deadbeef", "argument", 15)
check("conflict around the edit", c.differing == nil and #c.around == 10 and c.around[1].line == 12 and c.around[1].text == "l12")
c = conflictResult("Workspace.T", table.concat(thirty, "\n"), "deadbeef", "argument", nil)
check("conflict first 20 lines for a write", #c.around == 20 and c.around[1].line == 1)

-- edit distance
check("distance kitten", boundedDistance("kitten", "sitting", 10) == 3)
check("distance swap", boundedDistance("retrun a", "return a", 10) == 2)
check("distance same", boundedDistance("abc", "abc", 0) == 0)
check("distance past limit", boundedDistance("abcdef", "uvwxyz", 2) == 3)
check("distance length gap past limit", boundedDistance("a", "abcdef", 2) == 3)
check("distance empty", boundedDistance("", "abc", 5) == 3 and boundedDistance("abc", "", 5) == 3)
check("distance at limit", boundedDistance("kitten", "sitting", 3) == 3)

-- near misses
local near = nearLines({ "local a = 2", "return a" }, "retrun a")
check("near single line", near[1] and near[1].line == 2 and near[1].text == "return a")
local prog = { "local total = 0", "for i = 1, 10 do", "    total += i", "end", "return totl" }
near = nearLines(prog, "return total")
check("near ranks the closest first", near[1].line == 5 and #near == 3, near[1] and near[1].line)
near = nearLines({ "  if  x then", "if y then" }, "if x then")
check("near ignores whitespace", near[1].line == 1)
near = nearLines({ "local a = 1", "local b = 2", "print(a)", "print(b)", "local a = 1", "local cc = 33" }, "local a = 1\nlocal b = 3")
check("near multi-line window", near[1].line == 1 and near[1].text == "local a = 1\nlocal b = 2", near[1] and near[1].line)
check("near multi-line second", near[2].line == 5, near[2] and near[2].line)
local many = table.create(25000, "zzz")
many[24000] = "return a"
near = nearLines(many, "retrun a")
local inRange = true
for _, hit in near do
    inRange = inRange and hit.line <= 20000
end
check("near scans at most 20k lines", inRange and #near == 3)
check("near blank find", #nearLines({ "a" }, "   \n ") == 0)

-- edits: exact, whitespace (one match applied, two refused), misses
local out, info = applyEdits("a\nb", { { find = "b", replace = "c" } })
check("edit exact", out == "a\nc" and info.line == 2 and info.matched == nil)
out, info = applyEdits("local a = 2\nreturn a * 10", { { find = "  return   a * 10", replace = "  return a * 100" } })
check("edit whitespace match", out == "local a = 2\nreturn a * 100", out)
check("edit whitespace reported", info and info.matched and info.matched[1] == "whitespace" and info.line == 2)
out, info = applyEdits("x = 1\nx  =  1", { { find = "x =  1", replace = "y = 2" } })
check("edit whitespace two matches refused", out == nil and string.find(info.error, "more than one place", 1, true) ~= nil and #info.near > 0)
out, info = applyEdits("function f()\n\tif x then\n\t\ty()\n\tend\nend", {
    { find = "    if x then\n        y()\n    end", replace = "    if x then\n        z()\n        w()\n    end" },
})
check("edit whitespace keeps the file's indentation", out == "function f()\n\tif x then\n\t\tz()\n\t\tw()\n\tend\nend", out)
out = applyEdits("\ta()", { { find = "  a( )", replace = "x" } })
check("edit whitespace inside a line is not ignored", out == nil)
out = applyEdits("\ta()\nb()", { { find = "  a()", replace = "  if c then\n    a()\n  end" } })
check("edit whitespace deeper lines keep their extra depth", out == "\tif c then\n\t  a()\n\tend\nb()", out)
out = applyEdits("a\nreturn  x\nb", { { find = "return x\n", replace = "return y\n" } })
check("edit whitespace trailing newline", out == "a\nreturn y\nb", out)
out = applyEdits("a\nfoo   bar\nc", { { find = "foo bar", replace = "" } })
check("edit whitespace empty replace deletes", out == "a\nc", out)
out, info = applyEdits("local a = 2\nreturn a", { { find = "retrun a", replace = "x" } })
check("edit miss refused with near", out == nil and string.find(info.error, "nothing was changed", 1, true) ~= nil and info.near[1].line == 2)
out, info = applyEdits("a a", { { find = "a", replace = "b" } })
check("edit ambiguous refused", out == nil and string.find(info.error, "matches 2 times", 1, true) ~= nil)
out = applyEdits("a a", { { find = "a", replace = "b", all = true } })
check("edit all", out == "b b")
out = applyEdits("a\nb\n", { { find = "a\r\nb", replace = "c" } })
check("edit crlf find", out == "c\n", out)
out, info = applyEdits("a\nb\nc", { { start_line = 2, end_line = 2, text = "B" }, { find = "c", replace = "C" } })
check("edit line range then find", out == "a\nB\nC" and info.line == 3)
out, info = applyEdits("a\n  b", { { start_line = 1, end_line = 1, text = "A" }, { find = "b ", replace = "B" } })
check("edit matched list", out == "A\n  B" and info.matched and info.matched[1] == "lines" and info.matched[2] == "whitespace")
check("edit target line", editTarget("a\nb\nc", { { find = "c" } }) == 3 and editTarget("a", { { start_line = 4 } }) == 4 and editTarget("a", {}) == nil)

-- A find that flattened the file's nesting: same line count, so each line keeps its matched line's indent.
out, info = applyEdits("function f()\n    if x then\n        foo()\n    end\nend\n", { { find = "if x then\nfoo()\nend", replace = "if x then\nfoo(1)\nend" } })
check("edit whitespace flattened find keeps the nesting", out == "function f()\n    if x then\n        foo(1)\n    end\nend\n" and info.matched[1] == "whitespace", out)
-- Indents the find used consistently still map, so a replacement may nest lines itself.
out = applyEdits("  a()\n  b()\n  c()", { { find = "a()\nb()\nc()", replace = "if x then\n  b()\nend" } })
check("edit whitespace same-count replace keeps its own nesting", out == "  if x then\n    b()\n  end", out)

-- expected_hash: force drops only the hash the server filled in
local eh, es = expectedOf({ expected_hash = "ABCDEF01" }, false)
check("expected argument", eh == "abcdef01" and es == "argument")
eh, es = expectedOf({ expected_hash = "abcdef01" }, true)
check("force keeps an argument hash", eh == "abcdef01" and es == "argument")
eh, es = expectedOf({ expected_hash = "abcdef01", expected_hash_source = "session" }, false)
check("expected session", eh == "abcdef01" and es == "session")
eh = expectedOf({ expected_hash = "abcdef01", expected_hash_source = "session" }, true)
check("force drops the session hash", eh == nil)
check("no expected hash", expectedOf({ expected_hash = "" }, false) == nil and expectedOf({}, true) == nil)

-- UTF-8: cut texts never split a character (JSONEncode would refuse the result)
local thai = string.rep("\u{E01}", 70) -- 3 bytes each
check("clip keeps whole characters", #clip(thai, 200) == 198 and utf8.len(clip(thai, 200)) == 66)
check("clip short text", clip("abc", 200) == "abc" and clip("abcdef", 3) == "abc")
local around = linesAround("x\n" .. thai, 1, 5)
check("around lines are valid UTF-8", around[2].text and utf8.len(around[2].text) ~= nil and #around[2].text == 198)
near = nearLines({ "local msg = \"" .. thai .. "\"" }, "local msg = \"" .. string.rep("\u{E02}", 70) .. "\"")
check("near text is valid UTF-8", near[1] and utf8.len(near[1].text) ~= nil, near[1] and #near[1].text)
out, info = applyEdits("a", { { find = string.rep("\u{E01}", 30), replace = "x" } })
check("not-found preview is valid UTF-8", out == nil and utf8.len(info.error) ~= nil)

-- near misses stay fast: a 60-line find that matches nothing near on a
-- 5,000-line script of look-alike lines (this took over a minute before
-- candidates were ranked by one line and the search got a time budget).
local big = table.create(5000)
for i = 1, 5000 do
    big[i] = `    local value{i} = storage:GetValue(player.Name, "key{i % 97}") -- note {i}`
end
local bigText = table.concat(big, "\n")
local gen = table.create(60)
for i = 1, 60 do
    gen[i] = `    local item{i} = inventory:GetItem(player.UserId, "slot{i}")`
end
local t0 = os.clock()
out, info = applyEdits(bigText, { { find = table.concat(gen, "\n"), replace = "x" } })
local took = os.clock() - t0
check("near on a 60-line miss is bounded", out == nil and #info.near == 3 and took < 1, `{took} s`)
t0 = os.clock()
near = nearLines(big, "    local function definitelyNotInTheFile(arg1: string, arg2: number): boolean")
took = os.clock() - t0
check("near on a 1-line miss is bounded", #near == 3 and took < 1, `{took} s`)
-- A block whose first line is common (`end`) is still found by its longest line.
local ends = table.create(3000)
for i = 1, 3000 do
    ends[i] = if i % 3 == 1 then "end" else `local v{i} = f({i})`
end
ends[2000], ends[2001], ends[2002] = "end", "local target = computeSomething(alpha, beta)", "return target"
near = nearLines(ends, "end\nlocal target = computeSomethin(alpha, beta)\nreturn target")
check("near multi-line anchors on the longest line", near[1] and near[1].line == 2000, near[1] and near[1].line)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then
    error("tests failed")
end
