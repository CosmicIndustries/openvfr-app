import {
  assessLiveDataFreshness,
  parseZonedTimestampMs,
  type FreshnessAssessment,
  type NormalizedLiveRecord,
} from '@open-vfr/shared/liveData'

export type NWSAlertGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] }
  | { type: 'Point'; coordinates: number[] }
  | { type: 'LineString'; coordinates: number[][] }
  | null

export interface NWSAlertPayload {
  event: string
  headline: string | null
  description: string | null
  instruction: string | null
  areaDescription: string | null
  severity: string | null
  urgency: string | null
  certainty: string | null
  status: string | null
  messageType: string | null
  category: string | null
  response: string | null
  senderName: string | null
  affectedZones: string[]
  geocode: Record<string, string[]>
  geometry: NWSAlertGeometry
}

export type NWSAlertRecord = NormalizedLiveRecord<NWSAlertPayload>

export interface NWSAlertRecordWithFreshness {
  record: NWSAlertRecord
  freshness: FreshnessAssessment
}

export interface NWSAlertFeedStatus {
  sourceId: string
  state: 'starting' | 'fresh' | 'stale' | 'unavailable'
  recordCount: number
  lastAttemptAtMs: number | null
  lastSuccessAtMs: number | null
  sourceUpdatedAtMs: number | null
  nextRefreshAtMs: number | null
  lastError: string | null
}

export interface NWSAlertFeedOptions {
  fetchImpl?: typeof fetch
  now?: () => number
  userAgent?: string
  url?: string
  pollIntervalMs?: number
  timeoutMs?: number
  staleAfterPollMs?: number
}

const SOURCE = {
  id: 'noaa.nws.active-alerts',
  agency: 'National Oceanic and Atmospheric Administration / National Weather Service',
  product: 'National active alerts GeoJSON',
  url: 'https://api.weather.gov/alerts/active?status=actual&message_type=alert,update',
  license: 'U.S. Government public data; preserve source attribution',
  attribution: 'NOAA / National Weather Service',
} as const

const DEFAULT_POLL_MS = 60_000
const DEFAULT_TIMEOUT_MS = 20_000
const MAX_RETRY_MS = 15 * 60_000

export const NWS_ALERT_FRESHNESS_POLICY = {
  anchor: 'issuedAtMs',
  freshForMs: 2 * 60 * 60_000,
  staleAfterMs: 12 * 60 * 60_000,
  expireAtValidityEnd: true,
} as const

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function parseNwsGeometry(value: unknown): NWSAlertGeometry {
  if (!value || typeof value !== 'object') return null
  const candidate = value as { type?: unknown; coordinates?: unknown }
  const type = candidate.type
  const coordinates = candidate.coordinates
  if (!Array.isArray(coordinates)) return null

  if (type === 'Polygon' || type === 'MultiPolygon' ||
      type === 'Point' || type === 'LineString') {
    return { type, coordinates } as NWSAlertGeometry
  }
  return null
}

function parseGeocode(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const output: Record<string, string[]> = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const values = stringArray(raw)
    if (values.length) output[key] = values
  }
  return output
}

/** Parse the NWS active-alert GeoJSON FeatureCollection without discarding the source geometry. */
export function parseNWSActiveAlerts(
  raw: unknown,
  retrievedAtMs: number,
  sourceUpdatedAtMs: number | null = null,
): NWSAlertRecord[] {
  if (!Number.isFinite(retrievedAtMs)) throw new RangeError('retrievedAtMs must be finite')
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { features?: unknown }).features)) {
    throw new Error('NWS active-alert response is not a GeoJSON FeatureCollection')
  }

  const byId = new Map<string, NWSAlertRecord>()
  for (const feature of (raw as { features: unknown[] }).features) {
    if (!feature || typeof feature !== 'object') continue
    const item = feature as {
      id?: unknown
      properties?: unknown
      geometry?: unknown
    }
    if (!item.properties || typeof item.properties !== 'object') continue
    const properties = item.properties as Record<string, unknown>
    const id = textOrNull(properties.id) ?? textOrNull(item.id) ?? textOrNull(properties['@id'])
    const event = textOrNull(properties.event)
    if (!id || !event) continue

    const issuedAtMs = parseZonedTimestampMs(textOrNull(properties.sent))
    const validFromMs = parseZonedTimestampMs(
      textOrNull(properties.onset) ?? textOrNull(properties.effective),
    )
    const validUntilMs = parseZonedTimestampMs(
      textOrNull(properties.expires) ?? textOrNull(properties.ends),
    )
    const updatedAtMs = parseZonedTimestampMs(textOrNull(properties.updated))

    const record: NWSAlertRecord = {
      schemaVersion: 1,
      id,
      source: SOURCE,
      temporal: {
        observedAtMs: null,
        issuedAtMs,
        sourceUpdatedAtMs: updatedAtMs ?? sourceUpdatedAtMs,
        retrievedAtMs,
        validFromMs,
        validUntilMs,
      },
      payload: {
        event,
        headline: textOrNull(properties.headline),
        description: textOrNull(properties.description),
        instruction: textOrNull(properties.instruction),
        areaDescription: textOrNull(properties.areaDesc),
        severity: textOrNull(properties.severity),
        urgency: textOrNull(properties.urgency),
        certainty: textOrNull(properties.certainty),
        status: textOrNull(properties.status),
        messageType: textOrNull(properties.messageType),
        category: textOrNull(properties.category),
        response: textOrNull(properties.response),
        senderName: textOrNull(properties.senderName),
        affectedZones: stringArray(properties.affectedZones),
        geocode: parseGeocode(properties.geocode),
        geometry: parseNwsGeometry(item.geometry),
      },
    }

    const previous = byId.get(id)
    const previousUpdated = previous?.temporal.sourceUpdatedAtMs ?? previous?.temporal.issuedAtMs ?? 0
    const currentUpdated = record.temporal.sourceUpdatedAtMs ?? record.temporal.issuedAtMs ?? 0
    if (!previous || currentUpdated >= previousUpdated) byId.set(id, record)
  }

  return [...byId.values()].sort((a, b) =>
    (b.temporal.issuedAtMs ?? 0) - (a.temporal.issuedAtMs ?? 0))
}

