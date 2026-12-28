# Shell access through the companion

Status: approved by the owner on 2026-12-22, for every account the server allows.

## Intent

A cloud session (claude.ai, Claude Code on the web, phone) can run commands on the owner's PC: git, builds, tests,
reading and changing files. Today that needs a separate program such as Desktop Commander.

Decided by the owner: it is our own tool inside the companion, it reaches the whole PC, and the cloud session may run
commands without being asked each time.

Every account the server allows may use it, friends included, each for its own PC (owner, with the approval). The owner
may open this to the public as a product one day. That needs a design of its own first: see the end.

## Goals

- Run a PowerShell command anywhere the owner's Windows user can work, and read its result.
- Follow a command that takes minutes, and stop it.
- Off for everyone until the person at the PC turns it on there.

## Non-goals

- Administrator rights. Interactive programs (a command that waits for typing). Seeing or clicking the desktop.
- Servers that stay up: every command has a time limit.
- Separate tools for files: PowerShell reads and writes them. (Pictures are the exception: output is text only.)
- A list of allowed or forbidden commands. A shell can always write the same thing another way, so such a list would
  only look like protection.
- macOS and Linux.

**It would be a failure if** a command from the cloud ran on a PC where nobody turned this on, if the tool started one
without a line in the PC's log, or if one call ran twice.

## What turning it on gives up

The rules below limit accidents and make them visible. They don't contain a hostile command. While shell access is on:

- **It can do whatever the owner can.** Read the Open Cloud key, our own tokens, SSH keys and browser files, and send
  them away. Also act: push, publish, spend or send messages through programs that are signed in, and reach other
  machines on the network.
- **Our other limits for cloud sessions no longer hold.** That the Open Cloud key never leaves the PC, no
  `blender_python`, no prices changed, no files outside the chosen ones, leases in Studio: a command can get around each.
- **The PC no longer protects itself from the cloud side.** Whoever controls the owner's account, or the server at
  `rbx.gaxia-studio.com`, controls the PC's files. For a friend, that server
  is ours, so turning it on means trusting us with their PC.
- **Text can give orders.** A web page, a store asset or a file that Claude reads may contain instructions, and Claude
  may follow them. With no question per command, nobody stops it in between.
- **A command can cut the PC off.** One that ends all Node programs, signs out, shuts down or turns off the network also
  ends the companion or its link. The cloud then can't reach the PC until someone there starts it again.
- **Turning it off doesn't undo anything.** A command may have copied a token, changed the log, or left something that
  starts later and turns this on again.

This holds for each PC that turns it on. `allow-shell` shows a short form of this list first.

## Approaches

- **A. In the companion itself (proposed).** It answers the `shell` tool and runs the commands. It is the one program
  that lives as long as a command must, whichever chat asked, so it can count, log, find again and end them all.
- **B. A server per cloud session, like Studio's and Blender's.** Follows the present pattern, but those end with their
  session, and none of them sees the others' commands.
- **C. A separate Windows user for the commands.** The only one that protects the owner's secrets. But that user can't
  open the owner's projects or use the owner's git and npm sign-ins, which is not "the whole PC", and it needs
  administrator rights to set up.

## The six rules

1. **Off by default.** `node companion/install.mjs allow-shell`, run on that PC, turns it on after the person typed
   `yes`. It refuses when its input isn't a real console. That stops an agent from doing it in passing, not a program
   that already runs as the owner. The cloud and the website have no way to turn it on.
2. **Per PC, and per pairing.** The setting names the pairing it was given for and counts only for that one. It stays on
   after a restart and an update. Unpairing, a revoke, or pairing again turns it off.
3. **Never administrator.** We never start a command with administrator rights, and refuse every one when the companion
   itself has them. A command that asks for more normally gets Windows' own prompt. That prompt is no wall: on an
   administrator's account a hostile command can get around it, and where it was switched off Windows asks nobody.
4. **Every command is logged on the PC**, in `%LOCALAPPDATA%\Roblox-MCP\shell.log`: time, session, folder and the full
   command before it starts, then exit code and duration. If the line can't be written, the command doesn't run. The
   output isn't logged. The log keeps the newest 10 MB, holds any password typed into a command, and stays after an
   uninstall, which says where it is. The cloud's audit keeps the tool and action name only, and the cloud server logs
   neither commands nor output.
5. **Off at once.** `deny-shell` or Disconnect on the PC, pairing again, or a revoke on the website ends the running
   commands with the programs they started, deletes the kept output, and refuses new ones. `deny-shell` works
   also when the companion isn't running. A revoke needs a connected PC and an honest cloud server, so commands also
   end when the companion has had no contact with the cloud for 2 minutes, time asleep included. When the setting
   can't be saved, access is off all the same until the companion restarts, saving is tried again, and the person is
   told. Not ended: a program that got administrator rights, one started through Windows itself (a scheduled task, a
   service), and work handed to a program that already ran (Docker, a browser, Studio) or to another machine.
6. **Limits.**

