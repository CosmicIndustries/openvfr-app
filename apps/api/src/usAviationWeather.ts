import { gunzipSync } from 'node:zlib'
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
  elevationFtMsl: number | null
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
const AWC_METAR_CACHE_URL = 'https://aviationweather.gov/data/cache/metars.cache.csv.gz'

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

function isUSStationId(stationId: string): boolean {
  // ICAO location-identifier families used by the states and U.S. territories.
  // Geographic filtering below remains mandatory: a prefix alone is not enough.
  return /^(?:K[A-Z0-9]{3}|P[A-Z0-9]{3}|T[IJ][A-Z0-9]{2}|PG[A-Z0-9]{2}|NS[A-Z0-9]{2})$/.test(stationId) ||
    stationId === 'PMDY'
}

function inUSCoverage(stationId: string, latitude: number, longitude: number): boolean {
  return isUSStationId(stationId) && US_BOUNDS.some(([south, west, north, east]) =>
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
      !inUSCoverage(stationId, latitude, longitude)
    ) continue

    const clouds: USMetarPayload['clouds'] = []
    const skyCovers = repeatedCells(row, indexes, 'sky_cover')
    const cloudBases = repeatedCells(row, indexes, 'cloud_base_ft_agl')
    for (let i = 0; i < skyCovers.length; i++) {
      const cover = skyCovers[i]!.trim()
      if (!cover) continue
      clouds.push({
        cover,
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
      elevationFtMsl: (() => {
        const elevationM = parseNumber(cell(row, indexes, 'elevation_m'))
        return elevationM === null ? null : elevationM * 3.28084
      })(),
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
    return gunzipSync(bytes).toString('utf8')
  }
  return new TextDecoder().decode(bytes)
}


export interface USMetarFeedOptions extends USMetarCacheOptions {
  staleAfterPollMs?: number
}

export class USMetarFeed {
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly userAgent: string
  private readonly url: string
  private readonly pollIntervalMs: number
  private readonly timeoutMs: number
  private readonly staleAfterPollMs: number
  private records: USMetarRecord[] = []
  private lastAttemptAtMs: number | null = null
  private lastSuccessAtMs: number | null = null
  private sourceUpdatedAtMs: number | null = null
  private nextRefreshAtMs: number | null = null
  private lastError: string | null = null
  private etag: string | null = null
  private lastModified: string | null = null
  private failures = 0
  private inFlight: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private started = false

  constructor(options: USMetarFeedOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.userAgent = options.userAgent ??
      'OpenVFR/0.1 (+https://github.com/CosmicIndustries/openvfr-app)'
    this.url = options.url ?? AWC_METAR_CACHE_URL
    this.pollIntervalMs = Math.max(60_000, options.pollIntervalMs ?? DEFAULT_POLL_MS)
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.staleAfterPollMs = options.staleAfterPollMs ?? 3 * this.pollIntervalMs
  }

  async refresh(): Promise<void> {
    if (this.inFlight) return this.inFlight

    this.inFlight = this.refreshOnce().finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  private async refreshOnce(): Promise<void> {
    const attemptedAt = this.now()
    this.lastAttemptAtMs = attemptedAt

    const headers = new Headers({
      'User-Agent': this.userAgent,
      'Accept': 'text/csv, application/gzip;q=0.9, */*;q=0.1',
    })
    if (this.etag) headers.set('If-None-Match', this.etag)
    if (this.lastModified) headers.set('If-Modified-Since', this.lastModified)

    try {
      const response = await this.fetchImpl(this.url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      })

      if (response.status === 304) {
        this.lastSuccessAtMs = this.now()
        this.lastError = null
        this.failures = 0
        this.nextRefreshAtMs = this.lastSuccessAtMs + this.cacheAwareInterval(response)
        return
      }

      if (!response.ok) {
        throw new Error(`AWC METAR cache HTTP ${response.status}`)
      }

      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength === 0 || bytes.byteLength > 32 * 1024 * 1024) {
        throw new Error(`AWC METAR cache size outside accepted bounds (${bytes.byteLength} bytes)`)
      }

      const retrievedAtMs = this.now()
      const lastModified = response.headers.get('last-modified')
      const sourceUpdatedAtMs = lastModified ? Date.parse(lastModified) : null
      const parsedSourceUpdatedAtMs = sourceUpdatedAtMs !== null && Number.isFinite(sourceUpdatedAtMs)
        ? sourceUpdatedAtMs
        : null
      const parsed = parseUSMetarCacheCsv(
        bodyAsText(bytes),
        retrievedAtMs,
        parsedSourceUpdatedAtMs,
      )

      if (parsed.length === 0) {
        throw new Error('AWC METAR cache parsed successfully but contained no U.S. station observations')
      }

      // Replace the last good snapshot atomically only after complete parsing.
      this.records = parsed
      this.sourceUpdatedAtMs = parsedSourceUpdatedAtMs
      this.lastSuccessAtMs = retrievedAtMs
      this.lastError = null
      this.failures = 0
      this.etag = response.headers.get('etag') ?? this.etag
      this.lastModified = lastModified ?? this.lastModified
      this.nextRefreshAtMs = retrievedAtMs + this.cacheAwareInterval(response)
    } catch (error) {
      this.failures++
      const message = error instanceof Error ? error.message : String(error)
      this.lastError = message.slice(0, 300)
      const backoff = Math.min(MAX_RETRY_MS, this.pollIntervalMs * (2 ** Math.min(this.failures - 1, 4)))
      this.nextRefreshAtMs = this.now() + Math.max(this.pollIntervalMs, backoff)
      console.error(`[us-awc] METAR refresh failed; keeping last good snapshot: ${this.lastError}`)
    }
  }

  private cacheAwareInterval(response: Response): number {
    const cacheControl = response.headers.get('cache-control') ?? ''
    const match = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl)
    if (!match) return this.pollIntervalMs
    const maxAgeMs = Number(match[1]) * 1000
    if (!Number.isFinite(maxAgeMs)) return this.pollIntervalMs
    return Math.max(this.pollIntervalMs, Math.min(5 * 60_000, maxAgeMs))
  }

  start(): void {
    if (this.started) return
    this.started = true
    void this.refresh().finally(() => this.scheduleNext())
  }

  stop(): void {
    this.started = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.nextRefreshAtMs = null
  }

  private scheduleNext(): void {
    if (!this.started) return
    const due = this.nextRefreshAtMs ?? (this.now() + this.pollIntervalMs)
    const delay = Math.max(1_000, due - this.now())
    this.timer = setTimeout(() => {
      this.timer = null
      void this.refresh().finally(() => this.scheduleNext())
    }, delay)
    this.timer.unref?.()
  }

  getStatus(): USMetarFeedStatus {
    const now = this.now()
    const age = this.lastSuccessAtMs === null ? null : now - this.lastSuccessAtMs
    const state: USMetarFeedStatus['state'] =
      this.lastSuccessAtMs === null
        ? (this.lastError ? 'unavailable' : 'starting')
        : age !== null && age <= this.staleAfterPollMs
          ? 'fresh'
          : 'stale'

    return {
      sourceId: SOURCE.id,
      state,
      recordCount: this.records.length,
      lastAttemptAtMs: this.lastAttemptAtMs,
      lastSuccessAtMs: this.lastSuccessAtMs,
      sourceUpdatedAtMs: this.sourceUpdatedAtMs,
      nextRefreshAtMs: this.nextRefreshAtMs,
      lastError: this.lastError,
    }
  }

  getRecords(options: {
    bbox?: readonly [number, number, number, number]
    limit?: number
    nowMs?: number
  } = {}): USMetarRecordWithFreshness[] {
    const [south, west, north, east] = options.bbox ?? [-90, -180, 90, 180]
    const limit = Math.max(1, Math.min(15_000, Math.floor(options.limit ?? 10_000)))
    const nowMs = options.nowMs ?? this.now()

    const selected = this.records.filter((record) => {
      const { latitude, longitude } = record.payload
      return latitude >= south && latitude <= north && longitude >= west && longitude <= east
    }).slice(0, limit)

    return selected.map((record) => ({
      record,
      freshness: assessLiveDataFreshness(record, US_METAR_FRESHNESS_POLICY, nowMs),
    }))
  }
}

