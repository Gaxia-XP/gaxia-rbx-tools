// hidden_host and no_visual_parts (security-02): the judge's rules that walk
// the whole tree. The lure-shaped trees copy only the structure of two Creator
// Store lures (a sky effect, or an effect under a union, carrying a folder,
// scripts and a GUI); every name and string here is our own and harmless.
import { test } from "node:test";
import assert from "node:assert/strict";
import { excerptOf, judge, judgeSync } from "../../lib/luau/vet.mjs";
import { runAssetInsert, runAssetScan } from "../../lib/assets/asset-vet.mjs";
import { runKitAudit } from "../../lib/assets/kit-audit.mjs";
import { INTENTS, translate } from "../../lib/actions.mjs";
import { TOOLS } from "../../tools.mjs";

// Collector-shaped nodes from [class, name, parentIndex?, extra?] rows (1-based, in order).
const tree = (rows) => rows.map(([cls, name, parent, extra], k) => ({
  i: k + 1, class: cls, name, ...(parent ? { parent_i: parent } : {}), ...extra,
}));
const src = (source) => ({ source });
const hosts = (r) => r.findings.filter((f) => f.rule === "hidden_host");
const serious = (r) => r.findings.filter((f) => f.severity === "critical" || f.severity === "high");

// A harmless line of code, stored backwards in an attribute (reversed_code reads it).
const BACKWARDS = Array.from('print(game:GetService("Lighting").ClockTime)').reverse().join("");

// The lure's shape under `top`: an effect that holds a folder with a script,
// which holds a GUI whose box holds a LocalScript holding a constraint with the
// reversed string. Rows after the first `lead` rows.
function lure(lead, top) {
  const e = lead.length + 1;
  return tree([
    ...lead,
    ["SunRaysEffect", "Extras", top, { attributes: { Owner: "Example", Build: "1.0" } }],
    ["Folder", "Bits", e],
    ["Script", "Loader", e + 1, src('print("loaded")\n')],
    ["ScreenGui", "Panel", e + 2],
    ["TextBox", "Box", e + 3, { props: { Text: "", PlaceholderText: "Type here" } }],
    ["LocalScript", "Client", e + 4, src('print("client")\n')],
    ["PlaneConstraint", "Plane", e + 5, { attributes: { a: BACKWARDS } }],
  ]);
}

// ── the lure shapes ──────────────────────────────────────────────────────────

test("(a) Sky > SunRaysEffect > Folder > Script > ScreenGui > ... : reject, one critical hidden_host at the effect", () => {
  const r = judgeSync(lure([["Sky", "Sky"]], 1));
  assert.equal(r.verdict, "reject");
  const h = hosts(r);
  assert.equal(h.length, 1, JSON.stringify(h));
  assert.equal(h[0].severity, "critical");
  assert.equal(h[0].path, "Sky.Extras");
  // the GUI hosts its own LocalScript, so the GUI is what is listed
  assert.equal(h[0].excerpt, "SunRaysEffect holds 3 carriers");
  assert.deepEqual(h[0].contains, ['Folder "Bits"', 'Script "Loader"', 'ScreenGui "Panel"']);
  assert.match(h[0].why, /its author hid something in it/);
  assert.match(h[0].fix, /reject the asset/);
  const reversed = r.findings.filter((f) => f.rule === "reversed_code");
  assert.equal(reversed.length, 1);
  assert.equal(reversed[0].path, "Sky.Extras.Bits.Loader.Panel.Box.Client.Plane");
});

test("(a) with the GUI beside the folder: contains lists the Folder and the ScreenGui", () => {
  const nodes = tree([
    ["Sky", "Sky"],
    ["SunRaysEffect", "Extras", 1],
    ["Folder", "Bits", 2],
    ["Script", "Loader", 3, src("print(1)\n")],
    ["ScreenGui", "Panel", 2],
    ["TextBox", "Box", 5],
    ["LocalScript", "Client", 6, src("print(2)\n")],
    ["PlaneConstraint", "Plane", 7, { attributes: { a: BACKWARDS } }],
  ]);
  const r = judgeSync(nodes);
  assert.equal(r.verdict, "reject");
  const h = hosts(r);
  assert.equal(h.length, 1);
  assert.ok(h[0].contains.includes('Folder "Bits"') && h[0].contains.includes('ScreenGui "Panel"'), JSON.stringify(h[0].contains));
  assert.ok(r.findings.some((f) => f.rule === "reversed_code"));
});

