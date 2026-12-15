import {
  assessLiveDataFreshness,
  type FreshnessAssessment,
  type NormalizedLiveRecord,
} from '@open-vfr/shared/liveData'
import { parseAWCTimestampMs } from './usAviationAdvisories'

export interface USPirepPayload {
  reportType: string | null
  rawObservation: string | null
  stationOrFirId: string | null
  aircraftType: string | null
  latitude: number | null
  longitude: number | null
  flightLevelHundredsFt: number | null
  altitudeFtMsl: number | null
  temperatureC: number | null
  windDirectionDeg: number | null
  windSpeedKt: number | null
  visibilityStatuteMi: number | null
  weather: string | null
  geometry: { type: 'Point'; coordinates: [number, number] } | null
  sourceProperties: Record<string, unknown>
}

export type USPirepRecord = NormalizedLiveRecord<USPirepPayload>

export interface USPirepRecordWithFreshness {
  record: USPirepRecord
  freshness: FreshnessAssessment
}

export interface USPirepRegionStatus {
  id: string
  state: 'starting' | 'fresh' | 'stale' | 'unavailable'
  recordCount: number
  lastSuccessAtMs: number | null
  nextRefreshAtMs: number | null
  lastError: string | null
}

export interface USPirepFeedStatus {
  sourceId: string
  state: 'starting' | 'fresh' | 'stale' | 'unavailable'
  recordCount: number
  regions: USPirepRegionStatus[]
  lastAttemptAtMs: number | null
  lastSuccessAtMs: number | null
  nextRefreshAtMs: number | null
  lastError: string | null
}

export interface USPirepFeedOptions {
  fetchImpl?: typeof fetch
  now?: () => number
  userAgent?: string
  pollIntervalMs?: number
  timeoutMs?: number
}

export const US_PIREP_FRESHNESS_POLICY = {
  anchor: 'observedAtMs',
  freshForMs: 60 * 60_000,
  staleAfterMs: 3 * 60 * 60_000,
} as const

const SOURCE = {
  id: 'noaa.awc.pirep',
  agency: 'NOAA / National Weather Service Aviation Weather Center',
  product: 'Current U.S. PIREP / AIREP reports',
  url: 'https://aviationweather.gov/api/data/pirep',
  attribution: 'NOAA/NWS Aviation Weather Center',
} as const

const DEFAULT_POLL_MS = 60_000
const DEFAULT_TIMEOUT_MS = 20_000
const MAX_RETRY_MS = 15 * 60_000
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024

interface PirepRegionSpec {
  id: string
  bbox: readonly [number, number, number, number]
}

/**
 * Partition CONUS into seven cells to stay comfortably below AWC's 400-result
 * per-query ceiling even during busy weather. Territories are separate query
 * windows. Total steady-state traffic is 13 requests/minute, below AWC's
 * published 100 requests/minute limit.
 */
export const US_PIREP_REGIONS: readonly PirepRegionSpec[] = [
  { id: 'conus-nw', bbox: [36.0, -125.0, 49.6, -112.0] },
  { id: 'conus-nc', bbox: [36.0, -112.0, 49.6, -99.0] },
  { id: 'conus-ne', bbox: [36.0, -99.0, 49.6, -66.4] },
  { id: 'conus-sw', bbox: [24.3, -125.0, 36.0, -112.0] },
  { id: 'conus-sc', bbox: [24.3, -112.0, 36.0, -99.0] },
  { id: 'conus-se', bbox: [24.3, -99.0, 36.0, -82.0] },
  { id: 'conus-atlantic', bbox: [24.3, -82.0, 36.0, -66.4] },
  { id: 'alaska', bbox: [51.0, -180.0, 72.0, -129.0] },
  { id: 'hawaii', bbox: [18.8, -161.2, 22.4, -154.5] },
  { id: 'puerto-rico-usvi', bbox: [17.4, -68.6, 18.7, -64.4] },
  { id: 'guam-nmi', bbox: [13.0, 144.5, 20.8, 146.2] },
  { id: 'american-samoa', bbox: [-14.7, -171.2, -10.8, -168.0] },
]

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const result = Number(value)
    return Number.isFinite(result) ? result : null
  }
  return null
}

