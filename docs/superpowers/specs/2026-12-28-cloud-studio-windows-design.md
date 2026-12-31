# Cloud sessions open Studio themselves (3 slots) and send place files

Owner's request and answers, 2026-12-28. This replaces the non-goal "opening Studio by itself" of
`2026-12-20-companion-design.md`.

## What it is for

A cloud session can work with nobody at the PC to open Studio, and can't fill the PC with windows.

- At most **3 windows** opened by cloud sessions at once, counted for the PC, not per chat. Windows the person opened
  are never counted and never closed.
- With 3 open, `open` is refused (`SLOTS_FULL`) and lists them. Nothing is closed to make room.
- A slot is free when its window is gone: closed by a cloud session, by the person, or crashed.
- A window that may hold unsaved work is not closed: `UNSAVED`, and the agent asks the user. `discard: true` closes it,
  only after the user's yes in chat.
- A window another session works in is not closed (`IN_USE`), with or without `discard`.
- A chat that ends leaves its windows open. The next one sees them.
- What can be opened: a place on Roblox by id, a blank Baseplate, or a place file the cloud session sends.

Not in scope: opening files that are on the PC, saving or publishing a place, sending files back to the cloud, a limit
on memory, macOS.

## Approaches

- **Counting in each session's local server.** Each cloud session has its own, so each would have 3 slots. Dropped.
- **The `shell` tool.** Its programs are ended with the command, and it is off by default. Dropped.
- **In the companion** (picked): one program per PC, already the gate for cloud calls.

For files: **text in tool calls** costs tokens for every byte; **git or a Roblox upload** needs keys and accounts;
**a one-time link** (picked) needs only a cloud session that can run `curl` and reach the server.

## What was measured (Studio 0.751, 2026-12-28)

- `RobloxStudioBeta.exe <file>` keeps its pid, and its plugin connects within about 35 s.
- `-task EditPlace -placeId N` alone fails ("Invalid Launch Intent"): it needs `-universeId`, which
  `apis.roblox.com/universes/v1/places/N/universe` gives without a key.
- Template place 95206881 opens as an unsaved Baseplate, but every window of it auto-saves to the same
  `Template_95206881_AutoRecovery_0.rbxl`, and that fails while another Studio has the file open. So
  `companion/baseplate.rbxlx` holds the template, and a blank window opens a copy of it named after the window.
- A polite close (WM_CLOSE) asks "Save changes?" even in a file nobody touched, and that question takes neither
  WM_CLOSE nor Escape from outside. So the companion never sends one.
- `ChangeHistoryService:GetCanUndo()` is false in an untouched window and true after any write by the tools.

## How it works

- `studio` gets `open`, `close`, `windows` and `upload` in the list of a session that goes through a companion
  (`server/studio-windows-tool.mjs`). The local tool list doesn't change. The first three run in the companion
  (`companion/windows.mjs`, a channel of its own like `shell`); `upload` runs in the cloud.
- **Slots** are in `companion.json`: pid and start time together, since Windows uses a pid again. Checked against the
  running processes before each answer, so they outlive a restart of the companion.
- **Which Studio is which window:** the broker knows the port each plugin polls from, and `netstat` the pid of that
  port. A plugin reload changes the studio id but not the pid.
- **Unsaved work:** the broker asks the window's plugin whether there is anything to undo, or a script open in an
  editor tab. Any yes, any command from a session that wasn't a read, and any window that doesn't answer, counts as unsaved. A place that was saved still counts:
  Studio doesn't tell plugins.
- **In use:** another live session owns or joined the window. One that was only paired automatically and sent no command
  there doesn't count. A window that hangs keeps the sessions it had when it last answered.
- **Starting:** through PowerShell's `Start-Process`, so Studio is no child of the companion. The installer ends a
  stuck companion with everything it started, which would end Studio too.
- After `open` the cloud joins the session to the new Studio.
- **Place files:** `upload` gives a link that works once, for 10 minutes. `PUT` a `.rbxl` or `.rbxlx` up to 50 MB; the
  cloud keeps it in memory for 30 minutes, for that session only. `open file:<name>` makes the companion fetch it with
  its device token, check its size, hash and first bytes, and write it under a new name in
  `%LOCALAPPDATA%\Roblox-MCP\cloud-places`. The session never names a path. The copy is deleted once its window is gone,
  unless someone saved into it.
- A companion older than 8.20.0 gets `COMPANION_OUTDATED`.

## Steps

1. Broker: `/companion/studios` and `/companion/unsaved` → broker tests.
2. `companion/windows.mjs`, the link and `main.mjs` → unit tests with fake processes.
3. Cloud: tool list, routing, joining → session tests.
4. Upload and fetch → tests over HTTP.
5. README, cloud README, `studio-tools` skill.
6. All tests, a review, and a run on this PC with a real Studio.