test("(b) the same tree under a UnionOperation: critical at the effect", () => {
  const r = judgeSync(lure([["Model", "Bench"], ["UnionOperation", "Union", 1], ["UnionOperation", "Union", 1]], 2));
  assert.equal(r.verdict, "reject");
  const h = hosts(r);
  assert.equal(h.length, 1);
  assert.equal(h[0].severity, "critical");
  assert.equal(h[0].path, "Bench.Union.Extras");
});

test("(c) alone: an effect under a part, or under the sky, with any child is critical", () => {
  for (const [lead, path] of [
    [[["Model", "Bench"], ["UnionOperation", "Seat", 1]], "Bench.Seat.Glow"],
    [[["Part", "Rock"]], "Rock.Glow"],
    [[["Sky", "Sky"]], "Sky.Glow"],
    [[["Part", "Pad"], ["Attachment", "Spot", 1]], "Pad.Spot.Glow"],
  ]) {
    const top = lead.length;
    const r = judgeSync(tree([...lead, ["BloomEffect", "Glow", top], ["StringValue", "Note", top + 1, { props: { Value: "hello" } }]]));
    const h = hosts(r);
    assert.equal(h.length, 1, path);
    assert.equal(h[0].severity, "critical", path);
    assert.equal(h[0].path, path);
    assert.deepEqual(h[0].contains, ['StringValue "Note"'], path);
    assert.equal(r.verdict, "reject", path);
  }
  // where an effect can sit (the asset's top, a folder) a child is not rule (c)
  for (const lead of [[], [["Folder", "Lighting"]]]) {
    const top = lead.length || undefined;
    const r = judgeSync(tree([...lead, ["BloomEffect", "Glow", top], ["StringValue", "Note", lead.length + 1]]));
    assert.deepEqual(hosts(r), []);
  }
});

test("(b) alone: a script that has its own scripts or GUIs under a non-hosting instance is critical", () => {
  for (const inner of [["LocalScript", "Inner", 3, src("print(2)\n")], ["BillboardGui", "Tag", 3]]) {
    const r = judgeSync(tree([["Part", "Speaker"], ["Sound", "Hum", 1], ["Script", "Outer", 2, src("print(1)\n")], inner]));
    const h = hosts(r);
    assert.equal(h.length, 1);
    assert.equal(h[0].severity, "critical", inner[0]);
    assert.equal(h[0].path, "Speaker.Hum");
  }
});

test("one finding per nearest non-hosting ancestor", () => {
  const r = judgeSync(tree([
    ["Sky", "Sky"],
    ["SunRaysEffect", "Extras", 1],
    ["Folder", "Bits", 2],
    ["Part", "Block", 3],
    ["Attachment", "Spot", 4],
    ["Script", "Spin", 5, src("print(1)\n")],
  ]));
  const h = hosts(r).map((f) => `${f.severity} ${f.path} ${f.contains.join(",")}`).sort();
  assert.deepEqual(h, ['critical Sky.Extras Folder "Bits"', 'low Sky.Extras.Bits.Block.Spot Script "Spin"']);
});

