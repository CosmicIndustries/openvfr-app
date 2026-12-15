import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  USArcGisRasterFeed,
  US_RASTER_FEED_SPECS,
} from './usRasterImagery'

const now = Date.UTC(2026, 11, 15, 18, 0, 0)
const observed = now - 5 * 60_000

test('MRMS raster feed uses scan timestamp and requests only a bounded viewport image', async () => {
  const requests: URL[] = []
  const feed = new USArcGisRasterFeed(US_RASTER_FEED_SPECS['noaa.mrms'], {
    now: () => now,
    fetchImpl: async (input) => {
      const url = new URL(String(input))
      requests.push(url)
      if (url.pathname.endsWith('/ImageServer')) {
        return new Response(JSON.stringify({
          timeInfo: { timeExtent: [observed - 5 * 60_000, observed] },
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"mrms-meta-1"' },
        })
      }
      return new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })
    },
  })

  const result = await feed.getImage([30, -82, 32, -80], 512, 512)
  const exportUrl = requests.find((url) => url.pathname.endsWith('/exportImage'))
  assert.ok(exportUrl)
  assert.equal(exportUrl.searchParams.get('bbox'), '-82,30,-80,32')
  assert.equal(exportUrl.searchParams.get('bboxSR'), '4326')
  assert.equal(exportUrl.searchParams.get('imageSR'), '4326')
  assert.equal(exportUrl.searchParams.get('size'), '512,512')
  assert.equal(exportUrl.searchParams.get('format'), 'png32')
  assert.equal(result.contentType, 'image/png')
  assert.equal(result.metadata.observedAtMs, observed)
  assert.equal(result.metadata.freshness.state, 'fresh')
})

test('GOES raster feed preserves latest scan time and cache metadata', async () => {
  const feed = new USArcGisRasterFeed(US_RASTER_FEED_SPECS['noaa.goes'], {
    now: () => now,
    fetchImpl: async () => new Response(JSON.stringify({
      timeInfo: { timeExtent: [observed - 10 * 60_000, observed] },
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Last-Modified': new Date(now - 60_000).toUTCString(),
      },
    }),
  })

  await feed.refreshMetadata()
  const status = feed.getMetadata()
  assert.equal(status.source.id, 'noaa.goes')
  assert.equal(status.observedAtMs, observed)
  assert.equal(status.sourceUpdatedAtMs, now - 60_000)
  assert.equal(status.state, 'fresh')
})

test('raster feeds reject invalid bbox, oversized dimensions and non-image export errors', async () => {
  const feed = new USArcGisRasterFeed(US_RASTER_FEED_SPECS['noaa.mrms'], {
    now: () => now,
    fetchImpl: async (input) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/ImageServer')) {
        return new Response(JSON.stringify({ timeInfo: { timeExtent: [observed, observed] } }), { status: 200 })
      }
      return new Response('service error', { status: 200, headers: { 'Content-Type': 'application/json' } })
    },
  })

  await assert.rejects(() => feed.getImage([90, -10, 91, 10]), /Invalid raster image bbox/)
  await assert.rejects(() => feed.getImage([30, -82, 32, -80], 2048, 512), /dimensions/)
  await assert.rejects(() => feed.getImage([30, -82, 32, -80]), /service error/)
})
