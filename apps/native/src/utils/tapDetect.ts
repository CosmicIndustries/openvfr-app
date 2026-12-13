/** A touch that ends near where it started, soon enough, is a tap; scrolling moves the finger (see components/TouchTap). */
const MAX_MOVE_PX = 12
const MAX_PRESS_MS = 700

/** True when a touch from `start` to `end` is a tap (pure: exported for tests). */
export function isTap(start: { x: number; y: number; t: number }, end: { x: number; y: number; t: number }): boolean {
  return Math.hypot(end.x - start.x, end.y - start.y) <= MAX_MOVE_PX && end.t - start.t <= MAX_PRESS_MS
}

