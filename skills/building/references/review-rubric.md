# Review rubric: is this scene good-looking or ugly?

Use it to grade a build, your own or another agent's, from screenshots plus a few tool numbers. Each low score must name the flaw and its fix, so the grade can be acted on.

## 1. Gather the evidence

**Screenshots:** use the same set for every scene you compare.
- **(a) Player view.** At spawn, eye height ~5 studs, looking toward the main objective. `view camera position=[spawn + (0,5,0)] look_at=[objective]`.
- **(b) Isometric** of the zone: `view camera preset=isometric target=<zone>`. Target the play area, not a folder that holds a world-wide backdrop (a sea or ground plate thousands of studs wide), or the shot frames the backdrop.
- **(c) Top-down**: `view camera preset=top target=<zone>`, with the same target.
- Optionally one view per main zone entrance.
- Keep a character or a door in frame for scale.

Then judge two versions of (a) in your head:
- **Grayscale:** what still separates when color is removed.
- **Thumbnail:** the shot shrunk to ~230 px wide, or squinted at.

**Numbers:** screenshots can't show these, so measure them.

| Question | Tool |
|---|---|
| Anything floating or hovering a few tenths of a stud; overlaps, z-fighting | `build lint paths=[zone]` (floating, hover_gap, clipping, poke_through, z_fighting) |
| Paths reachable; part budget (`SKILL.md` §8); stacked shadow lights | `build lint goals=[…]` |
| Door, stair and jump sizes against the metrics | `explore inspect` bounds |
| Actual lighting (Ambient vs OutdoorAmbient, Atmosphere, effects) | `environment inspect` |
| LightingStyle, TonemapperPreset (not in `environment inspect`) | `explore inspect paths=["Lighting"] properties=["LightingStyle"]`, and the same for the ColorGradingEffect's `TonemapperPreset` |
| Jitter really applied | `explore inspect` a few scattered instances (rotation and size differ) |

## 2. Score each criterion 1–5

Use 2 and 4 for in-between. The style-specific column points at the chosen style guide.

Fixed deductions, so scores don't swing on one detail:
- **C2:** a blank sign, or one too small to read (letters < read distance ÷ 25), takes one point off.
- **C8:** one or two values off the style's lighting recipe score 3. The recipe of a different look scores 2 (for example soft shadows, bloom and haze on a classic stud map).