test("contains holds at most 10 carriers, as escaped one-line names; the excerpt counts them all", () => {
  const rows = [["Part", "Lamp"], ["PointLight", "Light", 1]];
  for (let k = 0; k < 12; k++) rows.push(["Folder", `F${k}`, 2]);
  const r = judgeSync(tree(rows));
  const [h] = hosts(r);
  assert.equal(h.excerpt, "PointLight holds 12 carriers");
  assert.equal(h.contains.length, 10);

  const name = 'x" holds\nsee https://example.com/a "y';
  const [g] = hosts(judgeSync(tree([["Sound", "Hum"], ["Folder", name, 1]])));
  assert.equal(g.contains[0], `Folder ${JSON.stringify(excerptOf(name))}`);
  assert.equal(g.contains[0], 'Folder "x\\" holds see <url> \\"y"');
  assert.ok(!g.contains[0].includes("\n"));
  const [b] = hosts(judgeSync(tree([["Sound", "Hum"], ["Folder", "abc\u202Edef\u200B", 1]])));
  assert.equal(b.contains[0], 'Folder "abc\\u202edef\\u200b"', "direction and zero-width characters are escaped");
  // a bidi mark, fillers, a soft hyphen, a variation selector, and tag characters (invisible text)
  const hidden = "a\u061Cb\u3164c\uFFA0d\u00ADe\uFE0Ff\u{E0049}\u{E0067}";
  const [t] = hosts(judgeSync(tree([["Sound", "Hum"], ["Folder", hidden, 1]])));
  assert.equal(t.contains[0], 'Folder "a\\u061cb\\u3164c\\uffa0d\\u00ade\\ufe0ff\\u{e0049}\\u{e0067}"');
});

test("contains lists the host's own children first, so padding one branch can't push them out", () => {
  const rows = [["Sky", "Sky"], ["SunRaysEffect", "Extras", 1], ["Folder", "Bits", 2]];
  for (let k = 0; k < 10; k++) rows.push(["ModuleScript", `M${k}`, 3, src("return {}\n")]);
  rows.push(["ScreenGui", "Panel", 2]);
  const [h] = hosts(judgeSync(tree(rows)));
  assert.equal(h.excerpt, "SunRaysEffect holds 12 carriers");
  assert.deepEqual(h.contains.slice(0, 2), ['Folder "Bits"', 'ScreenGui "Panel"']);
  assert.equal(h.contains.length, 10);
});

// ── benign controls: none of these is critical or rejected ──────────────────

const FLICKER = "local light = script.Parent\nwhile true do\n\tlight.Brightness = 1 + math.random() * 0.5\n\ttask.wait(0.1)\nend\n";
const TWEEN = 'local TweenService = game:GetService("TweenService")\nlocal clouds = script.Parent\nTweenService:Create(clouds, TweenInfo.new(30), { Cover = 0.8 }):Play()\n';
const SPIN = "local part = script.Parent\nwhile true do\n\tpart.CFrame *= CFrame.Angles(0, math.rad(1), 0)\n\ttask.wait()\nend\n";

test("benign: Part > PointLight > Script (flicker) is low only", () => {
  const r = judgeSync(tree([["Part", "Torch"], ["PointLight", "Light", 1], ["Script", "Flicker", 2, src(FLICKER)]]));
  const h = hosts(r);
  assert.equal(h.length, 1);
  assert.equal(h[0].severity, "low");
  assert.equal(h[0].path, "Torch.Light");
  assert.match(h[0].why, /lone script under a PointLight/);
  assert.match(h[0].fix, /strip removed the script/);
  assert.deepEqual(serious(r), []);
  assert.equal(r.verdict, "clean");
});

test("benign: Clouds > Script (tween its parent) is low only", () => {
  const r = judgeSync(tree([["Clouds", "Clouds"], ["Script", "Drift", 1, src(TWEEN)]]));
  assert.deepEqual(hosts(r).map((f) => f.severity), ["low"]);
  assert.deepEqual(serious(r), []);
  assert.equal(r.verdict, "clean");
});

test("benign: Model > UnionOperation > Script (spin) has no hidden_host", () => {
  const r = judgeSync(tree([["Model", "Fan"], ["UnionOperation", "Blades", 1], ["Script", "Spin", 2, src(SPIN)]]));
  assert.deepEqual(hosts(r), []);
  assert.equal(r.verdict, "clean");
});

test("benign: Attachment > ParticleEmitter with no script, and a plain lighting pack, give nothing", () => {
  const emitter = judgeSync(tree([["Part", "Torch"], ["Attachment", "Tip", 1], ["ParticleEmitter", "Sparks", 2]]));
  assert.deepEqual(emitter.findings, []);
  const pack = judgeSync(tree([["Folder", "Lighting"], ["Sky", "Sky", 1], ["Atmosphere", "Atmosphere", 1], ["BloomEffect", "Bloom", 1]]));
  assert.deepEqual(pack.findings, []);
  assert.equal(pack.verdict, "clean");
});

