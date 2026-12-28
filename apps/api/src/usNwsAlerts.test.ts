import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assessLiveDataFreshness } from '@open-vfr/shared/liveData'
import {
  NWSAlertFeed,
  NWS_ALERT_FRESHNESS_POLICY,
  parseNWSActiveAlerts,
} from './usNwsAlerts'

const retrievedAt = Date.UTC(2026, 11, 15, 18, 5, 0)
const activeAlert = {
  type: 'Feature',
  id: 'https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.123456',
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [-81.70, 31.10],
      [-81.20, 31.10],
      [-81.20, 31.50],
      [-81.70, 31.50],
      [-81.70, 31.10],
    ]],
  },
  properties: {
    id: 'https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.123456',
    event: 'Severe Thunderstorm Warning',
    headline: 'Severe Thunderstorm Warning issued December 15 at 1:00PM EST',
    description: 'Severe thunderstorms are occurring.',
    instruction: 'Take shelter indoors.',
    areaDesc: 'Brunswick and coastal Glynn County',
    severity: 'Severe',
    urgency: 'Immediate',
    certainty: 'Observed',
    status: 'Actual',
    messageType: 'Alert',
    category: 'Met',
    response: 'Shelter',
    senderName: 'NWS Jacksonville FL',
    sent: '2026-12-15T13:00:00-05:00',
    effective: '2026-12-15T13:00:00-05:00',
    onset: '2026-12-15T13:00:00-05:00',
    expires: '2026-12-15T13:45:00-05:00',
    ends: '2026-12-15T13:45:00-05:00',
    updated: '2026-12-15T13:02:00-05:00',
    affectedZones: ['https://api.weather.gov/zones/forecast/GAZ165'],
    geocode: { SAME: ['013127'], UGC: ['GAZ165'] },
  },
}

test('NWS active alert parser preserves geometry and source validity times', () => {
  const records = parseNWSActiveAlerts(
    { type: 'FeatureCollection', features: [activeAlert] },
    retrievedAt,
    retrievedAt - 30_000,
  )
  assert.equal(records.length, 1)
  const record = records[0]!
  assert.equal(record.payload.event, 'Severe Thunderstorm Warning')
  assert.equal(record.payload.severity, 'Severe')
  assert.equal(record.payload.affectedZones[0], 'https://api.weather.gov/zones/forecast/GAZ165')
  assert.deepEqual(record.payload.geocode, { SAME: ['013127'], UGC: ['GAZ165'] })
  assert.equal(record.temporal.observedAtMs, null)
  assert.equal(record.temporal.issuedAtMs, Date.UTC(2026, 11, 15, 18))
  assert.equal(record.temporal.validUntilMs, Date.UTC(2026, 11, 15, 18, 45))
  assert.equal(record.temporal.retrievedAtMs, retrievedAt)
  assert.equal(record.temporal.sourceUpdatedAtMs, Date.UTC(2026, 11, 15, 18, 2))
  assert.equal(record.payload.geometry?.type, 'Polygon')
})

test('NWS alert freshness expires at the actual alert validity end', () => {
  const record = parseNWSActiveAlerts(
    { type: 'FeatureCollection', features: [activeAlert] },
    retrievedAt,
  )[0]!
  assert.equal(
    assessLiveDataFreshness(
      record,
      NWS_ALERT_FRESHNESS_POLICY,
      Date.UTC(2026, 11, 15, 18, 44),
    ).state,
    'fresh',
  )
  assert.equal(
    assessLiveDataFreshness(
      record,
      NWS_ALERT_FRESHNESS_POLICY,
      Date.UTC(2026, 11, 15, 18, 45),
    ).state,
    'expired',
  )
})

test('NWS parser fails closed on invalid feature collections and missing IDs', () => {
  assert.throws(() => parseNWSActiveAlerts({ type: 'FeatureCollection' }, retrievedAt), /FeatureCollection/)
  const noId = { ...activeAlert, id: null, properties: { ...activeAlert.properties, id: null } }
  assert.equal(parseNWSActiveAlerts({ features: [noId] }, retrievedAt).length, 0)
})

test('NWS parser accepts a valid empty active-alert collection', () => {
  assert.deepEqual(parseNWSActiveAlerts({ type: 'FeatureCollection', features: [] }, retrievedAt), [])
})

test('NWS feed reuses ETags and keeps the last good snapshot on upstream failure', async () => {
  let fail = false
  let calls = 0
  const feed = new NWSAlertFeed({
    now: () => retrievedAt,
    fetchImpl: async (_input, init) => {
      calls++
      if (fail) return new Response('unavailable', { status: 503 })
      if (calls > 1) {
        const headers = new Headers(init?.headers)
        assert.equal(headers.get('if-none-match'), '"nws-alerts-1"')
        return new Response(null, { status: 304, headers: { 'Cache-Control': 'max-age=60' } })
      }
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [activeAlert] }), {
        status: 200,
        headers: {
          'Content-Type': 'application/geo+json',
          'Cache-Control': 'max-age=60',
          'ETag': '"nws-alerts-1"',
          'Last-Modified': new Date(retrievedAt - 60_000).toUTCString(),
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
