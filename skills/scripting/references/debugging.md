# Debugging running code and memory

Load when reading the code and the console can't explain a bug (timing, state that changes fast, a value you need from inside a running function), or when memory grows over a long session.

Try the cheap things first: `playtest console channels=["Error","Warning"]` (errors carry a stack trace), then a `playtest run` that returns the values you suspect. Use the debugger below only when those don't answer it.

## 1. `playtest debug`: stop, read, resume

`playtest debug` is a `playtest run` (same `code`, `client_code`, `timeout`, `mode`) whose play test stops where you say, records what the code sees there, and lets the game go on by itself. Nobody has to press Resume: the play copies of the plugin handle every stop and continue, so the test is never left frozen.

```
playtest debug
  breakpoints = [{ path = "ServerScriptService.Shop", line = 42, condition = "price > 0" }]
  watch = ["coins * 2", "player.Name"]
  steps = 3        -- lines stepped over after each stop (0-20)
  max_hits = 2     -- stops recorded, server and client together (1-10); later ones just continue
  depth = 1        -- table levels opened in locals (0-2)
  break_on = "unhandled_error"   -- or "error": also stop where an error is thrown
  code = "..."     -- drives the action; without it the run waits for max_hits or timeout
```

The result has run's fields plus `debug`:
- `breakpoints`: each with `side` and `verified`; `verified: false` + `message` means the line holds no code or the script wasn't found there.
- `hits`: in order, each `{side, reason (Breakpoint | Exception), script, line, function, locals, watch, stack, steps, error?}`; `at` is seconds after the first hit. `steps` lists `{line, function, locals}` per line stepped.
- `more_hits_ignored`, `handler_error`, and a `note` when nothing was armed or hit.

Breakpoints on a `StarterPlayerScripts`, `StarterCharacterScripts` or `StarterGui` script land on the copy the player runs (the template never runs). The client's debugger accepts them about 2 s after the player's scripts arrive, so `client_code` that should hit one waits a few seconds first. Lines that run as the server or client starts are missed: put the breakpoint where `code` (or the game loop) reaches it later.

A breakpoint with `log` is a logpoint: its comma-separated Luau expressions (`"'coins', coins"`, quote literal text) are printed in `logs` each time the line runs, and it never stops. With logpoints only, the result says so in `note`.

**Reading locals (Luau optimises Studio's game scripts):**
- A small `local function` is often inlined into its caller. A stop inside it shows the caller's frame and locals (`function: ""`, no parameters) and `watch` on its locals reads `*** Value not found ***`. Put the breakpoint in a function that isn't inlined (`function M.buy`, a method), or read the values one level up.
- A local that is never read is compiled away: it doesn't appear.
- A local whose line hasn't run yet can show a leftover value from an earlier register (`left = {item = "Sword"}` one line before `local left = coins`). Trust values from lines that already ran: the next step shows the real one.
- An Instance shows as its name and a few properties; it isn't opened.

Use it when the console and a `playtest run` return value can't explain a bug: timing, state that changes fast, a value inside a running function, or the locals at an error. Try `playtest console channels=["Error","Warning"]` (errors carry a stack trace) and a `playtest run` that returns the suspect values first.

## 2. The ScriptDebuggerService API underneath

`playtest debug` covers almost every need; this is for the rest, from `script run` (Edit mode, plugin security).
- `ScriptDebuggerService` and `HeapProfilerService` need plugin security. `script run` has it (Edit mode). `playtest run` `code` and `client_code` run as ordinary game scripts, so those calls fail there.
- `AddBreakpoint(script, { Line, Enabled?, Condition?, LogMessage?, ContinueExecution? })` returns `{ Verified, Line, Message? }`. A second breakpoint on the same script and line replaces the first.
- `LogMessage` and `ContinueExecution` are independent: message + continue = logpoint; message alone = logs and pauses; continue alone = does nothing; neither = a plain pausing breakpoint.
- `RemoveBreakpoint(script, line)` returns false when nothing was there. `ClearBreakpoints()` removes all of them, the user's too, never errors. There is no `GetBreakpoints`.
- A breakpoint set in Edit sits on that script instance only and is copied into the play copies when a test starts. One set during Play spreads to clones of the script.
- `OnStopped` is one per DataModel and isn't copied from Edit into a test, so a pausing breakpoint set from Edit freezes the test with no handler: the user has to press Resume. That is why `playtest debug` sets its breakpoints from inside the test, after its handler. Never set a pausing breakpoint from `script run`.
- In the handler, the stop after a step reports `Reason = Breakpoint`, not `Step` (checked 2026-12-12). `GetThreads`, `GetStackTrace(threadId)` (innermost frame first), `GetRootVariables(frameId)`, `GetVariables(ref)` and `Evaluate(expression, frameId)` work only while stopped; `Resumed` invalidates every frame id and variable reference. While stopped: no Instance writes, no yields.
- `SetExceptionBreakMode(Enum.DebugBreakModeType.Never | Always | Unhandled)` applies to every DataModel.
- Behaviour with Parallel Luau (Actors) is undefined.

## 3. Cleanup

`playtest debug` removes its breakpoints and turns exception breaks off when the test ends; nothing to do. After `script run` debugger work, or temporary prints:

```luau
-- script run (Edit): leave no debugger state behind.
const ScriptDebuggerService = game:GetService("ScriptDebuggerService")
ScriptDebuggerService:ClearBreakpoints()
ScriptDebuggerService:SetExceptionBreakMode(Enum.DebugBreakModeType.Never)
return "breakpoints cleared, exception breaks off"
```

1. Temporary `print` / `warn` lines and `debug.profilebegin` scopes you added are removed (`script revert` to the hash you read, or `script edit`).
2. Your report says what you added and that it is gone.

## 4. Memory growth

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