/** One shared national poller per API process. */
export const usMetarFeed = new USMetarFeed()

export function startUsAviationWeatherPoller(): void {
  usMetarFeed.start()
}


export interface USTafPayload {
  stationId: string
  rawTaf: string
  latitude: number | null
  longitude: number | null
}

export type USTafRecord = NormalizedLiveRecord<USTafPayload>
export interface USTafRecordWithFreshness {
  record: USTafRecord
  freshness: FreshnessAssessment
}

export const US_TAF_FRESHNESS_POLICY = {
  anchor: 'issuedAtMs',
  freshForMs: 6 * 60 * 60_000,
  staleAfterMs: 18 * 60 * 60_000,
  expireAtValidityEnd: true,
} as const

const TAF_SOURCE = {
  id: 'noaa.awc.taf',
  agency: 'NOAA / National Weather Service Aviation Weather Center',
  product: 'Current TAF cache',
  url: 'https://aviationweather.gov/data/cache/tafs.cache.xml.gz',
  license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
  attribution: 'NOAA/NWS Aviation Weather Center',
} as const

const AWC_TAF_CACHE_URL = 'https://aviationweather.gov/data/cache/tafs.cache.xml.gz'

function decodeXmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

function xmlChildText(block: string, tag: string): string | null {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'i').exec(block)
  if (!match) return null
  const text = decodeXmlText(match[1]!.replace(/<[^>]+>/g, ''))
  return text || null
}

