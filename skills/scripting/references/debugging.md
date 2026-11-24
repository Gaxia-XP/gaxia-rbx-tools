# Debugging running code and memory

Load when reading the code and the console can't explain a bug (timing, state that changes fast, a value you need from inside a running function), or when memory grows over a long session.

Try the cheap things first: `playtest console channels=["Error","Warning"]` (errors carry a stack trace), then a `playtest run` that returns the values you suspect. Use the debugger below only when those don't answer it.

## 1. Where these APIs run

- `ScriptDebuggerService` and `HeapProfilerService` need plugin security. `script run` has it (Edit mode). `playtest run` `code` and `client_code` run as ordinary game scripts, so those calls fail there: probe once with `pcall` and report the error instead of working around it.
- Breakpoints set from `script run` in Edit are copied into the play server and client when a test starts. That is how a logpoint reaches a `playtest run`.
- Everything below applies to any user's Studio: never start Play while the user plays, and ask before anything that freezes their session (a pausing breakpoint).

## 2. Logpoints: log without pausing

A logpoint is a breakpoint with `LogMessage` set and `ContinueExecution = true`. It prints when the line runs and never stops the game.

```luau
-- script run (Edit): log two locals every time line 42 of ShopService runs.
const ScriptDebuggerService = game:GetService("ScriptDebuggerService")
const ServerScriptService = game:GetService("ServerScriptService")

const LINE = 42
const target = ServerScriptService:WaitForChild("ShopService") :: Script

ScriptDebuggerService:ClearBreakpoints() -- leftovers from earlier sessions would fire too
const placed = ScriptDebuggerService:AddBreakpoint(target, {
	Line = LINE,
	LogMessage = "'coins', coins, 'price', price",
	ContinueExecution = true,
})
return placed -- { Verified, Line, Message }: Verified false means the line holds no code
```

Then reproduce with `playtest run` (its `code` drives the action), read the lines from the result's `logs` or `playtest console pattern="coins"`, and clean up (§4).

Facts:
- `AddBreakpoint(script, { Line, Enabled?, Condition?, LogMessage?, ContinueExecution? })` returns `{ Verified, Line, Message? }`. A second breakpoint on the same script and line replaces the first.
- `LogMessage` is a comma-separated list of Luau expressions, evaluated in the scope of that line and printed with spaces between them. Quote literal text (`'count is', count`).
- `LogMessage` and `ContinueExecution` are independent: message + continue = logpoint; message alone = logs and pauses; continue alone = does nothing; neither = a plain pausing breakpoint.
- `Condition` is a Luau expression that must be truthy for the breakpoint to stop. Whether it also filters a logpoint's message wasn't checked here: try it once and look at the output.
- `RemoveBreakpoint(script, line)` returns false when nothing was there. `ClearBreakpoints()` removes all of them, never errors. There is no `GetBreakpoints` (checked 2026-10-17).
- A breakpoint set in Edit sits on that script instance only (not its clones) and is copied into the play copies when a test starts. One set during Play spreads to clones of the script and to the matching script on the other side (server or client).
- Don't put breakpoints on lines that run the moment the server starts: they can hit before the game has finished loading.
- Behaviour with Parallel Luau (Actors) is undefined.

## 3. Pausing breakpoints and stepping (rarely)

A pausing breakpoint freezes the play session until a handler resumes it. It needs a handler in each play DataModel, which `script run` in Edit can't reach, so treat this as a last resort and ask the user first.

- `ScriptDebuggerService.OnStopped = function(info)` handles a stop. There is one per DataModel; setting it in Edit does nothing for the play copies.
- `info` is `{ Reason, ThreadIds, ExceptionText? }`; `Reason` is a `ScriptStoppedReason`: `Breakpoint`, `Exception`, `Pause`, `Step`, `Entry`.
- The handler returns `Enum.DebuggerResumeType.Resume`, `StepOver`, `StepInto` or `StepOut`; the step ones need the thread id as a second return value. A handler that errors or returns nothing resumes.
- Setting `OnStopped` while that DataModel is already stopped, when it was nil before, runs the handler at once.
- While stopped: read only. No property writes, no yields, no errors, no second break.
- Inspection works only while stopped at a breakpoint or an exception (not after `Pause()`); otherwise it returns empty results:
  - `GetThreads()` → `{ Id, Name }` per paused thread;
  - `GetStackTrace(threadId, startFrame?)` → `{ Frames = { Id, Name, ScriptPath, Line }, TotalFrames? }`, innermost first;
  - `GetRootVariables(frameId)` and `GetVariables(variablesReference)` → `{ Name, Value, Type, Scope, VariablesReference }`; a reference above 0 has children;
  - `Evaluate(expression, frameId?)` → `{ Result, Type, VariablesReference }`.
