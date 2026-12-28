/**
 * Shared normalized envelope for external/agency data feeds.
 *
 * All timestamps are Unix milliseconds (UTC). Keep source observation,
 * publication, validity and local retrieval times distinct: retrieval time
 * is never evidence that the upstream observation itself is current.
 */

export const LIVE_DATA_SCHEMA_VERSION = 1 as const

export type LiveDataFreshness =
  | 'fresh'
  | 'aging'
  | 'stale'
  | 'expired'
  | 'not-yet-valid'
  | 'unknown'
  | 'clock-skew'

export type TimestampField =
  | 'observedAtMs'
  | 'issuedAtMs'
  | 'sourceUpdatedAtMs'
  | 'retrievedAtMs'

export interface LiveDataSource {
  /** Stable identifier, e.g. "faa.nasr", "noaa.awc.metar", "nasa.firms.viirs". */
  id: string
  agency: string
  product: string
  /** Exact upstream endpoint or product landing page. */
  url: string
  /** SPDX identifier or a concise source-specific license/terms reference. */
  license?: string
  attribution?: string
}

export interface LiveDataTemporal {
  /** Time the physical observation/measurement was made. */
  observedAtMs: number | null
  /** Time the source issued/published this record or forecast. */
  issuedAtMs: number | null
  /** Upstream modification time, when the source exposes one. */
  sourceUpdatedAtMs: number | null
  /** Ingestion time on our side. Never substitute this for an observation time. */
  retrievedAtMs: number
  /** Inclusive start of the record's operational/effective window. */
  validFromMs: number | null
  /** Exclusive end of the operational/effective window. */
  validUntilMs: number | null
}

export interface NormalizedLiveRecord<TPayload = unknown> {
  schemaVersion: typeof LIVE_DATA_SCHEMA_VERSION
  id: string
  source: LiveDataSource
  temporal: LiveDataTemporal
  payload: TPayload
}

export interface FreshnessPolicy {
  /** Which source timestamp controls age for this product family. */
  anchor: TimestampField
  /** Up to this age is fresh. */
  freshForMs: number
  /** Beyond freshForMs but no older than this is aging; after this is stale. */
  staleAfterMs: number
  /** A record past validUntilMs is expired, independent of retrieval age. */
  expireAtValidityEnd?: boolean
  /** Small allowance for upstream clock skew before reporting clock-skew. */
  futureToleranceMs?: number
}

export interface FreshnessAssessment {
  state: LiveDataFreshness
  ageMs: number | null
  anchorAtMs: number | null
  validUntilMs: number | null
}

/**
 * Assess product freshness at read time.
 *
 * Policies are product-specific: METAR freshness is anchored to observation
 * time, TAF to issue time plus its validity window, radar/satellite to scan
 * time, and NASR/CIFP to publication/effective-cycle metadata.
 */
export function assessLiveDataFreshness<T>(
  record: NormalizedLiveRecord<T>,
  policy: FreshnessPolicy,
  nowMs: number = Date.now(),
): FreshnessAssessment {
  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(policy.freshForMs) ||
    !Number.isFinite(policy.staleAfterMs) ||
    policy.freshForMs < 0 ||
    policy.staleAfterMs < policy.freshForMs
  ) {
    throw new RangeError('Invalid live-data freshness policy or clock value')
  }

  const { validFromMs, validUntilMs } = record.temporal

  if (validFromMs !== null && nowMs < validFromMs) {
    return { state: 'not-yet-valid', ageMs: null, anchorAtMs: record.temporal[policy.anchor], validUntilMs }
  }

  if (
    policy.expireAtValidityEnd !== false &&
    validUntilMs !== null &&
    nowMs >= validUntilMs
  ) {
    return { state: 'expired', ageMs: null, anchorAtMs: record.temporal[policy.anchor], validUntilMs }
  }

  const anchorAtMs = record.temporal[policy.anchor]
  if (anchorAtMs === null || !Number.isFinite(anchorAtMs)) {
    return { state: 'unknown', ageMs: null, anchorAtMs: null, validUntilMs }
  }

  const ageMs = nowMs - anchorAtMs
  if (ageMs < -(policy.futureToleranceMs ?? 5 * 60_000)) {
    return { state: 'clock-skew', ageMs, anchorAtMs, validUntilMs }
  }

  const nonNegativeAgeMs = Math.max(0, ageMs)
  const state: LiveDataFreshness =
    nonNegativeAgeMs <= policy.freshForMs ? 'fresh'
      : nonNegativeAgeMs <= policy.staleAfterMs ? 'aging'
        : 'stale'

  return { state, ageMs: nonNegativeAgeMs, anchorAtMs, validUntilMs }
}

/**
 * Parse a timestamp only when the source supplied an explicit UTC designator
 * or numeric offset. Date-only and timezone-naive strings are rejected so
 * host-local timezone settings can never silently change a flight-data time.
 */
export function parseZonedTimestampMs(value: string | null | undefined): number | null {
  if (!value) return null
  const text = value.trim()
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) return null
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) ? parsed : null
}
