// A tiny test effect for the pixel-fx CLI tests: a pixel ring that expands and is gone by the end.
import { ramp, TAU } from "../../core/index.js";

export const meta = {
  name: "Test ring",
  desc: "An expanding pixel ring, written for the pixel-fx CLI tests.",
  tags: ["test", "ring"],
  size: [32, 32],
  origin: [16, 16],
  duration: 0.5,
  loop: false,
  fps: 30,
  bg: "dark",
  options: { palette: ["#1b2a49", "#2f5d9e", "#5aa0e6", "#bfe3ff", "#ffffff"], seed: 1 },
};

export function draw(p, t, o) {
  const C = ramp(o.palette), k = t / meta.duration;
  if (k >= 0.95) return;
  const rad = 2 + k * 12, steps = 24;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * TAU;
    p.px(Math.cos(a) * rad, Math.sin(a) * rad, C[k < 0.5 ? C.length - 1 : C.length - 3]);
  }
}
