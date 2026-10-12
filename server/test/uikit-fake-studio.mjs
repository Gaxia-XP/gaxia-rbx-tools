// A stand-in for the plugin's kit_* ops, for the uikit loop tests (not a test file).
// It lays screen GUIs out with the kit's own predictor and measures world GUIs
// the way the plugin does: anchor = the part + StudsOffsetWorldSpace, pixel or
// stud sizes, TextSize as px (billboards) or studs (SurfaceGuis).
import { checkScreenRoot } from "../lib/uikit/verify.mjs";
import { faceGeometry } from "../lib/uikit/components/sign.mjs";
import { layout } from "../lib/uikit/layout.mjs";

export class FakeStudio {
  /**
   * @param {object} o
   *   theme: StarterGui's GaxiaKit_Theme; targets: {path: kit_probe answer}; hud: the HUD's spec JSON;
   *   existing: {rootPath: [human edits]} roots already in the place; asleep; specs: {rootPath: spec JSON};
   *   inject: [[findings for the 1st kit_check], [for the 2nd], ...]; others: extra world GUI descriptors;
   *   lost: {rootPath: [human edits a retheme can't carry over]}
   */
  constructor({ theme = null, targets = {}, hud = null, existing = {}, asleep = false, specs = {}, inject = [], others = [], lost = {} } = {}) {
    Object.assign(this, { theme, targets, hud, existing: { ...existing }, asleep, specs, inject: [...inject], others, lost });
    this.calls = [];
    this.built = new Map();
    this.send = this.send.bind(this);
  }

  async send(cmd, p) {
    this.calls.push({ cmd, p });
    switch (cmd) {
      case "kit_probe":
        return {
          theme: this.theme, hud: this.hud,
          targets: (p.adornees ?? []).map((a) => this.targets[a] ?? { path: a, found: false, near: [] }),
          specs: (p.specs ?? []).map((s) => (this.specs[s] ? { path: s, found: true, spec: this.specs[s] } : { path: s, found: false })),
        };
      case "kit_build": {
        const conflicts = [];
        for (const r of p.roots) {
          const path = `${r.container}.${r.name}`;
          const edits = this.existing[path];
          if (!edits) continue;
          if (r.replace === true || (r.replace === "if-unedited" && edits.length === 0)) continue;
          conflicts.push({ path, edits });
        }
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
      const [sx, ox, sy, oy] = root.props.Size;
      // In studs, a scaled text is its box's share of the billboard's height, as the plugin measures it (100 px per stud here).
      const boxes = sx || sy ? layout(r.nodes, { w: sx * 100, h: sy * 100 }).rects : null;
      const scaled = boxes ? r.nodes.filter((n) => n.props.TextScaled).map((n) => ({ path: `${r.container}.${n.id}`, studs: (boxes.get(n.id).b - boxes.get(n.id).t) / 100 })) : [];
      return {
        path, class: "BillboardGui", anchor: [target.pos[0] + o[0], target.pos[1] + o[1], target.pos[2] + o[2]],
        ...(boxes ? { studs: [sx, sy] } : { px: [ox, oy] }), sizeOffset: root.props.SizeOffset, maxDistance: root.props.MaxDistance,
        far: root.props.MaxDistance, alwaysOnTop: root.props.AlwaysOnTop, texts: [...texts.map((t) => ({ path: t.path, px: t.size })), ...scaled],
        input: { has: false }, kit: true,
      };
    }
    const g = faceGeometry(target, root.props.Face);
    return {
      path, class: "SurfaceGui", anchor: g.centre, normal: g.normal, corners: g.corners, maxDistance: root.props.MaxDistance,
      // As the plugin: the kit's read distance (GaxiaKit_ReadDistance) when it wrote one, else a quarter of the range.
      far: root.attrs?.GaxiaKit_ReadDistance > 0 ? Math.min(root.attrs.GaxiaKit_ReadDistance, root.props.MaxDistance || Infinity) : root.props.MaxDistance / 4, alwaysOnTop: false, texts: texts.map((t) => ({ path: t.path, studs: t.size / root.props.PixelsPerStud })),
      input: { has: false }, kit: true,
    };
  }
}
