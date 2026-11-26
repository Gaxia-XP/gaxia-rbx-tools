---
name: realistic-lighting
description: "Use when a Roblox place needs PC-realistic or moody lighting (forest, survival, horror): day/night keys, shade under a canopy that reads black, clouds that should change with the time of day, night that is too dark or too blue, volumetric fog, or Edit-mode screenshots that don't match Play."
---

# Realistic lighting

These are values and rules from a survival-forest prototype (dense conifers, a teal-grey mood). The look comes from a client day/night controller that blends keys, not from static Lighting values.

## Base setup (static)
| Property | Value | Note |
|---|---|---|
| `Lighting.LightingStyle` | Realistic | |
| `EnvironmentDiffuseScale` | 0.55 | 0.3 left canopy shade near-black |
| `EnvironmentSpecularScale` | 0.9 | |
| `Sky.SunAngularSize` | 5 | |
| Bloom | Intensity 0.25, Size 48, Threshold 1.1 | |
| DepthOfField | near 0, InFocus 50 | |
| Atmosphere | Haze about 1.4 | Distance fog only, not low mist |

## Day/night keys (client controller)
- **One key table** keyed by `ClockTime`. Each key holds Ambient, OutdoorAmbient, Exposure, the grade (ColorCorrection tint, contrast), and the cloud fields. The controller blends the two keys around the current time every frame.
- **Day keys tinted teal-grey.** Ambient values:

  | Clock time | Ambient |
  |---|---|
  | 8.5 | (64,70,80) |
  | 13 | (68,74,82) |
  | 17.2 | (70,62,58) |

  Day exposure is about 0.
- **Night:**
  - Use a lighter blue ambient: (24,30,46) for Ambient and (44,54,78) for OutdoorAmbient.
  - Set contrast to 0.08.
  - A darker night reads as a black screen.
- **`ColorShift_Top`** = 35% of the grade tint: warm by day, blue at night.

## Shade under a canopy
- Raising Ambient alone barely changed the shade.
- `EnvironmentDiffuseScale` 0.3 → 0.55, plus a brighter floor albedo, did most of the work. Then raise the day Ambient by about 45%.
- Fix the floor first: a dark terrain MaterialColor multiplies the ground texture (see `realistic-environment`).

## Clouds that follow the clock
- Put `Cover`, `Density` and `Color` of `Terrain.Clouds` on every key, and blend them like the other fields.
- **Day:** a cover of about 0.65 reads as moody and partly cloudy. At 0.58 the sky looked clear and cheerful.
- **Dawn and dusk:** peach.
- **Night:** keep the colour fairly light, about (140,150,175). Darker clouds turn invisible, because Roblox barely lights clouds at night.

## Volumetric fog without particles
- About 28 camera-locked, lit Beams stacked in depth give the look of volumetric light shafts and fog.
- This keeps the fog cheap and lets it follow the light colour.

## Edit-mode screenshots
- The day/night controller only runs in Play, so Edit mode shows the static values.
- **To preview a time:**
  1. Save the original Lighting and Clouds values as attributes.
  2. Apply the blended key values for that time.
  3. Take the screenshot.
  4. Restore the originals and clear the attributes.
- **Reading the key table:** require a `:Clone()` of the Config module. A plain `require` returns the cached old source after an edit.
- `playtest run` blocks Studio, so a screenshot taken after it shows Edit mode.

## Pitfalls
| Symptom | Cause | Fix |
|---|---|---|
| Canopy shade near-black | Low EnvironmentDiffuseScale, dark floor | 0.55, and a neutral terrain colour |
| Night clouds gone | Dark CloudColor | About (140,150,175) |
| Sky too cheerful | Cover below 0.6 | About 0.65 |
| Edit screenshot doesn't match Play | The controller doesn't run in Edit | Apply the key values, then restore them |
| Config edits ignored in `script run` | Cached require | Require a `:Clone()` |
