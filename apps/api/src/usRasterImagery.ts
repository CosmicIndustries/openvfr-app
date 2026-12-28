import {
  assessLiveDataFreshness,
  type FreshnessAssessment,
  type FreshnessPolicy,
  type LiveDataSource,
} from '@open-vfr/shared/liveData'

export type USRasterFeedId = 'noaa.mrms' | 'noaa.goes'

export interface USRasterFeedSpec {
  source: LiveDataSource
  imageServerUrl: string
  metadataRefreshMs: number
  freshness: FreshnessPolicy
  expectedCadence: string
}

export interface USRasterFeedMetadata {
  source: LiveDataSource
  observedAtMs: number | null
  sourceUpdatedAtMs: number | null
  retrievedAtMs: number
  freshness: FreshnessAssessment
  state: 'starting' | 'fresh' | 'aging' | 'stale' | 'unavailable' | 'unknown'
  expectedCadence: string
  imageServerUrl: string
  lastError: string | null
}

export interface USRasterImageResult {
  bytes: Uint8Array
  contentType: string
  metadata: USRasterFeedMetadata
}

export const US_RASTER_FEED_SPECS: Record<USRasterFeedId, USRasterFeedSpec> = {
  'noaa.mrms': {
    source: {
      id: 'noaa.mrms',
      agency: 'NOAA / National Weather Service',
      product: 'Multi-Radar/Multi-Sensor base reflectivity composite',
      url: 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer',
      license: 'U.S. Government work; public domain',
      attribution: 'NOAA / National Weather Service',
    },
    imageServerUrl: 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer',
    metadataRefreshMs: 2 * 60_000,
    freshness: {
      anchor: 'observedAtMs',
      freshForMs: 10 * 60_000,
      staleAfterMs: 20 * 60_000,
    },
    expectedCadence: 'MRMS composite updates every five minutes; service time extent refreshes approximately every ten minutes',
  },
  'noaa.goes': {
    source: {
      id: 'noaa.goes',
      agency: 'NOAA / NESDIS',
      product: 'Merged GOES-East/GOES-West GeoColor latest imagery',
      url: 'https://satellitemaps.nesdis.noaa.gov/arcgis/rest/services/Most_Recent_MERGEDGC/ImageServer',
      license: 'U.S. Government work; public domain',
      attribution: 'NOAA / NESDIS',
    },
    imageServerUrl: 'https://satellitemaps.nesdis.noaa.gov/arcgis/rest/services/Most_Recent_MERGEDGC/ImageServer',
    metadataRefreshMs: 5 * 60_000,
    freshness: {
      anchor: 'observedAtMs',
      freshForMs: 20 * 60_000,
      staleAfterMs: 40 * 60_000,
    },
    expectedCadence: 'Merged GOES GeoColor imagery adds a new scan about every ten to fifteen minutes depending on scan mode',
  },
}

interface ArcGisTimeInfo {
  timeExtent?: unknown
}

interface ArcGisServiceMetadata {
  timeInfo?: ArcGisTimeInfo
  serviceDescription?: string
  description?: string
  error?: { message?: string }
}

function parseEpochMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.abs(value) < 100_000_000_000 ? value * 1000 : value
  }
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value)
    if (Number.isFinite(n)) return Math.abs(n) < 100_000_000_000 ? n * 1000 : n
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function safeDimension(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value < 256 || value > 1024) {
    throw new RangeError('Raster image dimensions must be integers from 256 to 1024 pixels')
  }
  return value
}

export class USArcGisRasterFeed {
  readonly spec: USRasterFeedSpec
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly userAgent: string
  private metadata: ArcGisServiceMetadata | null = null
  private metadataRetrievedAtMs: number | null = null
  private metadataLastModifiedAtMs: number | null = null
  private metadataExpiresAtMs = 0
  private etag: string | null = null
  private lastError: string | null = null
  private metadataInFlight: Promise<void> | null = null

  constructor(
    spec: USRasterFeedSpec,
    options: { fetchImpl?: typeof fetch; now?: () => number; userAgent?: string } = {},
  ) {
    this.spec = spec
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.userAgent = options.userAgent ??
      'OpenVFR/0.1 (+https://github.com/CosmicIndustries/openvfr-app)'
  }

  async refreshMetadata(force = false): Promise<void> {
    if (!force && this.metadata && this.metadataExpiresAtMs > this.now()) return
    if (this.metadataInFlight) return this.metadataInFlight

    this.metadataInFlight = this.refreshMetadataOnce().finally(() => {
      this.metadataInFlight = null
    })
    return this.metadataInFlight
  }

  private async refreshMetadataOnce(): Promise<void> {
    const url = new URL(this.spec.imageServerUrl)
    url.searchParams.set('f', 'json')
    const headers = new Headers({ 'User-Agent': this.userAgent, Accept: 'application/json' })
    if (this.etag) headers.set('If-None-Match', this.etag)

    try {
      const response = await this.fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(20_000),
      })
      if (response.status === 304 && this.metadata) {
        this.metadataRetrievedAtMs = this.now()
        this.metadataExpiresAtMs = this.now() + this.spec.metadataRefreshMs
        this.lastError = null
        return
      }
      if (!response.ok) throw new Error(`ArcGIS image service metadata HTTP ${response.status}`)

