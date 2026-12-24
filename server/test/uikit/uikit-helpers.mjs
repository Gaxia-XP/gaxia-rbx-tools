// Shared by the uikit component tests (not a test file itself).
import { isGuiObject } from "../../lib/uikit/layout.mjs";

/** The notes ui lint gives (lintView in the plugin); kit output must not earn any. */
export function lintNotes(nodes) {
  const out = [];
  for (const n of nodes) {
    if (!n.parent || !isGuiObject(n)) continue;
    const s = n.props.Size ?? [0, 0, 0, 0];
    if ((s[0] === 0 && Math.abs(s[1]) >= 20) || (s[2] === 0 && Math.abs(s[3]) >= 20)) out.push(`offset_size ${n.id}`);
    if (n.props.TextScaled && !nodes.some((m) => m.parent === n.id && m.class === "UITextSizeConstraint")) out.push(`scaled_text_unbounded ${n.id}`);
    if ((n.class === "ImageLabel" || n.class === "ImageButton") && !n.props.Image) out.push(`empty_image ${n.id}`);
    if (n.name === n.class) out.push(`default_names ${n.id}`);
  }
  return out;
}
