import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseCsvRows,
  parseUSMetarCacheCsv,
  USMetarFeed,
  parseUSATafCacheXml,
  USTafFeed,
  US_TAF_FRESHNESS_POLICY,
} from './usAviationWeather'
import { assessLiveDataFreshness } from '@open-vfr/shared/liveData'

const retrievedAt = Date.UTC(2026, 11, 15, 13, 0, 0)

test('CSV parser handles quotes, commas, escaped quotes and CRLF', () => {
  assert.deepEqual(parseCsvRows('a,b,c\r\n1,"wind, gusts","said ""hello"""\r\n'), [
    ['a', 'b', 'c'],
    ['1', 'wind, gusts', 'said "hello"'],
  ])
})

test('US METAR parser normalizes source time and preserves duplicate cloud layers', () => {
  const csv = [
    'raw_text,station_id,observation_time,latitude,longitude,temp_c,dewpoint_c,wind_dir_degrees,wind_speed_kt,wind_gust_kt,visibility_statute_mi,altim_in_hg,sea_level_pressure_mb,wx_string,sky_cover,cloud_base_ft_agl,sky_cover,cloud_base_ft_agl,flight_category,elevation_m,metar_type',
    '"KBQK 151255Z 18010KT 10SM SCT025 BKN040 21/18 A3000",KBQK,2026-12-15T12:55:00Z,31.26,-81.47,21,18,180,10,,10,30.00,1015,,SCT,2500,BKN,4000,VFR,7,METAR',
    '"KJFK 151251Z 21012KT 10SM CLR 8/02 A2992",KJFK,2026-12-15T12:51:00Z,40.64,-73.78,8,2,210,12,,10,29.92,1013,,CLR,,,,VFR,4,METAR',
    '"CYYZ 151250Z 27010KT 10SM CLR 5/00 A3000",CYYZ,2026-12-15T12:50:00Z,43.68,-79.63,5,0,270,10,,10,30.00,1015,,CLR,,,,VFR,170,METAR',
    '"KBQK 151155Z 17008KT 10SM CLR 20/17 A3000",KBQK,2026-12-15T11:55:00Z,31.26,-81.47,20,17,170,8,,10,30.00,1015,,CLR,,,,VFR,7,METAR',
  ].join('\r\n')

  const records = parseUSMetarCacheCsv(csv, retrievedAt, retrievedAt - 60_000)
  assert.equal(records.length, 2)
  assert.equal(records[0]?.payload.stationId, 'KBQK')
  assert.equal(records[0]?.payload.temperatureC, 21)
  assert.ok(Math.abs((records[0]?.payload.elevationFtMsl ?? 0) - 22.96588) < 0.001)
  assert.deepEqual(records[0]?.payload.clouds, [
    { cover: 'SCT', baseFtAgl: 2500 },
    { cover: 'BKN', baseFtAgl: 4000 },
  ])
  assert.equal(records[0]?.temporal.observedAtMs, Date.UTC(2026, 11, 15, 12, 55))
  assert.equal(records[0]?.temporal.retrievedAtMs, retrievedAt)
  assert.equal(records[0]?.temporal.sourceUpdatedAtMs, retrievedAt - 60_000)
})

test('unknown or invalid source times are rejected, not replaced with retrieval time', () => {
  const csv = [
    'raw_text,station_id,observation_time,latitude,longitude,temp_c',
    'METAR KBQK,KBQK,2026-12-15T12:55:00,31.26,-81.47,21',
    'METAR KJFK,KJFK,not-a-date,40.64,-73.78,8',
  ].join('\n')
  assert.equal(parseUSMetarCacheCsv(csv, retrievedAt).length, 0)
})

test('malformed CSV headers and unterminated quotes fail closed', () => {
  assert.throws(() => parseUSMetarCacheCsv('raw_text,other\na,b', retrievedAt), /header/)
  assert.throws(() => parseCsvRows('a,b\n1,"unterminated'), /unterminated/)
})


const awcCsv = [
  'raw_text,station_id,observation_time,latitude,longitude,temp_c,dewpoint_c,wind_dir_degrees,wind_speed_kt,wind_gust_kt,visibility_statute_mi,altim_in_hg,sea_level_pressure_mb,wx_string,sky_cover,cloud_base_ft_agl,sky_cover,cloud_base_ft_agl,flight_category,elevation_m,metar_type',
  '"KBQK 151255Z 18010KT 10SM SCT025 BKN040 21/18 A3000",KBQK,2026-12-15T12:55:00Z,31.26,-81.47,21,18,180,10,,10,30.00,1015,,SCT,2500,BKN,4000,VFR,7,METAR',
].join('\r\n')

