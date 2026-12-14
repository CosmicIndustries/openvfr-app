# OpenVFR Native Qt Migration

## Decision

Replace the React/Vite web client and React Native client with a native Qt
Quick/QML client over the existing OpenVFR service and data architecture.
This is a client migration, not a rewrite of the data platform.

The initial delivery target is Linux ARM64 on the ROCK 5B. The application
architecture should remain suitable for later Android, iOS, Windows, and
macOS builds where the required Qt and MapLibre dependencies are supported.

## Preserve

- Hono API routes and their authentication / authorization behavior.
- PostgreSQL schema, migrations, row-level security, and PostgREST contract.
- Aviation and environmental data pipeline outputs, tile manifest, and
  versioning rules.
- Dataset provenance, licenses, and the existing source-data boundaries.
- Shared API payload formats and stable identifiers.

## Replace

- React web UI, React hooks, and browser-only state orchestration.
- React Native UI and React Native-specific map integration.
- MapLibre GL JS rendering with MapLibre Native for Qt.
- Browser service-worker and browser storage assumptions with native
  persistence, cache, network, and offline-download modules.

## Native module boundaries

`apps/qt` is organized around the following planned modules:

| Module | Responsibility |
| --- | --- |
| Map | MapLibre Native view, style lifecycle, camera, source/layer registry |
| Data | Manifest loading, version checks, GeoJSON/vector/raster data access |
| Aviation | Aerodromes, runways, navaids, airspace, obstacles, procedures |
| Weather | METAR, TAF, radar, model grids, wind and route forecast |
| Notices | NOTAM ingestion, schedule evaluation, map geometry and alerts |
| Traffic | OpenSky/OGN API integration, privacy and update cadence |
| Routes | Route editing, snapping, terrain profile, fuel and performance |
| Aircraft | Aircraft profiles, POH-derived data and aircraft-specific defaults |
| Location | GPS, heading, altitude, barometer and simulator inputs |
| Accounts | Better Auth, passkeys/OTP, sync and per-user data |
| Storage | Native settings, local database, tile/data cache and migrations |
| UI | Qt Quick screens, sheets, dialogs, map overlays and accessibility |

The service boundary stays explicit: clients do not connect directly to the
PostgreSQL database. User data continues through the authenticated API and
PostgREST contract.

## Migration sequence

### 0. Native renderer and toolchain gate

- Build and run the Qt Quick + MapLibre Native shell on Linux ARM64.
- Verify the actual Mali-G610/Panfrost OpenGL path, not only software rendering.
- Verify map pan/zoom, style load, attribution, network failure behavior and
  sustained rendering.
- Record Qt, Mesa, MapLibre Qt, compiler and device versions in the test log.

Exit gate: native map launches and renders on the ROCK 5B without WebEngine,
Chromium, Firefox, or MapLibre GL JS.

### 1. Data and map foundation

- Port tile-manifest parsing and content/version validation.
- Reproduce the OpenVFR basemap style and source/layer identifiers.
- Add authenticated tile-key injection without exposing credentials to QML.
- Implement cancellable fetches, bounded concurrency, range requests,
  cache validation, retry/backoff and structured diagnostics.
- Add a native GeoJSON/source/layer registry with deterministic ordering.

Exit gate: the native map renders the existing OpenVFR basemap and core
aviation layers using the same data artifacts and version rules.

### 2. Aviation map

Port aerodromes, runways, navaids, reporting points, airspace, obstacles,
terrain, labels, selection, tap/hover behavior, altitude filtering, and
layer visibility. Preserve feature IDs and source attribution.

Exit gate: representative European datasets render and can be inspected
without browser dependencies.

### 3. Planning and flight context

Port route planning/editing, snapping, direct-to, terrain and vertical
profiles, fuel/performance calculations, aircraft profiles, weather along
route, and briefing behavior. Use shared golden test vectors before replacing
existing calculations.

Exit gate: planned routes and performance outputs match the current client
within defined numeric tolerances.

### 4. Live operations

Port GPS, heading, altitude, QNH/barometer, METAR/TAF, NOTAMs, radar, wind
grids, traffic, OGN, alerts, simulator integrations and flight logging.
Preserve existing privacy, polling, rate-limit, and data-freshness rules.

Exit gate: live functions have explicit stale/offline states and do not
silently turn missing data into zero or valid data.

### 5. Accounts, sync, and offline data

Port OTP/passkey authentication, saved aircraft/routes/places, settings,
flight logs, sync conflict handling, offline packages, downloads, update
notices, and account deletion. Keep server-side authorization authoritative.

Exit gate: persistence, sync and offline recovery pass migration and
round-trip tests on Linux and each supported mobile target.

### 6. Cutover and retirement

Only after parity and regression gates pass:
- designate Qt as the primary client;
- retain the old clients for a defined rollback window;
- remove old client code in separately reviewable changes;
- update build/release, security, privacy and support documentation.

## Compatibility and risk controls

- Stable MapLibre Native for Qt 3.x is the baseline. Its QML integration
  currently requires OpenGL. The upstream 4.0 development line adds
  Vulkan/Metal/OpenGL backends but is unreleased and not API-stable.
- Qt 6.5 is the minimum supported by MapLibre Native for Qt 3.x. The target
  OS package version must be checked; Debian Bookworm's packaged Qt may be
  below this floor.
- No fallback to Qt WebEngine or MapLibre GL JS is part of the native target.
- Do not switch the project-wide renderer to Vulkan until a pinned, released
  MapLibre Qt version supports the QML integration and the ROCK 5B has passed
  hardware tests.
- Keep old clients until feature parity. Do not delete migrations, routes,
  schemas, or data pipeline code as part of the UI migration.
- Keep third-party licenses and data-source attribution visible and auditable.

## Current implementation status

- [x] Separate `migration/qt-native-client` branch created from
      `feature/us-environment-first-pass`.
- [x] Initial Qt Quick / MapLibre Native shell authored.
- [x] Native migration boundaries and phased acceptance gates documented.
- [ ] Qt/QMapLibre toolchain installed and version verified on ROCK 5B.
- [ ] Native application compiled.
- [ ] Mali-G610/Panfrost native rendering validated.
- [ ] Existing OpenVFR basemap and tile manifest ported.
- [ ] Aviation and flight workflows ported.
- [ ] React clients at feature parity and retired.
