/**
 * server/lib/uikit/scale.mjs
 * Screen-space kit containers (panels, HUD zones) keep their shape with a
 * UIAspectRatioConstraint, and everything inside them is Scale, so a whole
 * container grows like a picture. The kit designs it once at the reference
 * screen (phone_small, 640x360) and works out what each px must be there so
 * that every screen still gets its minimum.
 *
 * A container whose box is a fraction of the screen on both axes grows by at
 * least min(W/640, H/360) on a W x H screen (whatever its aspect ratio), and
 * at most by its MaxSize cap.
 */
import { SCREENS, SPACING } from "./verify.mjs";

export const REF = Object.freeze({ w: 640, h: 360 });
export const GROW = 1.6; // HUD zones stop growing at 1.6x their reference size (a 44 px phone button stays near 70 px at 1080p)
// Windows and pages stop at 2.25x, so a medium window is about half of a 1080p screen wide (at 1.6x it was 37%, round 0).
// Spacing is worked out at GROW, the smaller cap, so its minimums hold in both.
export const WINDOW_GROW = 2.25;

/** The text size (px) the kit designs each role at on the reference screen when its theme gives no `design`; boxes are sized so it fits. */
export const DESIGN_TEXT = Object.freeze({ display: 24, title: 20, body: 14, caption: 12, number: 14, button: 16 });

/** The smallest factor a container grows by on `screen`, given a growth cap. */
export function sMin(screen, cap = Infinity) {
  return Math.min(screen.w / REF.w, screen.h / REF.h, cap);
}

/** The px a reference design needs so that f(screen) px (constant across screens) holds on every screen. */
export function refNeed(f, cap = Infinity) {
  return Math.max(...SCREENS.map((s) => f(s) / sMin(s, cap)));
}

const minGapOf = (s) => Math.max(SPACING.floor, (SPACING.gap * s.h) / 1080);
const touchOf = (s) => Math.max(SPACING.touch, (SPACING.touch * s.h) / 1080);
const listGapOf = (s) => Math.max(SPACING.listFloor, (SPACING.listGap * s.h) / 1080);

/**
 * Reference gaps: `gap(k)` is the box gap that keeps the drawn gap between two
 * siblings with k px of outer stroke each at the minimum on every screen;
 * `inset(k)` is the padding that keeps a child with k px of stroke clear of its box's rim;
 * `list(k)` is the gap between siblings of one list that each draw a box (A1 §2.6).
 */
export function refSpacing(cap = Infinity) {
  return {
    gap: (k = 0) => refNeed((s) => minGapOf(s) + 2 * k, cap),
    inset: (k = 0) => refNeed((s) => touchOf(s) + k, cap),
    list: (k = 0) => refNeed((s) => listGapOf(s) + 2 * k, cap),
    target: refNeed(() => 44, cap),
  };
}
