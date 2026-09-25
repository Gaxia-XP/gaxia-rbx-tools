# Grey-box FUN-GATE — Milestone-1 go / no-go

A **standalone** decision artifact, not a line buried in the build schedule. Its only job: decide whether the core loop is fun enough to justify building content/art. **No art begins until this PASSES.** "Change the idea, not the art" (`knowledge/12`/`knowledge/06`).

> Run this on the **untextured grey-box loop** (placeholder shapes, no art, no economy, no progression). Test with **3–5 people who don't know the game**, on a phone.

## Critical distinction — keep these two questions SEPARATE
- **FUN question (this gate):** does the *loop* produce the intended feeling without art or rewards? Pass/fail on this ALONE.
- **TECHNICAL-clean question (NOT this gate):** does the mechanic render smoothly / sync correctly? A clean-looking mechanic that's boring still **FAILS**. A janky mechanic that's clearly fun **PASSES** (polish later). Do not let "it looks clean" stand in for "it's fun."

## The money-moment hypothesis (write it BEFORE testing)
> When players <do the core action>, they will <observable reaction: laugh / gasp / shout / lean in> — without being told to, and without any art or reward.

If you can't name an observable, involuntary reaction, the loop has no hook yet — fix that first.

## PASS / FAIL / KILL criteria (pre-commit these numbers)

| Signal | How you measure it (grey-box, 3–5 testers) | PASS | FAIL |
|---|---|---|---|
| Involuntary reaction at the money-moment | watch faces/voice; count testers who react unprompted | ≥ <e.g. 3 of 5> react | < threshold |
| "One more round?" | offer to stop after 1 round; count who choose to continue | majority continue unprompted | most are fine stopping |
| Re-explains itself | can a new tester act correctly in the first <~30s> with no instruction? | yes | needs hand-holding |
| The core tension reads | does the intended pressure/comedy/competition actually land? | testers describe it back unprompted | they describe something else / "boring" |

## The branches (this is the part agents skip — all three are required)
- **PASS** → the loop earns content. Proceed to art + the MVP build. Record which moment landed (protect it).
- **FAIL (fixable)** → ONE clear weak signal. Re-cut that one thing in grey-box (timing, range, stakes), re-test. **Cap at 2 re-cuts.**
- **KILL / PIVOT** → after **2** re-cuts the money-moment still gets no involuntary reaction, OR testers can't tell you what's fun. **Do NOT build art. Do NOT proceed.** Change the core idea (or shelve it) and re-enter the gate with a different loop. *This branch is the whole point — write the "we stop here" line down now, before you're emotionally invested.*

## Anti-rationalizations (pre-empt these)
- "It'll be fun once the art/sound is in." → The gate exists *because* art can't rescue a dull loop. FAIL stands.
- "The mechanic synced perfectly." → That's the TECHNICAL question. Not fun = FAIL.
- "My friends liked it." → Friends are biased; use testers who don't know you, count *involuntary* reactions, not politeness.
- "Let me just add the progression/economy first." → Those reinforce a fun loop; they don't create one. Gate the bare loop.
