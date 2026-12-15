import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseAWCTimestampMs,
  parseUSAWCAviationAdvisories,
  USAviationAdvisoryFeed,
  US_AVIATION_ADVISORY_SPECS,
} from './usAviationAdvisories'

const retrievedAt = Date.UTC(2026, 11, 15, 18, 10, 0)
const issueAt = Date.UTC(2026, 11, 15, 18)
const validFrom = Date.UTC(2026, 11, 15, 18)
const validUntil = Date.UTC(2026, 11, 15, 22)

const sigmetFeature = {
  type: 'Feature',
  id: 12345,
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [-90.0, 30.0],
      [-88.0, 30.0],
      [-88.0, 32.0],
      [-90.0, 32.0],
      [-90.0, 30.0],
    ]],
  },
  properties: {
    airSigmetId: 12345,
    icaoId: 'KKCI',
    receiptTime: '2026-12-15T18:01:00Z',
    creationTime: '2026-12-15T18:00:00Z',
    validTimeFrom: validFrom / 1000,
    validTimeTo: validUntil / 1000,
    airSigmetType: 'SIGMET',
    hazard: 'TURB',
    severity: 'SEV',
    rawAirSigmet: 'WSUS31 KKCI 151800\nSIGMET X VALID UNTIL 2200Z',
    altitudeLow1: 180,
    altitudeHi1: 450,
  },
}

test('AWC timestamp parser distinguishes epoch seconds, milliseconds and zoned ISO strings', () => {
  assert.equal(parseAWCTimestampMs(validFrom / 1000), validFrom)
  assert.equal(parseAWCTimestampMs(validFrom), validFrom)
  assert.equal(parseAWCTimestampMs('2026-12-15T13:00:00-05:00'), issueAt)
  assert.equal(parseAWCTimestampMs('2026-12-15T13:00:00'), null)
  assert.equal(parseAWCTimestampMs(null), null)
})

test('AWC advisory parser keeps SIGMET geometry, raw text and validity timestamps', () => {
  const records = parseUSAWCAviationAdvisories(
    { type: 'FeatureCollection', features: [sigmetFeature] },
    US_AVIATION_ADVISORY_SPECS.SIGMET,
    retrievedAt,
    retrievedAt - 60_000,
  )
  assert.equal(records.length, 1)
  const record = records[0]!
  assert.equal(record.id, '12345')
  assert.equal(record.payload.kind, 'SIGMET')
  assert.equal(record.payload.hazard, 'TURB')
  assert.equal(record.payload.rawText, 'WSUS31 KKCI 151800\nSIGMET X VALID UNTIL 2200Z')
  assert.equal(record.temporal.issuedAtMs, issueAt)
  assert.equal(record.temporal.validFromMs, validFrom)
  assert.equal(record.temporal.validUntilMs, validUntil)
  assert.equal(record.temporal.sourceUpdatedAtMs, issueAt + 60_000)
  assert.equal(record.temporal.retrievedAtMs, retrievedAt)
  assert.equal(record.payload.geometry?.type, 'Polygon')
})

test('AWC advisory parser accepts empty current products and rejects invalid collections', () => {
  assert.deepEqual(
    parseUSAWCAviationAdvisories(
      { type: 'FeatureCollection', features: [] },
      US_AVIATION_ADVISORY_SPECS.SIGMET,
      retrievedAt,
    ),
    [],
  )
  assert.throws(
    () => parseUSAWCAviationAdvisories({ features: 'not-an-array' }, US_AVIATION_ADVISORY_SPECS.SIGMET, retrievedAt),
    /FeatureCollection/,
  )
})

test('AWC advisory feed uses ETags and preserves last good data after failure', async () => {
  let fail = false
  let calls = 0
  const feed = new USAviationAdvisoryFeed(US_AVIATION_ADVISORY_SPECS.SIGMET, {
    now: () => retrievedAt,
    fetchImpl: async (_input, init) => {
      calls++
      if (fail) return new Response('unavailable', { status: 503 })
      if (calls > 1) {
        const headers = new Headers(init?.headers)
        assert.equal(headers.get('if-none-match'), '"sigmet-1"')
        return new Response(null, { status: 304, headers: { 'Cache-Control': 'max-age=60' } })
      }
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [sigmetFeature] }), {
        status: 200,
        headers: {
          'Content-Type': 'application/geo+json',
          'Cache-Control': 'max-age=60',
          ETag: '"sigmet-1"',
        },
      })
    },
  })

  await feed.refresh()
  assert.equal(feed.getStatus().recordCount, 1)
  await feed.refresh()
  assert.equal(feed.getStatus().recordCount, 1)
  fail = true
  await feed.refresh()
  assert.equal(feed.getStatus().recordCount, 1)
  assert.match(feed.getStatus().lastError ?? '', /503/)
})


test('Alaska AIRMET uses its own AWC source and regional product identity', () => {
  const spec = US_AVIATION_ADVISORY_SPECS.AIRMET
  assert.equal(spec.kind, 'AIRMET')
  assert.equal(spec.source.id, 'noaa.awc.alaska-airmet')
  assert.equal(spec.url, 'https://aviationweather.gov/api/data/airmet?format=geojson')

  const records = parseUSAWCAviationAdvisories({
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      id: 'AK-AIRMET-1',
      geometry: { type: 'Polygon', coordinates: [[[-151, 60], [-149, 60], [-149, 62], [-151, 60]]] },
      properties: {
        issueTime: '2026-12-15T18:00:00Z',
        validTimeFrom: 1797357600,
        validTimeTo: 1797372000,
        hazard: 'ICE',
        rawText: 'AIRMET ZULU FOR ICING VALID UNTIL 2200Z',
      },
    }],
  }, spec, retrievedAt)

  assert.equal(records.length, 1)
  assert.equal(records[0]?.payload.kind, 'AIRMET')
});
