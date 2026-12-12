import { describe, it, expect } from 'vitest'
import { heightLabel, airspaceLimitLabel } from './units'

describe('heightLabel', () => {
  it('feet with the aviation units, metres with the metric ones', () => {
    expect(heightLabel(1436, { distance: 'nm' })).toBe('1,436 ft')
    expect(heightLabel(1436, { distance: 'km' })).toBe('438 m')
  })
})

describe('airspaceLimitLabel', () => {
  const nm = { distance: 'nm' as const }, km = { distance: 'km' as const }
  it('aviation units: metres become feet, feet stay', () => {
    expect(airspaceLimitLabel('300m AGL', nm)).toBe('984ft AGL')
    expect(airspaceLimitLabel('1700ft MSL', nm)).toBe('1700ft MSL')
  })
  it('metric units: feet become metres, metres stay', () => {
    expect(airspaceLimitLabel('1700ft MSL', km)).toBe('518m MSL')
    expect(airspaceLimitLabel('300m AGL', km)).toBe('300m AGL')
  })
  it('spaces, case and a missing reference', () => {
    expect(airspaceLimitLabel('300 M AGL', nm)).toBe('984ft AGL')
    expect(airspaceLimitLabel('1,500 FT', km)).toBe('457m')
  })
  it('flight levels, SFC/GND/UNL and unknown text are left as published', () => {
    for (const l of ['FL095', 'SFC', 'GND', 'UNL', 'FL095 or 1000ft']) {
      expect(airspaceLimitLabel(l, nm)).toBe(l)
      expect(airspaceLimitLabel(l, km)).toBe(l)
    }
    expect(airspaceLimitLabel(undefined, nm)).toBe('')
  })
})
