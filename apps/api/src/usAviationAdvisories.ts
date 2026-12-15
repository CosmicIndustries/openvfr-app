import {
  assessLiveDataFreshness,
  parseZonedTimestampMs,
  type FreshnessAssessment,
  type FreshnessPolicy,
  type NormalizedLiveRecord,
  type LiveDataSource,
} from '@open-vfr/shared/liveData'

export type USAviationAdvisoryKind = 'SIGMET' | 'G-AIRMET' | 'CWA' | 'AIRMET'

export type USAviationAdvisoryGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] }
  | { type: 'LineString'; coordinates: number[][] }
  | { type: 'MultiLineString'; coordinates: number[][][] }
  | { type: 'Point'; coordinates: number[] }
  | null

export interface USAviationAdvisoryPayload {
  kind: USAviationAdvisoryKind
  hazard: string | null
  severity: string | null
  product: string | null
  rawText: string | null
  geometry: USAviationAdvisoryGeometry
  /** Full AWC properties are retained so newly published fields are not lost. */
  sourceProperties: Record<string, unknown>
}

export type USAviationAdvisoryRecord = NormalizedLiveRecord<USAviationAdvisoryPayload>

export interface USAviationAdvisoryRecordWithFreshness {
  record: USAviationAdvisoryRecord
  freshness: FreshnessAssessment
}

export interface USAviationAdvisoryFeedStatus {
  sourceId: string
  state: 'starting' | 'fresh' | 'stale' | 'unavailable'
  recordCount: number
  lastAttemptAtMs: number | null
  lastSuccessAtMs: number | null
  sourceUpdatedAtMs: number | null
  nextRefreshAtMs: number | null
  lastError: string | null
}

export interface USAviationAdvisoryFeedOptions {
  fetchImpl?: typeof fetch
  now?: () => number
  userAgent?: string
  url?: string
  pollIntervalMs?: number
  timeoutMs?: number
  staleAfterPollMs?: number
}

export interface USAviationAdvisoryFeedSpec {
  kind: USAviationAdvisoryKind
  source: LiveDataSource
  url: string
  freshness: FreshnessPolicy
  pollIntervalMs: number
}

const minute = 60_000
const maxRetryMs = 15 * minute
const defaultTimeoutMs = 20_000
const userAgent = 'OpenVFR/0.1 (+https://github.com/CosmicIndustries/openvfr-app)'