function collectPositions(value: unknown, positions: [number, number][]): void {
  if (!Array.isArray(value)) return
  if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
    positions.push([value[0], value[1]])
    return
  }
  for (const child of value) collectPositions(child, positions)
}

/** Coarse geometry-envelope filter for map viewport queries. */
function geometryIntersectsBbox(
  geometry: NWSAlertGeometry,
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

export class NWSAlertFeed {
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly userAgent: string
  private readonly url: string
  private readonly pollIntervalMs: number
  private readonly timeoutMs: number
  private readonly staleAfterPollMs: number
  private records: NWSAlertRecord[] = []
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

  constructor(options: NWSAlertFeedOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.userAgent = options.userAgent ??
      'OpenVFR/0.1 (+https://github.com/CosmicIndustries/openvfr-app)'
    this.url = options.url ?? SOURCE.url
    // NWS asks clients to poll the alerts service no more frequently than every 30s.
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
      Accept: 'application/geo+json, application/ld+json;q=0.9, */*;q=0.1',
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
      if (!response.ok) throw new Error(`NWS active alerts HTTP ${response.status}`)

      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength === 0 || bytes.byteLength > 32 * 1024 * 1024) {
        throw new Error(`NWS active-alert response size outside accepted bounds (${bytes.byteLength} bytes)`)
      }

      const retrievedAtMs = this.now()
      const lastModified = response.headers.get('last-modified')
      const parsedLastModified = lastModified ? Date.parse(lastModified) : Number.NaN
      const sourceUpdatedAtMs = Number.isFinite(parsedLastModified) ? parsedLastModified : null

      let json: unknown
      try {
        json = JSON.parse(new TextDecoder().decode(bytes))
      } catch {
        throw new Error('NWS active-alert response is not valid JSON')
      }

      // An empty FeatureCollection is a valid snapshot: it means no active
      // alerts, not a failed ingest.
      const parsed = parseNWSActiveAlerts(json, retrievedAtMs, sourceUpdatedAtMs)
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
      console.error(`[us-nws] active alert refresh failed; keeping last good snapshot: ${this.lastError}`)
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

  getStatus(): NWSAlertFeedStatus {
    const age = this.lastSuccessAtMs === null ? null : this.now() - this.lastSuccessAtMs
    const state: NWSAlertFeedStatus['state'] =
      this.lastSuccessAtMs === null
        ? (this.lastError ? 'unavailable' : 'starting')
        : age !== null && age <= this.staleAfterPollMs ? 'fresh' : 'stale'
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
  } = {}): NWSAlertRecordWithFreshness[] {
    const limit = Math.max(1, Math.min(5_000, Math.floor(options.limit ?? 3_000)))
    const nowMs = options.nowMs ?? this.now()
    const selected = options.bbox
      ? this.records.filter((record) => geometryIntersectsBbox(record.payload.geometry, options.bbox!))
      : this.records

    return selected.slice(0, limit).map((record) => ({
      record,
      freshness: assessLiveDataFreshness(record, NWS_ALERT_FRESHNESS_POLICY, nowMs),
    }))
  }
}

export const nwsAlertFeed = new NWSAlertFeed()

export function startNWSAlertPoller(): void {
  nwsAlertFeed.start()
}
