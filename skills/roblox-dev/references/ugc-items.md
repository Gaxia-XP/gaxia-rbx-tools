# Making UGC items: accessories, classic clothing, backgrounds

Learned on "Free UGC Obby + AFK" (project `obby-for-robux`, scripts under its `ugc/` folder),
2026-10-14 → 10-16. Policy and reward economics are in `obby-ugc-patterns.md`.

## Before you build: cost and demand
- **Every publish costs the uploader's own Robux**, even for a group-owned item. Ask the owner before
  any upload that costs money, quote the fee, and check the balance first:
  `users.roblox.com/v1/users/authenticated`, `economy.roblox.com/v1/users/{id}/currency`,
  `economy.roblox.com/v1/groups/{groupId}/currency` (logged-in Chrome).
- Fees (checked 2026-10-16, create.roblox.com/docs/marketplace/marketplace-fees-and-commissions):
  - Upload: 80 R$ per submission, not refunded if moderation rejects it.
  - Back accessory publishing advance: 1,000 R$ non-limited (refunded through sales rebates),
    15,000 R$ paid limited. A Free Limited has no advance but a per-copy fee Roblox keeps.
    - Creator Hub quoted the Back Free Limited at **100 R$ per unit** on 2026-10-17 (25 units = 2,500).
    - For in-game rewards: turn off Sell in Marketplace, set Specific Experiences to the game, and
      limit 1 copy per user. Otherwise bots take the free stock from the catalog.
- Studio import uploads the mesh and texture under the *user*. Uploading the accessory as a *group* then
  asks for "Make Open Use" on them (Contains Restricted Assets). Thumbnails are set before upload
  (ThumbnailConfiguration) and can't be changed after.
  - Classic shirt or pants: 80 R$ upload plus 10 R$ advance.
  - Uploading a mesh or image only for use inside your own game (a showcase) is free.
- Rigid accessory limits: at most **4,000 triangles**, texture at most 2048², Back bounds
  9.86 × 8.59 × 4.87 studs. Subdividing multiplies triangles by 4, so build smooth geometry to the
  budget from the start. The uploader must be ID-verified.