/** Parse one AWC PIREP/AIREP GeoJSON collection. */
export function parseUSPirepGeoJson(
  raw: unknown,
  retrievedAtMs: number,
  sourceUpdatedAtMs: number | null = null,
): USPirepRecord[] {
  if (!Number.isFinite(retrievedAtMs)) throw new RangeError('retrievedAtMs must be finite')
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { features?: unknown }).features)) {
    throw new Error('AWC PIREP response is not a GeoJSON FeatureCollection')
  }

  const byId = new Map<string, USPirepRecord>()
  for (const featureValue of (raw as { features: unknown[] }).features) {
    if (!featureValue || typeof featureValue !== 'object') continue
    const feature = featureValue as { id?: unknown; geometry?: unknown; properties?: unknown }
    if (!feature.properties || typeof feature.properties !== 'object') continue
    const properties = feature.properties as Record<string, unknown>

    const geometryValue = feature.geometry as { type?: unknown; coordinates?: unknown } | null
    const coordinates = Array.isArray(geometryValue?.coordinates) ? geometryValue.coordinates : null
    const longitude = numberOrNull(properties.lon) ??
      (coordinates && typeof coordinates[0] === 'number' ? coordinates[0] : null)
    const latitude = numberOrNull(properties.lat) ??
      (coordinates && typeof coordinates[1] === 'number' ? coordinates[1] : null)
    const geometry = longitude !== null && latitude !== null &&
      longitude >= -180 && longitude <= 180 && latitude >= -90 && latitude <= 90
      ? { type: 'Point' as const, coordinates: [longitude, latitude] as [number, number] }
      : null

    const observedAtMs = parseAWCTimestampMs(properties.obsTime ?? properties.observationTime)
    const receiptTimeMs = parseAWCTimestampMs(properties.receiptTime)
    const rawObservation =
      textOrNull(properties.rawOb) ??
      textOrNull(properties.rawPirep) ??
      textOrNull(properties.rawText)
    const featureId = feature.id ?? properties.id ?? properties.pirepId
    const idValue = typeof featureId === 'string' || typeof featureId === 'number'
      ? String(featureId)
      : null
    const id = idValue ?? (
      rawObservation && observedAtMs !== null
        ? `${SOURCE.id}:${observedAtMs}:${rawObservation}`
        : null
    )
    if (!id || (!geometry && !rawObservation)) continue

    const flightLevelRaw = numberOrNull(properties.fltLvl ?? properties.fltlvl ?? properties.flightLevel)
    const explicitAltitude = numberOrNull(properties.altitudeFt ?? properties.altitudeFtMsl)
    const altitudeFtMsl = explicitAltitude ?? (
      flightLevelRaw !== null ? flightLevelRaw * 100 : null
    )

    const record: USPirepRecord = {
      schemaVersion: 1,
      id,
      source: SOURCE,
      temporal: {
        observedAtMs,
        issuedAtMs: null,
        sourceUpdatedAtMs: receiptTimeMs ?? sourceUpdatedAtMs,
        retrievedAtMs,
        validFromMs: null,
        validUntilMs: null,
      },
      payload: {
        reportType: textOrNull(properties.pirepType ?? properties.airepType ?? properties.reportType ?? properties.data),
        rawObservation,
        stationOrFirId: textOrNull(properties.icaoId ?? properties.fir),
        aircraftType: textOrNull(properties.acType ?? properties.aircraftType),
        latitude,
        longitude,
        flightLevelHundredsFt: flightLevelRaw,
        altitudeFtMsl,
        temperatureC: numberOrNull(properties.temp ?? properties.temperature),
        windDirectionDeg: numberOrNull(properties.wdir ?? properties.windDirection),
        windSpeedKt: numberOrNull(properties.wspd ?? properties.windSpeed),
        visibilityStatuteMi: numberOrNull(properties.visib ?? properties.visibility),
        weather: textOrNull(properties.wxString ?? properties.weather),
        geometry,
        sourceProperties: properties,
      },
    }

    const prior = byId.get(id)
    const previousTime = prior?.temporal.observedAtMs ?? 0
    if (!prior || (observedAtMs ?? 0) >= previousTime) byId.set(id, record)
  }

  return [...byId.values()].sort((a, b) =>
    (b.temporal.observedAtMs ?? 0) - (a.temporal.observedAtMs ?? 0))
}

