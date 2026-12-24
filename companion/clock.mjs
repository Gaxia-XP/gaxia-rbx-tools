/**
 * companion/clock.mjs
 * Milliseconds passed since it was made. Time asleep counts, and a clock that is set back
 * takes nothing away. Read it at least every few seconds: a step back between two readings
 * hides the time between them.
 */
export function steadyClock(now = Date.now) {
  let last = now();
  let passed = 0;
  return () => {
    const at = now();
    passed += Math.max(0, at - last);
    last = at;
    return passed;
  };
}
