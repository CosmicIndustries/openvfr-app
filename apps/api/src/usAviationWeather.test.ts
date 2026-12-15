import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsvRows, parseUSMetarCacheCsv } from './usAviationWeather'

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