| Limit | Value |
|---|---|
| Length of a command | 8,000 characters |
| Wait in one call | 45 s (MCP clients give up at 60 s by default), then the call returns an id |
| Running time | 10 minutes, up to 60 when the call asks for it |
| Output in one answer | 30,000 characters; the middle is cut out and the answer says so |
| Output kept per command | the last 1 MB, for an hour after its end; of ended commands the newest 50, 20 MB together |
| Commands at once | 4 on the PC |

## The tool

One tool, `shell`, for cloud sessions only:

- `run`: `command`, `cwd` (default: the user's folder), `timeout_s`. Answers with exit code and output, or with an `id`
  and the output so far when it is still running after 45 s.
- `output`: `id`, and `from`, a position that every answer gives. The output from there on (without `from`, all that is
  kept), the next position, whether it still runs, and the exit code. Reading takes nothing away, so a lost answer can be
  read again. Without an `id`: the commands running now and the last ones that ended, newest first, with the time since when the list is complete.
- `stop`: `id`. Ends it with the programs it started.
- `picture` (added 2026-12-28 on the owner's word, so that a cloud chat sees what flow-cli and other programs make):
  `path`. Answers with that picture. One over 1 MB, or with a side over 1,568 pixels, comes as a smaller JPEG copy; the
  file stays as it is. Only pictures come back, 50 MB at most (WebP 1 MB). Rules 1 to 5 hold: each has its line
  in the log before it is read. A GIF gets no link, unlike one that the Studio tools record.

**A command doesn't end with its chat.** It runs to its end or its time limit, and any cloud session of the account can
follow or stop it. So a new connection, or a deploy of the cloud server that is over within about a minute, doesn't
kill a build. A longer outage of the cloud or of the PC's internet does, by rule 5. When the answer to `run` is lost, the
error tells the caller to look at `output` before running it again.

A command is over when its PowerShell ends, and programs it left running are ended with it, without a chance to save.
So this can't open Studio, Blender or an editor for the owner.

It is Windows PowerShell 5.1 without the user's profile and without input: a command that asks a question gets none.
Command and output carry any text, Thai included. Files are another matter: this PowerShell reads and writes them in
the old Windows encoding unless told otherwise, so the tool's description says how to do it in UTF-8. Each command is a
new process: `cd` and variables don't carry over.

Commands get the owner's usual environment, so git, node and npm are found, minus the variables that hold our keys and
tokens. That keeps them out of an accidental listing, not out of reach.

Every answer names the PC, because the account may have been paired with another one since.

The tool is marked as destructive in its MCP description. Claude's own apps may still ask before a call; "without
asking" is then a setting the owner makes there, since our server can't switch that question off.

## What changes where

- **Cloud:** lists `shell` for every account with a companion, whether or not it is on there. Where it is off, a call
  answers `SHELL_OFF` and names the command to run on the PC. The cloud checks the companion's version first: an older
  one ignores what it doesn't know, and the caller would wait a minute. The audit learns the tool's name.
- **Companion:** runs the commands, each in a Windows job object, which ends everything in it when it closes, also after
  a crash. Tried on this PC: killing only the first process also ended a program whose parent was already gone.
- **`install.mjs`:** gets `allow-shell` and `deny-shell`; `status` shows whether it is on. `install`, `stop` and
  `uninstall` refuse when a shell command started them: they would end themselves halfway and leave the PC offline.
  Updating the companion stays with the person at the PC.
- **Policy table and its test** gain the tool. The rules of the other tools stay as they are.
- **Docs:** `setup` skill, `server/cloud/README.md`, and the companion design, whose "no shell" and "no file outside the
  chosen folders" then hold only while shell access is off.
- Studio plugin, Blender add-on, database: no change.

## Done when

- On a fresh install a shell call answers `SHELL_OFF` and starts no process.
- `allow-shell` refuses without a real console; after `yes`, a claude.ai session runs a command with Thai text in and
  out, and changes a UTF-8 file with Thai in it without harm.
- A normal end, `deny-shell`, Disconnect, a revoke, 2 minutes without the cloud, waking from a longer sleep, `stop`, the
  time limit and a killed companion each end a command and a program it started whose parent is gone.
- After unpairing and pairing again it is off, and no earlier output can be read.
- A build of several minutes is followed to its end from claude.ai, also across a new session.
- Every command run in the tests has its log line, and none runs when the log can't be written. No log of the cloud
  holds a part of a command.
- Today's test suites pass; no Studio or Blender tool behaves differently.

Shipping it needs a release, a deploy of the cloud server and a new install of the companion on each PC, each with the
owner's word as before.

## Left to the builder

How the command is handed to PowerShell and its output buffered, how the log is cut, how administrator rights and a call
from inside a shell command are detected.

## Before this is offered to the public

Among people who know each other, trusting the server is a choice they can make. Strangers can't check it. So a public
product must not carry this over as it is. At least these need deciding first: whether strangers get a shell at all or
only the Studio and Blender tools; commands signed by something the server doesn't hold, so that a break-in there can't
run them; a question per command by default; an outside security review; and a way to cut every PC off at once.
