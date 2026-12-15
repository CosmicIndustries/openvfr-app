import {
  assessLiveDataFreshness,
  parseZonedTimestampMs,
  type FreshnessAssessment,
  type NormalizedLiveRecord,
} from '@open-vfr/shared/liveData'

export interface USMetarPayload {
  stationId: string
  rawText: string
  latitude: number
  longitude: number
  temperatureC: number | null
  dewpointC: number | null
  windDirectionDeg: number | null
  windSpeedKt: number | null
  windGustKt: number | null
  visibilityStatuteMi: number | null
  altimeterInHg: number | null
  seaLevelPressureHpa: number | null
  weather: string | null
  flightCategory: 'VFR' | 'MVFR' | 'IFR' | 'LIFR' | null
  elevationM: number | null
  clouds: { cover: string; baseFtAgl: number | null }[]
  metarType: string | null
}

export type USMetarRecord = NormalizedLiveRecord<USMetarPayload>

export interface USMetarRecordWithFreshness {
  record: USMetarRecord
  freshness: FreshnessAssessment
}

export interface USMetarFeedStatus {
  sourceId: string
  state: 'starting' | 'fresh' | 'stale' | 'unavailable'
  recordCount: number
  lastAttemptAtMs: number | null
  lastSuccessAtMs: number | null
  sourceUpdatedAtMs: number | null
  nextRefreshAtMs: number | null
  lastError: string | null
}

export interface USMetarCacheOptions {
  fetchImpl?: typeof fetch
  now?: () => number
  userAgent?: string
  url?: string
  pollIntervalMs?: number
  timeoutMs?: number
}

const SOURCE = {
  id: 'noaa.awc.metar',
  agency: 'NOAA / National Weather Service Aviation Weather Center',
  product: 'Current METAR and SPECI cache',
  url: 'https://aviationweather.gov/data/cache/metars.cache.csv.gz',
  license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
  attribution: 'NOAA/NWS Aviation Weather Center',
} as const

export const US_METAR_FRESHNESS_POLICY = {
  anchor: 'observedAtMs',
  freshForMs: 15 * 60_000,
  staleAfterMs: 90 * 60_000,
} as const

const DEFAULT_POLL_MS = 60_000
const DEFAULT_TIMEOUT_MS = 20_000
const MAX_RETRY_MS = 15 * 60_000
const URL = 'https://aviationweather.gov/data/cache/metars.cache.csv.gz'

/** Approximate geographic boxes for the 50 states and inhabited U.S. territories. */
const US_BOUNDS: readonly (readonly [number, number, number, number])[] = [
  [24.3, -125.0, 49.6, -66.4],     // contiguous states
  [51.0, -180.0, 72.0, -129.0],    // Alaska
  [18.8, -161.2, 22.4, -154.5],    // Hawaii
  [17.4, -68.6, 18.7, -64.4],      // Puerto Rico and U.S. Virgin Islands
  [13.0, 144.5, 20.8, 146.2],      // Guam and Northern Mariana Islands
  [-14.7, -171.2, -10.8, -168.0],  // American Samoa
  [27.7, -179.0, 29.5, -177.0],    // Midway Atoll
]

function inUSCoverage(latitude: number, longitude: number): boolean {
  return US_BOUNDS.some(([south, west, north, east]) =>
    latitude >= south && latitude <= north && longitude >= west && longitude <= east)
}

function parseNumber(value: string | undefined): number | null {
  if (value == null || value.trim() === '') return null
  const result = Number(value)
  return Number.isFinite(result) ? result : null
}

/** Small RFC-4180 CSV reader; supports quoted commas, escaped quotes and CRLF. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!

    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"' && field.length === 0) {
      quoted = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n') {
      row.push(field.replace(/\r$/, ''))
      field = ''
      if (row.some((cell) => cell.length > 0)) rows.push(row)
      row = []
    } else {
      field += ch
    }
  }

  if (quoted) throw new Error('AWC METAR CSV contains an unterminated quoted field')
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\r$/, ''))
    if (row.some((cell) => cell.length > 0)) rows.push(row)
  }
  return rows
}

function columnIndexes(headers: string[]): Map<string, number[]> {
  const result = new Map<string, number[]>()
  headers.forEach((header, index) => {
    const name = header.trim().toLowerCase()
    if (!name) return
    const indexes = result.get(name) ?? []
    indexes.push(index)
    result.set(name, indexes)
  })
  return result
}

function cell(row: string[], indexes: Map<string, number[]>, ...names: string[]): string | undefined {
  for (const name of names) {
    const index = indexes.get(name.toLowerCase())?.[0]
    if (index !== undefined) return row[index]
  }
  return undefined
}

function repeatedCells(row: string[], indexes: Map<string, number[]>, name: string): string[] {
  return (indexes.get(name.toLowerCase()) ?? [])
    .map((index) => row[index] ?? '')
    .filter((value) => value.trim().length > 0)
}

/**
 * Parse the complete AWC national/worldwide METAR CSV snapshot and retain
 * stations geographically inside U.S. states/territories. Invalid or
 * timezone-naive observations are discarded, never timestamped at ingest.
 */
