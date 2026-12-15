import { describe, expect, it } from 'vitest'
import { getUSDataSource, US_DATA_SOURCES } from './usDataSources'

describe('US_DATA_SOURCES', () => {
  it('uses unique stable source identifiers', () => {
    const ids = US_DATA_SOURCES.map((entry) => entry.source.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('defines positive poll intervals where polling is configured', () => {
    for (const entry of US_DATA_SOURCES) {
      if (entry.refreshMode === 'poll') {
        expect(entry.pollIntervalMs).not.toBeNull()
        expect(entry.pollIntervalMs!).toBeGreaterThan(0)
      }
    }
  })

  it('keeps FAA SWIFT marked development-only', () => {
    expect(getUSDataSource('faa.swim.scds')?.use).toBe('development-only')
  })

  it('keeps access-gated products explicit', () => {
    expect(getUSDataSource('faa.nms')?.access).toBe('faa-contract')
    expect(getUSDataSource('faa.sua-gateway')?.access).toBe('faa-registration')
    expect(getUSDataSource('nasa.firms')?.access).toBe('free-api-key')
  })

  it('returns undefined for unknown IDs', () => {
    expect(getUSDataSource('made.up')).toBeUndefined()
  })
})
