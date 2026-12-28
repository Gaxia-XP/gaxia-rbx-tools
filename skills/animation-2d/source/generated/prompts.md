# Prompts for the pictures in layers/

Only for a look with a dark outline all round: the cutter gives every edge that outline.

One picture of the whole character first, then one edit of it for every limb. The edit takes everything else away and paints in what was covered. `[...]` is what you fill in; the fox's words stand as the example.

The tool must be able to **edit a given picture and leave the rest where it is**. Tested only with Google Flow, through the user's own script (`ROBLOX_MCP_FLOW_CLI`), if that has an `edit` command:
```
node <the script> image "<prompt>" --size 2k --ratio 4:3 --count 2 --out layers/tries
node <the script> edit layers/full.jpg "<prompt>" --size 2k --ratio 4:3 --out layers/tries
```
Copy the try you choose to `layers/<name>.jpg`; only files directly in `layers/` are read. Every picture has the same `--size` and `--ratio`.

Read that script's own rules first. Automating Flow can get the Google account limited: tell the user how many pictures you will make and get their OK. If Flow refuses, stop and tell them. `design generate` doesn't do for this: it makes a new picture each time, and a new picture never lines up. With another editing tool, trust `make.py cut`: it says how far each layer moved. No tool that can edit: tell the user, and draw the parts instead (playbook C).

## 1. The whole character → `layers/full`
> Full body character for a 2D mobile game, original design: [a small brave fox swordsman standing upright on two legs], side view facing right, whole body visible. [Colours, clothes, what it holds.] [The tail hangs behind him to the left, held away from the legs.] The two legs stand a little apart, almost straight, so that both feet are fully visible. [Head large and cute], mouth closed. Clean thick dark [brown] outline of even width around everything, soft cel shading, no glow, no shadow on the ground, no text. Background one flat pure [green #00FF00].

- Ask for two and take the one whose limbs are almost straight and clear of each other. A limb may cover another one a little: the edits paint that in.
- No long hair, cape or scarf over a joint. A green character: write `blue #0000FF` in place of `green #00FF00`, here and in KEEP.
- Show it to the user before you go on: every layer is made from this picture.

## 2. One edit per limb
Every limb is an edit of `layers/full`, never of another limb, and ends with the same words:
> **KEEP:** Whatever stays must stay exactly as it is: same position in the frame, same size, same angle, same colours, same outline and shading. Same flat pure [green #00FF00] background everywhere else.

| File in `layers/` | Prompt, then KEEP |
|---|---|
| `torso` | Remove the [head with its ears, both arms, the sword, both legs and the tail] completely. Only the body in its [sleeveless blue tunic with the belt] stays, with a short neck of [orange fur]. The neck goes up a little and ends in a round smooth end with the same outline. Paint in the parts of the [tunic] that the arms were covering, [both armholes closed by the cloth], and the whole lower hem with its outline. |
| `arm`, `tail` | Remove everything except [the one empty-handed arm at the left (orange upper arm, dark brown glove, closed fist)]. The [arm] stays complete: paint in what was covered; its [shoulder] ends in a round smooth end with the same outline. |
| `sword` (the arm that holds it) | The same, "except the arm at the right that holds the sword, and the sword". Hand and weapon stay one piece. |
| `legs` (one leg) | Remove [the head, body, tunic, both arms, the sword, the tail and the left leg] completely. Only the one leg at the right stays (the one whose foot points to the right). Paint in the top of the thigh that the [tunic] was covering: it goes on straight upwards by one more thigh length and ends in a round smooth end with the same outline. |
| `head` | Remove [the body, tunic, neck, both arms, the sword, both legs and the tail] completely. Only the head with [both ears] stays, complete: the [jaw and cheek fur] are closed at the bottom with the same clean dark outline, no neck. |

Say which limb by its place and its look ("at the right", "whose foot points to the right"), not "near" or "far".
Two legs or two bare arms: take the better one and use it twice (`image=`, `offset=`, `tint=FAR`).

## 3. Other faces, edits of `layers/head`
`shout`:
> Open the mouth wide in a battle shout: [the lower jaw drops down, dark red inside, pink tongue, two small white fangs, angry eyebrow]. The ears, the eye, the nose and the back of the head stay in exactly the same place. KEEP

`blink`:
> Close the [near] eye: smooth [orange fur] covers the whole eye, with one thick dark curved lash line at its lower edge. KEEP

A flame or another effect without an outline can't come this way. Draw it as `parts/flame.svg` on the whole canvas, as in the playbook's C (the dragon's `source/parts/flame.svg` is an example).