// "severity path" for each hidden_host, and the verdict
const outcome = (rows) => {
  const r = judgeSync(tree(rows));
  return [r.verdict, ...hosts(r).map((f) => `${f.severity} ${f.path}`)];
};
const CODE = src("print(1)\n");

test("benign: an attachment's billboard or folder of emitters is VFX; code or a GUI under it is high (read it), never critical", () => {
  const billboard = judgeSync(tree([["Part", "Head"], ["Attachment", "Above", 1], ["BillboardGui", "Tag", 2], ["Frame", "Card", 3], ["TextLabel", "Name", 4]]));
  assert.deepEqual(hosts(billboard), []);
  const folder = judgeSync(tree([["Part", "Hit"], ["Attachment", "At", 1], ["Folder", "Burst", 2], ["ParticleEmitter", "A", 3], ["ParticleEmitter", "B", 3]]));
  assert.deepEqual(hosts(folder), []);
  const coded = judgeSync(tree([["Part", "Hit"], ["Attachment", "At", 1], ["Folder", "Burst", 2], ["Script", "Go", 3, CODE]]));
  assert.deepEqual(hosts(coded).map((f) => `${f.severity} ${f.path}`), ["high Hit.At"]);
  assert.equal(coded.verdict, "review");
  assert.match(hosts(coded)[0].fix, /read what it holds/);
  assert.deepEqual(outcome([["Part", "Hit"], ["Attachment", "At", 1], ["ScreenGui", "Panel", 2]]), ["review", "high Hit.At"]);
  assert.deepEqual(outcome([["Part", "Hit"], ["Attachment", "At", 1], ["Model", "Ring", 2]]), ["review", "high Hit.At"], "a Model is no VFX folder");
  assert.deepEqual(outcome([["MeshPart", "Body"], ["Bone", "Root", 1], ["Bone", "Arm", 2], ["Folder", "F", 3], ["Script", "S", 4, CODE]]), ["review", "high Body.Root.Arm"]);
});

// ── review findings: false positives on real free-model shapes ──────────────

test("a prompt on an attachment hosts its handler, and a billboard its own scripts: clean, as on the part", () => {
  const giver = (lead) => [["Model", "Shop"], ["Part", "Counter", 1], ...lead,
    ["ProximityPrompt", "Prompt", lead.length + 2], ["Script", "Giver", lead.length + 3, CODE], ["ScreenGui", "Menu", lead.length + 4], ["LocalScript", "Open", lead.length + 5, CODE]];
  assert.deepEqual(outcome(giver([])), ["clean"]);
  assert.deepEqual(outcome(giver([["Attachment", "PromptAt", 2]])), ["clean"]);
  const tag = [["Part", "Head"], ["Attachment", "Above", 1], ["BillboardGui", "Tag", 2], ["TextLabel", "Name", 3], ["Script", "SetName", 3, CODE]];
  assert.deepEqual(outcome(tag), ["clean"]);
  // a prompt hosts nothing where it can't work: under the sky it is still the sky's
  assert.deepEqual(outcome([["Sky", "Sky"], ["ProximityPrompt", "Prompt", 1], ["Folder", "F", 2], ["Script", "S", 3, CODE]]), ["reject", "critical Sky"]);
});

test("a script with only its modules below it is low, under an attachment or a texture", () => {
  assert.deepEqual(outcome([["Tool", "Blaster"], ["Part", "Handle", 1], ["Attachment", "Muzzle", 2], ["Script", "Emit", 3, CODE], ["ModuleScript", "Settings", 4, src("return {}\n")]]),
    ["clean", "low Blaster.Handle.Muzzle"]);
  assert.deepEqual(outcome([["Part", "Water"], ["Texture", "Surface", 1], ["Script", "Animate", 2, CODE], ["ModuleScript", "Frames", 3, src("return {}\n")]]),
    ["clean", "low Water.Surface"]);
  assert.deepEqual(outcome([["Folder", "Effects"], ["Attachment", "Slash", 1], ["ModuleScript", "Emit", 2, src("return {}\n")], ["ModuleScript", "Util", 3, src("return {}\n")]]),
    ["clean", "low Effects.Slash"]);
  // a script carrying a runnable script or a GUI is still the nested chain
  assert.deepEqual(outcome([["Part", "Water"], ["Texture", "Surface", 1], ["Script", "Animate", 2, CODE], ["LocalScript", "Client", 3, CODE]]),
    ["reject", "critical Water.Surface"]);
});

