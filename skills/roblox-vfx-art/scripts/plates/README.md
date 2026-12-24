# Backdrop plates (our own Candy Night captures; every tool in roblox-vfx-art and roblox-vfx-compose defaults to them)

- `plate_sky.png` (1280x706): our Candy lobby sky at effect height, the CameraRoll gameplay view: 22.4 px per stud at the effect anchor (H = 5 studs = 112 px; phone_small = x0.5, 11.4 px per stud); centre-third median #DB9DF4. The HUD sits at y >= 440, x < 190 and x >= 980 (the pillar); texture previews crop the HUD-free box x 190-980, y 20-440 (`protex.core.PLATE_CLEAN_BOX`).
- `plate_dim.png` (1280x706): the CandyDim composite, #16123A at Transparency 0.3 over `plate_sky.png` (computed, not captured; centre-third median #513C72); same scale and HUD box as the sky plate.
