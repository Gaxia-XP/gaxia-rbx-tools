// A stand-in for the plugin's kit_* ops, for the uikit loop tests (not a test file).
// It lays screen GUIs out with the kit's own predictor and measures world GUIs
// the way the plugin does: anchor = the part + StudsOffsetWorldSpace, pixel or
// stud sizes, TextSize as px (billboards) or studs (SurfaceGuis).
import { encodePng } from "../../lib/studio/png.mjs";
import { checkScreenRoot } from "../../lib/uikit/verify.mjs";
import { faceGeometry } from "../../lib/uikit/components/sign.mjs";

/** ui_picture's answer: nothing but the backdrop, in one tile unless the caller asks for less. */
function emptyView({ width, height, x, y, backdrop, max_width = width, max_height = height }) {
  const [w, h] = [Math.min(width - x, max_width), Math.min(height - y, max_height)];
  const png = encodePng(w, h, Buffer.alloc(w * h * 4, Buffer.from(`${backdrop.slice(1)}FF`, "hex")));
  return { ok: true, format: "png", frames: [{ width: w, height: h, data: png.toString("base64") }], x, y, width: w, height: h, scale: 1, images: { total: 0 } };
}

export class FakeStudio {
  /**
   * @param {object} o
   *   theme: StarterGui's GaxiaKit_Theme; targets: {path: kit_probe answer}; hud: the HUD's spec JSON;
   *   existing: {rootPath: [human edits]} roots already in the place; problem: why no root can be built there; asleep; specs: {rootPath: spec JSON};
   *   inject: [[findings for the 1st kit_check], [for the 2nd], ...]; others: extra world GUI descriptors;
   *   lost: {rootPath: [human edits a retheme can't carry over]}; makers: false for a plugin from before ui convert;
   *   lint: {path: ui_lint's issues there}; picture: what ui_picture answers to its payload
   */
  constructor({ theme = null, targets = {}, hud = null, existing = {}, problem = null, asleep = false, specs = {}, inject = [], others = [], lost = {}, makers = true, lint = {}, picture = emptyView } = {}) {
    Object.assign(this, { theme, targets, hud, existing: { ...existing }, problem, asleep, specs, inject: [...inject], others, lost, makers, lint, picture });
    this.calls = [];
    this.built = new Map();
    this.send = this.send.bind(this);
  }

  /** What stands in the way of these roots, as the plugin says it to kit_probe and to kit_build. */
  inTheWay(roots) {
    if (this.problem) return { error: this.problem };
    const conflicts = [];
    for (const r of roots) {
      const path = `${r.container}.${r.name}`;
      const edits = this.existing[path];
      if (!edits) continue;
      if (r.replace === true || (r.replace === "if-unedited" && edits.length === 0)) continue;
      conflicts.push({ path, edits });
    }
    return { conflicts };
  }

  async send(cmd, p) {
    this.calls.push({ cmd, p });
    switch (cmd) {
      case "kit_probe":
        return {
          theme: this.theme, ...(this.makers && { makers: true }), hud: this.hud,
          targets: (p.adornees ?? []).map((a) => this.targets[a] ?? { path: a, found: false, near: [] }),
          specs: (p.specs ?? []).map((s) => (this.specs[s] ? { path: s, found: true, spec: this.specs[s] } : { path: s, found: false })),
          ...(p.roots && this.inTheWay(p.roots)),
        };
      case "kit_build": {
        const { error, conflicts } = this.inTheWay(p.roots);
        if (error) return { error };
        if (conflicts.length) return { ok: false, conflicts };
        this.theme = p.theme;
        const made = [];
        for (const r of p.roots) {
          const path = `${r.container}.${r.name}`;
          this.built.set(path, r);
          this.existing[path] = [];
          made.push(path);
        }
        return { ok: true, made };
      }
      case "kit_check": {
        if (this.asleep) return { asleep: true };
        // A path is there when it is a service, a root or world GUI this studio holds, or inside or above one.
        const roots = [...this.built.keys(), ...Object.keys(this.existing), ...this.others.map((g) => g.path)];
        const there = (q) => ["StarterGui", "Workspace"].includes(q) || roots.some((r) => r === q || r.startsWith(`${q}.`) || q.startsWith(`${r}.`));
        const missing = (p.paths ?? []).filter((q) => !there(q));
        const screen = [], world = [...this.others];
        // As the plugin: a path lints the ScreenGuis at, under or around it, every world GUI is
        // measured, and `checked` counts what is at or under the paths.
        const at = (q, s) => q === s || q.startsWith(`${s}.`);
        let checked = 0;
        for (const [path, r] of this.built) {
          const isScreen = r.nodes[0].class === "ScreenGui";
          if (isScreen && p.paths && !p.paths.some((q) => at(path, q) || at(q, path))) continue;
          checked += r.nodes.filter((n) => !p.paths || p.paths.some((q) => at(`${r.container}.${n.id}`, q))).length;
          if (isScreen) {
            for (const i of checkScreenRoot(r.nodes)) screen.push({ code: i.code, path: `${r.container}.${i.id}`, screens: i.screens, detail: i.detail });
          } else world.push(this.measure(r));
        }
        return { asleep: false, screen: [...screen, ...(this.inject.shift() ?? [])], world, checked, missing };
      }
      case "kit_retheme": {
        const r = p.root;
        const path = `${r.container}.${r.name}`;
        this.built.set(path, r);
        this.theme = this.theme ?? p.theme;
        return { ok: true, made: [path], kept: this.existing[path] ?? [], lost: this.lost[path] ?? [] };
      }
      case "ui_lint": {
        // As the plugin: the first 60, and all of them counted.
        const issues = this.lint[p.path] ?? [];
        const counts = {};
        for (const { issue } of issues) counts[issue] = (counts[issue] ?? 0) + 1;
        return { ok: true, checked: 1, issues: issues.slice(0, 60), counts };
      }
      case "ui_picture":
        return this.picture(p);
      default:
        return { error: `unknown command ${cmd}` };
    }
  }

  /** A world GUI as the plugin reports it. */
  measure(r) {
    const root = r.nodes[0];
    const target = Object.values(this.targets).find((t) => t.attach === r.container);
    const path = `${r.container}.${r.name}`;
    const texts = r.nodes.filter((n) => n.props.TextSize).map((n) => ({ path: `${r.container}.${n.id}`, size: n.props.TextSize }));
    if (root.class === "BillboardGui") {
      const o = root.props.StudsOffsetWorldSpace;
      return {
        path, class: "BillboardGui", anchor: [target.pos[0] + o[0], target.pos[1] + o[1], target.pos[2] + o[2]],
        px: [root.props.Size[1], root.props.Size[3]], sizeOffset: root.props.SizeOffset, maxDistance: root.props.MaxDistance,
        far: root.props.MaxDistance, alwaysOnTop: root.props.AlwaysOnTop, texts: texts.map((t) => ({ path: t.path, px: t.size })),
        input: { has: false }, kit: true,
      };
    }
    const g = faceGeometry(target, root.props.Face);
    return {
      path, class: "SurfaceGui", anchor: g.centre, normal: g.normal, corners: g.corners, maxDistance: root.props.MaxDistance,
      far: root.props.MaxDistance / 4, alwaysOnTop: false, texts: texts.map((t) => ({ path: t.path, studs: t.size / root.props.PixelsPerStud })),
      input: { has: false }, kit: true,
    };
  }
}