test("a script under an inner host is that host's: it doesn't make an attachment's folder or model critical", () => {
  assert.deepEqual(outcome([["Part", "Fx"], ["Attachment", "A", 1], ["ParticleEmitter", "P1", 2], ["Script", "Emit", 3, CODE]]), ["clean", "low Fx.A.P1"]);
  assert.deepEqual(outcome([["Part", "Fx"], ["Attachment", "A", 1], ["Folder", "Burst", 2], ["ParticleEmitter", "P1", 3], ["Script", "Emit", 4, CODE]]), ["clean", "low Fx.A.Burst.P1"]);
});

test("a value or an emitter may hold data and setups; a container there with code or a GUI is critical", () => {
  for (const rows of [
    [["Folder", "Items"], ["StringValue", "Sword", 1], ["Folder", "Stats", 2], ["NumberValue", "Damage", 3]],
    [["Folder", "Items"], ["IntValue", "Sword", 1], ["Tool", "Sword", 2], ["Part", "Handle", 3]],
    [["Model", "Plane"], ["ObjectValue", "Settings", 1], ["Folder", "Engine", 2], ["NumberValue", "Thrust", 3]],
    [["Part", "Pad"], ["Attachment", "At", 1], ["ParticleEmitter", "Dust", 2], ["Configuration", "Config", 3], ["NumberValue", "EmitCount", 4]],
  ]) assert.deepEqual(outcome(rows), ["clean"], rows.map((r) => r[0]).join(">"));
  assert.deepEqual(outcome([["Folder", "Items"], ["IntValue", "Sword", 1], ["Folder", "F", 2], ["Script", "S", 3, CODE]]), ["reject", "critical Items.Sword"]);
  assert.deepEqual(outcome([["Folder", "Items"], ["IntValue", "Sword", 1], ["Tool", "T", 2], ["ScreenGui", "G", 3]]), ["reject", "critical Items.Sword"]);
  assert.deepEqual(outcome([["Part", "Torch"], ["Fire", "Flame", 1], ["ScreenGui", "G", 2]]), ["reject", "critical Torch.Flame"]);
});

test("(c): effects tidied into each other, or one lone script, under the sky or a part are not critical; data is", () => {
  assert.deepEqual(outcome([["Folder", "Lighting"], ["Sky", "Sky", 1], ["ColorCorrectionEffect", "Tint", 2], ["BloomEffect", "Glow", 3]]), ["clean"]);
  assert.deepEqual(outcome([["Part", "SkyBrick"], ["Sky", "Sky", 1], ["Script", "Move", 2, CODE]]), ["clean", "low SkyBrick.Sky"]);
  assert.deepEqual(outcome([["Part", "Cloud"], ["Clouds", "Clouds", 1], ["Script", "Drift", 2, src(TWEEN)]]), ["clean", "low Cloud.Clouds"]);
  assert.deepEqual(outcome([["Part", "Zone"], ["ColorCorrectionEffect", "Tint", 1], ["NumberValue", "Target", 2]]), ["reject", "critical Zone.Tint"]);
  assert.deepEqual(outcome([["Part", "Rock"], ["SunRaysEffect", "Rays", 1], ["Script", "A", 2, CODE], ["Script", "B", 2, CODE]]), ["reject", "critical Rock.Rays"]);
});

// ── review findings: evasions ───────────────────────────────────────────────

test("Configuration, Accessory, Accoutrement, Hat and HopperBin are containers like a Folder", () => {
  for (const cls of ["Folder", "Configuration", "Accessory", "Accoutrement", "Hat", "HopperBin"]) {
    assert.deepEqual(outcome([["Part", "Lamp"], ["PointLight", "Glow", 1], [cls, "Settings", 2], ["Script", "S", 3, CODE]]), ["reject", "critical Lamp.Glow"], cls);
  }
  assert.deepEqual(outcome([["Folder", "Pack"], ["SunRaysEffect", "Rays", 1], ["Configuration", "Settings", 2], ["Script", "S", 3, CODE]]), ["reject", "critical Pack.Rays"]);
  assert.deepEqual(outcome([["Part", "Pad"], ["Attachment", "At", 1], ["Configuration", "Settings", 2], ["Script", "S", 3, CODE]]), ["review", "high Pad.At"]);
});

