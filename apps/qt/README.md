# OpenVFR Native Qt Client

The native migration target is a Qt Quick/QML application. Its starter map
draws OpenStreetMap raster tiles directly through a native `QQuickPaintedItem`
and Qt Network. It does not embed a browser, WebEngine, Chromium, Firefox,
MapLibre GL JS, MapLibre Native, or depend on Qt Location.

## Current milestone

The initial delivery target is Linux ARM64 on the ROCK 5B. The starter view
validates Qt Quick rendering, OSM tile retrieval, pan/zoom interaction,
HTTP disk caching and visible attribution.

The map currently uses the public OSM standard raster tile service for this
online smoke test. It is a base-map renderer, not the completed OpenVFR
aviation map. Aerodromes, runways, navaids, airspace, obstacles, weather,
NOTAMs, traffic, routes and terrain remain separate aviation layers to be
ported from the existing OpenVFR data contracts and services.

U.S. coverage uses a separate source family, not the European OpenFlightMaps
country registry. See [`docs/us-live-data-sources.md`](../../docs/us-live-data-sources.md)
for authoritative FAA, NOAA/NWS, USGS, NASA, NIFC and EPA feeds, access gates,
refresh cadence and the shared `@open-vfr/shared/liveData` freshness contract.
The catalog is an implementation plan: not all listed feeds are wired into
the native UI yet.

## Dependencies

- Qt 6.4 or newer, including Qt Quick, Qt Quick Controls and Qt Network.
- CMake 3.21 or newer, Ninja and a C++17 compiler.
- Qt Location and Qt Positioning are **not** required.

## Build

```sh
cmake -S apps/qt -B build/qt -G Ninja
cmake --build build/qt --parallel 2
./build/qt/openvfr-qt
```

The map item requests only tiles intersecting the visible map viewport. It
sends an application-specific User-Agent and uses Qt's HTTP disk cache with
a 512 MiB maximum. Expiry metadata is honored for decoded in-memory tiles;
when response expiry cannot be read, the in-memory cache uses the OSM policy's
seven-day fallback. Expired disk entries are revalidated through Qt Network.
The application does not issue cache-bypass headers or tile-prefetch requests.

**Important OSM tile-service restriction:** the public
`tile.openstreetmap.org` servers prohibit bulk downloading and offline
prefetch. The public service is used here only for interactive online map
viewing. A flight-ready offline package must use a self-hosted OSM-derived
tile service or a provider whose terms explicitly permit offline downloads.
The online tile cache is not an offline-package download mechanism.

## Architecture boundary

The existing Hono API, PostgreSQL schema, database migrations, data-generation
pipeline, tile manifest contract, source datasets and aviation services remain
authoritative. The Qt client consumes those contracts; it does not connect
directly to PostgreSQL or reimplement server-side authorization.

The existing React web and React Native clients remain in the repository
during migration. They are not removed until required workflows have native
replacements and regression tests.