interface PirepRegionCache {
  spec: PirepRegionSpec
  records: USPirepRecord[]
  etag: string | null
  lastModified: string | null
  lastAttemptAtMs: number | null
  lastSuccessAtMs: number | null
  nextRefreshAtMs: number
  lastError: string | null
  failures: number
}

export class USPirepFeed {
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly userAgent: string
  private readonly pollIntervalMs: number
  private readonly timeoutMs: number
  private readonly regions: PirepRegionCache[]
  private inFlight: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private started = false

  constructor(options: USPirepFeedOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.userAgent = options.userAgent ??
      'OpenVFR/0.1 (+https://github.com/CosmicIndustries/openvfr-app)'
    this.pollIntervalMs = Math.max(DEFAULT_POLL_MS, options.pollIntervalMs ?? DEFAULT_POLL_MS)
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.regions = US_PIREP_REGIONS.map((spec) => ({
      spec,
      records: [],
      etag: null,
      lastModified: null,
      lastAttemptAtMs: null,
      lastSuccessAtMs: null,
      nextRefreshAtMs: 0,
      lastError: null,
      failures: 0,
    }))
  }

  async refresh(): Promise<void> {
    if (this.inFlight) return this.inFlight
    this.inFlight = Promise.all(this.regions.map((region) => this.refreshRegion(region)))
      .then(() => undefined)
      .finally(() => { this.inFlight = null })
    return this.inFlight
  }

