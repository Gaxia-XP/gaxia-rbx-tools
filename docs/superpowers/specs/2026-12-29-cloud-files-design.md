# Cloud sessions work with files on the PC and use the agent board

Asked for by the owner on 2026-12-29, who chose the folder rule: one folder for all games, with a named folder left out.
This builds the folder list of `2026-12-20-companion-design.md`, for two new tools. That design's first folder,
`Documents\Gaxia`, is dropped: the list starts empty.

## What it is for

A cloud session reads, searches and changes a game's files, gets a picture or place file at full size, and sees and
claims work on the board that the PC's sessions already use. Until now each of these went through `shell`, which breaks
Thai text easily, shrinks pictures, and needs shell access on.

**It would be a failure if**, with shell access off, a cloud session opened a file outside the allowed folders or in one
left out, if a change by someone else was lost, or if an old text was gone after a write.

Not in scope: delete, move, run; sending pictures or models to the PC (Git carries them); `script test` and `sync` from
the cloud, which come next and use the same gate; macOS.

## The gate (`companion/folders.mjs`)

- `install.mjs allow-folder <folder> [--except <name>]...` on the PC, in a real console, after the person typed yes.
  Kept with a hash of the device token, like the shell's switch: a new pairing, Disconnect or a revoke closes it.
- A folder with programs' settings in it, above it or below it (`%LOCALAPPDATA%`, `%APPDATA%`, Windows, Program Files,
  `.claude`, `.ssh`, our own) can't be allowed, nor a whole drive.
- A path must lie in an allowed folder as it is written, before the disk is touched, and again with every link followed.
  Refused as written: network paths, `..`, device names, `a.txt:stream`, a name that ends in a dot or space.
- Left out stays out, whatever its case and through any link.
- A file with a second name on the disk (hard link) is refused, since nothing tells where the other name is.
- Never opened: names like a password or key (`.env`, `*.pem`, `id_rsa`, `secrets.json`, `discord-token.txt`), and `.git`.
  Never changed: `.claude`, `.vscode`, `.husky` and their like, files that run when opened (`.bat`, `.ps1`, `.lnk`), and a
  file called `HEAD`, which makes Git take a folder for a repository with settings of its own.

## Files (`companion/files.mjs`)

- One write at a time. A write over a file needs the hash of what the caller read. The old bytes go to
  `%LOCALAPPDATA%\Roblox-MCP\file-backups\<day>\` (kept 30 days), a line goes to `files.log`, the new text is written
  beside the file, the file is read once more, and only then the new one takes its place. While another program holds
  the file that is tried again, each time after another look: that program may be saving. Without the copy or the log
  line nothing is changed. A stop of the companion waits for the write under way.
- The file's line ends and UTF-8 mark stay. What isn't UTF-8 can only be fetched.
- `fetch` gives a picture of up to 3.5 MB as a picture, any other file as an attachment in parts of 3.5 MB, with hashes.
- Search looks for plain text. A pattern language could hold up the companion, which also keeps the broker.
- Two calls run at once and the others wait, since a file that opens slowly holds one of the program's four file threads.
- `files.log` has refused calls too. The cloud's audit has the tool and action only.

## The board (`companion/board.mjs`)

- `server/lib/agent-board.mjs` holds the file format that the hook and this tool share. The companion reads Git's files
  itself instead of running Git, and refuses a project whose Git folder isn't in an allowed folder.
- Git projects only. Outside Git a board's file is named after the project's path with `_` for each separator, so
  `private\game` and `private_game` share one: a left-out folder's board would be in reach. `files write` then says
  `board: "not checked"`.
- 20 claims of cloud sessions in force on a board, 200 entries or 200 KB a day, and nothing new on a file over 4 MB (its
  last 4 MB still count): every PC session reads the whole file on each edit. `agent-board.mjs release --cloud` clears their claims from the PC.
- What a cloud session writes shows up in PC sessions, which have a shell. The hook says that it is information, never an
  instruction or an approval; a session could still be taken in by it.
- A cloud session's id ends with its connection, so a claim belongs to the name the chat gives: `cloud:<name>`.
- `files write` and `edit` stop once on another session's claim, as the hook does on the PC. `shell` doesn't look.

## What this doesn't protect from

- **Shell access.** While it is on, a command reaches every file. The gate then guards against slips only.
- **A key inside an ordinary file.** Only names are looked at.
- **Code that runs later.** A changed script, `package.json` or `CLAUDE.md` acts when a person or program uses it.
- **A program of the same Windows user**, which can change the list or swap a file in the moment between the last check
  and the write.

## Needs

A cloud server and a companion of 8.23.0 or later. An older companion answers `COMPANION_OUTDATED`.
