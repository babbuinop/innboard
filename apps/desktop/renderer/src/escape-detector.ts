export const DOUBLE_PRESS_MS = 600;

/**
 * The Curtain's trigger (DESIGN_SYSTEM §9.4): the GM presses Esc twice in a row to cover the
 * console at once, for example when a mirrored TV is about to show it. Each call is one press; it
 * answers true on the second press of a pair, then starts counting again.
 */
export function createEscapeDetector(windowMs = DOUBLE_PRESS_MS): (now: number) => boolean {
  let last: number | null = null;
  return (now) => {
    const twice = last !== null && now - last <= windowMs;
    last = twice ? null : now;
    return twice;
  };
}
