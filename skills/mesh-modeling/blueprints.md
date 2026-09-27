# Blueprints

Tested `mesh` calls: every one of them was rendered and checked. Copy the one closest to your prop, then change sizes, positions, spans, and colors to your build sheet with the rules in SKILL.md (world coordinates, centers, 15% overlap, `span` for anything not upright). Keep the structure: the order of the ops matters (rule 6).

## Tiered tree (pine, fir, stacked cones)

Trunk first, then tiers from the bottom up. Each tier's bottom sits about a third into the tier below; each tier turns 22.5° more so the facets don't line up; colors go from dark at the bottom to light at the top. 14 studs tall, 96 triangles.

```json
{"action":"create","name":"PineTree","shape":"cylinder","size":[1.2,3.5,1.2],"sides":8,"smooth":"flat","color":"#6b4a2b","position":[0,1.75,0],"space":"world","ops":[
  {"op":"taper","axis":"y","factor":0.75},
  {"op":"add","shape":"cone","size":[7,4.6,7],"sides":8,"position":[0,4.8,0],"color":"#1f5a2e"},
  {"op":"add","shape":"cone","size":[5.6,4,5.6],"sides":8,"position":[0,7.4,0],"rotation":[0,22.5,0],"color":"#2a6e35"},
  {"op":"add","shape":"cone","size":[4.2,3.5,4.2],"sides":8,"position":[0,9.8,0],"rotation":[0,45,0],"color":"#3a8540"},
  {"op":"add","shape":"cone","size":[2.8,3,2.8],"sides":8,"position":[0,12.4,0],"rotation":[0,67.5,0],"color":"#55a24c"},
  {"op":"jitter","amount":0.12,"seed":4,"where":{"above":2.6}},
  {"op":"shade","smooth":"flat"}
]}
```

## Rock cluster (boulders, cliffs, stone piles)

One part: the big rock, then the small ones leaning on it (tilted 15–20° toward it, sunk into the ground), then one `noise` for all of them, flatten everything below the ground, then color. Moss uses `side: "top"`, which needs `detail` 12 or more.

```json
{"action":"create","name":"BoulderCluster","shape":"sphere","size":[7,5,6],"detail":12,"color":"#7d7a75","position":[0,2.5,0],"space":"world","ops":[
  {"op":"add","shape":"sphere","size":[3,2.5,2.7],"detail":8,"position":[3.3,0.9,-1.7],"rotation":[0,20,-18]},
  {"op":"add","shape":"sphere","size":[2.3,1.9,2.1],"detail":8,"position":[-3.1,0.7,-1.9],"rotation":[0,-30,14]},
  {"op":"noise","amount":0.45,"scale":2.6,"octaves":3,"seed":7},
  {"op":"flatten","axis":"y","value":0,"where":{"below":0.05}},
  {"op":"smooth","iterations":1,"factor":0.4},
  {"op":"gradient","axis":"y","stops":["#57565c","#8e8a82"],"from":0,"to":5},
  {"op":"paint","mode":"verts","color":"#6f9a3f","where":{"side":"top","angle":40}},
  {"op":"cavity","strength":0.6},
  {"op":"color_noise","amount":0.05,"scale":1.5}
]}
```

## Chest (box body, half-cylinder lid, bands, front plate)

The half-cylinder lid is the `create`: rotated to lie along X, then its lower half deleted, before anything is added. Bands are thin along X and 3–5% bigger than the body in Y and Z. The lock plate and keyhole sit on the front (-Z) face, sunk 15%.