export const US_AVIATION_ADVISORY_SPECS: Record<USAviationAdvisoryKind, USAviationAdvisoryFeedSpec> = {
  SIGMET: {
    kind: 'SIGMET',
    source: {
      id: 'noaa.awc.sigmet',
      agency: 'NOAA / National Weather Service Aviation Weather Center',
      product: 'Current domestic SIGMETs',
      url: 'https://aviationweather.gov/api/data/airsigmet?format=geojson',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    url: 'https://aviationweather.gov/api/data/airsigmet?format=geojson',
    freshness: {
      anchor: 'issuedAtMs',
      freshForMs: 60 * minute,
      staleAfterMs: 6 * 60 * minute,
      expireAtValidityEnd: true,
    },
    pollIntervalMs: minute,
  },
  'G-AIRMET': {
    kind: 'G-AIRMET',
    source: {
      id: 'noaa.awc.gairmet',
      agency: 'NOAA / National Weather Service Aviation Weather Center',
      product: 'Current CONUS G-AIRMETs',
      url: 'https://aviationweather.gov/api/data/gairmet?format=geojson',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    url: 'https://aviationweather.gov/api/data/gairmet?format=geojson',
    freshness: {
      anchor: 'issuedAtMs',
      freshForMs: 3 * 60 * minute,
      staleAfterMs: 12 * 60 * minute,
      expireAtValidityEnd: true,
    },
    pollIntervalMs: minute,
  },
  AIRMET: {
    kind: 'AIRMET',
    source: {
      id: 'noaa.awc.alaska-airmet',
      agency: 'NOAA / National Weather Service Aviation Weather Center',
      product: 'Current Alaska AIRMETs',
      url: 'https://aviationweather.gov/api/data/airmet?format=geojson',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    url: 'https://aviationweather.gov/api/data/airmet?format=geojson',
    freshness: {
      anchor: 'issuedAtMs',
      freshForMs: 2 * 60 * minute,
      staleAfterMs: 8 * 60 * minute,
      expireAtValidityEnd: true,
    },
    pollIntervalMs: 5 * minute,
  },
  CWA: {
    kind: 'CWA',
    source: {
      id: 'noaa.awc.cwa',
      agency: 'NOAA / National Weather Service Aviation Weather Center',
      product: 'Current Center Weather Advisories',
      url: 'https://aviationweather.gov/api/data/cwa?format=geojson',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    url: 'https://aviationweather.gov/api/data/cwa?format=geojson',
    freshness: {
      anchor: 'issuedAtMs',
      freshForMs: 30 * minute,
      staleAfterMs: 2 * 60 * minute,
      expireAtValidityEnd: true,
    },
    pollIntervalMs: 5 * minute,
  },
}

function recordString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

/** AWC uses epoch seconds for some validity fields and ISO UTC strings for others. */
export function parseAWCTimestampMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.abs(value) < 100_000_000_000 ? value * 1000 : value
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (/^\d{10}(?:\d{3})?$/.test(trimmed)) {
    const numeric = Number(trimmed)
    return trimmed.length === 10 ? numeric * 1000 : numeric
  }
  return parseZonedTimestampMs(trimmed)
}

function parseGeometry(value: unknown): USAviationAdvisoryGeometry {
  const geometry = asRecord(value)
  if (!geometry || !Array.isArray(geometry.coordinates)) return null
  const type = geometry.type
  if (
    type === 'Polygon' ||
    type === 'MultiPolygon' ||
    type === 'LineString' ||
    type === 'MultiLineString' ||
    type === 'Point'
  ) {
    return { type, coordinates: geometry.coordinates } as USAviationAdvisoryGeometry
  }
  return null
}

function stableHash(value: string): string {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** Parse an AWC GeoJSON FeatureCollection and preserve raw properties and geometry. */
export function parseUSAWCAviationAdvisories(
  raw: unknown,
  spec: USAviationAdvisoryFeedSpec,
  retrievedAtMs: number,
  httpUpdatedAtMs: number | null = null,
): USAviationAdvisoryRecord[] {
  if (!Number.isFinite(retrievedAtMs)) throw new RangeError('retrievedAtMs must be finite')
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { features?: unknown }).features)) {
    throw new Error(`AWC ${spec.kind} response is not a GeoJSON FeatureCollection`)
  }

  const byId = new Map<string, USAviationAdvisoryRecord>()
  const features = (raw as { features: unknown[] }).features

  for (const featureValue of features) {
    const feature = asRecord(featureValue)
    const properties = asRecord(feature?.properties)
    if (!feature || !properties) continue

    const geometry = parseGeometry(feature.geometry)
    const rawText =
      recordString(properties.rawAirSigmet) ??
      recordString(properties.rawSigmet) ??
      recordString(properties.rawAirmet) ??
      recordString(properties.rawCwa) ??
      recordString(properties.rawText) ??
      recordString(properties.text)
    const issuedAtMs = parseAWCTimestampMs(
      properties.creationTime ?? properties.issueTime ?? properties.sent ?? properties.issuedAt,
    )
    const validFromMs = parseAWCTimestampMs(
      properties.validTimeFrom ?? properties.validFrom ?? properties.startTime,
    )
    const validUntilMs = parseAWCTimestampMs(
      properties.validTimeTo ?? properties.validUntil ?? properties.endTime ?? properties.expires,
    )
    const receiptTimeMs = parseAWCTimestampMs(properties.receiptTime)
    const sourceUpdatedAtMs = receiptTimeMs ?? httpUpdatedAtMs

    const featureId = feature.id
    const propertyId =
      properties.airSigmetId ??
      properties.gmlId ??
      properties.gml_id ??
      properties.id ??
      properties.productId
    const upstreamId =
      typeof propertyId === 'string' || typeof propertyId === 'number'
        ? String(propertyId)
        : typeof featureId === 'string' || typeof featureId === 'number'
          ? String(featureId)
          : null
    const fingerprint = JSON.stringify([
      properties.icaoId ?? null,
      rawText,
      issuedAtMs,
      validFromMs,
      validUntilMs,
      geometry,
    ])
    const id = upstreamId ?? `${spec.source.id}:${stableHash(fingerprint)}`
    const currentUpdated = sourceUpdatedAtMs ?? issuedAtMs ?? 0

    const record: USAviationAdvisoryRecord = {
      schemaVersion: 1,
      id,
      source: spec.source,
      temporal: {
        observedAtMs: null,
        issuedAtMs,
        sourceUpdatedAtMs,
        retrievedAtMs,
        validFromMs,
        validUntilMs,
      },
      payload: {
        kind: spec.kind,
        hazard: recordString(properties.hazard),
        severity: recordString(properties.severity),
        product: recordString(properties.product ?? properties.airsigmetType ?? properties.gairmetType),
        rawText,
        geometry,
        sourceProperties: properties,
      },
    }

    const prior = byId.get(id)
    const priorUpdated = prior?.temporal.sourceUpdatedAtMs ?? prior?.temporal.issuedAtMs ?? 0
    if (!prior || currentUpdated >= priorUpdated) byId.set(id, record)
  }

  return [...byId.values()].sort((a, b) =>
    (a.temporal.issuedAtMs ?? 0) - (b.temporal.issuedAtMs ?? 0))
}

function collectPositions(value: unknown, positions: [number, number][]): void {
  if (!Array.isArray(value)) return
  if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
    positions.push([value[0], value[1]])
    return
  }
  for (const child of value) collectPositions(child, positions)
}