      const data = await response.json() as ArcGisServiceMetadata
      if (data.error) throw new Error(data.error.message ?? 'ArcGIS image service metadata error')
      if (!data.timeInfo || !Array.isArray(data.timeInfo.timeExtent)) {
        throw new Error('ArcGIS image service did not expose timeInfo.timeExtent')
      }

      const retrievedAt = this.now()
      const lastModified = response.headers.get('last-modified')
      const parsedLastModified = lastModified ? Date.parse(lastModified) : Number.NaN
      this.metadata = data
      this.metadataRetrievedAtMs = retrievedAt
      this.metadataLastModifiedAtMs = Number.isFinite(parsedLastModified) ? parsedLastModified : null
      this.metadataExpiresAtMs = retrievedAt + this.spec.metadataRefreshMs
      this.etag = response.headers.get('etag') ?? this.etag
      this.lastError = null
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.lastError = message.slice(0, 300)
      console.error(`[us-raster] ${this.spec.source.id} metadata refresh failed: ${this.lastError}`)
    }
  }

  getMetadata(): USRasterFeedMetadata {
    const retrievedAtMs = this.metadataRetrievedAtMs
    const timeExtent = this.metadata?.timeInfo?.timeExtent
    const observedAtMs = Array.isArray(timeExtent)
      ? parseEpochMs(timeExtent[1])
      : null

    const temporal = {
      schemaVersion: 1 as const,
      id: this.spec.source.id,
      source: this.spec.source,
      temporal: {
        observedAtMs,
        issuedAtMs: null,
        sourceUpdatedAtMs: this.metadataLastModifiedAtMs,
        retrievedAtMs: retrievedAtMs ?? this.now(),
        validFromMs: Array.isArray(timeExtent) ? parseEpochMs(timeExtent[0]) : null,
        validUntilMs: observedAtMs,
      },
      payload: null,
    }

    const freshness = retrievedAtMs === null
      ? { state: 'unknown', ageMs: null, anchorAtMs: null, validUntilMs: null } as FreshnessAssessment
      : assessLiveDataFreshness(temporal, this.spec.freshness, this.now())

    const state: USRasterFeedMetadata['state'] =
      retrievedAtMs === null
        ? (this.lastError ? 'unavailable' : 'starting')
        : freshness.state === 'fresh' || freshness.state === 'aging' || freshness.state === 'stale'
          ? freshness.state
          : freshness.state === 'unknown' ? 'unknown' as USRasterFeedMetadata['state'] : 'stale'

    return {
      source: this.spec.source,
      observedAtMs,
      sourceUpdatedAtMs: this.metadataLastModifiedAtMs,
      retrievedAtMs: retrievedAtMs ?? this.now(),
      freshness,
      state,
      expectedCadence: this.spec.expectedCadence,
      imageServerUrl: this.spec.imageServerUrl,
      lastError: this.lastError,
    }
  }

  async getImage(
    bbox: readonly [number, number, number, number],
    width = 1024,
    height = 768,
  ): Promise<USRasterImageResult> {
    const [south, west, north, east] = bbox
    if (
      !bbox.every(Number.isFinite) ||
      south < -90 || north > 90 ||
      west < -180 || east > 180 ||
      south >= north || west >= east
    ) {
      throw new RangeError('Invalid raster image bbox; expected south,west,north,east')
    }

    const safeWidth = safeDimension(width, 1024)
    const safeHeight = safeDimension(height, 768)

    await this.refreshMetadata()
    const metadata = this.getMetadata()

    const url = new URL(`${this.spec.imageServerUrl.replace(/\/+$/, '')}/exportImage`)
    url.searchParams.set('bbox', [west, south, east, north].join(','))
    url.searchParams.set('bboxSR', '4326')
    url.searchParams.set('imageSR', '4326')
    url.searchParams.set('size', `${safeWidth},${safeHeight}`)
    url.searchParams.set('format', 'png32')
    url.searchParams.set('transparent', 'true')
    url.searchParams.set('f', 'image')

    const response = await this.fetchImpl(url, {
      headers: { 'User-Agent': this.userAgent, Accept: 'image/png' },
      signal: AbortSignal.timeout(45_000),
    })
    if (!response.ok) {
      throw new Error(`ArcGIS image export HTTP ${response.status}`)
    }

    const contentType = response.headers.get('content-type') ?? 'application/octet-stream'
    if (!contentType.toLowerCase().startsWith('image/')) {
      const body = (await response.text()).slice(0, 300)
      throw new Error(`ArcGIS export returned ${contentType}: ${body}`)
    }

    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length === 0 || bytes.length > 16 * 1024 * 1024) {
      throw new Error(`ArcGIS image size outside accepted bounds (${bytes.length} bytes)`)
    }

    return { bytes, contentType, metadata }
  }
}

export const usMrmsRadarFeed = new USArcGisRasterFeed(US_RASTER_FEED_SPECS['noaa.mrms'])
export const usGoesGeoColorFeed = new USArcGisRasterFeed(US_RASTER_FEED_SPECS['noaa.goes'])