```json
{"action":"create","name":"TreasureChest","shape":"cylinder","size":[2.5,4,2.5],"sides":16,"position":[0,1.8,0],"space":"world","color":"#9a6333","ops":[
  {"op":"rotate","rotation":[0,0,90],"about":[0,1.8,0]},
  {"op":"delete","where":{"below":1.79}},
  {"op":"add","shape":"box","size":[4,1.8,2.5],"bevel":0.1,"position":[0,0.9,0],"color":"#8a5530"},
  {"op":"add","shape":"box","size":[4.12,0.22,2.62],"bevel":0.04,"position":[0,0.11,0],"color":"#3b3a40"},
  {"op":"add","shape":"box","size":[4.1,0.2,2.6],"bevel":0.04,"position":[0,1.75,0],"color":"#3b3a40"},
  {"op":"add","shape":"box","size":[0.35,1.84,2.62],"bevel":0.04,"position":[-1.25,0.9,0],"color":"#3b3a40"},
  {"op":"add","shape":"box","size":[0.35,1.84,2.62],"bevel":0.04,"position":[1.25,0.9,0],"color":"#3b3a40"},
  {"op":"add","shape":"cylinder","size":[2.64,0.35,2.64],"sides":16,"rotation":[0,0,90],"position":[-1.25,1.8,0],"color":"#3b3a40"},
  {"op":"add","shape":"cylinder","size":[2.64,0.35,2.64],"sides":16,"rotation":[0,0,90],"position":[1.25,1.8,0],"color":"#3b3a40"},
  {"op":"add","shape":"box","size":[0.9,1,0.16],"bevel":0.05,"position":[0,1.6,-1.33],"color":"#f0c040"},
  {"op":"add","shape":"cylinder","size":[0.22,0.1,0.22],"rotation":[90,0,0],"position":[0,1.7,-1.42],"color":"#241a10"},
  {"op":"add","shape":"box","size":[0.08,0.25,0.08],"position":[0,1.5,-1.42],"color":"#241a10"},
  {"op":"add","shape":"box","size":[3.9,0.04,0.04],"position":[0,1.3,-1.26],"color":"#5a361b"},
  {"op":"add","shape":"box","size":[3.9,0.04,0.04],"position":[0,0.6,-1.26],"color":"#5a361b"},
  {"op":"color_noise","amount":0.04}
]}
```

## Round hut with a door, a window, and a spotted dome roof (mushroom house, round tower, silo)