function geometryIntersectsBbox(
  geometry: USAviationAdvisoryGeometry,
  bbox: readonly [number, number, number, number],
): boolean {
  if (!geometry) return false
  const positions: [number, number][] = []
  collectPositions(geometry.coordinates, positions)
  if (!positions.length) return false

  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
  for (const [longitude, latitude] of positions) {
    west = Math.min(west, longitude)
    east = Math.max(east, longitude)
    south = Math.min(south, latitude)
    north = Math.max(north, latitude)
  }
  const [querySouth, queryWest, queryNorth, queryEast] = bbox
  return east >= queryWest && west <= queryEast &&
    north >= querySouth && south <= queryNorth
}

export class USAviationAdvisoryFeed {
  private readonly spec: USAviationAdvisoryFeedSpec
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly userAgent: string
  private readonly url: string
  private readonly pollIntervalMs: number
  private readonly timeoutMs: number
  private readonly staleAfterPollMs: number
  private records: USAviationAdvisoryRecord[] = []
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

  constructor(spec: USAviationAdvisoryFeedSpec, options: USAviationAdvisoryFeedOptions = {}) {
    this.spec = spec
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.userAgent = options.userAgent ?? userAgent
    this.url = options.url ?? spec.url
    this.pollIntervalMs = Math.max(spec.pollIntervalMs, options.pollIntervalMs ?? spec.pollIntervalMs)
    this.timeoutMs = options.timeoutMs ?? defaultTimeoutMs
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
      Accept: 'application/geo+json, application/json;q=0.9, */*;q=0.1',
    })
    if (this.etag) headers.set('If-None-Match', this.etag)
    if (this.lastModified) headers.set('If-Modified-Since', this.lastModified)

    try {
      const response = await this.fetchImpl(this.url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      })

      if (response.status === 204) {
        const retrievedAtMs = this.now()
        this.records = []
        this.lastSuccessAtMs = retrievedAtMs
        this.sourceUpdatedAtMs = null
        this.lastError = null
        this.failures = 0
        this.nextRefreshAtMs = retrievedAtMs + this.cacheAwareInterval(response)
        return
      }
      if (response.status === 304) {
        this.lastSuccessAtMs = this.now()
        this.lastError = null
        this.failures = 0
        this.nextRefreshAtMs = this.lastSuccessAtMs + this.cacheAwareInterval(response)
        return
      }
      if (!response.ok) throw new Error(`AWC ${this.spec.kind} HTTP ${response.status}`)

      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength === 0 || bytes.byteLength > 32 * 1024 * 1024) {
        throw new Error(`AWC ${this.spec.kind} response size outside accepted bounds (${bytes.byteLength} bytes)`)
      }

      const retrievedAtMs = this.now()
      const lastModified = response.headers.get('last-modified')
      const parsedLastModified = lastModified ? Date.parse(lastModified) : Number.NaN
      const httpUpdatedAtMs = Number.isFinite(parsedLastModified) ? parsedLastModified : null
      let json: unknown
      try {
        json = JSON.parse(new TextDecoder().decode(bytes))
      } catch {
        throw new Error(`AWC ${this.spec.kind} response is not valid JSON`)
      }
      const parsed = parseUSAWCAviationAdvisories(json, this.spec, retrievedAtMs, httpUpdatedAtMs)

      // An empty FeatureCollection is a valid snapshot for a warning product.
      this.records = parsed
      this.sourceUpdatedAtMs = httpUpdatedAtMs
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
      const backoff = Math.min(maxRetryMs, this.pollIntervalMs * (2 ** Math.min(this.failures - 1, 4)))
      this.nextRefreshAtMs = this.now() + Math.max(this.pollIntervalMs, backoff)
      console.error(`[us-awc] ${this.spec.kind} refresh failed; keeping last good snapshot: ${this.lastError}`)
    }
  }

  private cacheAwareInterval(response: Response): number {
    const cacheControl = response.headers.get('cache-control') ?? ''
    const match = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl)
    if (!match) return this.pollIntervalMs
    const maxAgeMs = Number(match[1]) * 1000
    if (!Number.isFinite(maxAgeMs)) return this.pollIntervalMs
    return Math.max(this.pollIntervalMs, Math.min(5 * minute, maxAgeMs))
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
    const due = this.nextRefreshAtMs ?? this.now() + this.pollIntervalMs
    this.timer = setTimeout(() => {
      this.timer = null
      void this.refresh().finally(() => this.scheduleNext())
    }, Math.max(1_000, due - this.now()))
    this.timer.unref?.()
  }

  getStatus(): USAviationAdvisoryFeedStatus {
    const age = this.lastSuccessAtMs === null ? null : this.now() - this.lastSuccessAtMs
    const state: USAviationAdvisoryFeedStatus['state'] =
      this.lastSuccessAtMs === null
        ? (this.lastError ? 'unavailable' : 'starting')
        : age !== null && age <= this.staleAfterPollMs ? 'fresh' : 'stale'
    return {
      sourceId: this.spec.source.id,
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
  } = {}): USAviationAdvisoryRecordWithFreshness[] {
    const limit = Math.max(1, Math.min(5_000, Math.floor(options.limit ?? 2_000)))
    const nowMs = options.nowMs ?? this.now()
    const selected = options.bbox
      ? this.records.filter((record) => geometryIntersectsBbox(record.payload.geometry, options.bbox!))
      : this.records
    return selected.slice(0, limit).map((record) => ({
      record,
      freshness: assessLiveDataFreshness(record, this.spec.freshness, nowMs),
    }))
  }
}

export const usSigmetFeed = new USAviationAdvisoryFeed(US_AVIATION_ADVISORY_SPECS.SIGMET)
export const usGAirmetFeed = new USAviationAdvisoryFeed(US_AVIATION_ADVISORY_SPECS['G-AIRMET'])
export const usCwaFeed = new USAviationAdvisoryFeed(US_AVIATION_ADVISORY_SPECS.CWA)
export const usAlaskaAirmetFeed = new USAviationAdvisoryFeed(US_AVIATION_ADVISORY_SPECS.AIRMET)

export function startUSAWCAviationAdvisoryPollers(): void {
  usSigmetFeed.start()
  usGAirmetFeed.start()
  usCwaFeed.start()
  usAlaskaAirmetFeed.start()
}