- The `Resumed` event (thread ids) invalidates every frame id and variable reference from that stop.
- `Pause()` asks for a stop at the next safe point during a test; it does nothing when already stopped.
- `SetExceptionBreakMode(Enum.DebugBreakModeType.Never | Always | Unhandled)` applies to every DataModel. For "where does this error come from", the console's stack trace is usually enough; break on exceptions only to read the locals at the error.

## 4. Cleanup (every time)

```luau
-- script run (Edit): leave no debugger state behind.
const ScriptDebuggerService = game:GetService("ScriptDebuggerService")
ScriptDebuggerService:ClearBreakpoints()
ScriptDebuggerService:SetExceptionBreakMode(Enum.DebugBreakModeType.Never)
return "breakpoints cleared, exception breaks off"
```

1. Breakpoints cleared before you start and after you finish: they carry into the user's own Play otherwise.
2. Exception break mode back to `Never`.
3. Temporary `print` / `warn` lines and `debug.profilebegin` scopes you added are removed (`script revert` to the hash you read, or `script edit`).
4. Your report says what you added and that it is gone.

## 5. Memory growth

**Find which kind first.** A leak is memory that keeps rising while the game repeats something that should leave no trace (a round, a respawn, opening and closing a menu).
- `playtest profile duration=…` gives FPS and memory over a stretch of play: compare the start and end of a long idle or a repeated action.
- In the Developer Console (F9) → Memory, steady `LuaHeap` growth while idle points at closures and tables kept alive; growth in `Instances` points at objects never destroyed.
- One snapshot shows a state, not a leak. Compare before and after about 20 repetitions of the action.

**Measure a repeated action** in `playtest run` (a game script, so it uses the APIs game code may call):

```luau
--!strict
-- playtest run `code`: does spawning and removing an enemy 20 times leave memory behind?
const ServerStorage = game:GetService("ServerStorage")
const Stats = game:GetService("Stats")

const ROUNDS = 20
const SETTLE = 2 -- seconds for the collector to catch up; a game script can't force a collection
const template = ServerStorage:WaitForChild("Enemy") :: Model

task.wait(SETTLE)
const heapBefore, instancesBefore = gcinfo(), Stats.InstanceCount
for _ = 1, ROUNDS do
	const enemy = template:Clone()
	enemy.Parent = workspace
	task.wait(0.1)
	enemy:Destroy()
end
task.wait(SETTLE)
return `Luau heap {heapBefore} -> {gcinfo()} KB, instances {instancesBefore} -> {Stats.InstanceCount}, after {ROUNDS} rounds`
```

Drive the action the way the game does (its own module call, or a QA remote): a cloned stand-in only proves the stand-in. Run it twice; numbers that move a little both ways are noise, numbers that climb with `ROUNDS` are a leak.

**Name the systems.** `debug.setmemorycategory("Combat")` at the top of each system's script tags everything that script allocates afterwards; `debug.resetmemorycategory()` goes back to the default. The categories show in the Developer Console's LuaHeap view and in a heap snapshot's `MemcatBreakdown`, so growth points at a system instead of "scripts".

**Heap snapshots** (`HeapProfilerService`, plugin security):
- `ServerRequestDataAsync()` and `ClientRequestDataAsync(player)` yield and return the snapshot as a JSON string. Heap data is runtime state, so it means something only in a running game; from Edit you would profile the Edit DataModel. Calling it inside a test needs the plugin's play-session copy (`studio list` → `studio_target`): unverified, probe once.
- Shape: `Report` has `TagBreakdown`, `MemcatBreakdown` and `UserdataBreakdown` (each a list of `{ Name, Size, Count }`) and `Graph` (`{ Name, Source?, Size, TotalSize, Children }`); `Refs` has `Roots` (`{ Name, Count, Instances, Paths }`).
- `Size` is what an object holds itself; `TotalSize` includes everything it keeps alive. Follow `Children` with the largest `TotalSize` to find what holds the memory.
- Instances held by scripts but outside the DataModel are the prime suspects (`Refs`, and `SceneAnalysisService:GetUnparentedInstancesAsync()`, see `building/references/scene-health.md`).
- Snapshots are large: return the top entries (largest `MemcatBreakdown`, `TagBreakdown`, top `Graph` children), never the raw JSON.

**What usually leaks:**
- `Parent = nil` instead of `Destroy()`: the instance, its connections and everything their closures capture stay alive.
- A `Touched` or other handler whose closure captures its own part.
- Connections made on *other* objects on behalf of something that was destroyed (destroying an instance disconnects only its own signals), and threads spawned for it.
- Tables keyed by `Player` or by instances with no removal on `PlayerRemoving` or `Destroying`; caches that only grow.
- Temporary Animators made on the server and never destroyed; clones never destroyed.

The fixes are in `performance.md` → Cleanup. Change only what you found, then rerun the same measurement and report before and after.
