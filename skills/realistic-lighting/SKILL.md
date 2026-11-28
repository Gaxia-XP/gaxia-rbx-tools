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
- **Night (survival-horror, owner-approved):**
  - The distance must go **black**: Ambient (3,4,6), OutdoorAmbient (5,6,10), moon Brightness 0.15, Exposure -0.1, Atmosphere Color (8,10,14), Decay (4,5,8), Density about 0.5, Haze 1.5. Only stars stay visible.
  - A "moonlit silhouettes" night (moon 0.8, a blue haze of 100,120,160 so the trees stand out against the sky) was rejected: "looking far away must be dark".
  - A night that is never dark (Ambient 24,30,46) suits casual games only.
  - Light then comes only from fires and hand lights. Give them real falloff:
    - lighter: PointLight Range about 7, Brightness 1;
    - campfire: Range about 20, Brightness 2.5.
    - Range 12 on a lighter and Range 32 on a campfire lit "further and wider than real" (rejected).
  - Keep lit fog low at night (fog strength about 0.15). Camera-locked fog Beams with LightInfluence 1 catch a hand light and glow orange across the whole view.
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
| Night distance still visible | Lit blue haze, moon too bright | Near-black atmosphere, moon 0.15 |
| Hand light glows over the whole view | Lit fog beams near the camera, or Range too big | Low night fog; Range about 7 |
| Edit screenshot doesn't match Play | The controller doesn't run in Edit | Apply the key values, then restore them |
| Config edits ignored in `script run` | Cached require | Require a `:Clone()` |
