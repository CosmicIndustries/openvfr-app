# OpenVFR Native Qt Client

The native migration target is a Qt Quick/QML application using Qt Location's
OpenStreetMap plugin. It does not embed a browser, WebEngine, Chromium,
Firefox, MapLibre GL JS, or a native MapLibre dependency.

## Current milestone

The initial delivery target is Linux ARM64 on the ROCK 5B. The starter view
validates Qt Quick, Qt Location's native OSM map item, map interaction, tile
loading and attribution.

The map currently uses Qt Location's OSM provider. It is a base-map renderer
smoke test, not the completed OpenVFR aviation map. Aerodromes, runways,
navaids, airspace, obstacles, weather, NOTAMs, traffic, routes and terrain
remain separate aviation layers to be ported from the existing OpenVFR data
contracts and services.

## Dependencies

- Qt 6.4 or newer, including Qt Quick, Qt Quick Controls, Qt Location and Qt Positioning. Qt Location is a separate Qt module; a Qt 6.4 core/QML installation alone is not sufficient.
- CMake 3.21 or newer, Ninja and a C++17 compiler.

The startup code uses a compiled QML resource URL so it remains compatible
with Qt 6.4; the newer `QQmlApplicationEngine::loadFromModule()` API is not
required. Before building, confirm that the matching Qt 6 Location development
package and QML plugin are installed for your distribution. Some Qt 6.4-based
distributions ship Qt Location only for Qt 5, not Qt 6.

## Build

```sh
cmake -S apps/qt -B build/qt -G Ninja
cmake --build build/qt --parallel 2
./build/qt/openvfr-qt
```

The OSM plugin sends an application-specific User-Agent. Its disk and memory
tile caches are configured in QML. Qt Location also supports a separately
configured offline tile directory and custom tile providers.

**Important OSM tile-service restriction:** the public
`tile.openstreetmap.org` servers prohibit bulk downloading and offline
prefetch. A flight-ready offline package must use a self-hosted OSM-derived
tile service or a provider whose terms explicitly permit offline downloads.
The Qt Location offline directory is a way to read a compliant local tile
package; it is not permission to bulk-download the public OSM tile service.

## Architecture boundary

The existing Hono API, PostgreSQL schema, database migrations, data-generation
pipeline, tile manifest contract, source datasets and aviation services remain
authoritative. The Qt client consumes those contracts; it does not connect
directly to PostgreSQL or reimplement server-side authorization.

The existing React web and React Native clients remain in the repository
during migration. They are not removed until required workflows have native
replacements and regression tests.