Two parts, because the wall and the roof each need their own deformers (rule 6). The wall: bulge, taper, a flat patch for the door (section 4), then the door, frame, knob, and a round window at a = 55° (x = r·sin 55°, z = −r·cos 55°, rotation `[90, −55, 0]`). The roof: a sphere flattened below its bottom height (6.4, 0.6 below the wall's top at 7), underside painted, spots at points from the dome formula.

```json
{"action":"create","name":"HutWall","shape":"cylinder","size":[5.5,7,5.5],"sides":24,"segments":[1,10,1],"position":[0,3.5,0],"space":"world","color":"#efe3c6","ops":[
  {"op":"scale","factor":[1.2,1,1.2],"about":[0,3,0],"where":{"sphere":{"center":[0,3,0],"radius":5},"falloff":"smooth"}},
  {"op":"taper","axis":"y","factor":0.88},
  {"op":"flatten","axis":"z","value":-2.9,"where":{"box":{"min":[-1.5,0,-6],"max":[1.5,5,-1]},"blend":0.6}},
  {"op":"gradient","axis":"y","stops":["#d9c7a0","#f4e9cf"],"from":0,"to":7},
  {"op":"add","shape":"box","size":[2.5,4.2,0.3],"position":[0,2.1,-2.85],"color":"#5b3517"},
  {"op":"add","shape":"cylinder","size":[2.5,0.3,2.5],"sides":16,"rotation":[90,0,0],"position":[0,4.2,-2.85],"color":"#5b3517"},
  {"op":"add","shape":"box","size":[2,4,0.3],"position":[0,2,-3],"color":"#8a5a2e"},
  {"op":"add","shape":"cylinder","size":[2,0.3,2],"sides":16,"rotation":[90,0,0],"position":[0,4,-3],"color":"#8a5a2e"},
  {"op":"add","shape":"sphere","size":0.35,"position":[0.6,2.2,-3.2],"color":"#e3b84a"},
  {"op":"add","shape":"torus","size":[1.7,0.4,1.7],"rotation":[90,-55,0],"position":[2.62,4.3,-1.84],"color":"#7a4e28"},
  {"op":"add","shape":"cylinder","size":[1.4,0.2,1.4],"sides":16,"rotation":[90,-55,0],"position":[2.6,4.3,-1.82],"color":"#ffd66b"}
]}
```

```json
{"action":"create","name":"HutRoof","shape":"sphere","size":[11,6,11],"detail":14,"position":[0,7.4,0],"space":"world","color":"#d23a2e","ops":[
  {"op":"flatten","axis":"y","value":6.4,"where":{"below":6.4}},
  {"op":"gradient","axis":"y","stops":["#a82222","#e3443a"],"from":6.4,"to":10.4},
  {"op":"paint","color":"#f0dfc0","where":{"side":"bottom"}},
  {"op":"add","shape":"sphere","size":[1.8,1.2,1.8],"detail":6,"position":[0,10.4,0],"color":"#fff8ec"},
  {"op":"add","shape":"sphere","size":1.3,"detail":6,"position":[2.2,9.2,-3.81],"color":"#fff8ec"},
  {"op":"add","shape":"sphere","size":1.3,"detail":6,"position":[-3.81,9.2,-2.2],"color":"#fff8ec"},
  {"op":"add","shape":"sphere","size":1.3,"detail":6,"position":[3.81,9.2,2.2],"color":"#fff8ec"},
  {"op":"add","shape":"sphere","size":1.1,"detail":6,"position":[-2.2,9.2,3.81],"color":"#fff8ec"},
  {"op":"add","shape":"sphere","size":1,"detail":6,"position":[5.2,7.4,-1.8],"color":"#fff8ec"},
  {"op":"add","shape":"sphere","size":1,"detail":6,"position":[-4.8,7.4,2.9],"color":"#fff8ec"},
  {"op":"add","shape":"sphere","size":1,"detail":6,"position":[0.9,7.4,-5.4],"color":"#fff8ec"}
]}
```

## Patterns

**Door on a round wall.** Wall radius r = 3: the flat patch at z = −0.9·r = −2.7 for a frame 2.5 wide; the frame and door centers at z = −0.9·r − 0.35 × thickness, the door 0.15 further out.

```json
{"action":"create","name":"Tower","shape":"cylinder","size":[6,6,6],"sides":24,"segments":[1,6,1],"position":[0,3,0],"space":"world","color":"#efe3c6","ops":[
  {"op":"flatten","axis":"z","value":-2.7,"where":{"box":{"min":[-1.25,0,-5],"max":[1.25,4.8,-1.5]},"blend":0.6}},
  {"op":"add","shape":"box","size":[2.5,4.4,0.3],"position":[0,2.2,-2.805],"color":"#5b3517"},
  {"op":"add","shape":"box","size":[2,4.2,0.3],"position":[0,2.1,-2.955],"color":"#8a5a2e"}
]}
```

**Ring of N pieces** (6 columns around a basin of radius 2.5, ring radius R = 3.6, a = 0, 60, …, 300; center `(10 + R·sin a, y, −R·cos a)`, `rotation [0, −a, 0]`).

```json
{"action":"create","name":"Fountain","shape":"cylinder","size":[5,1,5],"sides":24,"position":[10,0.5,0],"space":"world","color":"#a9a7a0","ops":[
  {"op":"add","shape":"cylinder","size":[0.7,3.2,0.7],"sides":10,"position":[10,1.5,-3.6],"rotation":[0,0,0],"color":"#d6d2c8"},
  {"op":"add","shape":"cylinder","size":[0.7,3.2,0.7],"sides":10,"position":[13.118,1.5,-1.8],"rotation":[0,-60,0],"color":"#d6d2c8"},
  {"op":"add","shape":"cylinder","size":[0.7,3.2,0.7],"sides":10,"position":[13.118,1.5,1.8],"rotation":[0,-120,0],"color":"#d6d2c8"},
  {"op":"add","shape":"cylinder","size":[0.7,3.2,0.7],"sides":10,"position":[10,1.5,3.6],"rotation":[0,-180,0],"color":"#d6d2c8"},
  {"op":"add","shape":"cylinder","size":[0.7,3.2,0.7],"sides":10,"position":[6.882,1.5,1.8],"rotation":[0,-240,0],"color":"#d6d2c8"},
  {"op":"add","shape":"cylinder","size":[0.7,3.2,0.7],"sides":10,"position":[6.882,1.5,-1.8],"rotation":[0,-300,0],"color":"#d6d2c8"}
]}
```

**Fire pit: a stone ring, logs leaning together, flames** (9 stones at R = 1.9, every angle nudged a few degrees; the stones' `jitter` comes before the logs so it only roughens the stones; 5 logs `span` from feet at R = 1.2 to tops that cross just past the center at H = 2.2; flames `span` up from inside the pile, F = 3.2).

```json
{"action":"create","name":"FirePit","shape":"sphere","size":[0.9,0.55,0.75],"detail":4,"position":[-0.13,0.22,-1.9],"rotation":[-6,4,0],"space":"world","smooth":"flat","color":"#57565c","ops":[
  {"op":"add","shape":"sphere","size":[1.05,0.6,0.8],"detail":4,"position":[1.37,0.24,-1.32],"rotation":[8,-46,0],"color":"#8a8a8f"},
  {"op":"add","shape":"sphere","size":[0.85,0.5,0.7],"detail":4,"position":[1.84,0.2,-0.46],"rotation":[-6,-76,0],"color":"#a9a7a0"},
  {"op":"add","shape":"sphere","size":[1,0.62,0.85],"detail":4,"position":[1.54,0.25,1.12],"rotation":[8,-126,0],"color":"#57565c"},
  {"op":"add","shape":"sphere","size":[0.95,0.5,0.72],"detail":4,"position":[0.77,0.2,1.74],"rotation":[-6,-156,0],"color":"#8a8a8f"},
  {"op":"add","shape":"sphere","size":[0.9,0.55,0.75],"detail":4,"position":[-0.83,0.22,1.71],"rotation":[8,-206,0],"color":"#a9a7a0"},
  {"op":"add","shape":"sphere","size":[1.05,0.6,0.8],"detail":4,"position":[-1.58,0.24,1.06],"rotation":[-6,-236,0],"color":"#57565c"},
  {"op":"add","shape":"sphere","size":[0.85,0.5,0.7],"detail":4,"position":[-1.83,0.2,-0.52],"rotation":[8,-286,0],"color":"#8a8a8f"},
  {"op":"add","shape":"sphere","size":[1,0.62,0.85],"detail":4,"position":[-1.32,0.25,-1.37],"rotation":[-6,-316,0],"color":"#a9a7a0"},
  {"op":"jitter","amount":0.05,"seed":3},
  {"op":"add","shape":"cylinder","size":0.32,"sides":6,"span":[[0,0,-1.2],[0,2.2,0.15]],"color":"#8a5530"},
  {"op":"add","shape":"cylinder","size":0.32,"sides":6,"span":[[1.14,0,-0.37],[-0.14,2.2,0.05]],"color":"#5b3517"},
  {"op":"add","shape":"cylinder","size":0.32,"sides":6,"span":[[0.71,0,0.97],[-0.09,2.2,-0.12]],"color":"#8a5530"},
  {"op":"add","shape":"cylinder","size":0.32,"sides":6,"span":[[-0.71,0,0.97],[0.09,2.2,-0.12]],"color":"#5b3517"},
  {"op":"add","shape":"cylinder","size":0.32,"sides":6,"span":[[-1.14,0,-0.37],[0.14,2.2,0.05]],"color":"#8a5530"},
  {"op":"add","shape":"cone","size":1.3,"sides":6,"span":[[0,0.3,0],[0,3.2,0]],"color":"#ff7a1a"},
  {"op":"add","shape":"cone","size":0.9,"sides":6,"span":[[0.35,0.3,-0.2],[0.6,2.5,-0.35]],"color":"#d24a10"},
  {"op":"add","shape":"cone","size":0.9,"sides":6,"span":[[-0.35,0.3,0.2],[-0.6,2.4,0.3]],"color":"#d24a10"},
  {"op":"add","shape":"cone","size":0.7,"sides":6,"span":[[0,0.4,-0.45],[0.05,2.2,-0.75]],"color":"#ffd23a"},
  {"op":"add","shape":"cone","size":0.8,"sides":6,"span":[[-0.3,0.35,-0.4],[-0.4,2,-0.7]],"color":"#ffd23a"}
]}
```

**Roof on two posts** (a well or stall frame: posts at x = ±3 up to the ridge at Hr = 7.2, the ridge beam on them, boards from 0.25 above the ridge down 1.55 to z = ±2.6, a cross beam at 4.6 with a rope down to a bucket that hangs at 2.4–3.2).

```json
{"action":"create","name":"RoofOnPosts","shape":"cylinder","size":[0.45,7.2,0.45],"sides":8,"position":[3,3.6,0],"space":"world","color":"#8a5530","ops":[
  {"op":"add","shape":"cylinder","size":0.45,"sides":8,"span":[[-3,0,0],[-3,7.2,0]],"color":"#8a5530"},
  {"op":"add","shape":"cylinder","size":0.35,"sides":8,"span":[[-3.6,7.2,0],[3.6,7.2,0]],"color":"#5b3517"},
  {"op":"add","shape":"box","size":[7.6,1,0.22],"span":[[0,7.45,0],[0,5.9,-2.6]],"bevel":0.04,"color":"#b07040"},
  {"op":"add","shape":"box","size":[7.6,1,0.22],"span":[[0,7.45,0],[0,5.9,2.6]],"bevel":0.04,"color":"#8a5530"},
  {"op":"add","shape":"cylinder","size":0.3,"sides":8,"span":[[-3,4.6,0],[3,4.6,0]],"color":"#5b3517"},
  {"op":"add","shape":"cylinder","size":0.07,"sides":6,"span":[[0,4.6,0],[0,3.2,0]],"color":"#c9a77a"},
  {"op":"add","shape":"cylinder","size":[0.9,0.8,0.9],"sides":10,"top_scale":1.15,"position":[0,2.8,0],"color":"#8a5530"}
]}
```

**Gable roof on walls** (a shed 6 × 4 × 4.4: wall top Hw = 4, half-depth d = 2.2, a 45° roof so the ridge is at Hr = Hw + d = 6.2; the gable ends are two wedges back to back; the boards `span` from 0.15 above the ridge to 0.5 past the wall's top edge).

```json
{"action":"create","name":"Shed","shape":"box","size":[6,4,4.4],"bevel":0.08,"position":[0,2,0],"space":"world","color":"#b07040","ops":[
  {"op":"add","shape":"wedge","size":[5.9,2.2,2.2],"position":[0,5.1,-1.1],"color":"#b07040"},
  {"op":"add","shape":"wedge","size":[5.9,2.2,2.2],"position":[0,5.1,1.1],"rotation":[0,180,0],"color":"#b07040"},
  {"op":"add","shape":"box","size":[6.6,1,0.25],"span":[[0,6.35,0],[0,3.65,-2.7]],"color":"#a82222"},
  {"op":"add","shape":"box","size":[6.6,1,0.25],"span":[[0,6.35,0],[0,3.65,2.7]],"color":"#a82222"},
  {"op":"add","shape":"box","size":[1.8,3,0.3],"position":[0,1.5,-2.2],"color":"#5b3517"}
]}
```

**Round wall with an open top** (a well ring 5 across and 2.5 tall: the top cap deleted and the wall given 0.6 of thickness before the blocks are inset; water 0.2 thick at 1.8, inside the ring).

```json
{"action":"create","name":"WellRing","shape":"cylinder","size":[5,2.5,5],"sides":14,"segments":[1,3,1],"position":[0,1.25,0],"space":"world","smooth":"flat","color":"#8a8a8f","ops":[
  {"op":"delete","where":{"side":"top"}},
  {"op":"solidify","thickness":0.6},
  {"op":"inset","amount":0.07,"depth":0.06,"individual":true,"where":{"side":"sides"}},
  {"op":"paint","color":"#57565c","where":{"random":0.5,"seed":3,"side":"sides"}},
  {"op":"add","shape":"cylinder","size":[4,0.2,4],"sides":14,"position":[0,1.8,0],"color":"#3d7fb8"}
]}
```

**Glass in a frame** (a lantern 1.2 wide: the glowing box is the outer surface, dark bars on its four vertical edges, plates above and below, and a 4-sided cone roof turned 45°).

```json
{"action":"create","name":"Lantern","shape":"box","size":[1.2,1.4,1.2],"position":[0,5,0],"space":"world","color":"#ffd23a","ops":[
  {"op":"add","shape":"box","size":[0.14,1.5,0.14],"position":[0.6,5,-0.6],"color":"#2a2c30"},
  {"op":"add","shape":"box","size":[0.14,1.5,0.14],"position":[-0.6,5,-0.6],"color":"#2a2c30"},
  {"op":"add","shape":"box","size":[0.14,1.5,0.14],"position":[0.6,5,0.6],"color":"#2a2c30"},
  {"op":"add","shape":"box","size":[0.14,1.5,0.14],"position":[-0.6,5,0.6],"color":"#2a2c30"},
  {"op":"add","shape":"box","size":[1.45,0.14,1.45],"position":[0,4.3,0],"color":"#2a2c30"},
  {"op":"add","shape":"box","size":[1.45,0.14,1.45],"position":[0,5.7,0],"color":"#2a2c30"},
  {"op":"add","shape":"cone","size":[1.7,0.8,1.7],"sides":4,"position":[0,6.1,0],"rotation":[0,45,0],"color":"#34373c"}
]}
```

**Stone blocks on a round wall** (a tower base: 12 sides × 3 rows, each face inset into a block, half the blocks a second gray).

```json
{"action":"create","name":"TowerBase","shape":"cylinder","size":[6,3,6],"sides":12,"segments":[1,3,1],"position":[12,1.5,0],"space":"world","smooth":"flat","color":"#8a8a8f","ops":[
  {"op":"inset","amount":0.07,"depth":0.06,"individual":true,"where":{"side":"sides"}},
  {"op":"paint","color":"#6c6c72","where":{"random":0.5,"seed":3,"side":"sides"}}
]}
```