/**
 * Parse AWC's current TAF XML snapshot. Raw text remains authoritative for
 * detailed forecast groups; the normalized envelope carries station, issue
 * and validity timestamps so the UI can correctly show future and expired
 * forecasts without confusing them with observations.
 */
export function parseUSATafCacheXml(
  xmlText: string,
  retrievedAtMs: number,
  sourceUpdatedAtMs: number | null = null,
): USTafRecord[] {
  if (!Number.isFinite(retrievedAtMs)) throw new RangeError('retrievedAtMs must be finite')

  const records = new Map<string, USTafRecord>()
  const blocks = xmlText.match(/<TAF(?:\s[^>]*)?>[\s\S]*?<\/TAF>/gi) ?? []

  for (const block of blocks) {
    const stationId = (xmlChildText(block, 'station_id') ?? '').toUpperCase()
    const rawTaf = xmlChildText(block, 'raw_text')
    const issuedAtMs = parseZonedTimestampMs(xmlChildText(block, 'issue_time'))
    const validFromMs = parseZonedTimestampMs(xmlChildText(block, 'valid_time_from'))
    const validUntilMs = parseZonedTimestampMs(xmlChildText(block, 'valid_time_to'))
    const latitude = parseNumber(xmlChildText(block, 'latitude') ?? undefined)
    const longitude = parseNumber(xmlChildText(block, 'longitude') ?? undefined)

    if (
      !isUSStationId(stationId) ||
      !rawTaf ||
      issuedAtMs === null ||
      validFromMs === null ||
      validUntilMs === null ||
      validUntilMs <= validFromMs
    ) continue

    if (
      latitude !== null && longitude !== null &&
      (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180 ||
        !inUSCoverage(stationId, latitude, longitude))
    ) continue

    const record: USTafRecord = {
      schemaVersion: 1,
      id: `${stationId}:${issuedAtMs}`,
      source: TAF_SOURCE,
      temporal: {
        observedAtMs: null,
        issuedAtMs,
        sourceUpdatedAtMs,
        retrievedAtMs,
        validFromMs,
        validUntilMs,
      },
      payload: {
        stationId,
        rawTaf,
        latitude,
        longitude,
      },
    }

    const prior = records.get(stationId)
    if (prior === undefined || (prior.temporal.issuedAtMs ?? 0) < issuedAtMs) {
      records.set(stationId, record)
    }
  }

  return [...records.values()].sort((a, b) =>
    (a.temporal.issuedAtMs ?? 0) - (b.temporal.issuedAtMs ?? 0))
}

export class USTafFeed {
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly userAgent: string
  private readonly url: string
  private readonly pollIntervalMs: number
  private readonly timeoutMs: number
  private readonly staleAfterPollMs: number
  private records: USTafRecord[] = []
  private lastAttemptAtMs: number | null = null
  private lastSuccessAtMs: number | null = null
  private sourceUpdatedAtMs: number | null = null
  private nextRefreshAtMs: number | null = null
  private lastError: string | null = null
  private etag: string | null = null
  private lastModified: string | null = null
  private failures = 0
  private inFlight: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private started = false

  constructor(options: USMetarFeedOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.userAgent = options.userAgent ??
      'OpenVFR/0.1 (+https://github.com/CosmicIndustries/openvfr-app)'
    this.url = options.url ?? AWC_TAF_CACHE_URL
    this.pollIntervalMs = Math.max(60_000, options.pollIntervalMs ?? DEFAULT_POLL_MS)
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.staleAfterPollMs = options.staleAfterPollMs ?? 3 * this.pollIntervalMs
  }

  async refresh(): Promise<void> {
    if (this.inFlight) return this.inFlight
    this.inFlight = this.refreshOnce().finally(() => { this.inFlight = null })
    return this.inFlight
  }