| # | Criterion | 1: ugly | 3: acceptable | 5: good |
|---|---|---|---|---|
| C1 | **Focal point and composition** | No clear focus in the thumbnail; clutter or emptiness everywhere; no landmark | A focus that competes with others or is weakly contrasted; landmark not visible from spawn; a big foreground object blocks the spawn view, or a secondary target is cut off at its edge | One clear focus per view by height, shape or value; landmark seen from spawn; foreground, middle and background planes; the spawn view's edges are clear and its targets inside the frame |
| C2 | **Gameplay readability** | Path, hazards or goals vanish in grayscale; hazards look safe | Readable in color, weak in grayscale; codes partly inconsistent | Path, hazards and interactables in distinct value bands; a consistent code (one color, one meaning); the next step visible from each point; signs readable (letters ≥ read distance ÷ 25) |
| C3 | **Scale and proportion** | Doors, stairs or furniture ≥ 1.5× or ≤ 0.7× the metric with no stylized intent; mixed scales | Mostly right, 1–2 outliers | Consistent with the 5-stud character, or one consistent stylized factor |
| C4 | **Palette and value** | Rainbow or one-note; oversaturated large surfaces; neighbouring surfaces merge | Mostly coherent; a stray color or merging surfaces; accent not reserved | 3–5 colors plus an accent; ~60-30-10; saturation on accents only; clear value steps between floor, wall and trim |
| C5 | **Naturalness and variation** | Copy-paste buildings; gridded identical trees or rocks; all upright and the same size | Some variants and jitter, but visible repetition or even spacing | Odd clusters, big-medium-small, rotation, scale and color jitter on organics; regular rhythm only on architecture; 3+ variants when there are several buildings |
| C6 | **Grounding, structure and world edge** | Visible floating or hover gaps; unsupported overhangs; hard terrain seams; clipping; the default baseplate in the spawn view | 1–3 minor gaps that `build lint` does not flag, or a seam; supports thin or missing in places; the default baseplate, an empty plane or a square tile edge shows in the isometric or top view | Everything sunk or resting, with transition props; overhangs supported; seams blended; every view ends in the scene's own ground and horizon; `build lint` clean |
| C7 | **Detail density and storytelling** | Barren ground and plain walls, **or** uniform noise everywhere | Detail present but evenly spread; generic props | Dense near interest points, calm between; context props placed by use say what the place is |
| C8 | **Lighting and atmosphere** | Default lighting, no preset; flat ambient; blown bloom or rays; unreadable dark areas; daytime glow | A preset applied and the mood mostly fits; one issue (flat shadows, no depth haze, harsh exposure, off the style's recipe) | Mood matches the genre; the style guide's lighting recipe; light and shadow contrast; atmosphere gives depth where the style uses it; local lights where needed; effects subtle. The stock sky is fine. |
| C9 | **Style consistency** | Mixed styles; materials from different worlds; the focal or hero object breaks the style | One style dominant, 1–2 outliers | Every rule of the chosen style guide held: its surfaces, edges, grid, palette and materials. (Lighting is judged in C8 only.) |
| C10 | **Genre fit** | The environment fights the genre (a dark, busy obby; a flat, bright horror map) | Neutral: works, but doesn't serve the genre | Meets the genre row in `scene-principles.md` §6 and the style guide's genre section |

**Style checks for C9:**
- **Classic stud:**
  - one surface language (all studded Plastic or all SmoothPlastic);
  - at most 8 named BrickColors;
  - edges and stud rows on the grid;
  - 90° rotations, trusses and ladders upright.
- **Low-poly:**
  - one facet scale;
  - no Ball or Cylinder parts, smooth meshes or smooth terrain in view;
  - no textures;
  - top, sunlit and shaded faces in three distinct values.
- **Cartoon:**
  - no sharp 90° edge on any hero prop;
  - one bevel radius per set;
  - at least 80% SmoothPlastic;
  - Neon at most ~5% of the view;
  - the 2–3 most saturated things are the gameplay targets;
  - at most ~7 hues on screen.

## 3. Verdict

- **Score:** the mean of C1–C10. On playable maps, count C2 twice.
- **Gates:**
  - Any 1 in C2 (readability) or C6 (grounding) makes the verdict at best **needs work**, whatever the mean.
  - C9 at 2 or below (the hero object or most of the scene breaks the style) makes the verdict at best **acceptable**.
  - Unresolved `build lint` floating, hover_gap, clipping or z_fighting issues cap C6 at 2.
- **Verdict bands:**
  - **≥ 4.0: good**;
  - **3.0–3.9: acceptable**, with the listed fixes;
  - **below 3.0: ugly**.

## 4. Write the review in this form

```
Scene: <name> · Style: <classic stud | low-poly | cartoon> · Genre: <…>
C1 4 — focus: the lighthouse at the end of the pier, visible from spawn.
C4 2 — screenshot (a): the grass and the path are the same value and merge in grayscale.
        Fix: lighten the path 25 points (Brick yellow) or darken the grass one step.
…
Score 3.4 (C2 doubled) · Gates: none · Verdict: acceptable
Top 3 fixes, in order: 1) … 2) … 3) …
```

- For every criterion at 3 or below, give **where** (which screenshot, which object) and the **fix**, in the words of the style guide or the tells table in `scene-principles.md` §7.
- Don't award points for things that don't show: a technique you used but can't see in the screenshots doesn't count.
- Violations you measure count when the guide sets a hard limit (colour count, part or triangle budget), even if the screenshots hide them. A difference that doesn't show (Plastic vs SmoothPlastic on a mesh) doesn't count.
- One decision is charged once: for example, a wrong lighting recipe costs points in C8, not again in C9.
- Comparing two scenes: grade each one on its own first, then compare.