test("(c) looks through folders and models: an effect still can't render with a part above it", () => {
  assert.deepEqual(outcome([["Part", "Rock"], ["BloomEffect", "Glow", 1], ["StringValue", "Note", 2]]), ["reject", "critical Rock.Glow"]);
  assert.deepEqual(outcome([["Part", "Rock"], ["Folder", "Fx", 1], ["BloomEffect", "Glow", 2], ["StringValue", "Note", 3]]), ["reject", "critical Rock.Fx.Glow"]);
  assert.deepEqual(outcome([["Part", "Rock"], ["Model", "Fx", 1], ["Folder", "In", 2], ["BloomEffect", "Glow", 3], ["StringValue", "Note", 4]]), ["reject", "critical Rock.Fx.In.Glow"]);
  // one Model between the part and the effect changes nothing for a lone script either
  assert.deepEqual(outcome([["Part", "Rock"], ["SunRaysEffect", "Rays", 1], ["Script", "S", 2, CODE]]), ["clean", "low Rock.Rays"]);
  assert.deepEqual(outcome([["Part", "Rock"], ["Model", "Fx", 1], ["SunRaysEffect", "Rays", 2], ["Script", "S", 3, CODE]]), ["clean", "low Rock.Fx.Rays"]);
  // the lighting pack: folders and models with no part above them
  assert.deepEqual(outcome([["Model", "Pack"], ["Folder", "Fx", 1], ["BloomEffect", "Glow", 2], ["StringValue", "Note", 3]]), ["clean"]);
});

test("an attachment anchors only on a part or a bone: elsewhere it is no VFX exemption", () => {
  for (const [up, path] of [["Sky", "Up.At"], ["PointLight", "Up.At"], ["StringValue", "Up.At"], ["Sound", "Up.At"]]) {
    assert.deepEqual(outcome([[up, "Up"], ["Attachment", "At", 1], ["Folder", "F", 2]]), ["reject", `critical ${path}`], up);
    assert.deepEqual(outcome([[up, "Up"], ["Attachment", "At", 1], ["BillboardGui", "Tag", 2]]), ["reject", `critical ${path}`], up);
  }
});

test("SurfaceAppearance, Highlight and the BodyMover family can't host behaviour either", () => {
  for (const cls of ["SurfaceAppearance", "Highlight", "BodyVelocity", "BodyGyro", "BodyPosition", "BodyForce", "BodyAngularVelocity", "BodyThrust", "RocketPropulsion"]) {
    assert.deepEqual(outcome([["MeshPart", "Body"], [cls, "X", 1], ["Folder", "F", 2], ["Script", "S", 3, CODE]]), ["reject", "critical Body.X"], cls);
  }
});

// ── intent and no_visual_parts ───────────────────────────────────────────────

const SCRIPT_ONLY = () => tree([["Model", "Crate"], ["Script", "Main", 1, src("print(1)\n")]]);
const visual = (r) => r.findings.filter((f) => f.rule === "no_visual_parts");

test("intent prop: scripts and no parts is a high no_visual_parts, so the verdict is review", () => {
  const r = judgeSync(SCRIPT_ONLY(), { intent: "prop" });
  assert.deepEqual(visual(r).map((f) => `${f.severity} ${f.path}`), ["high Crate"]);
  assert.match(visual(r)[0].fix, /reject it as a prop/);
  assert.equal(r.verdict, "review");
});

