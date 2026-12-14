# OpenVFR Native Qt Client

This is the native-client migration target. It is a Qt Quick/QML application
using MapLibre Native for Qt. It does not embed a browser, WebEngine, Chromium,
Firefox, or MapLibre GL JS.

## Current milestone

The initial delivery target is Linux ARM64 on the ROCK 5B. This starter view
validates the native Qt scene graph, MapLibre Native renderer, native graphics
backend selection, and map interaction before aviation workflows are ported.

The current map style is a public MapLibre demo style used only as a renderer
smoke test. It is **not** the OpenVFR basemap and does not yet read the OpenVFR
tile manifest. No aviation or environmental data is claimed to be rendered by
this first milestone.

## Pinned renderer dependency

MapLibre Native Qt is pinned in [DEPENDENCIES.lock](DEPENDENCIES.lock) to
commit `399311ee6389c32240cc8bcaae7ad751749de1bb` of the upstream 4.0
development line. This is an immutable commit, not a moving branch head.

The development line is intentionally selected because it includes the
updated native renderer backends (Vulkan, OpenGL and Metal) and native PMTiles
support required by OpenVFR's existing tile architecture. Upstream 4.0 is not
yet a stable release; API changes remain possible. The pin makes this build
repeatable until an official stable release is available.

The application asks the compiled MapLibre Qt library which renderer it uses,
then configures Qt Quick to use the same graphics API. On Linux ARM64 the first
build attempt uses Vulkan; OpenGL is the supported fallback path. We will
record which backend actually runs on the ROCK 5B rather than assume the
driver exposes it.

**License note:** MapLibre Native core is BSD-2-Clause. Its Qt/QML bindings
are offered under GPL-2.0, GPL-3.0, or LGPL-3.0. Any distributed build must
include and comply with the applicable third-party notices and LGPL terms.

## Dependencies and build

Requirements:

- Qt 6.5 or newer, including Qt Quick, Qt Quick Controls, Qt Location and Qt Positioning.
- CMake 3.25 or newer, Ninja, Git, and a C++20 compiler.
- The pinned MapLibre Native Qt source and its submodules.

Build and install the pinned native MapLibre dependency:

```sh
bash scripts/build-maplibre-native-qt.sh
```

The script selects Vulkan by default. To build the OpenGL fallback instead:

```sh
OPENVFR_QT_RENDERER=opengl bash scripts/build-maplibre-native-qt.sh
```

Configure and build OpenVFR against the matching installed dependency:

```sh
export QMAPLIBRE_PREFIX="$HOME/.local/opt/qmaplibre-native-qt-vulkan"
cmake -S apps/qt -B build/qt -G Ninja \
  -DCMAKE_PREFIX_PATH="$QMAPLIBRE_PREFIX"
cmake --build build/qt --parallel 2
```

Run:

```sh
./build/qt/openvfr-qt
```

Set `OPENVFR_MAP_STYLE_URL` to another style JSON URL for renderer testing.
Do not place private credentials in QML or style URLs; the production tile
client must inject access credentials inside native networking code.

## Architecture boundary

The existing Hono API, PostgreSQL schema, database migrations, data-generation
pipeline, tile manifest contract, and source datasets remain authoritative.
The Qt client will consume those contracts rather than reimplement server
security, authentication, or data ingestion in the UI.

The existing React web and React Native clients remain in the repository
during migration. They are not removed until required workflows have native
replacements and regression tests.
