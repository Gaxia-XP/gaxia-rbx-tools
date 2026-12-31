# Adding a system to Gaxia Packages

The working procedure for rule 2 of this skill: a system that a game needs and Gaxia Packages lacks is added to Gaxia Packages, so the next game doesn't write it from zero. It covers the way from a game's script to the next bundle. How the package itself is built is the framework repo's own guide: `Gaxia-XP/gaxia-packages`, `playbooks/framework/change-the-framework.md` and, for a server service, `add-a-service.md` (both also in this skill's `playbooks/`).

## 1. Is it really missing?

Search for the job, not only for your name for it (drag → `Pointer`, ghost → `Placement`, wave → `Round`), in this order:

1. `playbooks/api/INDEX.md`: the bundled version.
2. The place's own Gaxia when it is older (`GAXIA_PRESENT`): a package may exist in the bundled version only. Updating the place, with the user's yes, beats writing it.
3. The open pull requests of `Gaxia-XP/gaxia-packages`, and the backlog (`roblox-dev/references/backlog-gaxia-packages.md`): someone may be building it. Use the same names and API in the game.

Gaxia has the package but it lacks a feature: the feature goes into that package, by the same procedure.

## 2. Does it belong in Gaxia?

Yes when both hold:

- **Another game could use it as it is.** This game's rules, numbers, names, texts and art come in as arguments, callbacks or config. Test: name a second kind of game that would call the same functions with other values. You can't? It stays in the game.
- **There is behaviour to get right**: state, timing, networking, input, cleanup, an edge case that already went wrong once. A one-line helper stays in the game.

| Goes into Gaxia | Stays in the game |
|---|---|
| a queue that gives everyone a turn in a role before anyone gets a second | which role, how many players hold it, what it may do |
| pieces placed on a grid, with a cap per player and per server | the pieces, their prices, the caps |
| damage at the moment of contact, for any shot | how much each weapon does |

Most systems are a bit of both, so split them: the general half goes, the game half stays and calls it.

## 3. Write it in two halves, in the game

- The general half is a ModuleScript of its own that knows nothing about this game: no `require` of the game's config, no game name, tag or remote inside it. It uses Gaxia's own parts (`Signal`, `Trove`, `Net`, …).
- A well-known open-source library may be the general half. Pin the version, check that its license allows the use, and read its code before the first Play: free models and packages have hidden backdoors in the past. In Gaxia it sits behind Gaxia's own API, with its license in `THIRD_PARTY_NOTICES.md`.
- Keep a list in the game's project, `gaxia-candidates.md`: the job, the module's path, the smallest API that served, what went wrong while writing it (that is what the package must get right), and what stays in the game.

## 4. Move it into gaxia-packages

**When:** as soon as it has passed its test in the game, and before you report that milestone as done. The branch and the pull request need no extra yes: the owner asked for this on 2026-12-31, for every game. If building it now would hold up what the user is waiting for, add a row to the backlog instead (status `Owed`) and tell the user which system and why. Never leave it out without a word.

**How:** a branch and a pull request of its own in `Gaxia-XP/gaxia-packages`, following its guide step by step. The pull request holds:

- the code, by the framework's rules (`check-architecture.mjs`): requiring a module starts nothing, every connection is cleaned up, the server decides;
- a test under `tools/harness/tests/<name>/` that you saw fail first, and the whole check list of `change-the-framework.md`, step 7;
- the docs: the generated API pages and `INDEX.md` (`gen-api.mjs`), a playbook or a section in one, its row in `AGENTS.md`, an entry in `CHANGELOG.md`, and `MANUAL.md` when it covers the subject;
- in its text: what changes for games that already use Gaxia, what was checked, and what was **not** checked (Studio, a real phone, two or more players).

The repository is public: no name, plan, picture or number of an unreleased game in the code, the tests or the pull request.

**Merging is the owner's.** Open pull requests often touch the same lists (`AGENTS.md`, `CHANGELOG.md`, `init.lua`, `Packages.lua`, the API pages): say which ones yours will meet, and run `gen-api.mjs` again after such a merge.

**No write access** (a user of this plugin outside the owner's team): put the system and its smallest API in the report. Open an issue, or a pull request from a fork, only when the user asks for it.

## 5. Bring it back

1. **The bundle.** After the merge, in gaxia-rbx-tools: `node tools/gaxia-payload/build.mjs <a clean gaxia-packages checkout with wally install run>` rebuilds `server/assets/gaxia/` and this skill's `AGENTS.md` and `playbooks/`. Commit them together in a pull request (`chore(gaxia): rebuild the bundle from gaxia-packages master (<commit>)`), run the server tests, and list what is new. The merge and the release are the owner's.
2. **The games.** A place keeps its Gaxia until its user agrees to replace it (`GAXIA_PRESENT`, then `force: true`). After that, call the package instead of the game's general half, delete that copy, and run its test again. Until then the game keeps its own module: never call a name that the place's Gaxia doesn't have.
3. **The backlog row** goes `Owed` → `In review` (with the pull request) → the **Done** list (with the bundle id).
