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

  it('registers the implemented national AWC METAR cache with observation-time freshness', () => {
    const metar = getUSDataSource('noaa.awc.metar')
    expect(metar?.refreshMode).toBe('poll')
    expect(metar?.pollIntervalMs).toBe(60_000)
    expect(metar?.freshness?.anchor).toBe('observedAtMs')
  })

  it('registers the NWS national active-alert feed with expiry-aware freshness', () => {
    const alerts = getUSDataSource('noaa.nws.active-alerts')
    expect(alerts?.refreshMode).toBe('poll')
    expect(alerts?.pollIntervalMs).toBe(60_000)
    expect(alerts?.freshness?.anchor).toBe('issuedAtMs')
    expect(alerts?.freshness?.expireAtValidityEnd).toBe(true)
  })

  it('registers the implemented AWC PIREP feed with observation-time freshness', () => {
    const pirep = getUSDataSource('noaa.awc.pirep')
    expect(pirep?.refreshMode).toBe('poll')
    expect(pirep?.pollIntervalMs).toBe(60_000)
    expect(pirep?.freshness?.anchor).toBe('observedAtMs')
  })

  it('registers the AWC advisory feeds with product-specific expiry policies', () => {
    const sigmet = getUSDataSource('noaa.awc.sigmet')
    const gairmet = getUSDataSource('noaa.awc.gairmet')
    const cwa = getUSDataSource('noaa.awc.cwa')
    expect(sigmet?.freshness?.expireAtValidityEnd).toBe(true)
    expect(sigmet?.source.url).not.toContain('types=')
    expect(gairmet?.freshness?.expireAtValidityEnd).toBe(true)
    expect(cwa?.pollIntervalMs).toBe(5 * 60_000)
    const alaska = getUSDataSource('noaa.awc.alaska-airmet')
    expect(alaska?.pollIntervalMs).toBe(5 * 60_000)
    expect(alaska?.source.url).toContain('/api/data/airmet')
  })

  it('registers NWS active alerts with an expiry-aware polling policy', () => {
    const alerts = getUSDataSource('noaa.nws.active-alerts')
    expect(alerts?.refreshMode).toBe('poll')
    expect(alerts?.pollIntervalMs).toBe(60_000)
    expect(alerts?.freshness?.anchor).toBe('issuedAtMs')
    expect(alerts?.freshness?.expireAtValidityEnd).toBe(true)
  })

  it('registers the implemented AWC TAF cache with validity-aware freshness', () => {
    const taf = getUSDataSource('noaa.awc.taf')
    expect(taf?.refreshMode).toBe('poll')
    expect(taf?.pollIntervalMs).toBe(60_000)
    expect(taf?.freshness?.anchor).toBe('issuedAtMs')
    expect(taf?.freshness?.expireAtValidityEnd).toBe(true)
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
