# script sync that never loses Studio work (design)

Date: 2026-12-10 · Branch: `feat/sync-studio-safe` (from `origin/main` 89070ca) · Status: approach approved by the owner on 2026-12-10 ("เอาแบบไหนก็ได้ที่ไม่ทำให้งานที่ dev อีกคนแก้หาย", then "ok" to pull + a `studio` branch + a guarded push); revised after an adversarial review the same day (the base moved from the place into git)

## สรุปภาษาไทย

- **ปัญหา:** `script sync` ตอนนี้ถือว่าไฟล์ใน checkout ถูกเสมอ ถ้า dev อีกคนแก้สคริปต์ใน Studio (Team Create) แล้วเรา sync สคริปต์นั้นจะถูกทับ สคริปต์ที่เขาเพิ่มในโฟลเดอร์ที่ map ไว้จะถูกลบ และ model ที่ไฟล์เปลี่ยนจะถูกสร้างใหม่ทั้งก้อน
- **แนวทาง:** ให้ Studio เป็นเหมือน `main`
  - `script sync_pull` เขียนของใน Studio ลงไฟล์ และบันทึกฐานไว้ใน `.gaxia-sync.json` แล้ว commit ลง branch `studio`
  - branch งานใช้ `git merge studio` เพื่อรับงานของคนอื่น
  - `script sync` เทียบ 3 ทาง โดยใช้ฐานที่อยู่ใน git (`HEAD`) ไม่ใช่ฐานที่เก็บใน place
- **ผลที่ได้:**
  - ถ้ามีแต่คนใน Studio แก้ ระบบเก็บของใน Studio ไว้
  - ถ้ามีแต่เราแก้ ระบบเขียนของเราลงไป
  - ถ้าแก้ทั้ง 2 ฝั่ง ระบบหยุดทั้งหมดแล้วบอกว่าชนที่ไหน
  - ไม่ลบสคริปต์ที่มีลูกที่เพิ่มใน Studio
  - `overwrite_studio` ใช้ได้เฉพาะ path ที่ผู้ใช้อนุมัติ

## 1. Intent

Several people work on one place in Team Create while agents edit the same game from git checkouts. Studio is the shared truth, like `main`. A checkout is like a branch: it changes only what it changed, and it brings in everyone else's work by merging, never by overwriting it.

Anti-goal: any path where a sync silently replaces, deletes or rebuilds something a person changed in Studio.

## 2. The base lives in git

A first draft kept the base in the place, per checkout. The adversarial review showed that breaks the guarantee. A checkout would count as having seen Studio after any of these:

- its pull was thrown away;
- the folder switched branch;
- another machine has a worktree at the same path;
- the pull ran in one checkout and the sync in another.

So the base is a file committed with the code.

**The manifest.** `sync_pull` writes `.gaxia-sync.json` next to the project file. It has one sorted key per line, so git merges it cleanly:

- **scripts:** `hash` = sha of `class + "\0" + source`, so the class is part of identity;
- **models:** `{file, fp}`, where `file` is the hash of the bytes pull wrote and `fp` is Studio's fingerprint;
- **metas:** per-name value hashes, for the properties the meta lists and the instance's non-`Rojo_` attributes.

**A checkout's base** is:

1. **The manifest at `HEAD`** (`git show HEAD:<path>`, never the working copy). It moves with `git merge studio` and disappears with a discarded pull.
2. **This checkout's own pushes**, kept in the place record as `record.pushed[<id>]`. The id is the hostname plus the checkout path, and the record keeps the 8 most recent. These are the values this checkout itself wrote to Studio. Overwriting them can only replace this checkout's own content, so they may be used even when uncommitted.

If the sourcemap maps the manifest file, that is an error: tell the user to add it to the project's `globIgnorePaths`.

**Fingerprints** (computed by the plugin):

- A model's fingerprint is the sha of `SerializeInstancesAsync({inst})`. For our own rebuilds it is taken after relinking, in the last apply call.
- A meta's fingerprint is its per-name value hashes.
- Every fingerprint fails closed: an unstable one reads as "changed in Studio" and never permits a write.

## 3. Push: `script sync` (three-way)