- **Bounds are a placement box, not just a size.** Each box is centred on the attachment point
  (create.roblox.com/docs/art/accessories/specifications); only the Back box is off-centre in depth
  (Normal 1.623 front / 3.246 behind). Check the mesh extents *at its offset* against every body scale:
  - Shoulder/Collar boxes are only about 2.6–3 wide (Slender 2.59 is the tightest), so a pet about
    1.5 studs wide can only move about 0.5 stud from LeftCollarAttachment.
  - For a pet that floats well clear of the head (owner's GhostCat, 2026-10-17), use a **Back**
    accessory on BodyBackAttachment. Its box is about 8.6–10 wide, so the pet can sit about 3.5 studs
    to the side.
  - Pet renders on a stand-in avatar have shown placements that would fail the box. Run the
    placement check before showing the owner.
- Players want aesthetic items. Validate demand on the live catalog before building (queries in
  `obby-ugc-patterns.md`).

## Showcase place
- Prototypes go in the owner's "Assets" place:
  - Accessories live in `ReplicatedStorage.UGC_Prototypes`. Each mannequin in
    `Workspace.UGC_Showcase` wears one.
  - Turn a back item's mannequin 180° so the item faces the camera.
  - Give a dark item a light-grey mannequin, or it disappears against the body.
- The `mesh` tool (vertex colours, no texture) gives silhouette mock-ups only. Next to marketplace
  wings the owner called ours "low-grade" (2026-10-15). Sellable UGC needs Blender, with modelling
  and a texture (alpha feather cards or a painted map), or a hired artist. Say so before building,
  and check that Blender is connected.

## 3D accessories in Blender (angel-wing pipeline)
- Generators: `ugc/angel_wings_white/wings_build_low.py` (9.3k tris, preview) and
  `wings_build_ugc.py` (3,928 tris, under the 4k limit). They build procedural feather cards plus
  one numpy feather texture and render on an R15-sized block mannequin.
- Feathers:
  - Give each feather row 3 vertices (outer edge, quill, inner edge). With only 2 per row, the
    quill zig-zags across the quad diagonals and looks like lightning. A raised quill ridge
    self-shadows into a "crystal" look; paint the quill into the texture instead.
  - Every feather needs explicit back faces, because Roblox culls them. Check that the winding
    matches the intended normals (`windingAgree` must be N/N).
  - Keep barbs to about 40 cycles at about 6% contrast. 95 cycles shimmered (moiré) in Studio.
  - Cup the covert tips slightly into the wing (cup < 0). Tips cupped outward stood up as fins
    when seen from above.
- The **back** view must look good too: a thick rounded white rim (the "bone") along the leading
  edge, wide overlapping vanes, silver-blue shading with darker roots and outlined edges. Plain
  white separate blades looked like a fan of knives.
  - Close the rim tube with dome caps and start it slightly inward over the covert roots; thin
    tapered ends read as needles.
  - The owner wants the bone to run past the wrist down the big primaries. Lower its offset from
    the wing surface toward the end (about 0.25 → 0.08) so it sits on the feathers; check from an
    edge-on camera.
- Wings that "peek out sideways" in the front view: about 6.8 wide and 1.75 tall, top about 0.5
  above the shoulder, outer feathers hanging 30–74°. The generator's `outside` result lists the
  silhouette beyond the arms.
- Blender MCP down after a reboot? Run the build script headless:
  `blender.exe --background --factory-startup --python run.py`. Use forward slashes in paths;
  heredocs here collapse `\\`. A script written by PowerShell `Set-Content -Encoding utf8` gets a
  BOM, so exec it with `open(..., encoding="utf-8-sig")`.

### Hair (first try 2026-10-20, Xmas concepts)
- **Approved method (2026-10-23): `hair-ugc.md`** (A clumps + opaque cut cards, physics drape, dye; scripts in
  `scripts/hair/`). The notes below are the first try that led to it.
- Hair is the hardest procedural item. Round 1 came out 5-6.5/10. The failures were locks shaped as flat
  "cards" or leaf "petals" (an artichoke rosette), a rolled "shelf" collar where the up-do met the hanging hair,
  a blocky slab on the back, and bake smears across the strand grooves.
- Brief locks as tapered, rounded clumps with staggered tips that overlap. Give the back view as much care as the
  front. Budget 2+ critique and revise rounds, and show the owner both hero and back views side by side.
- Judge hair only side by side with best-selling catalog thumbnails (`vs_refs.png`), never in a vacuum. Round-1
  self-reports of "top-seller quality" were 5/10 against refs; the owner said "nobody would want it free".
- Technique test (2026-10-20): Blender hair curves converted to mesh scored 3/10. Hand-authored layered strand cards
  (bmesh, ~100+ tapered cards) reached 6/10 after 2 rounds and plateaued: a helmet dome, a stencilled sheen and a
  straight hem. Treat ~6/10 as the procedural ceiling at 4k tris; offer the owner an artist or easier items.
- Guard renders against empty frames (one test shipped an all-black 1024 catalog.png). Check the max pixel value
  > 10 before judging.
- Ornaments (clips, toys, ice) are joined into the one Hair mesh, sunk 20-30% into a lock and sized like clips
  (0.12-0.35 stud). Under 4k tris, roughly 750 go to ornaments.

## Blender mesh with UV texture into Studio
**Preview, no upload (session only):**
1. Export verts, faces and loop UVs from Blender to JSON. Map axes to Roblox as (−x, z, y),
   which is a proper rotation, and use v = 1 − v.
2. Serve the folder with `py -m http.server 8799 --bind 127.0.0.1`.
3. In one `script run`, fetch it with `HttpService:GetAsync` and build the mesh with
   `AssetService:CreateEditableMesh()` (`AddVertex`, `AddUV`, `AddTriangle`, `SetFaceUVs`), then
   `CreateMeshPartAsync(Content.fromObject(em))`. Don't cache the JSON in a StringValue (200,000
   characters max), and the mesh `run` op sandbox has no `game`, `_G` or `shared`.
4. For the texture, copy the PNG into `<Studio version>\content\textures\ugc_preview\` and set
   `TextureContent = rbxasset://textures/ugc_preview/x.png`. A Studio update makes a new
   `Versions\version-*` folder, so copy it again; the Studio id changes too, so `studio list` first.
- After the place reopens, the Handle stays but its MeshId is empty. Rebuild from the JSON.

**Upload, owned by the group, with no Open Cloud key** (free for in-game use, 2026-10-16):
1. Build the EditableMesh as above, then
   `AssetService:CreateAssetAsync(em, Enum.AssetType.Mesh, {Name, Description, CreatorId = groupId, CreatorType = Enum.AssetCreatorType.Group})`.
   It returns `(Enum.CreateAssetResult.Success, id)` with no dialog.
2. Texture: write the PNG's raw RGBA as hex with PIL, serve it, decode into a `buffer`, then
   `CreateEditableImage({Size})` → `WritePixelsBuffer` → `CreateAssetAsync(img, Enum.AssetType.Image, …)`.
