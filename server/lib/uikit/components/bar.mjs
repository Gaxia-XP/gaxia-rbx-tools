/**
 * server/lib/uikit/components/bar.mjs
 * Bar: a label, a meter and the value as a percent. The meter holds Track and
 * Fill as siblings, so a script sets Fill.Size = UDim2.fromScale(value, 1) and
 * the Value's Text.
 */
import { addPiece, scaleOf, nameOf, r5 } from "./kit.mjs";

export const METER_H = 12; // reference px
export const MIN_METER = 48; // reference px

/** A meter's value as its text: 0.6 is "60%". */
export const percent = (v) => `${Math.round(v * 100)}%`;

export const Bar = {
  measure(n, kit, availW) {
    const S = kit.size("caption");
    const Sv = Math.max(S, kit.theme.text.number.min);
    const lw = kit.width("caption", n.label, S);
    const vw = kit.width("number", "100%", Sv);
    const g = kit.gap("s");
    if (lw + g + MIN_METER + g + vw > availW) {
      kit.error(n.at, `the "${n.label}" bar needs ${Math.ceil(lw + 2 * g + MIN_METER + vw)} px and its place has ${Math.floor(availW)} px`, "put it in a column Group or the Panel's content, or shorten its label");
    }
    return { w: availW, h: Math.max(kit.line(S), kit.line(Sv), METER_H), k: 0, S, Sv, lw, vw, g };
  },
  /** f: {w, h, pw, ph, order, m, labelColor?} */
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "Frame", nameOf(n, n.label, "Bar", "Bar"), "Bar/Bar", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.clear());
    kit.from(addPiece(t, id, "TextLabel", "Label", "Bar/Label", { Size: scaleOf(m.lw, kit.line(m.S), f.w, f.h), Position: [0, 0, 0.5, 0], AnchorPoint: [0, 0.5] },
      kit.skin.text("caption", f.labelColor ?? "textDim", n.label, { align: "Left" })), `${n.at}.label`, n.label);
    const mw = Math.max(0, f.w - m.lw - m.vw - 2 * m.g);
    const meter = addPiece(t, id, "Frame", "Meter", "Bar/Meter", { Size: scaleOf(mw, METER_H, f.w, f.h), Position: [r5((m.lw + m.g) / f.w), 0, 0.5, 0], AnchorPoint: [0, 0.5] }, kit.skin.clear());
    addPiece(t, meter, "Frame", "Track", "Bar/Track", { Size: [1, 0, 1, 0] }, kit.skin.fill("track"));
    addPiece(t, meter, "Frame", "Fill", "Bar/Fill", { Size: [r5(n.value), 0, 1, 0] }, kit.skin.fill(n.kind));
    kit.from(addPiece(t, id, "TextLabel", "Value", "Bar/Value", { Size: scaleOf(m.vw, kit.line(m.Sv), f.w, f.h), Position: [1, 0, 0.5, 0], AnchorPoint: [1, 0.5] },
      kit.skin.text("number", "text", percent(n.value), { align: "Right" })), `${n.at}.value`);
    return id;
  },
};