For each mapped item:

- F = the checkout's file (hash or file hash);
- T = Studio's value at the scan (hash or fingerprint, or "missing");
- B = the base value, or "none".

A side "changed" if its value differs from B. When B is none, both sides count as changed unless T == F, or T equals this checkout's own push.

| Studio changed? | Checkout changed? | Action |
|---|---|---|
| no | no | nothing |
| no | yes | write F: create, set, replace, rebuild or delete |
| yes | no | **keep Studio's version**: report it in `kept_studio`; not a conflict |
| yes | yes, T == F | nothing (the same result) |
| yes | yes, T ≠ F | **conflict** |

**Scripts.**
- The class is inside the hash, so a class change follows the same rule.
- A `replace` moves the children to the new instance and copies the old instance's attributes, tags, `Enabled` and `RunContext`.

**Deleting a script.** This covers a Studio script with no file, where the base knows it and the checkout removed the file.
- It is allowed only if T == B and the script has no descendants outside the checkout's map.
- Otherwise it is a conflict: `has_studio_children` or `changed_in_studio`.
- A Studio script with no base entry is never deleted (`only_in_studio`).

**Models.**
- "Checkout changed" means the file hash ≠ `B.file`.
- "Studio changed" means the fingerprint ≠ `B.fp`. A missing instance that has a base entry counts as Studio changed (deleted).
- A model whose file this checkout removed follows the script delete rule.
- Today's record-driven deletes (`record.models` keys no longer mapped) are dropped: only this checkout's base can justify a delete.
- Known limit: references into a rebuilt model from elsewhere (an `ObjectValue`, a joint) still point at the old copy. The docs and the PR state it.

**Metas.**
- Per name: a property or attribute is written only if Studio's value hash equals the base or equals the file's value. Otherwise that name is a conflict.
- Apply stops removing attributes that no meta lists. It clears only the names the previous meta listed.

**No manifest and no own push** (an older checkout, or a first sync):
- Every differing item conflicts. The exception is a create of an item Studio lacks, with no base.
- The error says to run `sync_pull` on the studio branch.
- The first-sync baseline for models stays as it is: no rebuild.

**All or nothing.** If any conflict is found, the sync changes nothing. It returns `ok: false`, `code: "SYNC_CONFLICTS"`, a list of `{path, kind, studio, checkout}`, and the fix: pull, commit, merge, sync. `dry_run` reports the same.

**`overwrite_studio`** is a list of paths the user approved. Only those resolve to the checkout's version; every other conflict still blocks. It never deletes `only_in_studio` items.

**Race guard.**
- Script writes use `writeScriptSource`'s compare-and-set (in its own hash form) with the source seen at the scan.
- Models and metas are checked again right before they are written.
- A mismatch skips the item and reports it as `changed_during_sync`. Those paths go to `failed_paths`, so nothing is recorded as received.

**After a sync,** `record.pushed[<id>]` holds the hash or fingerprint of every item that now equals this checkout's file. Models are fingerprinted after relinking.

## 4. Pull: `script sync_pull` (a mirror of Studio)

`project` is absolute.

**Refusals.**
- Pull refuses when mapped files have uncommitted changes, unless `force`.
- Even with `force`, it refuses to overwrite untracked files.

**What it writes**, in the file-owned trees:
- **Changed scripts:** it rewrites every script file whose source differs, keeping the file's line-ending style.
- **Studio-only scripts:** it writes new files where a directory can be worked out.
  - The suffix comes from the Rojo mapping and the class, respecting `emitLegacyScripts`.
  - The extension is the one most of the project's scripts use.
  - A script with children becomes `<Name>/init…`.
- **Scripts Studio lacks:** it deletes their mapped files.
- **`.rbxm` models:** it rewrites a model file whose fingerprint differs from the manifest at HEAD.
- **`not_pulled`:** it lists, each with the reason, other model formats that changed, metas that changed, scripts with no workable directory, and names that differ only in case (Windows).

**The manifest.** Then it writes `.gaxia-sync.json`, but only for items whose file now reflects Studio. Items in `not_pulled` keep their old manifest entry, or none, so a push stays guarded.