3. Make the Handle with `CreateMeshPartAsync(Content.fromAssetId(meshId))` and set
   `TextureID = rbxassetid://imageId`.
- An Open Cloud key may upload as the **User**; don't use it for group-game assets.
- A brand-new image can fail at first ("Asset content representation is being generated"), and
  Studio caches that failure for the session. Prove the image is fine with
  `CreateEditableImageAsync(Content.fromAssetId(id))`, save, and have the owner reopen Studio.

## Accessory handles
- When you build an Accessory by hand, leave the Handle's **Color at the default 163,162,165** and
  **Massless = false**. The Studio upload validator rejects anything else ("Avatar Item Category
  Errors", 2026-10-17); CanCollide, CanQuery and CanTouch = false passed.
- Put a `BodyBackAttachment` on the Handle at the body point (mannequin local). Studio adds an
  `AccessoryRigidConstraint` by itself, so no extra weld is needed.
- **To move or replace a worn Handle, never set its CFrame while worn.** It moves the whole
  assembly, anchored mannequin parts included (the UpperTorso and Head drifted, 2026-10-15). Unparent
  the Accessory, set the new Handle's CFrame, move the old Handle's children (attachment,
  RigidConstraint, OriginalSize) onto it, destroy the old one, and parent the Accessory back.
  Afterwards compare each part's CFrame relative to the HumanoidRootPart with its value before.

## Classic shirt and pants
- Template: `ugc/classic_angel_emo/classic_paint.py` (numpy + PIL, ~10 s).
- Canvas is 585×559. Torso faces (x,y,w,h): U(231,8,128,64), F(231,74,128,128),
  D(231,204,128,64), R(165,74,64,128), L(361,74,64,128), B(427,74,128,128). Right arm or leg:
  L(19,355) B(85,355) R(151,355) F(217,355), each 64×128, plus U(217,289) and D(217,485), each
  64×64. Left arm or leg: F(308,355) L(374,355) B(440,355) R(506,355), plus U(308,289) and
  D(308,485). Pants use the same layout, with legs in place of arms.
- Paint on an unrolled wrap panel (torso F|L|B|R = 384 wide, plus leg rows under it) so belts,
  chains and stripes cross face edges, then cut it into faces. Paint at 4× and box-downsample
  premultiplied. Transparent pixels show skin (neck hole, rips).
- Check it on a Blender block avatar (`classic_render.py`) before showing it. Chains and other
  details must read from the front: the owner missed chains that sat only on the hips.
- **Try it in Studio free:** copy the PNG to `ugc_preview` (above) and set
  `Shirt.ShirtTemplate = rbxasset://textures/ugc_preview/x.png`. Give the mannequin skin-colour
  BodyColors so neck holes and rips read.
- **Upload through Creator Hub** (Chrome, logged in): Creations → Avatar items → Classics → Upload
  Asset (`/dashboard/creations/upload?assetType=Shirt`), then Publish: price floor 5 R$, sell in
  Marketplace and Experiences, "Pay and Publish".
  - "Insufficient funds" means the uploader's own balance is short (2026-10-15: blocked at 2 R$).
  - Check the result with `economy.roblox.com/v2/assets/<id>/details`; Studio gets the template id
    with `InsertService:LoadAsset(id)`.
  - Name it like the best sellers: lowercase keywords, up to 50 characters.
  - Typing into a textarea after `ctrl+a Delete` can leave a stray "a". Read the value back.
  - The file input appears only after a native picker would open. Patch
    `HTMLInputElement.prototype.click` to attach the input to the page, then use `file_upload`.
- Classic clothing has no Free Limited option, so it can't be a free points reward. Sell it in game
  instead: the creator gets 30% and the experience owner 40%.

## 2D items (avatar backgrounds)
- Paint with numpy and PIL: template `ugc/bg_angel_sky/bg_paint.py`, about 10 s per 2048² image.
  Clouds are shaded sphere puffs painted back to front into a premultiplied colour and coverage
  buffer. Blur colour ÷ coverage, then composite through the crisp union mask; normalising by the
  crisp mask leaves black outlines.
- Avatar Backgrounds are pilot-only (DevForum, 2026-08): publishing needs an NDA and Plus, and the
  applications are closed. Make designs ready, but don't plan revenue from them yet.

## Status effects for our UGC (glow, VFX, animation)
- **On the catalog item itself:** only painted glow in the texture is free. Real emissive is a closed
  pilot (ID + Roblox Plus, NDA). Particles, lights, sounds and scripts can't ship inside an accessory.
  A rigid accessory has no hand attachment, so a "holdable" is a Waist item that doesn't follow the arm.
- **In our games (owner pick 2026-10-19):** one drop-in folder `ReplicatedStorage.GaxiaCosmetics`
  (Config, Effects, Server + Client Scripts with RunContext Server/Client, `Tools`), so it runs from
  ReplicatedStorage and is shared to every group game as one **Package** (AutoUpdate on).
  - Server reads `Humanoid:GetAppliedDescription():GetAccessories(true)`, sets the character attribute
    `GaxFX = "item:variant,..."`; Client builds the effects locally for every character.
  - Owners (`MarketplaceService:PlayerOwnsAsset`) of an item with `tool` get an in-game Tool from a
    template MeshPart `Tools/<Template>_<variant>`; the slash uses a `toolanim` StringValue "Slash"
    (the default Animate plays it) plus a Trail and `rbxasset://sounds/swordslash.wav`.
  - Use only built-in textures (`rbxasset://textures/particles/sparkles_main.dds`, `smoke_main.dds`)
    so the package needs no uploaded images. Text glyphs (Zzz, ♥) float up via BillboardGui tweens.
  - Attach effects to **body** attachments (direct children of body parts); a recursive
    `FindFirstChild` can land on an accessory Handle's attachment of the same name.
  - Studio preview: a folder attribute `StudioPreview = "a,b"` gives every character those effects in
    Studio Play only (`RunService:IsStudio()`), so the owner can look without owning anything.
- **Blender agents:** pass absolute paths to `run.ps1`; a relative .blend path printed success but
  wrote no renders. Briefs must forbid `python3` in shell pipes too (3 of 6 agents slipped once).

## Flat-card auras and the glb → accessory path (2026-10-20)
- **Rendering-trick auras (approved 2026-10-23): `aura-ugc.md`** (flicker z-fight hearts + GAP003 fallback, inverted
  see-through bubbles, half-flipped crystal wings; no alpha; scripts in `scripts/aura/`).
- An aura is 30-80 double-sided closed sprite cards (4 tris each) on one atlas, Shoulder type on NeckAttachment, built to fit the SLENDER box 6.05 × 3.39 × 2.88.
  - Draw the sprites as SVG and render them with headless Chrome into a transparent atlas. They stay crisp at catalog size.
  - A procedural critic against the refs plateaued at 7-7.5/10 after about 6 rounds. The missing piece was the refs' dense field of about 100 tiny twinkles.
- Getting it into Studio without `asset import`:
  - Upload the atlas as a Decal (resolve the image id) and the .glb as an Open Cloud **Model**. Both are free, group-owned and need no Open Use.
  - Then insert the Model id with `asset insert`: it is owned and clean.
- Fix after the import:
  - The importer sets **DoubleSided=true**. Turn it off: the cards' coplanar backs z-fight.
  - Alpha cards need a SurfaceAppearance on the Handle with ColorMap set to the uploaded image and
    **AlphaMode Transparency**. `script run` can set both.
    - **Overlay** fills the see-through pixels with the part colour.
    - **TextureID alone ignores alpha.** The dilated RGB shows as a square around every sprite.
    - The owner saw this on the live try-on (2026-10-21). A side-by-side test on a dummy against a
      coloured wall confirmed it.
  - Before publishing any card or alpha item, look at it in Studio against a coloured backdrop.
    A numeric fit check can't see squares.
  - Set CastShadow false and Massless.
- Origin:
  - The glTF import keeps the Blender origin when the file has one, but a glb whose geometry is centred lands at 0.
  - Set the Handle attachment to minus the mesh centre from the neck, measured from the build's own extents report.
  - Axis map: Roblox = (-bx, bz, by), a 180° turn, not a mirror.
- Opaque meshes (batch-6 try-on, 2026-10-21): `ugc/upload_tryon.mjs <catalogId>` uploads texture + glb. The importer already set TextureID on a plain MeshPart (no SurfaceAppearance), sizes matched the README bounds exactly and rotation was 0, so the README Handle-local attachment positions worked as they are.
  - Check the fit numerically in Edit: `Humanoid:AddAccessory` makes no weld outside Play, so compute `bodyAtt.WorldCFrame * handleAtt.CFrame:Inverse()` and compare the box to the body part (hat Ymin above the head top, wings Zmin behind the back).
- `AddAccessory` doesn't weld in Edit mode. For a preview, place the Handle at `neckAtt.WorldCFrame * att.CFrame:Inverse()`.