  private async refreshRegion(region: PirepRegionCache): Promise<void> {
    if (region.nextRefreshAtMs > this.now()) return
    const attemptedAt = this.now()
    region.lastAttemptAtMs = attemptedAt
    const [south, west, north, east] = region.spec.bbox
    const url = new URL('https://aviationweather.gov/api/data/pirep')
    url.searchParams.set('bbox', [south, west, north, east].join(','))
    url.searchParams.set('age', '3')
    url.searchParams.set('format', 'geojson')

    const headers = new Headers({
      'User-Agent': this.userAgent,
      Accept: 'application/geo+json, application/json;q=0.9, */*;q=0.1',
    })
    if (region.etag) headers.set('If-None-Match', region.etag)
    if (region.lastModified) headers.set('If-Modified-Since', region.lastModified)

    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      })

      if (response.status === 304) {
        region.lastSuccessAtMs = this.now()
        region.lastError = null
        region.failures = 0
        region.nextRefreshAtMs = region.lastSuccessAtMs + this.cacheAwareInterval(response)
        return
      }
      if (response.status === 204) {
        region.records = []
        region.lastSuccessAtMs = this.now()
        region.lastError = null
        region.failures = 0
        region.nextRefreshAtMs = region.lastSuccessAtMs + this.cacheAwareInterval(response)
        return
      }
      if (!response.ok) throw new Error(`AWC PIREP ${region.spec.id} HTTP ${response.status}`)

      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_RESPONSE_BYTES) {
        throw new Error(`AWC PIREP ${region.spec.id} size outside accepted bounds (${bytes.byteLength} bytes)`)
      }

      const retrievedAtMs = this.now()
      const lastModified = response.headers.get('last-modified')
      const parsedLastModified = lastModified ? Date.parse(lastModified) : Number.NaN
      const sourceUpdatedAtMs = Number.isFinite(parsedLastModified) ? parsedLastModified : null
      let json: unknown
      try {
        json = JSON.parse(new TextDecoder().decode(bytes))
      } catch {
        throw new Error(`AWC PIREP ${region.spec.id} response is not valid JSON`)
      }
      const parsed = parseUSPirepGeoJson(json, retrievedAtMs, sourceUpdatedAtMs)
      region.records = parsed
      region.lastSuccessAtMs = retrievedAtMs
      // AWC caps most queries at 400 records. Do not silently call a capped
      // response complete; retain it but mark this geographic cell partial.
      region.lastError = parsed.length >= 400
        ? 'AWC returned the 400-record query ceiling; this cell may be truncated.'
        : null
      region.failures = 0
      region.etag = response.headers.get('etag') ?? region.etag
      region.lastModified = lastModified ?? region.lastModified
      region.nextRefreshAtMs = retrievedAtMs + this.cacheAwareInterval(response)
    } catch (error) {
      region.failures++
      const message = error instanceof Error ? error.message : String(error)
      region.lastError = message.slice(0, 300)
      const backoff = Math.min(MAX_RETRY_MS, this.pollIntervalMs * (2 ** Math.min(region.failures - 1, 4)))
      region.nextRefreshAtMs = this.now() + Math.max(this.pollIntervalMs, backoff)
      console.error(`[us-awc] PIREP ${region.spec.id} refresh failed; retaining its last good subset: ${region.lastError}`)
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
  }

  private scheduleNext(): void {
    if (!this.started) return
    const next = Math.min(...this.regions.map((region) => region.nextRefreshAtMs || this.now()))
    this.timer = setTimeout(() => {
      this.timer = null
      void this.refresh().finally(() => this.scheduleNext())
    }, Math.max(1_000, next - this.now()))
    this.timer.unref?.()
  }

  getStatus(): USPirepFeedStatus {
    const now = this.now()
    const regions: USPirepRegionStatus[] = this.regions.map((region) => {
      const age = region.lastSuccessAtMs === null ? null : now - region.lastSuccessAtMs
      const state: USPirepRegionStatus['state'] =
        region.lastSuccessAtMs === null
          ? (region.lastError ? 'unavailable' : 'starting')
          : region.lastError || (age !== null && age > 3 * this.pollIntervalMs)
            ? 'stale'
            : 'fresh'
      return {
        id: region.spec.id,
        state,
        recordCount: region.records.length,
        lastSuccessAtMs: region.lastSuccessAtMs,
        nextRefreshAtMs: region.nextRefreshAtMs || null,
        lastError: region.lastError,
      }
    })
    const allFresh = regions.every((region) => region.state === 'fresh')
    const allStarting = regions.every((region) => region.state === 'starting')
    const hasAnySuccess = regions.some((region) => region.lastSuccessAtMs !== null)
    const lastSuccessAtMs = this.regions.every((region) => region.lastSuccessAtMs !== null)
      ? Math.min(...this.regions.map((region) => region.lastSuccessAtMs!))
      : null
    const lastAttemptAtMs = this.regions.every((region) => region.lastAttemptAtMs !== null)
      ? Math.max(...this.regions.map((region) => region.lastAttemptAtMs!))
      : null
    const errors = regions.filter((region) => region.lastError).map((region) => `${region.id}: ${region.lastError}`)
    const nextRefreshAtMs = Math.min(...this.regions.map((region) => region.nextRefreshAtMs || Infinity))

    return {
      sourceId: SOURCE.id,
      state: allFresh ? 'fresh' : allStarting ? 'starting' : hasAnySuccess ? 'stale' : 'unavailable',
      recordCount: this.regions.reduce((total, region) => total + region.records.length, 0),
      regions,
      lastAttemptAtMs,
      lastSuccessAtMs,
      nextRefreshAtMs: Number.isFinite(nextRefreshAtMs) ? nextRefreshAtMs : null,
      lastError: errors.length ? errors.join('; ').slice(0, 500) : null,
    }
  }

  getRecords(options: {
    bbox?: readonly [number, number, number, number]
    limit?: number
    nowMs?: number
  } = {}): USPirepRecordWithFreshness[] {
    const limit = Math.max(1, Math.min(20_000, Math.floor(options.limit ?? 10_000)))
    const nowMs = options.nowMs ?? this.now()
    const records = new Map<string, USPirepRecord>()
    for (const region of this.regions) {
      for (const record of region.records) {
        records.set(record.id, record)
      }
    }

    let selected = [...records.values()]
    if (options.bbox) {
      const [south, west, north, east] = options.bbox
      selected = selected.filter((record) => {
        const { latitude, longitude } = record.payload
        return latitude !== null && longitude !== null &&
          latitude >= south && latitude <= north && longitude >= west && longitude <= east
      })
    }

    return selected
      .sort((a, b) => (b.temporal.observedAtMs ?? 0) - (a.temporal.observedAtMs ?? 0))
      .slice(0, limit)
      .map((record) => ({
        record,
        freshness: assessLiveDataFreshness(record, US_PIREP_FRESHNESS_POLICY, nowMs),
      }))
  }
}

export const usPirepFeed = new USPirepFeed()

export function startUSPirepPoller(): void {
  usPirepFeed.start()
}
