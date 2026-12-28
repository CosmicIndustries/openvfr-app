import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseUSPirepGeoJson,
  USPirepFeed,
  US_PIREP_REGIONS,
  US_PIREP_FRESHNESS_POLICY,
} from './usPireps'
import { assessLiveDataFreshness } from '@open-vfr/shared/liveData'

const retrievedAt = Date.UTC(2026, 11, 15, 18, 0, 0)
const feature = {
  type: 'Feature',
  id: 246810,
  geometry: { type: 'Point', coordinates: [-81.47, 31.26] },
  properties: {
    receiptTime: '2026-12-15T17:56:00Z',
    obsTime: retrievedAt / 1000 - 300,
    icaoId: 'KJAX',
    acType: 'C172',
    lat: 31.26,
    lon: -81.47,
    fltLvl: '095',
    fltLvlType: 'DURC',
    temp: -4,
    wdir: 210,
    wspd: 24,
    visib: 5,
    wxString: ' turbulence / light rime icing',
    rawOb: 'UA /OV JAX090020 /TM 1755 /FL095 /TP C172 /TB LGT /IC LGT RIME',
    pirepType: 'UA',
  },
}

test('PIREP parser preserves report text, geometry, actual observation time and altitude units', () => {
  const records = parseUSPirepGeoJson(
    { type: 'FeatureCollection', features: [feature] },
    retrievedAt,
    retrievedAt - 60_000,
  )
  assert.equal(records.length, 1)
  const record = records[0]!
  assert.equal(record.id, '246810')
  assert.equal(record.payload.reportType, 'UA')
  assert.equal(record.payload.stationOrFirId, 'KJAX')
  assert.equal(record.payload.aircraftType, 'C172')
  assert.deepEqual(record.payload.geometry, { type: 'Point', coordinates: [-81.47, 31.26] })
  assert.equal(record.payload.flightLevelHundredsFt, 95)
  assert.equal(record.payload.altitudeFtMsl, 9500)
  assert.equal(record.payload.temperatureC, -4)
  assert.equal(record.payload.windDirectionDeg, 210)
  assert.equal(record.payload.windSpeedKt, 24)
  assert.equal(record.temporal.observedAtMs, retrievedAt - 300_000)
  assert.equal(record.temporal.sourceUpdatedAtMs, Date.UTC(2026, 11, 15, 17, 56))
  assert.equal(record.temporal.retrievedAtMs, retrievedAt)
})

test('PIREP parser rejects invalid source collection and keeps missing observation time unknown', () => {
  assert.throws(() => parseUSPirepGeoJson({ features: 'not-array' }, retrievedAt), /FeatureCollection/)
  const unknown = {
    ...feature,
    id: 246811,
    properties: { ...feature.properties, obsTime: undefined },
  }
  const record = parseUSPirepGeoJson({ features: [unknown] }, retrievedAt)[0]!
  assert.equal(record.temporal.observedAtMs, null)
  assert.equal(
    assessLiveDataFreshness(record, US_PIREP_FRESHNESS_POLICY, retrievedAt).state,
    'unknown',
  )
})

test('PIREP parser deduplicates repeated IDs and ignores unusable features', () => {
  const older = {
    ...feature,
    properties: { ...feature.properties, obsTime: retrievedAt / 1000 - 600 },
  }
  const newer = feature
  const unusable = { type: 'Feature', properties: {}, geometry: null }
  const records = parseUSPirepGeoJson(
    { features: [older, newer, unusable] },
    retrievedAt,
  )
  assert.equal(records.length, 1)
  assert.equal(records[0]?.temporal.observedAtMs, retrievedAt - 300_000)
})

test('PIREPs are fetched from bounded, non-overlapping U.S. regions', () => {
  assert.equal(US_PIREP_REGIONS.length, 12)
  const ids = US_PIREP_REGIONS.map((region) => region.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const region of US_PIREP_REGIONS) {
    const [south, west, north, east] = region.bbox
    assert.ok(south < north)
    assert.ok(west < east)
  }
})

test('shared PIREP feed polls every U.S. region once and exposes region health', async () => {
  const requests: URL[] = []
  let call = 0
  const feed = new USPirepFeed({
    now: () => retrievedAt,
    fetchImpl: async (input) => {
      requests.push(new URL(String(input)))
      call++
      return new Response(JSON.stringify({
        type: 'FeatureCollection',
        features: [{
          ...feature,
          id: 246810 + call,
          properties: { ...feature.properties, obsTime: retrievedAt / 1000 - 120 },
        }],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/geo+json', 'Cache-Control': 'max-age=60' },
      })
    },
  })

  await feed.refresh()
  assert.equal(requests.length, US_PIREP_REGIONS.length)
  assert.ok(requests.every((url) => url.searchParams.get('format') === 'geojson'))
  assert.ok(requests.every((url) => url.searchParams.get('age') === '3'))
  const status = feed.getStatus()
  assert.equal(status.state, 'fresh')
  assert.equal(status.regions.length, US_PIREP_REGIONS.length)
  assert.equal(feed.getRecords().length, US_PIREP_REGIONS.length)
})