**What it never does.** Pull never writes the place record and never changes who holds the place. It is safe on any branch: it touches only committed-clean files, and the base moves only when a person commits the manifest.

## 5. The studio-branch workflow (docs)

1. **Once:** keep a worktree on branch `studio`, for example `git worktree add ../game-studio studio`.
2. **To bring in Studio work:**
   1. Run `script sync_pull project=<studio worktree>`.
   2. Commit there, the code and `.gaxia-sync.json` together.
   3. In the feature worktree, run `git merge studio`.
      - git merges the scripts;
      - a `.gaxia-sync.json` conflict takes the studio side;
      - a `.rbxm` that both sides changed must be redone in Studio, never resolved with ours/theirs.
   4. Run `script sync project=<feature worktree>`.

   Studio-only edits are kept without a conflict; only an item both sides changed blocks.
3. **Team Create drafts:** drafts that aren't committed are invisible to sync and pull, so the team commits drafts before anyone syncs.
4. **When the feature is done:** merge it into `studio` and push as the team does.

The skill text goes in `skills/studio-tools/SKILL.md` §9 (the "Projects kept in files" bullets) and in the tool description.

## 6. Contract and files

**Server.**
- `server/lib/studio-sync.mjs`: the plan rules, `runSyncPull`, manifest read (at HEAD) and write, `record.pushed`.
- `server/tools.mjs`: `sync_pull` in the `script` action enum; `overwrite_studio` (array of paths); `force` described for pull.
- `server/lib/actions.mjs`: the translation, with `project` required for `sync_pull`.
- `server/lib/effects.mjs`: classify any new plugin handler.

**Plugin.**
- `sync_scan` returns the class-inclusive script hashes, and the fingerprints for the model and meta paths it is asked about.
- A new `sync_read` returns script sources and serialised models for given paths, in size-capped batches.
- `sync_apply` gets the compare-and-set checks, and copies attributes, tags, `Enabled` and `RunContext` on `replace`.
- `sync_apply` returns fingerprints after the relink, and writes `pushed` into the record without dropping other checkouts' entries.
- The meta apply no longer clears attributes it didn't set.

**Docs.**
- `skills/studio-tools/SKILL.md` §9;
- `skills/orchestrator/references/tools.md`;
- the README tool table, if it lists `script` actions.

**Versions.** The command contract changes, so the versions move together at the next release. This PR leaves them at 8.0.0, as the repo does: the release PR bumps them.

**Tests** (`server/test/studio-sync.test.mjs`):
- every row of the three-way table, for scripts, models and metas;
- deletes with Studio-only children;
- class changes and `replace`;
- no base and own push;
- all-or-nothing;
- `overwrite_studio` as a list;
- the manifest read at HEAD (a dirty manifest is ignored);
- pull: file naming, the extension, CRLF kept, the refusals, `not_pulled`, and the manifest written only for reflected items.

Run the plugin checks in CLAUDE.md.

## 7. Studio acceptance (a test place, never a live game)

1. **Fingerprints.** A model's fingerprint is the same when it is serialised twice, after a save and reopen, and when it is freshly rebuilt by sync then read again. It changes when a property or an external reference inside the model changes. If it isn't stable, replace it before merging.
2. **Studio-only edit.** Edit a synced script in Studio, then sync a checkout that changed a different script. The other script is written and the edited one is kept (`kept_studio`).
3. **Both sides changed.** Edit the same script in Studio and in the checkout, then sync: `SYNC_CONFLICTS`, and nothing changes. Then pull, commit, merge and sync: Studio has both edits.
4. **Studio-added script.** Add a script in Studio inside a mapped folder, then sync: it is kept (`only_in_studio`). Then delete its parent script's file in the checkout and sync: conflict `has_studio_children`.
5. **Discarded pull.** Pull, discard the pulled files with git, then sync: Studio's edits are still protected.
6. **Draft.** Keep an open, uncommitted draft in a script while a sync sets that script, and record what Studio does.

## 9. Changes from the second adversarial review (2026-12-10); these override sections 2-4 where they differ

**One base per item.** B is never a set of values, which avoids ABA. For each item, B is exactly one of these, tried in order:

