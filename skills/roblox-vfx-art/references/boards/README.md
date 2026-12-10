# Boards: internal reference, never shipped

> **In gaxia-rbx-tools:** the board images are not shipped (they hold crops of the reference library, which is not ours). Only `roblox-vfx-art/references/boards/ours-g2r2.png` is included. The tables below say what each board taught.

Comparison boards for step 6 (LOOK.1-4, `gates.md` 8). Every image carries the banner "INTERNAL
REFERENCE, NEVER SHIPPED". Rows marked **OURS** are our protex output at round 3; rows marked **LIB** or
**LIBRARY** are display crops of the reference library, shown only so the eye can compare. Never copy,
trace, crop, upload or ship any pixel of a board, and never paste one into a texture (the user's rule).
The boards name library units by their study labels; they hold no asset ids.

Cite a board by its file name.

## Contents

1. How to read a board
2. The boards
3. Limits

## 1. How to read a board

- Each OURS tile is shown on the sky plate at 256, 64 and 24 px, then at its declared Size at gameplay
  (22.4 px per stud) and on phone_small (11.4). Sheets add a frame strip.
- Judge at the declared-Size tiles, not at 256 px. The 24 px column is where a weak dark edge vanishes.
- "PASS" on a label is the round-3 `protex/measure.py` result, not a verdict on the look. All three
  families were judged **close, not pro** in round 3; each family file lists what is still wrong, and
  several of those faults are visible on these boards. A new texture must beat the OURS row where the
  family file lists an open issue, and match it where it does not.
- `v1-rejected.png` is the counter-example: a new texture that resembles it fails LOOK.3.
- **After g2r2 the OURS rows of six boards show retired drawings**: `sticker-bits`, `sticker-pop_ring`,
  `line-needle_twinkle`, `line-sugar_streak`, `line-ribbon_swoosh`, `line-wisp` (ink bodies, 0.57-1.00
  ink) and the late frames of `soft-puff_pop` / `soft-puff_decay`. A new texture must **not** match
  those rows: compare it with `ours-g2r2.png` (our current output on the sky colour, no library pixels)
  and with the LIB rows for weight and taper. The boards wait for a rebuild by the lead.

## 2. The boards

| File | Generators shown | What to compare |
|---|---|---|
| `soft-sugar_dot.png` | soft.sugar_dot | disc fill 86 %, bead shade and gloss, baked band against twin at small Size |
| `soft-halo.png` | soft.halo | cel steps and lopsided outline against a round blur; read on the dim plate |
| `soft-puff_pop.png` | soft.puff_pop | seed, growth to frame 3, inside-out and bite erosion; twin-edged sheet (weak) against baked |
| `soft-puff_decay.png` | soft.puff_decay | hollow, noise and foam erosion from a full frame 0 |
| `soft-floss_loop.png` | soft.floss_loop | churn and loop closure; the round tease loop is the family's best sheet |
| `soft-floss_tongue.png` | soft.floss_tongue | tongue heights, open V notches, rising crescents |
| `soft-lolli_orb.png` | soft.lolli_orb | stripe taper to the limb ring; glass gap; ring width |
| `ours-g2r2.png` | twinkle, streak, swoosh, rays, wisp, bits, sprinkles, puff, rings | the lit-first drawings after g2r2: colour body, thin ink line |
| `line-needle_twinkle.png` | line.needle_twinkle | fat star thinning into needles (the OURS row is the retired ink body) |
| `line-candy_star.png` | line.candy_star | bent top arm, offset hub, thin rim (the family's best colour read) |
| `line-sugar_streak.png` | line.sugar_streak | spindle, comet, lens, dashes at use Size (the OURS row is the retired ink body) |
| `line-ribbon_swoosh.png` | line.ribbon_swoosh | sweep frames 0-3, fray 7-11 (the OURS row is the retired ink ribbon) |
| `line-sugar_crackle.png` | line.sugar_crackle | kinked channels, forks, halo; ink and bright styles |
| `line-stripe_rays.png` | line.stripe_rays | ray count, width spread, empty centre (the OURS row shows the retired flat ends: rays now close to a point) |
| `line-swirl.png` | line.swirl | head and hairline tail taper; faint support read |
| `line-wisp.png` | line.wisp | strands from one root, hooks, fray |
| `line-strand_strip.png` | line.strand_strip | unequal strands, gaps, soft sides, seam |
| `sticker-heart.png` | sticker.heart | lopsided lobes, weighted ink line, jelly layer; mini hearts at 13 px |
| `sticker-candy_star.png` | sticker.candy_star | sparkle against the gumdrop star; 2x2 poses |
| `sticker-bits.png` | sticker.sprinkles, confetti, candy_bits, wrapped_candy | piece shapes and variety (the OURS row is the retired ink-heavy bits at 13-16 px) |
| `sticker-coin.png` | sticker.coin | four turn angles, edge band |
| `sticker-shard.png` | sticker.shard | not Candy: kites for other styles |
| `sticker-frosting_ring.png` | sticker.frosting_ring | scallops, thinning, tear into arcs; frames 1-8 are at the bar |
| `sticker-pop_ring.png` | sticker.pop_ring | flower, heart and round; frames 1-3 are at the bar, later frames ink-only |
| `sticker-dissolve.png` | sticker.dissolve | chunk crumble against bite and inside-out |
| `all-defaults.png` | all 27 generators at defaults (built 2026-10-02) | the whole kit side by side: weight, line and value should read as one family |
| `v1-rejected.png` | our rejected v1 pack | what "basic, default-looking" means: symmetric stamps, radial blurs, equal bars |

## 3. Limits

At most 40 PNGs and 30 MB in this folder (26 boards, 13 MB now). A new or rebuilt board keeps the
banner, cites no asset id, and replaces its older version instead of adding a second file. Boards come
from our own proof sheets (`vfxpreview.py sheet`) plus display crops; they are never built from, and
never point to, a temporary study folder.
