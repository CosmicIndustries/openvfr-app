/**
 * Crash-loop breaker (native app): the pure rules. apps/native/src/utils/bootGuard.ts keeps the record on the device.
 *
 * A native crash (an exception in the map library, say) kills the process before JS can react, and expo-updates only recovers from JS
 * errors. So every start that mounts the map is counted as "unhealthy" until the map has loaded and the app has stayed up for a moment
 * (or was left normally); starts that never mount it (login screen, headless relaunch) are not counted. The record belongs to one app update: a different update (or the bundle built into the binary) starts at zero, so a
 * fixed update gets its chance at once.
 */

/** The start that finds this many unhealthy starts in a row (the first crash, then a second one: three starts in all) runs in safe mode. */
export const SAFE_MODE_AFTER_UNHEALTHY_STARTS = 2

export interface BootRecord {
  /** The app update (or 'embedded') the starts below belong to. */
  id: string
  /** Starts of that update that mounted the map, since the last healthy one (`startBoot().found` does not count the one running now). */
  unhealthy: number
}

/** Reads a stored record (anything unreadable = no record). */
export function parseBootRecord(raw: unknown): BootRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  return typeof r.id === 'string' && typeof r.unhealthy === 'number' && Number.isFinite(r.unhealthy) && r.unhealthy >= 0
    ? { id: r.id, unhealthy: Math.floor(r.unhealthy) } : null
}

/** The record this start finds, and what to store right now: this start counts as unhealthy until `markHealthy`. */
export function startBoot(prev: BootRecord | null, id: string): { found: number; store: BootRecord } {
  const found = prev && prev.id === id ? prev.unhealthy : 0
  return { found, store: { id, unhealthy: found + 1 } }
}

export const shouldRunSafeMode = (found: number): boolean => found >= SAFE_MODE_AFTER_UNHEALTHY_STARTS

/** What to store once the start proved healthy. */
export const healthyRecord = (id: string): BootRecord => ({ id, unhealthy: 0 })