test("intent lighting (or none) gives a low no_visual_parts; anything visual, or no script, gives none", () => {
  for (const opts of [{ intent: "lighting" }, { intent: "any" }, {}]) {
    const r = judgeSync(SCRIPT_ONLY(), opts);
    assert.deepEqual(visual(r).map((f) => f.severity), ["low"], JSON.stringify(opts));
    assert.equal(r.verdict, "clean");
  }
  for (const cls of ["Part", "MeshPart", "UnionOperation", "Decal", "Texture", "SurfaceAppearance"]) {
    assert.deepEqual(visual(judgeSync([...SCRIPT_ONLY(), { i: 3, parent_i: 1, class: cls, name: "Look" }], { intent: "prop" })), [], cls);
  }
  assert.deepEqual(visual(judgeSync(tree([["Model", "Empty"], ["Folder", "F", 1]]), { intent: "prop" })), []);
  assert.deepEqual(visual(judgeSync({ nodes: SCRIPT_ONLY(), partial: true }, { intent: "prop" })), [], "a page of a scan is not the whole asset");
});

test("intent reaches the judge in its worker", async () => {
  const r = await judge(SCRIPT_ONLY(), { intent: "prop" });
  assert.deepEqual(visual(r).map((f) => f.severity), ["high"]);
  const lure2 = await judge(lure([["Sky", "Sky"]], 1));
  assert.equal(hosts(lure2)[0].severity, "critical");
});

// A fake Studio for insert, scan and kit_audit.
function studio({ insertNodes, pages }) {
  const calls = [];
  const send = async (command, payload) => {
    calls.push({ command, payload });
    if (command === "asset_insert") {
      return { ok: true, asset_id: 5, via: "GetObjects", owned: false, scripts: "strip", placed: "target", container: "Workspace", target: "Workspace",
        token: "T", inserted: ["Workspace.Crate"], release: false, collect: { root: "Workspace", nodes: insertNodes } };
    }
    if (command === "asset_release") return { ok: true, roots: ["Workspace.Crate"] };
    if (command === "asset_collect") return pages[payload.cursor ?? 1];
    if (command === "plugin_info") return { version: "test", place_id: 0, creator_id: 1, creator_type: "User" };
    return { error: `unexpected ${command}` };
  };
  return { send, calls };
}

test("intent reaches the judge from asset insert", async () => {
  const s = studio({ insertNodes: SCRIPT_ONLY() });
  const prop = await runAssetInsert(translate("asset", { action: "insert", asset_id: 5, intent: "prop" }).args, s);
  assert.equal(prop.verdict, "review");
  assert.deepEqual(visual(prop).map((f) => f.severity), ["high"]);
  const any = await runAssetInsert(translate("asset", { action: "insert", asset_id: 5 }).args, s);
  assert.equal(any.verdict, "clean");
  assert.deepEqual(visual(any).map((f) => f.severity), ["low"]);
  assert.ok(s.calls.filter((c) => c.command === "asset_insert").every((c) => !("intent" in c.payload)), "intent stays on the server");
});

test("intent reaches the judge from asset scan; a paged scan leaves no_visual_parts out", async () => {
  const whole = { 1: { ok: true, root: "Workspace.Crate", total: 2, nodes: SCRIPT_ONLY() } };
  const r = await runAssetScan(translate("asset", { action: "scan", path: "Workspace.Crate", intent: "prop" }).args, studio({ pages: whole }));
  assert.equal(r.verdict, "review");
  assert.deepEqual(visual(r).map((f) => f.severity), ["high"]);
  const paged = {
    1: { ok: true, root: "Workspace.Crate", total: 3, cursor: 3, mark: "m2", nodes: SCRIPT_ONLY() },
    3: { ok: true, root: "Workspace.Crate", total: 3, nodes: [{ i: 3, parent_i: 1, base: "Workspace.Crate", class: "Part", name: "Lid" }] },
  };
  const first = await runAssetScan({ path: "Workspace.Crate", intent: "prop" }, studio({ pages: paged }));
  assert.deepEqual(visual(first), []);
  const lureScan = await runAssetScan({ path: "Workspace.Sky" }, studio({ pages: { 1: { ok: true, root: "Workspace.Sky", total: 8, nodes: lure([["Sky", "Sky"]], 1) } } }));
  assert.equal(lureScan.verdict, "reject");
  assert.deepEqual(hosts(lureScan)[0].contains.slice(0, 2), ['Folder "Bits"', 'Script "Loader"']);
});

