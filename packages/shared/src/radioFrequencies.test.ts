import { describe, it, expect } from 'vitest'
import { serviceLabel, serviceRank, sortFrequencies, effectiveService } from './radioFrequencies'

describe('radioFrequencies', () => {
  it('lists in reading order, stable among equals', () => {
    const got = sortFrequencies([
      { service: 'APP', freq_mhz: 124.68 }, { service: 'TWR', freq_mhz: 118.6 }, { service: 'ATIS', freq_mhz: 118.38 },
      { service: 'APP', freq_mhz: 124.205 }, { service: 'WEIRD', freq_mhz: 1 }, { service: 'SMC', freq_mhz: 121.9 },
    ])
    expect(got.map((f) => f.freq_mhz)).toEqual([118.38, 121.9, 118.6, 124.68, 124.205, 1])
  })
  it('labels services readably', () => {
    expect(serviceLabel('ACS')).toBe('ACC')
    expect(serviceLabel('SMC')).toBe('GROUND')
    expect(serviceLabel('XYZ')).toBe('XYZ')
    expect(serviceRank('twr')).toBeLessThan(serviceRank('app'))
  })
})

describe('a "<Place> Radio" channel typed INFO / OTHER is RADIO', () => {
  it('relabels a generic type when the callsign says Radio', () => {
    expect(serviceLabel('INFO', 'SÖVDE RADIO')).toBe('RADIO')
    expect(serviceLabel('OTHER', 'Fly Club Radio')).toBe('RADIO')
    expect(effectiveService('', 'Falköping Radio')).toBe('RADIO')
  })
  it('never changes a specific type or an unrelated callsign', () => {
    expect(serviceLabel('AFIS', 'Visby Radio')).toBe('AFIS')
    expect(serviceLabel('TWR', 'Kristianstad Radio')).toBe('TWR')
    expect(serviceLabel('INFO', 'Sweden Information')).toBe('INFO')
    expect(serviceLabel('INFO', 'Radio Control Tower')).toBe('INFO')
    expect(serviceLabel('INFO')).toBe('INFO')
  })
  it('sorts it as air-ground radio (before the tower), not as flight information', () => {
    const list = [{ service: 'INFO', callsign: 'Sweden Information' }, { service: 'INFO', callsign: 'Sövde Radio' }, { service: 'TWR', callsign: 'x' }]
    expect(sortFrequencies(list).map((f) => f.callsign)).toEqual(['Sövde Radio', 'x', 'Sweden Information'])
    expect(serviceRank('INFO', 'Sövde Radio')).toBe(serviceRank('RADIO'))
  })
})
