import { describe, expect, it } from 'vitest'
import {
  assessLiveDataFreshness,
  parseZonedTimestampMs,
  type NormalizedLiveRecord,
} from './liveData'

const now = Date.UTC(2026, 11, 15, 13, 0, 0)

function record(overrides: Partial<NormalizedLiveRecord['temporal']> = {}): NormalizedLiveRecord {
  return {
    schemaVersion: 1,
    id: 'sample-1',
    source: {
      id: 'noaa.awc.metar',
      agency: 'NOAA',
      product: 'METAR',
      url: 'https://aviationweather.gov/data/api/',
    },
    temporal: {
      observedAtMs: now - 2 * 60_000,
      issuedAtMs: now - 60_000,
      sourceUpdatedAtMs: null,
      retrievedAtMs: now,
      validFromMs: null,
      validUntilMs: null,
      ...overrides,
    },
    payload: { station: 'KBQK' },
  }
}

describe('assessLiveDataFreshness', () => {
  const policy = { anchor: 'observedAtMs' as const, freshForMs: 15 * 60_000, staleAfterMs: 90 * 60_000 }

  it('uses observation time, not local retrieval time', () => {
    expect(assessLiveDataFreshness(record(), policy, now).state).toBe('fresh')
    expect(assessLiveDataFreshness(record({ observedAtMs: now - 40 * 60_000 }), policy, now).state).toBe('aging')
  })

  it('marks old observations stale even if just retrieved', () => {
    const r = record({ observedAtMs: now - 2 * 60 * 60_000, retrievedAtMs: now })
    expect(assessLiveDataFreshness(r, policy, now).state).toBe('stale')
  })

  it('uses the effective window independently of source age', () => {
    expect(assessLiveDataFreshness(
      record({ validFromMs: now + 60_000 }),
      policy,
      now,
    ).state).toBe('not-yet-valid')

    expect(assessLiveDataFreshness(
      record({ validUntilMs: now }),
      policy,
      now,
    ).state).toBe('expired')
  })

  it('keeps missing source timestamps unknown', () => {
    expect(assessLiveDataFreshness(
      record({ observedAtMs: null }),
      policy,
      now,
    ).state).toBe('unknown')
  })

  it('detects implausible future source timestamps', () => {
    expect(assessLiveDataFreshness(
      record({ observedAtMs: now + 10 * 60_000 }),
      policy,
      now,
    ).state).toBe('clock-skew')
  })

  it('rejects an invalid age policy', () => {
    expect(() => assessLiveDataFreshness(
      record(),
      { anchor: 'observedAtMs', freshForMs: 90, staleAfterMs: 10 },
      now,
    )).toThrow(RangeError)
  })
})

describe('parseZonedTimestampMs', () => {
  it('parses explicit UTC and offset timestamps', () => {
    expect(parseZonedTimestampMs('2026-12-15T13:00:00Z')).toBe(now)
    expect(parseZonedTimestampMs('2026-12-15T08:00:00-05:00')).toBe(now)
  })

  it('rejects timezone-naive and malformed timestamps', () => {
    expect(parseZonedTimestampMs('2026-12-15T13:00:00')).toBeNull()
    expect(parseZonedTimestampMs('2026-12-15')).toBeNull()
    expect(parseZonedTimestampMs('not-a-date')).toBeNull()
    expect(parseZonedTimestampMs(null)).toBeNull()
  })
})