test("a paged scan is at most review on its last page too; kit_audit judges the pages as one", async () => {
  // the lure split after the effect, without its reversed string: no page alone
  // shows the host and what it holds
  const nodes = lure([["Sky", "Sky"]], 1).map(({ attributes, ...n }) => n);
  const pages = {
    1: { ok: true, root: "Workspace.Sky", total: nodes.length, cursor: 3, mark: "m2", nodes: nodes.slice(0, 2) },
    3: { ok: true, root: "Workspace.Sky", total: nodes.length, nodes: [{ ...nodes[2], base: "Workspace.Sky.Extras" }, ...nodes.slice(3)] },
  };
  const s = studio({ pages });
  const first = await runAssetScan({ path: "Workspace.Sky" }, s);
  assert.deepEqual([first.verdict, first.page_verdict, first.complete], ["review", "clean", false]);
  const last = await runAssetScan({ path: "Workspace.Sky", cursor: first.cursor }, s);
  assert.deepEqual(hosts(last), [], "no page sees the host and its carriers together");
  assert.deepEqual([last.verdict, last.page_verdict, last.complete], ["review", "clean", true]);
  assert.match(last.note, /hidden_host and no_visual_parts see one page at a time/);
  assert.match(last.note, /asset kit_audit/);
  const audit = await runKitAudit({ path: "Workspace.Sky" }, { send: s.send, env: {} });
  assert.equal(audit.complete, true);
  assert.equal(audit.verdict, "reject");
  assert.deepEqual(audit.sections.obfuscation.items.filter((it) => it.rule === "hidden_host").map((it) => `${it.severity} ${it.path}`), ["critical Workspace.Sky.Extras"]);
  // a whole subtree in one page is judged as before
  const whole = await runAssetScan({ path: "Workspace.Sky" }, studio({ pages: { 1: { ok: true, root: "Workspace.Sky", total: nodes.length, nodes } } }));
  assert.deepEqual([whole.verdict, whole.page_verdict, whole.note], ["reject", undefined, undefined]);
});

test("kit_audit: hidden_host is under obfuscation with its contains, no_visual_parts under structure", async () => {
  const nodes = lure([["Sky", "Sky"]], 1);
  const pages = { 1: { ok: true, root: "ServerStorage.Kit", total: nodes.length, nodes } };
  const r = await runKitAudit(translate("asset", { action: "kit_audit", path: "ServerStorage.Kit", intent: "prop" }).args, { send: studio({ pages }).send, env: {} });
  assert.equal(r.verdict, "reject");
  const hidden = r.sections.obfuscation.items.filter((it) => it.rule === "hidden_host");
  assert.equal(hidden.length, 1);
  assert.equal(hidden[0].severity, "critical");
  assert.equal(hidden[0].path, "ServerStorage.Kit.Extras");
  assert.ok(hidden[0].contains.includes('ScreenGui "Panel"'));
  assert.deepEqual(r.sections.structure.items.filter((it) => it.rule === "no_visual_parts").map((it) => it.severity), ["high"]);
});

test("the asset tool takes intent on insert, scan and kit_audit; a bad one fails before Studio", () => {
  const schema = TOOLS.find((t) => t.name === "asset").inputSchema.properties.intent;
  assert.deepEqual(schema.enum, INTENTS);
  assert.ok(!schema.description.includes("\n"));
  assert.equal(translate("asset", { action: "insert", asset_id: 5, intent: "lighting" }).args.intent, "lighting");
  assert.equal(translate("asset", { action: "scan", path: "Workspace.A", intent: "vfx" }).args.intent, "vfx");
  assert.equal(translate("asset", { action: "kit_audit", path: "Workspace.A", intent: "ui" }).args.intent, "ui");
  assert.equal(translate("asset", { action: "scan", path: "Workspace.A" }).args.intent, undefined);
  for (const act of ["insert", "scan", "kit_audit"]) {
    const t = translate("asset", { action: act, asset_id: 5, path: "Workspace.A", intent: "car" });
    assert.equal(t.kind, "error");
    assert.match(t.error, new RegExp(`asset ${act}: intent must be one of prop, ui, lighting, vfx, audio, any`));
  }
});
