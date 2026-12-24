-- Poll-loop fixture: the plugin's real requestHeaders, command execution, poll
-- loops and start/stop code are inserted below by build-poll-loop-fixture.mjs and
-- driven against a scripted fake HttpService. Never talks to a real broker.
local realHttp = game:GetService("HttpService")
local realTask = task
local passed, failed = 0, 0

-- Mirrors the real HttpService where it matters here: Studio refuses header
-- values with non-ASCII bytes or any of % < > ? [ \ ] ` { | } ~ (probed live).
local function newFake(onPoll)
 local fake = {tokens={}, polls={}, posts={}, active=0, maxActive=0, done=false}
 local http = {}
 function http:JSONEncode(v) return realHttp:JSONEncode(v) end
 function http:JSONDecode(s) return realHttp:JSONDecode(s) end
 function http:GetAsync(url, _nocache, headers)
  headers = headers or {}
  if fake.done then coroutine.yield() end
  fake.tokens[`{string.match(url, '^http://%w+')} {headers['x-mcp-token'] or '-'}`] = true
  if string.find(url, '/studio/sessions', 1, true) then return '{"ok":true,"sessions":[]}' end
  if string.sub(url, -5) ~= '/poll' then realTask.wait(0.2) return '{}' end
  local host = string.match(url, '^http://%w+')
  local entry = {t=os.clock(), headers=headers, host=host}
  table.insert(fake.polls, entry)
  for name, value in headers do
   if string.find(value, '[%%<>%?%[\\%]`{|}~\128-\255]') then entry.failed = true error(`Header {name} has unallowed character`, 0) end
  end
  fake.active += 1
  fake.maxActive = math.max(fake.maxActive, fake.active)
  local ok, res = pcall(onPoll, #fake.polls, host)
  fake.active -= 1
  if not ok then entry.failed = true error(res, 0) end
  if fake.done then coroutine.yield() end
  return res
 end
 function http:PostAsync(url, body)
  table.insert(fake.posts, {t=os.clock(), url=url, body=body})
  return '{}'
 end
 fake.http = http
 return fake
end

-- `cloud` true: a cloud server is paired too, at http://cloud with its own token.
local function newPlugin(fake, label, cloud)
 local HttpService = fake.http
 -- Parks the plugin's loops for good once a test is over.
 local task = setmetatable({wait=function(s) if fake.done then coroutine.yield() end return realTask.wait(s) end}, {__index=realTask})
 local SERVER_URL = 'http://fixture'
 local POLL_INTERVAL = 0.5
 local CONTROL_POLL_INTERVAL = 1.0
 local RETRY_INTERVAL = 0.2
 local PAUSED_INTERVAL = 0.05
 local AUTH_TOKEN = if cloud then 'local-token' else ''
 local studioId = 'abcd1234-fixture'
 local studioLabel = label or 'Fixture Place #abcd'
 local playTestsStartedHere = 0
 local playLink = {side='edit'}
 local RunService = {IsRunning=function() return false end}
 local plugin = {GetSetting=function() return nil end}
 local running = false
 local panelThread = nil
 local runningCommand = nil
 local statuses, messages, ran, activity = {}, {}, {}, {}
 local busy, overlap, sessions = 0, 0, {}
 local function setStatusVisual(state) table.insert(statuses, {state=state}) end
 local sessionByThread = setmetatable({}, {__mode='k'})
 local function noteActivity(tool, seconds, err) table.insert(activity, {tool=tool, seconds=seconds, err=err}) end
 local function print(...) table.insert(messages, table.concat({...}, ' ')) end
 local function warn(...) table.insert(messages, table.concat({...}, ' ')) end
 local hasPanel = true
local function panelLoop() end
 local handlers = {
  echo=function() table.insert(ran, 'echo') return {ok=true} end,
  bad=function() table.insert(ran, 'bad') return {value=string.char(255)} end,
  fail=function() table.insert(ran, 'fail') return {error='boom'} end,
  slow=function()
   table.insert(ran, 'slow')
   table.insert(sessions, sessionByThread[coroutine.running()] or false)
   busy += 1 overlap = math.max(overlap, busy)
   realTask.wait(0.3)
   busy -= 1
   return {ok=true}
  end,
 }
SOURCE_BLOCK
 if cloud then LINKS.cloud.server = {url='http://cloud', token='cloud-token'} end
 return {links=LINKS, sessions=sessions, overlap=function() return overlap end, start=startPolling, stop=stopPolling, statuses=statuses, messages=messages, ran=ran, activity=activity}
end

local function waitUntil(cond, timeout)
 local t0 = os.clock()
 while not cond() and os.clock() - t0 < timeout do realTask.wait(0.02) end
 return cond()
end
local function command(id, kind, timeout) return realHttp:JSONEncode({id=id, type=kind, payload={timeout_s=timeout}, session=if string.sub(id, 1, 1) == 'L' then {label='mad', tag='a1'} else nil}) end
local function hold(s) realTask.wait(s) return '{}' end
local function test(name, fn)
 local ok, err = pcall(fn)
 if ok then passed += 1 else failed += 1 end
 print(ok and 'PASS' or 'FAIL', name, ok and '' or tostring(err))
end

test('the label reaches the broker after the first poll fails', function()
 local fake = newFake(function(n) if n == 1 then error('HttpError: ConnectFail', 0) end return hold(0.05) end)
 local p = newPlugin(fake)
 p.start()
 assert(waitUntil(function() return #fake.polls >= 3 end, 6), 'too few polls')
 p.stop() fake.done = true
 local delivered = false
 for i = 2, #fake.polls do
  local e = fake.polls[i]
  if not e.failed and e.headers['x-studio-label'] == 'Fixture Place #abcd' then delivered = true end
 end
 assert(delivered, 'no successful poll carried x-studio-label')
end)

local function toHex(s) return (string.gsub(s, '.', function(c) return string.format('%02x', string.byte(c)) end)) end
for _, label in {'\224\185\129\224\184\161\224\184\158 #abcd', '100% Obby [v2]? #abcd'} do
 test(`the place name {toHex(label)} goes hex-encoded`, function()
  local fake = newFake(function() return hold(0.05) end)
  local p = newPlugin(fake, label)
  p.start()
  assert(waitUntil(function() return #fake.polls >= 2 end, 4), 'too few polls')
  p.stop() fake.done = true
  for _, e in fake.polls do
   assert(not e.failed, 'a poll was refused over its headers')
   assert(string.lower(e.headers['x-studio-label-hex'] or '') == toHex(label), 'a poll did not carry x-studio-label-hex')
  end
 end)
end

test('stop then start within one long-poll keeps a single poll loop', function()
 local fake = newFake(function() return hold(0.6) end)
 local p = newPlugin(fake)
 p.start() realTask.wait(0.1) p.stop() realTask.wait(0.1) p.start()
 realTask.wait(1.5)
 p.stop() fake.done = true
 assert(fake.maxActive == 1, `{fake.maxActive} polls were in flight at once`)
end)

test('queued commands run back to back', function()
 local fake = newFake(function(n) if n <= 5 then return command('c' .. n, 'echo') end return hold(0.3) end)
 local p = newPlugin(fake)
 p.start()
 assert(waitUntil(function() return #fake.posts >= 5 end, 5), 'commands not answered')
 p.stop() fake.done = true
 local span = fake.posts[5].t - fake.polls[1].t
 assert(span < 0.4, string.format('5 queued commands took %.2fs', span))
end)

test("a result that can't be sent as JSON still answers the call", function()
 local fake = newFake(function(n) if n == 1 then return command('bad1', 'bad') end return hold(0.3) end)
 local p = newPlugin(fake)
 p.start()
 waitUntil(function() return #fake.posts >= 1 end, 2)
 p.stop() fake.done = true
 assert(#fake.posts >= 1, 'no result was posted')
 assert(string.find(fake.posts[1].url, '/result/bad1', 1, true), fake.posts[1].url)
 local body = realHttp:JSONDecode(fake.posts[1].body)
 assert(type(body.error) == 'string' and string.find(body.error, 'JSON'), fake.posts[1].body)
end)

test('an auth failure says the token does not match', function()
 local fake = newFake(function() error('HTTP 401 (Unauthorized)', 0) end)
 local p = newPlugin(fake)
 p.start()
 realTask.wait(0.5)
 p.stop() fake.done = true
 local said = false
 for _, m in p.messages do if string.find(string.lower(m), 'token') then said = true end end
 assert(said, 'no status or message mentions the token')
end)

test('a command that arrives after Pause is refused, not run', function()
 local fake = newFake(function(n) if n == 1 then realTask.wait(0.3) return command('late1', 'echo') end return hold(0.3) end)
 local p = newPlugin(fake)
 p.start() realTask.wait(0.1) p.stop()
 waitUntil(function() return #fake.posts >= 1 end, 2)
 fake.done = true
 assert(#p.ran == 0, 'the command ran while paused')
 assert(#fake.posts == 1 and string.find(string.lower(fake.posts[1].body), 'paused'), 'no paused reply was posted')
end)

test('Resume restarts a poll loop that died on an unexpected error', function()
 -- payload=5 makes executeCommand index a number: an error outside every pcall.
 local fake = newFake(function(n) if n == 1 then return realHttp:JSONEncode({id='boom1', type='echo', payload=5}) end return hold(0.05) end)
 local p = newPlugin(fake)
 p.start()
 realTask.wait(0.3)
 p.stop() p.start()
 local before = #fake.polls
 local resumed = waitUntil(function() return #fake.polls > before end, 2)
 p.stop() fake.done = true
 assert(resumed, 'no poll after Resume')
end)

test('commands go to the activity list, not the Output', function()
 local fake = newFake(function(n) if n == 1 then return command('a1', 'echo') elseif n == 2 then return command('a2', 'fail') end return hold(0.3) end)
 local p = newPlugin(fake)
 p.start()
 local recorded = waitUntil(function() return #p.activity >= 2 end, 3)
 p.stop() fake.done = true
 assert(recorded, `{#p.activity} activity entries`)
 assert(p.activity[1].tool == 'echo' and p.activity[1].err == nil, 'the echo entry is wrong')
 assert(p.activity[2].tool == 'fail' and p.activity[2].err == 'boom', 'the fail entry is wrong')
 for _, m in p.messages do assert(not string.find(m, '-> ', 1, true), 'Output still gets: ' .. m) end
end)

test('a reachable server shows as connected before the first long-poll returns', function()
 local fake = newFake(function() return hold(2) end)
 local p = newPlugin(fake)
 p.start()
 realTask.wait(0.3)
 local last = p.statuses[#p.statuses]
 p.stop() fake.done = true
 assert(last and last.state == 'connected', `status after 0.3 s: {last and last.state}`)
end)

test('two servers are polled at once, each with its own token only', function()
 local fake = newFake(function() return hold(0.3) end)
 local p = newPlugin(fake, nil, true)
 p.start()
 realTask.wait(1)
 p.stop() fake.done = true
 assert(fake.maxActive == 2, `{fake.maxActive} polls at once`)
 assert(fake.tokens['http://fixture local-token'] and fake.tokens['http://cloud cloud-token'], 'a server was not asked')
 for key in fake.tokens do assert(key == 'http://fixture local-token' or key == 'http://cloud cloud-token', 'wrong token: ' .. key) end
 assert(p.links.here.state ~= 'waiting' and p.statuses[#p.statuses].state == 'stopped', 'wrong state')
end)

test('commands from two servers take turns, as sessions of a shared Studio', function()
 local sent = {}
 local fake = newFake(function(_, host)
  sent[host] = (sent[host] or 0) + 1
  if sent[host] == 1 then return hold(0.1) end
  if sent[host] <= 3 then return command((if host == 'http://cloud' then 'C' else 'L') .. sent[host], 'slow') end
  return hold(0.3)
 end)
 local p = newPlugin(fake, nil, true)
 p.start()
 local all = waitUntil(function() return #fake.posts >= 4 end, 5)
 p.stop() fake.done = true
 assert(all, `{#fake.posts} answers`)
 assert(p.overlap() == 1, `{p.overlap()} commands ran at once`)
 for _, post in fake.posts do
  assert(string.find(post.url, if string.find(post.url, '/result/C', 1, true) then 'http://cloud' else 'http://fixture', 1, true) == 1, 'answered the wrong server: ' .. post.url)
 end
 local tags = {}
 for _, s in p.sessions do assert(s and s.shared, 'a command ran without a shared session') tags[s.tag] = true end
 assert(tags.cloud and tags.a1, 'a server has no session of its own')
end)

test('a command that waits too long for the other server is refused, not run', function()
 local fake = newFake(function(n, host)
  if host == 'http://fixture' then return if n <= 2 then command('Lslow', 'slow') else hold(0.3) end
  realTask.wait(0.1)
  return if n <= 2 then command('Cfast', 'echo', 0.2) else hold(0.3)
 end)
 local p = newPlugin(fake, nil, true)
 p.start()
 waitUntil(function() return #fake.posts >= 2 end, 3)
 p.stop() fake.done = true
 local said = false
 for _, post in fake.posts do if string.find(post.url, 'Cfast', 1, true) and string.find(post.body, 'STUDIO_BUSY', 1, true) then said = true end end
 assert(said, 'no STUDIO_BUSY answer')
 assert(#p.ran == 1 and p.ran[1] == 'slow', 'the refused command ran')
end)

test('a command from a cloud server disconnected meanwhile is not run', function()
 local fake = newFake(function(_, host)
  realTask.wait(0.3)
  return if host == 'http://cloud' then command('C1', 'echo') else '{}'
 end)
 local p = newPlugin(fake, nil, true)
 p.start() realTask.wait(0.1) p.links.cloud.server = nil
 realTask.wait(0.8)
 p.stop() fake.done = true
 assert(#p.ran == 0, 'the command ran')
 local cloudPolls = 0
 for _, e in fake.polls do if e.host == 'http://cloud' then cloudPolls += 1 end end
 assert(cloudPolls == 1, `{cloudPolls} polls after the disconnect`)
end)

print('POLL_LOOP_SUMMARY', passed, failed)
return `POLL_LOOP_SUMMARY {passed} {failed}`
