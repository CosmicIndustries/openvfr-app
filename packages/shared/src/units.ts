// Unit conversion helpers — internal storage is always NM + kts.
// These helpers are used for display only.

import { formatNumber } from './formatNumber'
import { FT_PER_M } from './obstacleHeights'

export type DistanceUnit = 'nm' | 'km'
export type SpeedUnit    = 'kts' | 'kmh'

export type Units = {
  distance: DistanceUnit
  speed:    SpeedUnit
}

export const DEFAULT_UNITS: Units = { distance: 'nm', speed: 'kts' }

// ── Distance ─────────────────────────────────────────────────────────────────
export function nmToDisplay(nm: number, unit: DistanceUnit): number {
  return unit === 'km' ? nm * 1.852 : nm
}

export function displayToNm(val: number, unit: DistanceUnit): number {
  return unit === 'km' ? val / 1.852 : val
}

export function distLabel(unit: DistanceUnit): string {
  return unit === 'km' ? 'km' : 'NM'
}

// ── Speed ────────────────────────────────────────────────────────────────────
export function ktsToDisplay(kts: number, unit: SpeedUnit): number {
  return unit === 'kmh' ? kts * 1.852 : kts
}

export function displayToKts(val: number, unit: SpeedUnit): number {
  return unit === 'kmh' ? val / 1.852 : val
}

export function speedLabel(unit: SpeedUnit): string {
  return unit === 'kmh' ? 'km/h' : 'kts'
}

// ── Heights / altitudes of obstacles ─────────────────────────────────────────
/** What an obstacle popup shows for an altitude or height (given in ft): feet with the aviation units (NM), metres with the metric
 *  ones (km). Airspace limits stay in ft: they are published that way. */
export function heightLabel(ft: number, units: Pick<Units, 'distance'>): string {
  return units.distance === 'km' ? `${formatNumber(Math.round(ft / FT_PER_M))} m` : `${formatNumber(Math.round(ft))} ft`
}

// ── Airspace limits ──────────────────────────────────────────────────────────
/** An airspace limit as published ("1700ft MSL", "300m AGL", "FL095", "SFC") shown in the pilot's unit system: a height or altitude
 *  given in feet or metres is converted to feet with the aviation units (NM) and to metres with the metric ones (km), keeping the
 *  reference ("AGL"/"MSL"). Flight levels, SFC / GND / UNL and anything else are left as published. Some sources (model aircraft
 *  areas) publish in metres and the rest in feet, so without this the list mixes both. */
export function airspaceLimitLabel(label: string | null | undefined, units: Pick<Units, 'distance'>): string {
  if (label == null) return ''
  const m = /^\s*(\d[\d.,]*)\s*(ft|feet|m)\b\s*(.*?)\s*$/i.exec(label)
  if (!m) return label
  const value = parseFloat(m[1]!.replace(/,/g, ''))
  if (!Number.isFinite(value)) return label
  const isMetres = m[2]!.toLowerCase() === 'm'
  const metric = units.distance === 'km'
  if (isMetres === metric) return label
  const converted = metric ? Math.round(value / FT_PER_M) : Math.round(value * FT_PER_M)
  return `${converted}${metric ? 'm' : 'ft'}${m[3] ? ` ${m[3]}` : ''}`
}
