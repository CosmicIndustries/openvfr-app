# OpenVFR Native Qt Client

This is the native-client migration target. It is a Qt Quick/QML application using
MapLibre Native for Qt; it does not embed a browser or use MapLibre GL JS.

## Scope

The first milestone is a real native MapLibre map on the ROCK 5B (Linux ARM64).
The starter view is deliberately small: it validates Qt Quick, the native
MapLibre plugin, graphics-context creation, and map interaction before any of
the aviation layers or workflows are ported.

The initial map style is a public MapLibre demo style used only as a renderer
smoke test. Override it with an OpenVFR-compatible style URL using
`OPENVFR_MAP_STYLE_URL`. This starter does not yet consume the OpenVFR tile
manifest or render the existing aerodrome, airspace, obstacle, terrain,
weather, NOTAM, traffic, or route layers.

## Dependencies

- Qt 6.5 or newer, including Qt Quick, Qt Quick Controls, Qt Location, and Qt Positioning.
- MapLibre Native for Qt 3.x, built or installed for the same Qt version and CPU architecture.
- CMake 3.21+ and a C++17 compiler.

The QML MapLibre integration in stable 3.x currently requires the Qt Quick
OpenGL RHI. The upstream 4.0 development line adds Vulkan/Metal/OpenGL renderer
backends but is unreleased and has API compatibility changes; this app does
not depend on it yet.

## Build

Install/build MapLibre Native for Qt first. Follow the upstream instructions:
https://maplibre.org/maplibre-native-qt/docs/md_docs_2Building.html

Then configure against the Qt and QMapLibre installation used for the target:

```sh
cmake -S apps/qt -B build/qt -G Ninja \
  -DCMAKE_PREFIX_PATH="$QMAPLIBRE_PREFIX"
cmake --build build/qt
```

If CMake cannot locate QMapLibre, point `QMapLibre_DIR` at the directory
containing `QMapLibreConfig.cmake`.

Run:

```sh
QSG_RHI_BACKEND=opengl ./build/qt/openvfr-qt
```

For development, `OPENVFR_MAP_STYLE_URL` may be set to a style JSON URL.
Do not put API keys or private tile-host credentials in that URL or in QML;
the production tile client must inject credentials in native networking code.

## Architecture boundary

The existing Hono API, PostgreSQL schema, database migrations, data-generation
pipeline, tile manifest contract, and source datasets remain authoritative.
The Qt client will consume those contracts rather than reimplementing server
security, authentication, or data ingestion in the UI.

The existing React web and React Native clients remain in the repository
during migration. They are not removed until their required workflows have
native replacements and regression tests.