  private async refreshOnce(): Promise<void> {
    this.lastAttemptAtMs = this.now()
    const headers = new Headers({
      'User-Agent': this.userAgent,
      'Accept': 'application/xml, application/gzip;q=0.9, */*;q=0.1',
    })
    if (this.etag) headers.set('If-None-Match', this.etag)
    if (this.lastModified) headers.set('If-Modified-Since', this.lastModified)

    try {
      const response = await this.fetchImpl(this.url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      })
      if (response.status === 304) {
        this.lastSuccessAtMs = this.now()
        this.lastError = null
        this.failures = 0
        this.nextRefreshAtMs = this.lastSuccessAtMs + this.cacheAwareInterval(response)
        return
      }
      if (!response.ok) throw new Error(`AWC TAF cache HTTP ${response.status}`)

      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength === 0 || bytes.byteLength > 32 * 1024 * 1024) {
        throw new Error(`AWC TAF cache size outside accepted bounds (${bytes.byteLength} bytes)`)
      }

      const retrievedAtMs = this.now()
      const lastModified = response.headers.get('last-modified')
      const parsedLastModified = lastModified ? Date.parse(lastModified) : Number.NaN
      const sourceUpdatedAtMs = Number.isFinite(parsedLastModified) ? parsedLastModified : null
      const parsed = parseUSATafCacheXml(bodyAsText(bytes), retrievedAtMs, sourceUpdatedAtMs)
      if (parsed.length === 0) throw new Error('AWC TAF cache parsed but contained no valid U.S. TAFs')

      this.records = parsed
      this.sourceUpdatedAtMs = sourceUpdatedAtMs
      this.lastSuccessAtMs = retrievedAtMs
      this.lastError = null
      this.failures = 0
      this.etag = response.headers.get('etag') ?? this.etag
      this.lastModified = lastModified ?? this.lastModified
      this.nextRefreshAtMs = retrievedAtMs + this.cacheAwareInterval(response)
    } catch (error) {
      this.failures++
      const message = error instanceof Error ? error.message : String(error)
      this.lastError = message.slice(0, 300)
      const backoff = Math.min(MAX_RETRY_MS, this.pollIntervalMs * (2 ** Math.min(this.failures - 1, 4)))
      this.nextRefreshAtMs = this.now() + Math.max(this.pollIntervalMs, backoff)
      console.error(`[us-awc] TAF refresh failed; keeping last good snapshot: ${this.lastError}`)
    }
  }

  private cacheAwareInterval(response: Response): number {
    const cacheControl = response.headers.get('cache-control') ?? ''
    const match = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl)
    if (!match) return this.pollIntervalMs
    const maxAgeMs = Number(match[1]) * 1000
    if (!Number.isFinite(maxAgeMs)) return this.pollIntervalMs
    return Math.max(this.pollIntervalMs, Math.min(5 * 60_000, maxAgeMs))
  }

  start(): void {
    if (this.started) return
    this.started = true
    void this.refresh().finally(() => this.scheduleNext())
  }

  stop(): void {
    this.started = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.nextRefreshAtMs = null
  }

  private scheduleNext(): void {
    if (!this.started) return
    const due = this.nextRefreshAtMs ?? (this.now() + this.pollIntervalMs)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.refresh().finally(() => this.scheduleNext())
    }, Math.max(1_000, due - this.now()))
    this.timer.unref?.()
  }

  getStatus(): USMetarFeedStatus {
    const age = this.lastSuccessAtMs === null ? null : this.now() - this.lastSuccessAtMs
    const state: USMetarFeedStatus['state'] =
      this.lastSuccessAtMs === null
        ? (this.lastError ? 'unavailable' : 'starting')
        : age !== null && age <= this.staleAfterPollMs ? 'fresh' : 'stale'
    return {
      sourceId: TAF_SOURCE.id,
      state,
      recordCount: this.records.length,
      lastAttemptAtMs: this.lastAttemptAtMs,
      lastSuccessAtMs: this.lastSuccessAtMs,
      sourceUpdatedAtMs: this.sourceUpdatedAtMs,
      nextRefreshAtMs: this.nextRefreshAtMs,
      lastError: this.lastError,
    }
  }

  getRecords(options: {
    bbox?: readonly [number, number, number, number]
    limit?: number
    nowMs?: number
  } = {}): USTafRecordWithFreshness[] {
    const [south, west, north, east] = options.bbox ?? [-90, -180, 90, 180]
    const limit = Math.max(1, Math.min(15_000, Math.floor(options.limit ?? 10_000)))
    const nowMs = options.nowMs ?? this.now()
    return this.records.filter((record) => {
      const { latitude, longitude } = record.payload
      return latitude !== null && longitude !== null &&
        latitude >= south && latitude <= north && longitude >= west && longitude <= east
    }).slice(0, limit).map((record) => ({
      record,
      freshness: assessLiveDataFreshness(record, US_TAF_FRESHNESS_POLICY, nowMs),
    }))
  }
}

export const usTafFeed = new USTafFeed()

export function startUsTafPoller(): void {
  usTafFeed.start()
}