export function parseUSMetarCacheCsv(
  csvText: string,
  retrievedAtMs: number,
  sourceUpdatedAtMs: number | null = null,
): USMetarRecord[] {
  if (!Number.isFinite(retrievedAtMs)) throw new RangeError('retrievedAtMs must be finite')

  const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ''))
  const headerIndex = rows.findIndex((row) =>
    row.some((value) => value.trim().toLowerCase() === 'raw_text') &&
    row.some((value) => value.trim().toLowerCase() === 'station_id') &&
    row.some((value) => value.trim().toLowerCase() === 'observation_time'))

  if (headerIndex < 0) throw new Error('AWC METAR CSV header was not found')
  const indexes = columnIndexes(rows[headerIndex]!)
  const byStation = new Map<string, USMetarRecord>()

  for (const row of rows.slice(headerIndex + 1)) {
    const stationId = (cell(row, indexes, 'station_id') ?? '').trim().toUpperCase()
    const rawText = (cell(row, indexes, 'raw_text') ?? '').trim()
    const observedAtMs = parseZonedTimestampMs(cell(row, indexes, 'observation_time'))

    const latitude = parseNumber(cell(row, indexes, 'latitude'))
    const longitude = parseNumber(cell(row, indexes, 'longitude'))
    if (
      !/^[A-Z0-9]{3,6}$/.test(stationId) ||
      !rawText ||
      observedAtMs === null ||
      latitude === null ||
      longitude === null ||
      latitude < -90 || latitude > 90 ||
      longitude < -180 || longitude > 180 ||
      !inUSCoverage(latitude, longitude)
    ) continue

    const clouds: USMetarPayload['clouds'] = []
    const skyCovers = repeatedCells(row, indexes, 'sky_cover')
    const cloudBases = repeatedCells(row, indexes, 'cloud_base_ft_agl')
    for (let i = 0; i < skyCovers.length; i++) {
      clouds.push({
        cover: skyCovers[i]!,
        baseFtAgl: parseNumber(cloudBases[i]),
      })
    }

    const category = (cell(row, indexes, 'flight_category') ?? '').trim().toUpperCase()
    const payload: USMetarPayload = {
      stationId,
      rawText,
      latitude,
      longitude,
      temperatureC: parseNumber(cell(row, indexes, 'temp_c')),
      dewpointC: parseNumber(cell(row, indexes, 'dewpoint_c')),
      windDirectionDeg: parseNumber(cell(row, indexes, 'wind_dir_degrees', 'wind_dir_deg', 'wind_dir')),
      windSpeedKt: parseNumber(cell(row, indexes, 'wind_speed_kt')),
      windGustKt: parseNumber(cell(row, indexes, 'wind_gust_kt')),
      visibilityStatuteMi: parseNumber(cell(row, indexes, 'visibility_statute_mi', 'visibility')),
      altimeterInHg: parseNumber(cell(row, indexes, 'altim_in_hg')),
      seaLevelPressureHpa: parseNumber(cell(row, indexes, 'sea_level_pressure_mb')),
      weather: cell(row, indexes, 'wx_string')?.trim() || null,
      flightCategory: ['VFR', 'MVFR', 'IFR', 'LIFR'].includes(category)
        ? category as USMetarPayload['flightCategory']
        : null,
      elevationM: parseNumber(cell(row, indexes, 'elevation_m')),
      clouds,
      metarType: cell(row, indexes, 'metar_type')?.trim() || null,
    }

    const record: USMetarRecord = {
      schemaVersion: 1,
      id: `${stationId}:${observedAtMs}`,
      source: SOURCE,
      temporal: {
        observedAtMs,
        issuedAtMs: null,
        sourceUpdatedAtMs,
        retrievedAtMs,
        validFromMs: null,
        validUntilMs: null,
      },
      payload,
    }

    const prior = byStation.get(stationId)
    if (prior === undefined || (prior.temporal.observedAtMs ?? 0) < observedAtMs) {
      byStation.set(stationId, record)
    }
  }

  return [...byStation.values()].sort((a, b) =>
    (b.temporal.observedAtMs ?? 0) - (a.temporal.observedAtMs ?? 0))
}

function bodyAsText(bytes: Uint8Array): string {
  // Some HTTP clients transparently decompress Content-Encoding:gzip, while
  // the static .gz cache may also be served as a raw gzip object.
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const { gunzipSync } = requireZlib()
    return gunzipSync(bytes).toString('utf8')
  }
  return new TextDecoder().decode(bytes)
}

function requireZlib(): typeof import('node:zlib') {
  // Kept as a function only to make the gzip branch explicit in this module.
  return require('node:zlib') as typeof import('node:zlib')
}
