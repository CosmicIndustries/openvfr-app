/**
 * Crash-loop breaker, device side (rules: @open-vfr/shared/bootGuard). Import this module first in the app so the start is
 * counted before anything can crash. A start is "healthy" once the map style has loaded and the app has then stayed up
 * HEALTHY_AFTER_MS or was sent to the background; until then it counts against the update it runs. App.tsx shows SafeModeScreen
 * (no map) for a start that finds SAFE_MODE_AFTER_UNHEALTHY_STARTS unhealthy ones, which fetches an update and restarts into it.
 * Every failure here is swallowed: this guard must never be what breaks the app.
 */
import { AppState } from 'react-native'
import * as Updates from 'expo-updates'
import { File, Paths } from 'expo-file-system'
import { healthyRecord, parseBootRecord, shouldRunSafeMode, startBoot, type BootRecord } from '@open-vfr/shared/bootGuard'

const FILE = 'boot-guard.json'
const HEALTHY_AFTER_MS = 10_000

const updateKey = (): string => {
  try { return Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.updateId ? Updates.updateId : 'embedded' } catch { return 'embedded' }
}

function read(): BootRecord | null {
  try {
    const f = new File(Paths.document, FILE)
    return f.exists ? parseBootRecord(JSON.parse(f.textSync())) : null
  } catch { return null }
}

function write(r: BootRecord): void {
  try {
    const f = new File(Paths.document, FILE)
    if (f.exists) f.delete()
    f.writeSync(JSON.stringify(r))
  } catch (e) { console.warn('[bootGuard] could not write the record:', e) }
}

const id = updateKey()
const started = startBoot(read(), id)
write(started.store)

let safe = shouldRunSafeMode(started.found)
let healthy = false
let styleLoaded = false
let timer: ReturnType<typeof setTimeout> | null = null

function markHealthy(): void {
  if (healthy || safe) return
  healthy = true
  if (timer) clearTimeout(timer)
  write(healthyRecord(id))
}

AppState.addEventListener('change', (s) => { if (s === 'background' && styleLoaded) markHealthy() })

/** This start runs in safe mode: no map (App.tsx). */
export const inSafeMode = (): boolean => safe

/** The map style loaded: the start is healthy once the app stays up a moment (or goes to the background). */
export function reportMapStyleLoaded(): void {
  if (styleLoaded || safe) return
  styleLoaded = true
  timer = setTimeout(markHealthy, HEALTHY_AFTER_MS)
}

/** "Start normally" from safe mode: forget the failures (the next crash starts the count again). */
export function leaveSafeMode(): void {
  safe = false
  write(startBoot(null, id).store)
}
