-- ---------------------------------------------------------------------------
-- script: write / edit / check / run
-- ---------------------------------------------------------------------------
do

-- Syntax check with the Luau compiler. Returns (ok, message, line).
local function syntaxCheck(source: string, chunkName: string): (boolean, string?, number?)
    local fn, err = loadstring(source, chunkName)
    if fn then
        return true, nil, nil
    end
    local line = if err then tonumber(string.match(err, ":(%d+):")) else nil
    return false, tostring(err), line
end

-- A few lines around `line` so a syntax error can be fixed without re-reading.
local function contextLines(source: string, line: number?): string?
    if not line then
        return nil
    end
    local lines = string.split(source, "\n")
    local out = {}
    for i = math.max(1, line - 2), math.min(#lines, line + 2) do
        table.insert(out, `{i}: {lines[i]}`)
    end
    return table.concat(out, "\n")
end

-- Cheap checks for common Roblox mistakes.
local LINT_RULES = {
    { pattern = "%f[%w_%.:]wait%s*%(", message = "wait() is deprecated; use task.wait()" },
    { pattern = "%f[%w_%.:]spawn%s*%(", message = "spawn() is deprecated; use task.spawn()" },
    { pattern = "%f[%w_%.:]delay%s*%(", message = "delay() is deprecated; use task.delay()" },
    { pattern = ":connect%s*%(", message = ":connect is deprecated; use :Connect" },
    { pattern = "Instance%.new%s*%(%s*[\"'][%w_]+[\"']%s*,", message = "Instance.new(class, parent) is slow; set Parent after the properties" },
    { pattern = "%f[%w_]getfenv%s*%(", message = "getfenv disables Luau optimizations" },
    { pattern = "%f[%w_]setfenv%s*%(", message = "setfenv disables Luau optimizations" },
    { pattern = ":InvokeClient%s*%(", message = "InvokeClient: a client can hang the server; use a RemoteEvent" },
}

local function lintSource(source: string): { string }
    local warnings = {}
    for lineNo, line in ipairs(string.split(source, "\n")) do
        local code = string.gsub(line, "%-%-.*$", "")
        for _, rule in ipairs(LINT_RULES) do
            if string.find(code, rule.pattern) then
                table.insert(warnings, `line {lineNo}: {rule.message}`)
                if #warnings >= 20 then
                    return warnings
                end
            end
        end
    end
    return warnings
end

-- Where scripts actually run. A script in the wrong container silently does nothing.
local function placementWarning(inst: Instance): string?
    local function under(name: string): boolean
        local ok, svc = pcall(function()
            return game:GetService(name)
        end)
        return ok and svc ~= nil and inst:IsDescendantOf(svc)
    end
    if inst:IsA("LocalScript") then
        if under("ServerScriptService") or under("ServerStorage") then
            return "LocalScripts don't run on the server; put it in StarterPlayerScripts, StarterCharacterScripts, StarterGui, StarterPack, or ReplicatedFirst"
        end
        if under("Workspace") and not inst:FindFirstAncestorWhichIsA("Tool") then
            return "LocalScripts in Workspace only run inside the player's character; use StarterPlayer.StarterPlayerScripts"
        end
        if under("ReplicatedStorage") then
            return "LocalScripts don't run in ReplicatedStorage (use a ModuleScript there, required by a LocalScript)"
        end
    elseif inst:IsA("Script") then
        local ctx = (inst :: any).RunContext
        if ctx == Enum.RunContext.Legacy or ctx == nil then
            if under("ReplicatedStorage") or under("ServerStorage") or under("StarterPlayer") or under("StarterGui") or under("ReplicatedFirst") or under("StarterPack") then
                return "Server Scripts only run in Workspace or ServerScriptService (or set RunContext)"
            end
        end
    end
    return nil
end

local SCRIPT_CLASSES = { Script = true, LocalScript = true, ModuleScript = true }

-- -- Guarded writes --------------------------------------------------------
-- Every write to an existing script goes through writeScriptSource. It carries
-- the hash of the text the agent last read (its expected_hash, or the one the
-- server remembers for this session) and is refused with source_conflict when
-- the script holds something else by now, so nobody's newer text is lost.

-- Plain-text replace (no patterns). Returns (new text, count).
local function plainReplace(s: string, find: string, repl: string, all: boolean): (string, number)
    local out = {}
    local count = 0
    local pos = 1
    while true do
        local a, b = string.find(s, find, pos, true)
        if not a or (count >= 1 and not all) then
            break
        end
        table.insert(out, string.sub(s, pos, a - 1))
        table.insert(out, repl)
        count += 1
        pos = (b :: number) + 1
    end
    table.insert(out, string.sub(s, pos))
    return table.concat(out), count
end

local function countPlain(s: string, find: string): number
    local n, pos = 0, 1
    while true do
        local a, b = string.find(s, find, pos, true)
        if not a then
            return n
        end
        n += 1
        pos = (b :: number) + 1
    end
end

local CONFLICT_HINT = "The script changed since you read it: explore read_script again and redo your change on its text. Only when the user wants their copy replaced, pass current_hash as expected_hash."
local NEAR_SECONDS = 0.2 -- a find that misses runs nearLines before any yield: keep Studio responsive

-- Lines of `now` that differ from `before`, with 3 lines of context, at most
-- 40 entries: {line, now} for context, {line, now, was} for a changed line
-- (`was` is that line in `before`; false where a text has no such line).
local function differingLines(before: string, now: string): { any }
    local a, b = string.split(before, "\n"), string.split(now, "\n")
    local p = 1
    while p <= #a and p <= #b and a[p] == b[p] do
        p += 1
    end
    local qa, qb = #a, #b
    while qa >= p and qb >= p and a[qa] == b[qb] do
        qa -= 1
        qb -= 1
    end
    local last = math.max(qa, qb)
    local changed: { [number]: boolean } = {}
    local shown: { [number]: boolean } = {}
    for i = p, last do
        if a[i] ~= b[i] then
            changed[i] = true
            for c = i - 3, i + 3 do
                shown[c] = true
            end
        end
    end
    local out: { any } = {}
    for i = math.max(1, p - 3), math.min(math.max(#a, #b), last + 3) do
        if #out >= 40 then
            break
        end
        if changed[i] then
            table.insert(out, { line = i, now = if b[i] ~= nil then b[i] else false, was = if a[i] ~= nil then a[i] else false })
        elseif shown[i] and b[i] ~= nil then
            table.insert(out, { line = i, now = b[i] })
        end
    end
    return out
end

-- At most the first `n` bytes of `s`, never cutting a UTF-8 character in two
-- (JSONEncode fails on broken UTF-8, and the whole result would be lost).
local function clip(s: string, n: number): string
    if #s <= n then
        return s
    end
    local cut = n
    while cut > 0 do
        local b = string.byte(s, cut + 1) :: number
        if b < 0x80 or b >= 0xC0 then
            break
        end
        cut -= 1
    end
    return string.sub(s, 1, cut)
end

-- Lines from .. from + count - 1 of `text`, as {line, text}.
local function linesAround(text: string, from: number, count: number): { any }
    local lines = string.split(text, "\n")
    local out: { any } = {}
    for i = math.max(1, from), math.min(#lines, from + count - 1) do
        table.insert(out, { line = i, text = clip(lines[i], 200) })
    end
    return out
end

-- The source_conflict refusal. With the expected text still cached,
-- `differing` shows what changed since; otherwise `around` shows the current
-- lines at `line` (the first 20 without one).
local function conflictResult(path: string, current: string, expected: string, expectedSource: string?, line: number?): any
    local out: any = {
        error = "source_conflict",
        path = path,
        current_hash = fnv1a(current),
        expected_hash = expected,
        expected_hash_source = expectedSource,
        hint = CONFLICT_HINT,
    }
    local cached = scriptSnapshots.get(path, expected)
    if cached then
        out.differing = differingLines(cached, current)
    else
        out.around = if line then linesAround(current, line - 3, 10) else linesAround(current, 1, 20)
    end
    return out
end

-- source_conflict for a write with no expected hash while the script's
-- editor tab holds unsaved typing (its text differs from .Source).
local function unsavedConflict(s: Instance, path: string): any
    if not openInEditor(s) then
        return nil
    end
    local editorText = readScriptSource(s)
    local ok, saved = readProp(s, "Source")
    if not editorText or not ok or type(saved) ~= "string" or lfText(saved) == editorText then
        return nil
    end
    return {
        error = "source_conflict",
        path = path,
        current_hash = fnv1a(editorText),
        differing = differingLines(lfText(saved), editorText),
        hint = "The script has unsaved typing in an editor tab (differing compares it with the saved text). explore read_script returns the tab's text and hash: redo your change on it. Only when the user wants their typing replaced, pass current_hash as expected_hash.",
    }
end

-- The hash a write must find and where it came from: the call's
-- expected_hash ("argument") or the server's memory of the last hash this
-- session saw ("session"). force drops only the session's: a hash the agent
-- passed itself is always checked.
local function expectedOf(t: any, force: boolean): (string?, string?)
    if type(t.expected_hash) ~= "string" or t.expected_hash == "" then
        return nil, nil
    end
    local source = if t.expected_hash_source == "session" then "session" else "argument"
    if force and source == "session" then
        return nil, nil
    end
    return string.lower(t.expected_hash), source
end

-- A line with its ends trimmed and runs of spaces and tabs collapsed.
local function squash(line: string): string
    local trimmed = string.match(line, "^[ \t]*(.-)[ \t]*$") or line
    return (string.gsub(trimmed, "[ \t]+", " "))
end

local function indentOf(line: string): string
    return string.match(line, "^[ \t]*") or ""
end

-- The lines of a find or replace text; a final newline adds no line.
local function blockLines(text: string): { string }
    local out = string.split(text, "\n")
    if #out > 1 and out[#out] == "" then
        table.remove(out)
    end
    return out
end

-- Where `findLines` match runs of `lines` after squash, line by line: the
-- first match's line and how many there are (counting stops at 2).
local function whitespaceMatches(lines: { string }, findLines: { string }): (number?, number)
    local n = #findLines
    local want = table.create(n)
    local blank = true
    for k, l in findLines do
        want[k] = squash(l)
        if want[k] ~= "" then
            blank = false
        end
    end
    if blank then
        return nil, 0
    end
    local squashed: { [number]: string } = {}
    local first: number? = nil
    local count = 0
    for i = 1, #lines - n + 1 do
        local hit = true
        for k = 1, n do
            local j = i + k - 1
            local s = squashed[j]
            if s == nil then
                s = squash(lines[j])
                squashed[j] = s
            end
            if s ~= want[k] then
                hit = false
                break
            end
        end
        if hit then
            count += 1
            if count > 1 then
                break
            end
            first = i
        end
    end
    return first, count
end

-- The replacement lines of a whitespace match in the file's indentation: an
-- indent the find used becomes the file's indent on that matched line, and a
-- deeper one keeps its extra depth on top of the first line's. A find that
-- flattened the file's nesting (one of its indents stands for two of the
-- file's) can't be mapped that way: a replacement with as many lines then
-- takes each matched line's own indent.
local function reindent(replaceLines: { string }, findLines: { string }, fileLines: { string }): { string }
    local map: { [string]: string } = {}
    local baseFind: string? = nil
    local baseFile = ""
    local flattened = false
    for k, l in findLines do
        if string.find(l, "%S") then
            local fi = indentOf(l)
            if map[fi] == nil then
                map[fi] = indentOf(fileLines[k])
            elseif map[fi] ~= indentOf(fileLines[k]) then
                flattened = true
            end
            if baseFind == nil then
                baseFind, baseFile = fi, map[fi]
            end
        end
    end
    local perLine = flattened and #replaceLines == #findLines
    local out = table.create(#replaceLines)
    for k, r in replaceLines do
        local ri = indentOf(r)
        local body = string.sub(r, #ri + 1)
        if body == "" then
            table.insert(out, "")
        elseif perLine then
            table.insert(out, indentOf(fileLines[k]) .. body)
        elseif map[ri] then
            table.insert(out, map[ri] .. body)
        elseif baseFind and string.sub(ri, 1, #baseFind) == baseFind then
            table.insert(out, baseFile .. string.sub(ri, #baseFind + 1) .. body)
        else
            table.insert(out, r)
        end
    end
    return out
end

-- Levenshtein distance of `a` and `b`, or limit + 1 as soon as it must
-- exceed `limit` (only cells within `limit` of the diagonal are computed).
local function boundedDistance(a: string, b: string, limit: number): number
    local la, lb = #a, #b
    if math.abs(la - lb) > limit then
        return limit + 1
    end
    local big = limit + 1
    local prev: { number } = table.create(lb + 2, big)
    local cur: { number } = table.create(lb + 2, big)
    for j = 0, math.min(lb, limit) do
        prev[j + 1] = j
    end
    for i = 1, la do
        local lo, hi = math.max(0, i - limit), math.min(lb, i + limit)
        if lo > 0 then
            cur[lo] = big
        end
        local ca = string.byte(a, i)
        local rowMin = big
        for j = lo, hi do
            local v: number
            if j == 0 then
                v = i
            else
                v = prev[j] + (if string.byte(b, j) == ca then 0 else 1)
                v = math.min(v, prev[j + 1] + 1, cur[j] + 1)
            end
            v = math.min(v, big)
            cur[j + 1] = v
            rowMin = math.min(rowMin, v)
        end
        cur[hi + 2] = big
        if rowMin > limit then
            return big
        end
        prev, cur = cur, prev
    end
    return math.min(prev[lb + 1], big)
end

-- The 3 lines of `lines` closest to `find`, compared after squash and capped
-- at 200 characters, as {line, text}; for a multi-line find, windows of as
-- many lines. Candidates are ranked by their edit distance to one line of the
-- find, likeliest first: the bag distance (bytes one line has and the other
-- lacks), a cheap lower bound of the edit distance, orders them and ends the
-- search. That line is the find's longest (for a single line, the line
-- itself), so a common first line such as `end` can't crowd the ranking. A
-- multi-line find then ranks the windows of the 10 best by up to 20 more of
-- its lines. Scans at most 20,000 lines. It runs before any yield, so once it
-- has its results it stops after `seconds` (NEAR_SECONDS) with the best so far.
local function nearLines(lines: { string }, find: string, seconds: number?): { any }
    local deadline = os.clock() + (seconds or NEAR_SECONDS)
    local fl = string.split(find, "\n")
    local s, e = 1, #fl
    while s <= e and not string.find(fl[s], "%S") do
        s += 1
    end
    while e >= s and not string.find(fl[e], "%S") do
        e -= 1
    end
    local want: { string } = {}
    for k = s, e do
        table.insert(want, string.sub(squash(fl[k]), 1, 200))
    end
    local n = #want
    local scan = math.min(#lines, 20000)
    local last = scan - n + 1
    if n == 0 or last < 1 then
        return {}
    end
    local squashed: { string } = table.create(scan)
    local function lineAt(j: number): string
        local sq = squashed[j]
        if sq == nil then
            sq = string.sub(squash(lines[j]), 1, 200)
            squashed[j] = sq
        end
        return sq
    end
    -- Window starts bucketed by the bag distance of their line facing the anchor.
    local a = 1
    for k, w in want do
        if #w > #want[a] then
            a = k
        end
    end
    local anchor = want[a]
    local wantCount: { number } = table.create(256, 0)
    for _, b in { string.byte(anchor, 1, -1) } do
        wantCount[b + 1] += 1
    end
    local used: { number } = table.create(256, 0)
    local buckets: { [number]: { number } } = {}
    local worst = 0
    for i = 1, last do
        if i % 256 == 0 and os.clock() > deadline then
            break
        end
        local sq = lineAt(i + a - 1)
        local bytes = { string.byte(sq, 1, -1) }
        local common = 0
        for _, b in bytes do
            local c = used[b + 1] + 1
            used[b + 1] = c
            if c <= wantCount[b + 1] then
                common += 1
            end
        end
        for _, b in bytes do
            used[b + 1] = 0
        end
        local bag = math.max(#anchor, #sq) - common
        local bucket = buckets[bag]
        if bucket == nil then
            bucket = {}
            buckets[bag] = bucket
        end
        table.insert(bucket, i)
        worst = math.max(worst, bag)
    end
    -- Keep `size` hits in `list`, lowest score first (then lowest line).
    local function keep(list: { { line: number, score: number } }, line: number, score: number, size: number)
        local at = #list + 1
        while at > 1 and (list[at - 1].score > score or (list[at - 1].score == score and list[at - 1].line > line)) do
            at -= 1
        end
        table.insert(list, at, { line = line, score = score })
        if #list > size then
            table.remove(list)
        end
    end
    local size = if n > 1 then 10 else 3
    local kept: { { line: number, score: number } } = {}
    local stop = false
    local none: { number } = {}
    for bag = 0, worst do
        for _, i in buckets[bag] or none do
            local full = #kept >= size
            if full and (bag >= kept[size].score or os.clock() > deadline) then
                stop = true -- nothing left can beat the kept lines (or time is up)
                break
            end
            local limit = if full then kept[size].score - 1 else 200
            local d = boundedDistance(anchor, squashed[i + a - 1], limit)
            if d <= limit then
                keep(kept, i, d, size)
            end
        end
        if stop then
            break
        end
    end
    local best = kept
    if n > 1 then
        best = {}
        for _, c in kept do
            local full = #best >= 3
            if full and os.clock() > deadline then
                break
            end
            local cap = if full then best[3].score - 1 else math.huge
            local total = c.score
            for k = 1, math.min(n, 21) do
                if total > cap then
                    break
                end
                if k ~= a then
                    total += boundedDistance(want[k], lineAt(c.line + k - 1), math.min(200, cap - total))
                end
            end
            if total <= cap then
                keep(best, c.line, total, 3)
            end
        end
    end
    local out: { any } = {}
    for _, hit in best do
        local text = {}
        for k = hit.line, hit.line + n - 1 do
            table.insert(text, clip(lines[k], 200))
        end
        table.insert(out, { line = hit.line, text = table.concat(text, "\n") })
    end
    return out
end

-- Apply `edits` to `source`. Pure: script edit runs it again on the newer
-- text when the script changed while it was writing.
-- Returns the new text and {line = the last edit's line, matched = how each
-- edit matched, only when one needed whitespace matching}, or nil and the
-- error result (nothing changed).
local function applyEdits(source: string, edits: { any }): (string?, any)
    local lastLine = 1
    local matched: { string } = {}
    local loose = false
    for i, edit in ipairs(edits) do
        if type(edit) ~= "table" then
            return nil, { error = `edits[{i}]: expected an object` }
        end
        if type(edit.find) == "string" then
            local find = lfText(edit.find)
            if find == "" then
                return nil, { error = `edits[{i}]: find is empty` }
            end
            local replace = lfText(tostring(edit.replace or ""))
            local n = countPlain(source, find)
            if n > 1 and not edit.all then
                return nil, { error = `edits[{i}]: text matches {n} times; include more surrounding text or set all:true (nothing was changed)` }
            end
            if n > 0 then
                local at = string.find(source, find, 1, true) :: number
                lastLine = lineCount(string.sub(source, 1, at))
                source = plainReplace(source, find, replace, edit.all == true)
                matched[i] = "exact"
            else
                -- Not found as written: one match that differs only in whitespace is applied.
                local lines = string.split(source, "\n")
                local findLines = blockLines(find)
                local first, count = whitespaceMatches(lines, findLines)
                if not first or count ~= 1 then
                    local why = if count > 1 then "; ignoring whitespace, it matches more than one place" else ""
                    return nil, { error = `edits[{i}]: text not found{why} (nothing was changed): {clip(find, 80)}`, near = nearLines(lines, find) }
                end
                local fileLines = table.move(lines, first, first + #findLines - 1, 1, {})
                local out = table.move(lines, 1, first - 1, 1, {})
                if replace ~= "" then
                    for _, l in reindent(blockLines(replace), findLines, fileLines) do
                        table.insert(out, l)
                    end
                end
                for k = first + #findLines, #lines do
                    table.insert(out, lines[k])
                end
                source = table.concat(out, "\n")
                lastLine = first
                matched[i] = "whitespace"
                loose = true
            end
        elseif edit.start_line ~= nil then
            local lines = string.split(source, "\n")
            local s = math.floor(tonumber(edit.start_line) or 0)
            local e = math.floor(tonumber(edit.end_line) or s)
            if s < 1 or s > #lines + 1 or e < s - 1 or e > #lines then
                return nil, { error = `edits[{i}]: line range {s}-{e} is outside 1-{#lines} (nothing was changed)` }
            end
            local newLines = if edit.text == nil or edit.text == "" then {} else string.split(lfText(tostring(edit.text)), "\n")
            local out = table.move(lines, 1, s - 1, 1, {})
            for _, l in ipairs(newLines) do
                table.insert(out, l)
            end
            for k = e + 1, #lines do
                table.insert(out, lines[k])
            end
            source = table.concat(out, "\n")
            lastLine = s
            matched[i] = "lines"
        else
            return nil, { error = `edits[{i}]: needs find/replace or start_line/end_line/text` }
        end
    end
    return source, { line = lastLine, matched = if loose then matched else nil }
end

-- The line the first edit aims at in `text`, to centre a conflict's `around`.
local function editTarget(text: string, edits: { any }): number?
    local edit = edits[1]
    if type(edit) ~= "table" then
        return nil
    end
    if type(edit.find) == "string" and edit.find ~= "" then
        local at = string.find(text, lfText(edit.find), 1, true)
        return if at then lineCount(string.sub(text, 1, at)) else nil
    end
    return tonumber(edit.start_line)
end

-- Keep both texts of a write for script revert, and describe it.
local function recordWrite(path: string, r: any, entry: any): any
    entry.hash = fnv1a(r.after)
    entry.previous_hash = fnv1a(r.before)
    entry.lines = lineCount(r.after)
    scriptSnapshots.put(path, entry.previous_hash, r.before)
    scriptSnapshots.put(path, entry.hash, r.after)
    return entry
end

-- The entry for a script script write just created (given Source before it
-- was parented, so no editor could hold other text).
local function newScriptEntry(s: Instance, src: string): any
    local path = pathOf(s) :: string
    local stored = readScriptSource(s)
    if stored ~= src then
        return { path = path, error = "write_mismatch", stored_hash = if stored then fnv1a(stored) else nil, intended_hash = fnv1a(src) }
    end
    local hash = fnv1a(src)
    scriptSnapshots.put(path, hash, src)
    return { path = path, lines = lineCount(src), hash = hash, created = true }
end

handlers.script_write = function(payload)
    local items = payload.items
    if type(items) ~= "table" or #items == 0 then
        return { error = "items must be a non-empty list" }
    end
    local force = payload.force == true
    local callEnd = os.clock() + 25 -- inside the server's 30 s budget
    local pending: any = nil -- once the injection prompt blocks one write, skip waiting on the rest
    return withRecording("MCP script write", function()
        local written = {}
        local errors = {}
        local warnings = {}
        -- Replace an existing script's text; returns its entry or an error result.
        local function overwrite(inst: Instance, src: string, item: any): any
            local path = pathOf(inst) :: string
            if pending then
                return table.clone(pending)
            end
            local expected, expectedSource = expectedOf(item, force)
            local current = readScriptSource(inst)
            if expected then
                if current and fnv1a(current) ~= expected then
                    return conflictResult(path, current, expected, expectedSource, nil)
                end
            elseif not force then
                local unsaved = unsavedConflict(inst, path)
                if unsaved then
                    return unsaved
                end
                if current then
                    -- No hash known: hold the write to the text just read, so
                    -- typing that lands while it waits on Studio isn't overwritten.
                    expected, expectedSource = fnv1a(current), "read"
                end
            end
            local r = writeScriptSource(inst, function()
                return src, nil
            end, expected, math.min(os.clock() + WRITE_SECONDS, callEnd))
            if r.conflict then
                if expectedSource == "read" then
                    scriptSnapshots.put(path, expected :: string, current :: string)
                end
                return conflictResult(path, r.conflict, expected :: string, expectedSource, nil)
            end
            if r.error then
                if r.error == "permission_pending" or r.error == "write_pending" then
                    pending = { error = "permission_pending", hint = PERMISSION_HINT }
                end
                return r
            end
            if r.warning then
                table.insert(warnings, `{path}: {r.warning}`)
            end
            return recordWrite(path, r, { path = path })
        end
        -- Create a script with its text, then parent it; returns it and its entry, or nil and an error result.
        local function create(className: string, name: string, parent: Instance, src: string): (Instance?, any)
            if pending and #src >= 200000 then -- it would wait on the prompt (setNewSource)
                return nil, table.clone(pending)
            end
            local s = Instance.new(className)
            s.Name = name
            local at, there = pathOf(parent), parent:FindFirstChild(name)
            local bad = setNewSource(s, src, math.min(os.clock() + WRITE_SECONDS, callEnd))
            if bad then
                s:Destroy()
                if bad.error == "permission_pending" or bad.error == "write_pending" then
                    -- The script was never placed, so a late Allow has nothing to land on.
                    pending = { error = "permission_pending", hint = PERMISSION_HINT }
                    return nil, table.clone(pending)
                end
                return nil, bad
            end
            -- A long text yields while it is written, so the place may have changed.
            if pathOf(parent) ~= at or parent:FindFirstChild(name) ~= there then
                s:Destroy()
                return nil, { path = `{at}.{name}`, error = "changed in Studio while the text was written (its parent moved, or something else is at this path now), so it wasn't created: check the path and write again" }
            end
            s.Parent = parent
            return s, newScriptEntry(s, src)
        end
        for i, item in ipairs(items) do
            if type(item) ~= "table" or type(item.source) ~= "string" then
                table.insert(errors, { index = i, error = "needs source" })
                continue
            end
            local src = lfText(item.source)
            local okSyntax, msg, line = syntaxCheck(src, tostring(item.name or item.path or "script"))
            if not okSyntax and not force then
                table.insert(errors, { index = i, path = item.path, error = msg, line = line, context = contextLines(src, line) })
                continue
            end
            local inst: Instance? = nil
            local entry: any = nil
            if type(item.path) == "string" and item.path ~= "" then
                inst = resolvePath(item.path)
                if not inst then
                    -- Create it: the last path segment is the name.
                    local parts = splitPath(item.path)
                    local name = table.remove(parts)
                    local parentPath = table.concat(parts, ".")
                    local parent = if parentPath ~= "" then resolvePath(parentPath) else nil
                    if not parent or not name then
                        table.insert(errors, { index = i, path = item.path, error = "parent not found: " .. parentPath })
                        continue
                    end
                    local className = item.type or "Script"
                    if not SCRIPT_CLASSES[className] then
                        table.insert(errors, { index = i, error = "type must be Script, LocalScript, or ModuleScript" })
                        continue
                    end
                    inst, entry = create(className, name, parent, src)
                elseif not inst:IsA("LuaSourceContainer") then
                    table.insert(errors, { index = i, path = item.path, error = inst.ClassName .. " is not a script" })
                    continue
                elseif item.type and inst.ClassName ~= item.type then
                    table.insert(errors, { index = i, path = item.path, error = `exists as a {inst.ClassName}, not a {item.type}; delete it first to change its type` })
                    continue
                else
                    entry = overwrite(inst, src, item)
                end
            else
                local parent = resolvePath(item.parent or "ServerScriptService")
                if not parent then
                    table.insert(errors, { index = i, error = "parent not found: " .. tostring(item.parent) })
                    continue
                end
                local className = item.type or "Script"
                if not SCRIPT_CLASSES[className] then
                    table.insert(errors, { index = i, error = "type must be Script, LocalScript, or ModuleScript" })
                    continue
                end
                local name = tostring(item.name or className)
                local existing = parent:FindFirstChild(name)
                if existing and existing:IsA("LuaSourceContainer") and existing.ClassName == className then
                    inst = existing
                    entry = overwrite(existing, src, item)
                else
                    inst, entry = create(className, name, parent, src)
                end
            end
            if entry.error then
                entry.index = i
                table.insert(errors, entry)
                continue
            end
            if inst then
                if not okSyntax then
                    entry.syntax_error = msg
                end
                table.insert(written, entry)
                local where = placementWarning(inst)
                if where then
                    table.insert(warnings, `{pathOf(inst)}: {where}`)
                end
                for _, w in ipairs(lintSource(src)) do
                    if #warnings < 30 then
                        table.insert(warnings, `{pathOf(inst)} {w}`)
                    end
                end
            end
        end
        return {
            ok = #errors == 0,
            written = written,
            errors = if #errors > 0 then errors else nil,
            warnings = if #warnings > 0 then warnings else nil,
        }
    end)
end

-- `preview` (script_edit_preview): the edited text without writing it.
handlers.script_edit = function(payload, preview: boolean?)
    local inst = resolvePath(payload.path)
    if not inst or not inst:IsA("LuaSourceContainer") then
        return { error = "script not found: " .. tostring(payload.path) }
    end
    local path = pathOf(inst) :: string
    local edits = listOf(payload.edits)
    local force = payload.force == true
    local expected, expectedSource = expectedOf(payload, force)
    -- The script's text now and the edits applied to it, syntax-checked:
    -- (text, new text, applyEdits' info) or (nil, nil, the refusal).
    local function prepare(): (string?, string?, any)
        local base = readScriptSource(inst)
        if not base then
            return nil, nil, { error = "can't read the source of " .. path }
        end
        if expected and fnv1a(base) ~= expected then
            return nil, nil, conflictResult(path, base, expected, expectedSource, editTarget(base, edits))
        end
        local source, info = applyEdits(base, edits)
        if not source then
            return nil, nil, info
        end
        local okSyntax, msg, line = syntaxCheck(source, inst.Name)
        if not okSyntax and not force then
            return nil, nil, { error = `syntax error after the edits, nothing was written: {msg}`, line = line, context = contextLines(source, line) }
        end
        info.syntax_error = if okSyntax then nil else msg
        return base, source, info
    end
    local base, source, info = prepare()
    if not base then
        return info
    end
    if preview == true then
        -- The server's security check (security-04) judges the edited text
        -- against the text it edits, then sends the real edit with
        -- expected_hash = base_hash. Nothing is written or recorded here.
        -- class and run_context: script lint's write hook reads a LocalScript or a client RunContext as client code (gameplay-02).
        local okCtx, ctx = readProp(inst, "RunContext")
        local runContext = if okCtx and typeof(ctx) == "EnumItem" then ctx.Name else nil
        return { dry_run = true, path = path, class = inst.ClassName, run_context = runContext, source = source, base = base, base_hash = fnv1a(base :: string) }
    end
    -- Line ranges count lines of the text read here, so they can't follow a change made while writing.
    local byLines = false
    for _, edit in edits do
        byLines = byLines or (type(edit) == "table" and type(edit.find) ~= "string")
    end
    return withRecording("MCP script edit", function()
        local deadline = os.clock() + WRITE_SECONDS
        local merged = false
        local r: any = nil
        for attempt = 1, 3 do
            local text = source :: string
            -- The callback only writes over the text the edits were applied to.
            r = writeScriptSource(inst, function()
                return text, nil
            end, fnv1a(base :: string), deadline)
            if not r.conflict or expected or byLines or attempt == 3 then
                break
            end
            -- Changed while writing, with no hash to hold the call to: redo
            -- the find/replace edits on the newer text, checked like the first.
            base, source, info = prepare()
            if not base then
                return info
            end
            merged = true
        end
        if r.conflict then
            if expected then
                return conflictResult(path, r.conflict, expected, expectedSource, editTarget(r.conflict, edits))
            end
            local read = fnv1a(base :: string)
            scriptSnapshots.put(path, read, base :: string)
            return conflictResult(path, r.conflict, read, "read", editTarget(r.conflict, edits))
        end
        if r.error then
            return r
        end
        local out = recordWrite(path, r, { ok = true, path = path })
        local lines = string.split(r.after, "\n")
        local snippet = {}
        for k = math.max(1, info.line - 2), math.min(#lines, info.line + 6) do
            table.insert(snippet, `{k}: {lines[k]}`)
        end
        out.around_last_edit = table.concat(snippet, "\n")
        out.syntax_error = info.syntax_error
        out.matched = info.matched
        -- the same warnings as script_write: the write's own, then lintSource's on the new text
        local warnings = if r.warning then { r.warning } else {}
        for _, w in ipairs(lintSource(r.after)) do
            if #warnings < 30 then
                table.insert(warnings, `{path} {w}`)
            end
        end
        out.warnings = if #warnings > 0 then warnings else nil
        out.note = if merged then "the script changed while writing; the edits were applied to its newer text" else nil
        return out
    end)
end

-- script edit's preview for the server's security check: the same guard and
-- edit semantics, and any refusal exactly as the edit would give it, but
-- nothing is written. A separate command, so a plugin that predates it
-- answers "unknown command" and edits nothing.
handlers.script_edit_preview = function(payload)
    return (handlers.script_edit :: any)(payload, true)
end

-- Put back a text this plugin read or wrote earlier (the snapshot cache),
-- guarded like any other write.
handlers.script_revert = function(payload)
    local inst = resolvePath(payload.path)
    if not inst or not inst:IsA("LuaSourceContainer") then
        return { error = "script not found: " .. tostring(payload.path) }
    end
    local path = pathOf(inst) :: string
    local toHash = string.lower(tostring(payload.to_hash or ""))
    local known = scriptSnapshots.hashes(path) -- most recently used first; get() below moves to_hash up
    local text = scriptSnapshots.get(path, toHash)
    if not text then
        return {
            error = "not_cached",
            path = path,
            cached_hashes = known,
            hint = "The plugin keeps the last 32 texts (2 MB) it read or wrote, until the plugin reloads or Studio closes. Revert to one of cached_hashes, or write the text with script write.",
        }
    end
    local restore: string = text
    local current = readScriptSource(inst) or ""
    local currentHash = fnv1a(current)
    local expected, expectedSource = expectedOf(payload, false)
    if not expected then
        -- No hash from the call or the session (a new server process has
        -- none): the script must still hold a text this plugin read or wrote.
        expected, expectedSource = if table.find(known, currentHash) then currentHash else known[1], "snapshot"
    end
    if currentHash ~= expected then
        return conflictResult(path, current, expected :: string, expectedSource, nil)
    end
    if current == restore then
        return { ok = true, path = path, hash = toHash, previous_hash = toHash, lines = lineCount(restore), unchanged = true }
    end
    return withRecording("MCP script revert", function()
        local r = writeScriptSource(inst, function()
            return restore, nil
        end, expected, os.clock() + WRITE_SECONDS)
        if r.conflict then
            return conflictResult(path, r.conflict, expected :: string, expectedSource, nil)
        end
        if r.error then
            return r
        end
        local out = recordWrite(path, r, { ok = true, path = path })
        out.warnings = if r.warning then { r.warning } else nil
        return out
    end)
end

handlers.script_check = function(payload)
    local source = payload.source
    local name = "source"
    if type(source) ~= "string" then
        local inst = resolvePath(payload.path)
        if not inst or not inst:IsA("LuaSourceContainer") then
            return { error = "script not found: " .. tostring(payload.path) }
        end
        source = readScriptSource(inst)
        if not source then
            return { error = "can't read the source of " .. tostring(pathOf(inst)) }
        end
        name = inst.Name
    end
    local okSyntax, msg, line = syntaxCheck(source, name)
    local warnings = lintSource(source)
    return {
        ok = true,
        valid = okSyntax,
        error = nil,
        syntax_error = msg,
        line = line,
        context = contextLines(source, line),
        warnings = if #warnings > 0 then warnings else nil,
    }
end
