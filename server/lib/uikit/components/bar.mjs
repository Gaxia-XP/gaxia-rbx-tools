/**
 * server/lib/uikit/components/bar.mjs
 * Bar: a label and a meter. The meter holds Track and Fill as siblings, so a
 * script sets Fill.Size = UDim2.fromScale(value, 1).
 */
import { addPiece, scaleOf, nameOf, r5 } from "./kit.mjs";

export const METER_H = 12; // reference px
export const MIN_METER = 48; // reference px

export const Bar = {
  measure(n, kit, availW) {
    const S = kit.size("caption");
    const lw = kit.width("caption", n.label, S);
    const g = kit.gap("s");
    if (lw + g + MIN_METER > availW) {
      kit.error(n.at, `the "${n.label}" bar needs ${Math.ceil(lw + g + MIN_METER)} px and its place has ${Math.floor(availW)} px`, "put it in a column Group or the Panel's content, or shorten its label");
    }
    return { w: availW, h: Math.max(kit.line(S), METER_H), k: 0, S, lw, g };
  },
  /** f: {w, h, pw, ph, order, m, labelColor?} */
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "Frame", nameOf(n, n.label, "Bar", "Bar"), "Bar/Bar", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.clear());
    kit.from(addPiece(t, id, "TextLabel", "Label", "Bar/Label", { Size: scaleOf(m.lw, kit.line(m.S), f.w, f.h), Position: [0, 0, 0.5, 0], AnchorPoint: [0, 0.5] },
      kit.skin.text("caption", f.labelColor ?? "textDim", n.label, { align: "Left" })), `${n.at}.label`);
    const mw = Math.max(0, f.w - m.lw - m.g);
    const meter = addPiece(t, id, "Frame", "Meter", "Bar/Meter", { Size: scaleOf(mw, METER_H, f.w, f.h), Position: [1, 0, 0.5, 0], AnchorPoint: [1, 0.5] }, kit.skin.clear());
    addPiece(t, meter, "Frame", "Track", "Bar/Track", { Size: [1, 0, 1, 0] }, kit.skin.fill("track"));
    addPiece(t, meter, "Frame", "Fill", "Bar/Fill", { Size: [r5(n.value), 0, 1, 0] }, kit.skin.fill(n.kind));
    return id;
  },
};
