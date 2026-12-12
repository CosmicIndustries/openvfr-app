import { describe, it, expect } from 'vitest'
import { metarNarrative, staleWindInfo } from './wxFormat'
import type { MetarDecoded } from './fetchWx'

const base = (qnh: string | null) => ({ qnh } as unknown as MetarDecoded)

describe('metarNarrative QNH', () => {
  it('hPa token', () => {
    expect(metarNarrative(base('Q1013')).some(l => l === 'QNH 1013 hPa.')).toBe(true)
  })
  it('inches of mercury are converted, not printed as hPa', () => {
    const line = metarNarrative(base('A2992')).find(l => l.startsWith('QNH'))
    expect(line).toBe('QNH 1013 hPa.')
  })
})

describe('staleWindInfo', () => {
  const now = Date.parse('2026-12-12T12:00:00Z')
  const ago = (min: number) => now - min * 60_000
  it('METAR wind is usable up to 2 h, stale after', () => {
    expect(staleWindInfo('metar', ago(90), now)).toBeNull()
    expect(staleWindInfo('metar', ago(121), now)).toEqual({ ageLabel: '2h 01m ago' })
  })
  it('model wind is usable up to 1 h, stale after', () => {
    expect(staleWindInfo('station', ago(45), now)).toBeNull()
    expect(staleWindInfo('station', ago(61), now)).toEqual({ ageLabel: '1h 01m ago' })
  })
  it('unknown observation time counts as stale', () => {
    expect(staleWindInfo('metar', null, now)).toEqual({ ageLabel: null })
    expect(staleWindInfo('station', undefined, now)).toEqual({ ageLabel: null })
  })
})