test('shared AWC poller loads one national snapshot and reuses validators', async () => {
  let now = retrievedAt
  const requests: RequestInit[] = []
  let fetchCount = 0
  const feed = new USMetarFeed({
    now: () => now,
    fetchImpl: async (_input, init) => {
      requests.push(init ?? {})
      fetchCount++
      if (fetchCount === 1) {
        return new Response(awcCsv, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv',
            'Cache-Control': 'max-age=60',
            'ETag': '"awc-snapshot-1"',
            'Last-Modified': new Date(now - 60_000).toUTCString(),
          },
        })
      }
      return new Response(null, {
        status: 304,
        headers: { 'Cache-Control': 'max-age=60' },
      })
    },
    pollIntervalMs: 60_000,
  })

  await feed.refresh()
  const first = feed.getStatus()
  assert.equal(first.state, 'fresh')
  assert.equal(first.recordCount, 1)
  assert.equal(feed.getRecords()[0]?.record.payload.stationId, 'KBQK')

  now += 60_000
  await feed.refresh()
  assert.equal(fetchCount, 2)
  const secondHeaders = new Headers(requests[1]?.headers)
  assert.equal(secondHeaders.get('if-none-match'), '"awc-snapshot-1"')
  assert.equal(feed.getStatus().recordCount, 1)
  assert.equal(feed.getStatus().lastSuccessAtMs, now)
})

test('a failed refresh keeps the last good snapshot and reports the failure', async () => {
  let fail = false
  const feed = new USMetarFeed({
    now: () => retrievedAt,
    fetchImpl: async () => fail
      ? new Response('upstream error', { status: 503 })
      : new Response(awcCsv, { status: 200 }),
  })

  await feed.refresh()
  fail = true
  await feed.refresh()

  const status = feed.getStatus()
  assert.equal(status.state, 'fresh')
  assert.equal(status.recordCount, 1)
  assert.match(status.lastError ?? '', /503/)
  assert.equal(feed.getRecords()[0]?.record.payload.stationId, 'KBQK')
})


const awcTafXml = `<?xml version="1.0" encoding="UTF-8"?>
<response><data>
  <TAF>
    <raw_text>TAF KBQK 151200Z 1512/1612 18010KT P6SM SCT025</raw_text>
    <station_id>KBQK</station_id>
    <issue_time>2026-12-15T12:00:00Z</issue_time>
    <valid_time_from>2026-12-15T12:00:00Z</valid_time_from>
    <valid_time_to>2026-12-16T12:00:00Z</valid_time_to>
    <latitude>31.26</latitude>
    <longitude>-81.47</longitude>
  </TAF>
</data></response>`

test('AWC TAF XML parser preserves issue and validity timestamps', () => {
  const records = parseUSATafCacheXml(awcTafXml, retrievedAt, retrievedAt - 60_000)
  assert.equal(records.length, 1)
  const record = records[0]!
  assert.equal(record.payload.stationId, 'KBQK')
  assert.match(record.payload.rawTaf, /^TAF KBQK/)
  assert.equal(record.temporal.observedAtMs, null)
  assert.equal(record.temporal.issuedAtMs, Date.UTC(2026, 11, 15, 12))
  assert.equal(record.temporal.validFromMs, Date.UTC(2026, 11, 15, 12))
  assert.equal(record.temporal.validUntilMs, Date.UTC(2026, 11, 16, 12))
  assert.equal(record.temporal.retrievedAtMs, retrievedAt)
})

test('TAF freshness respects future start and expiry window', () => {
  const record = parseUSATafCacheXml(awcTafXml, retrievedAt)[0]!
  const beforeValid = Date.UTC(2026, 11, 15, 11, 59)
  const afterExpiry = Date.UTC(2026, 11, 16, 12)
  assert.equal(
    assessLiveDataFreshness(record, US_TAF_FRESHNESS_POLICY, beforeValid).state,
    'not-yet-valid',
  )
  assert.equal(
    assessLiveDataFreshness(record, US_TAF_FRESHNESS_POLICY, afterExpiry).state,
    'expired',
  )
})

test('TAF parser rejects timezone-naive validity and foreign station IDs', () => {
  const naive = awcTafXml.replace('2026-12-15T12:00:00Z</issue_time>', '2026-12-15T12:00:00</issue_time>')
  assert.equal(parseUSATafCacheXml(naive, retrievedAt).length, 0)

  const foreign = awcTafXml.replace('<station_id>KBQK</station_id>', '<station_id>CYYZ</station_id>')
  assert.equal(parseUSATafCacheXml(foreign, retrievedAt).length, 0)
})

test('shared AWC TAF poller retains its last good snapshot on failure', async () => {
  let fail = false
  const feed = new USTafFeed({
    now: () => retrievedAt,
    fetchImpl: async () => fail
      ? new Response('upstream error', { status: 503 })
      : new Response(awcTafXml, { status: 200, headers: { 'Content-Type': 'application/xml' } }),
  })

  await feed.refresh()
  assert.equal(feed.getStatus().recordCount, 1)
  fail = true
  await feed.refresh()
  assert.equal(feed.getStatus().recordCount, 1)
  assert.match(feed.getStatus().lastError ?? '', /503/)
})