1. **Own push.** An entry in this worktree's local push file, `$(git rev-parse --git-dir)/gaxia-sync-pushed.json`. The file lives in the worktree's own git dir, so it is never shared, never collides across machines, and is not in the place record.
   - The entry is used only when the manifest entry it stored at push time still equals HEAD's manifest entry.
   - It is used only when the HEAD it stored is HEAD or an ancestor of HEAD (`git merge-base --is-ancestor`).
   - Only values this sync actually wrote are recorded: create, set, replace or rebuild, after the compare-and-set succeeded. A no-op, a `kept_studio` item or a T == F match is never recorded.
2. **Trusted manifest entry at HEAD.** The entry is trusted only if the file followed it.
   - Walk HEAD's first-parent chain to the newest commit C whose manifest entry for the key differs from C^1's, or C is the root.
   - Trust the entry if the file at C equals the entry's blob (`git hash-object` of what pull wrote, stored in the entry), or if the file at C differs from the file at C^1.
   - This catches a merge resolved with ours (the file equals the first parent's), a manifest line cherry-picked without its file, and a binary leftover committed as is.
   - An untrusted entry counts as none.
3. **None.**

**Scan.**
- The scan marks unreadable scripts and duplicate paths explicitly, and never hashes an empty string.
- Both count as Studio changed and both block deletes.
- Script hashes include the class.

**Deletes and replaces.**
- For every delete candidate and every script `replace`, the scan returns the instance's full descendant list (path, class) and whether it carries non-`Rojo_` attributes or tags.
- A delete is allowed only if every descendant is itself being deleted under the same rule, and nothing in the subtree has non-`Rojo_` attributes or tags.
- Otherwise it is a conflict: `has_studio_children` or `has_studio_state`. `overwrite_studio` cannot resolve these: a person moves or removes them in Studio first.

**Race guard on every op** (set, replace, delete, rebuild, meta).
- Each op carries what it expects: the class and source hash for a script, the fingerprint for a model, the value hashes for a meta, and, for a delete or replace, the expected descendant set.
- The plugin checks these again right before it writes or detaches.
- On a mismatch it skips the op, reports `changed_during_sync`, and adds the path to `failed_paths`.
- A rebuilt model is inserted, relinked and fingerprinted in the same apply call.

**References from outside.**
- Before a model rebuild or a script replace, the plugin lists the properties outside the subtree that point into it: `ObjectValue.Value`, `JointInstance`/`WeldConstraint` `Part0`/`Part1`, `Constraint`/`Beam`/`Trail` `Attachment0`/`Attachment1`, and `Model.PrimaryPart`.
- Any hit is a conflict, `referenced_from_outside`, with the list.
- The docs say this covers those properties only.

**Metas.**
- Sync writes only the names the current meta lists, with the per-name three-way rule.
- It never clears or resets a name. Names a meta stopped listing are reported in `meta_left`, for a person to remove.
- Pull counts a meta as reflecting Studio only if Studio has no non-`Rojo_` attribute that the meta lacks. Otherwise the meta goes to `not_pulled` and keeps its old entry.

**Non-`.rbxm` models.**
- The place record keeps `built[key] = {file, fp}` for every rebuild: exact evidence of what Studio holds.
- Pull may adopt that into the manifest only when the file hash and Studio's current fingerprint both match. Otherwise the model goes to `not_pulled`.

**Creates with no base.** If the place record shows the path was ever written by sync or pull (`built`, or a `seen` set of paths) and Studio now lacks it, that is a conflict `deleted_in_studio`, not a create.

**Pull is three-way against the manifest at HEAD.**
- It rewrites or deletes a file only when the file still equals its HEAD manifest blob, that is, unchanged since the last pull.
- Other differences go to `not_pulled` as `changed_in_checkout`, or `not_in_studio_yet` (a committed file Studio has never had).
- The first pull, with no manifest at HEAD, mirrors fully; the clean-tree rule keeps that recoverable.
- Duplicates, unreadable scripts, and class changes it cannot rename go to `not_pulled`.

**Acceptance adds:**
- a branch switch, a reset before the merge, and a re-created worktree, each followed by a sync (must conflict);
- a merge resolved with `-X ours` followed by a sync (must conflict);
- a sync between a pull and its discard;
- a non-script child (a Folder of values) under a script whose file was deleted.

## 8. Out of scope

- Writing `.meta.json` or non-`.rbxm` model files back.
- Instances no file maps (loose parts in Workspace): untouched as today, and not versioned.
- Automatic git operations: the tool writes files, and the agent or person commits and merges.
- Several Studio windows syncing one Team Create place at the same moment. Each Studio has its own lock; the docs say to take turns.

## 10. Changes made during the build

What the code does differently from sections 2-9:

- **One manifest per project file.** `default.project.json` uses `.gaxia-sync.json`; any other `<name>.project.json` uses `.gaxia-sync.<name>.json`, so a narrower project in the same folder never reads another's base.
- **The trust walk** (section 9, step 2) no longer trusts an entry just because the file changed in C. An entry is trusted when the file at C is the blob pull wrote, or when C is a merge whose second parent has the same entry and that blob, and the file at C is exactly `git merge-file`'s conflict-free merge of the first parent's file, the merge base's and that blob. The merge is tried with myers, then histogram, because `git merge` (merge-ort) uses histogram. A file missing at C is never trusted.
- **Squash and cherry-pick.** Without a second parent, the file at C must be the blob. A squash or cherry-pick that changed the file is untrusted.
- **Shallow clones.** The walk can't tell where an entry came from, so no manifest entry is trusted. The sync says `shallow_clone` and asks for `git fetch --unshallow`.
- **`occupied_in_studio`.** A script create where Studio has another instance at that path (a Folder, say) is this conflict. `overwrite_studio` can't clear it, nor `duplicate`, `unreadable`, `has_studio_children`, `has_studio_state` or `referenced_from_outside`.
- **Seen paths.** Every key in the HEAD manifest, trusted or not, counts as seen. A path Studio lacks that the manifest knows is `deleted_in_studio`, never re-created.
- **Inspect answers.** A replace, rebuild or delete whose inspect entry is missing, or lacks its refs, descendants or state, is the conflict `unreadable`.
- **Relink.** Each relink entry is `{path, fp}` and runs only while Studio still holds that fingerprint. It sets a reference only while the reference still holds what the models call left in it. The plugin keeps that with the sync's lock, and reports any other reference instead of overwriting it.
- **Nested deletes.** Only the top of a deleted subtree is sent. Its `expect_desc` carries each nested delete's own `expect`, and the plugin checks them all before detaching anything.
- **`.meta.json` values the server can't hash.** Enums, vectors, colours and non-integer numbers can't be hashed from the file. A meta that lists one never gets a manifest entry from pull (`meta_changed`), so without an own push it conflicts as `no_base`.
- **Apply-time reference check.** Before a model rebuild or a script replace, `sync_apply` lists references into it from outside again, once per call for all its roots. A hit skips the op as changed.
- **Script replace is all or nothing.** If any step throws, the children go back to the old script, which goes back in place, and the new one is removed. The op is reported as failed.
- **Pull reads.** `sync_read` stops adding sources once its answer passes the call's size budget and returns the rest as `deferred`; the server asks for them again. A script whose class changed between the scan and the read goes to `not_pulled` as `changed_during_pull`, and its file and entry stay as they were.
- **Pull `force`** only skips the uncommitted-files refusal. A file that changed since the last pull is still left alone (except on a first pull), and untracked files are never written over.
- **`overwrite_studio`** is refused on `sync_pull`, `sync_status` and `sync_release`.

**Studio acceptance round (2026-12-10).** Changes after the run in a test place:

- **Fingerprints see references out of the model.** `SerializeInstancesAsync` writes a reference to an instance outside the model as nil, so retargeting or clearing one changed nothing. The fingerprint now digests the bytes plus a sorted list, one line per `SYNC_REF_PROPS` property of the root or a descendant that points outside it: `<index>.<relative path>.<prop>=<full path of the target>` (a detached target reads as detached). A model with no such reference keeps the old fingerprint, the bytes' digest alone, so existing manifests stay valid for it. A model that holds one reads as changed once against an older manifest or record: `kept_studio` while its file is unchanged, `changed_both` if the file changed too. A pull records the new fingerprint for an `.rbxm` whose references out are all Rojo links; any other model file needs `overwrite_studio` (after a look at Studio's copy) the first time its file changes.
- **Pull doesn't write what a file can't hold.** A model whose references out of it aren't all Rojo links (`Rojo_Target_<prop>` naming the target's `Rojo_Id`) goes to `not_pulled` as `outside_refs`, and keeps its entry.
- **Rojo links between synced models.** `inspect` says per reference whether it is a Rojo link (`rojo`). A rebuild ignores Rojo links from inside another model this checkout maps, and sends them as `accept_refs`. At apply time, a reference into the old copy doesn't block it when this sync set it (the lock's `links` still holds that value), or when it is a Rojo link from a model this sync already inserted (the lock keeps `rebuilt` roots) or one the plan accepted. The swap points those at the instance in the new copy with that `Rojo_Id`, as `rojo serve` would. A reference set by hand (no `Rojo_Target_<prop>`, or pointing somewhere the attribute doesn't say) still blocks, at plan time (`referenced_from_outside`) and at apply time.
- **A kept link is never cleared (2026-12-11).** Before any swap, each reference a rebuild keeps must find its target in the new copy (the `Rojo_Id` its `Rojo_Target_<prop>` names). When none does, the rebuild is refused (`its new copy has no Rojo_Id <id> for <from>.<prop>`) and the reference stays on the live old copy; a reference from a model the same call also replaces goes out with that model and doesn't count (a refusal keeps that model, so the others are checked again). The plan sends each rebuild in the same call as, or after, the rebuilds of the models holding links into it (`accept_refs[].model`), so a link never waits on a later call. A re-point changes the holder's fingerprint when the target's path changes: the models call returns that model's fingerprint after the re-point and, for a model this sync doesn't rebuild, before it (`before`); the server moves the holder's own-push base (and the record's `built`) only when `before` is the base's fingerprint, so the sync's own change never reads as a Studio change and a Studio change is never folded into the base.
- **The apply-time reference check runs after every yield.** A models call checks each rebuild (fingerprint, descendants), then makes one pass over the place for references into all of them, then swaps them with nothing yielding in between. A script replace makes its own pass right before its swap.
- **The result lists only what was written.** `set`, `create`, `replace`, `models`, `delete` and `overwritten` drop what an apply call refused or failed (those stay in `changed_during_sync` / `failed`). `not_applied` lists the planned items Studio still has its own copy of, so a sync that stops part way (a later batch refused) says which models are new and which are old. A call that failed without an answer lists its items as `unconfirmed`.
- **A manifest entry must follow from its blob.** Besides the file at C being the blob, the trust walk recomputes what pull would have recorded from the blob's bytes: a script's hash with the class its file maps to (a file the checkout no longer maps: the classes its name allows), a model's file hash, a meta's file hash and every value. A hash edited by hand is untrusted (`no_base`).
- **Meta string properties.** `sync_scan` returns each meta property's `typeof` with its hash. A file string is hashed as a string where Studio's value is a string; an enum (or an unknown type) stays unhashable.
- **Undo.** A sync is several undo steps, one per `sync_apply` call that changed something, all named `Sync <checkout> <branch>@<commit>`. Script text written with `UpdateSourceAsync` is in no undo step; `script revert` brings it back. Documented in studio-tools §9; recordings are unchanged.
- **A replace that can't put a child back** leaves the child under a second copy beside the old script. The failure now says so, names the folder, and says a person must move the children back and delete that copy.
- **Pre-existing, not changed:** a directory instance described only by an `init.meta.json` with `className` (no init script) is never created by sync; its values are reported in `skipped` (not in Studio). Release 7.22's sync didn't create it either: its meta write failed with "the instance is missing".

**Codex review of #184 (2026-12-11).**

- **Watched from the check to the write.** A fingerprint check yields, so a change made after it (while a later model or a link holder is checked) was invisible to the swap. `syncWatch` connects `Changed` and `AttributeChanged` on the root and every descendant, plus `DescendantAdded` / `DescendantRemoving` (tags have no signal, so they are compared when it stops). A rebuild is watched from before its fingerprint check to the non-yielding stretch before the swaps; one that changed is refused (`changed in Studio during this sync`). A link holder is watched from before its `before` fingerprint to the re-points; one that changed sends no `before`, so its base never moves. A fingerprint sent back as what the sync wrote (a rebuilt copy, a re-pointed holder, a relinked model) is watched from the write to the read; one that changed is not sent, and the model is listed in `changed_during_sync`, so the next sync asks about it. In the test place, a change made by another thread during the check's yield had fired the watch by the time the check resumed, and a connection made after a change doesn't see it (so the sync's own writes before a watch don't count). Not tested: whether a change made in Studio's own UI always fires before the plugin's thread resumes; if not, that window stays open as before.
- **Deletes check again before the detach.** A delete is watched across its yielding checks, reads script text again (an open editor has no signal), then lists references into it from outside, and only then detaches, with nothing yielding in between. A hit refuses it, like a replace or rebuild.
- **Meta bases come from the write.** `sync_apply` returns `meta_values`: per props op, each name's value hash read right after it was written (or found already equal to the file). The own push records those; it no longer rescans after the apply, which could adopt a Studio edit made in between as the base.
- **Retained divergence.** The record carries `retained`, counts of `kept_studio`, `only_in_studio`, `unverified`, `meta_left`, `skipped` and `not_synced`, and the record call adds its own refusals to `failedCount`. While either is non-zero, `sync_status` gives `matches_this_checkout` and `publish_ready` false, says why in `not_ready_because`, and lists them in `studio_holds.differs_from_commit`.
- **Pull leaves files the project names.** A script or model file named directly by a project `$path` is never renamed for a class change (`class_changed`) or deleted (`named_in_project`); pull never edits the project file.
- **Pull writes only tracked files.** Before overwriting or deleting a file, pull requires `git ls-files` to list it; an untracked or `.gitignore`d file is `untracked_file`, with or without `force`, first pull included. Paths are compared resolved: `rojo sourcemap` prints forward slashes, so the old untracked-file guard never matched on Windows.

**Codex review follow-up (2026-12-11).**

- **Engine-set properties are not edits.** A freshly inserted Sound fires `Changed` for `IsLoaded` and `TimeLength` once its audio loads, which can land during the fingerprint read after a rebuild: the post-write watch dropped the fingerprint and said the model changed in Studio, so a model holding a Sound got no base, no relink and a `changed_both` on its next change. `syncWatch` now ignores only a fixed list of properties nothing but the engine sets and the place never saves: Sound `IsLoaded`, `TimeLength`, `IsPlaying`, `IsPaused`, `PlaybackLoudness`; GuiBase2d `AbsoluteSize`/`Position`/`Rotation`; text `TextBounds`, `TextFits`, `ContentText`; UIGridStyleLayout `AbsoluteContentSize`; ScrollingFrame `AbsoluteCanvasSize`/`AbsoluteWindowSize`; Humanoid `FloorMaterial`. Every other property counts, and a value object's `Changed` passes its value, so any change of it counts. A first version used ReflectionService's flags (not saved, not writable) instead; that misses properties a person can set in the Properties panel that reflection reports the same way (MeshPart `CollisionFidelity`, `FluidFidelity`, which change the fingerprint), so an edit to them during a sync was lost. The fixed list fails closed: an engine property it doesn't name only causes a spurious `changed in Studio`.
- **A dropped post-write fingerprint still relinks.** When the watch does fire after a write, the model's fingerprint goes back as `now` instead of `fp`. The server sends that rebuild to the relink with `fp: now, unconfirmed: true`: the relink checks Studio still holds that copy and links its references (each only while it holds what the sync left), and sends no fingerprint back for it, so no base is recorded and the next sync asks about the model.

**Agent review of #184 (2026-12-11).** A sync never makes anyone's work disappear and never reports what it didn't check; when unsure it fails closed.

- **Pull never touches a file with uncommitted edits.** A file `git status` lists is never clean, first pull included, so `force` only means "pull the clean files despite the dirty ones"; the dirty ones go to `not_pulled` as `changed_in_checkout` (`untracked_file` when git doesn't track them). Section 4's "except on a first pull" no longer holds.
- **Pull runs on the studio branch.** On any branch but `studio` it is refused (`SYNC_PULL_BRANCH`, nothing written), because a first pull there mirrors Studio and reverts the branch's edits and deletes its new scripts. `branch: "<the current branch>"` (the user's OK) pulls there anyway; a `dry_run` runs anywhere. The refusal and the `SYNC_CONFLICTS` fix give the one-time setup, `git worktree add -b studio ../<game>-studio <the commit sync_status says Studio holds>`. A first pull runs only at that commit (`SYNC_PULL_BASE`, nothing written; a `dry_run` reports it as `refused`): it is the base a first pull mirrors against, so from a later commit (the default branch after work Studio never got) it would revert that work and delete its new files, and `git merge studio` would carry the loss into the feature with no conflict. Section 4's "safe on any branch" no longer holds. The held commit counts only while Studio holds all of it: after a sync of it that stopped part way (`incomplete`) or failed items, a first pull is refused the same way (some items are still Studio's older copies; syncing again clears it). A first pull never deletes a file whose item Studio lacks (`not_in_studio_yet`): with no base, absence can mean the sync never made it (a skipped create, a refused one). Left as is, on purpose: a first pull still writes Studio's copy of a model the last sync left `unverified`, which may be older than the commit's file; refusing those would leave every model of a new project without a base (each would need `overwrite_studio`). The revert shows in the studio branch's diff and git keeps the commit's version.
- **`class_differs`.** A Studio script at a key the checkout maps as something else (a plain folder; not a script or a model file), or a model the base knows at a key the checkout now maps another way, is neither written nor deleted: sync lists it in `class_differs`, which counts in the record's `retained` (never a match or `publish_ready`), and pull lists it in `not_pulled`.
- **A sync that fails after its first write ends itself.** The server sends one more `sync_apply {token, abort: true, record}`: the plugin lets go of the lock only for that token (so a retry isn't refused with `SYNC_RACE` for five minutes) and writes the record, marked `incomplete: <step>`, with `seen` holding what this sync created (and the failed call's items: a later absence reads as a Studio deletion, never re-created), `built` only what it confirmed, and `failedCount` at least 1. `sync_status` then says the sync stopped part way. A `SYNC_RACE` against a held lock says how many seconds are left.
- **Unsaved editor text stops a rebuild.** Scripts inside a model aren't in the scan's per-script hashes, and the fingerprint reads `Source`. Before the swap, with nothing yielding, every script in the old copy has its editor text (`GetEditorSource`) compared with `Source`; any difference refuses the rebuild (`a script in it has unsaved editor text`), as the delete path already did.
- **Meta values Studio won't take.** A property whose assignment throws, a property Studio's instance doesn't have, or an attribute `SetAttribute` refuses fails the props op with the reason (`failed`); its values aren't sent back as written. A property neither copy can read (syncback's `SerializedOverrides`) is still left out.
- **Older plugins fail closed.** `sync_scan` answers with `sync_proto: 2`; sync and pull refuse any other answer (`PLUGIN_OUTDATED`) before planning.
- **Trust walk.** "The file at C is the blob pull wrote" now compares content as pull hashed it (`followsBlob` on the bytes at C), so a file git stored with other line ends (`core.autocrlf` keeps CRLF in a path whose index blob has it, while `hash-object` gave the LF blob) still counts. A merge whose second parent's file isn't exactly what pull wrote (the studio branch merged main, or main merged studio and then a feature merged main) is trusted when the entry is trusted on the second parent's own line (the same walk from there, memoized) and the file at C is the clean merge of the first parent's, the merge base's and the second parent's.
- **Re-pointed links must take.** `SYNC_REF_PROPS` names the class each reference property holds; before any swap, a kept link whose new target is of another class (a Weld's `Part1` at a Folder after a `Rojo_Id` moved) refuses the rebuild. A re-point whose assignment still throws or doesn't read back puts the call's re-points back, puts the old copy back, and fails the rebuild.
