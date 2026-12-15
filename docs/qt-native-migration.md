# OpenVFR Native Qt Migration

## Decision

Replace the React/Vite web client and React Native client with a native Qt
Quick/QML client. Use a native Qt Quick OSM raster tile item for the online
base map and native Qt Quick map items for OpenVFR aviation overlays. This is
a client migration, not a rewrite of the data platform.

The initial delivery target is Linux ARM64 on the ROCK 5B. The architecture
should remain suitable for later supported Qt platforms.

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
- MapLibre GL JS in the desktop/web client with a native Qt Quick tile renderer.
- Browser service-worker and browser storage assumptions with native
  persistence, cache, network, and offline-download modules.

## Native module boundaries

`apps/qt` is organized around the following planned modules:

| Module | Responsibility |
| --- | --- |
| Map | Native Qt Quick OSM tile renderer, camera, gestures, attribution and native overlays |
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

### 0. Native map and toolchain gate

- Build the Qt Quick + Qt Network client on Linux ARM64.
- Verify visible OSM tile requests use the declared application User-Agent,
  HTTP cache metadata is respected, and attribution remains visible.
- Test pan/zoom, tile cache behavior, network loss and restoration.
- Record Qt, Mesa, compiler and device versions.
- Confirm the native map uses the working ROCK 5B graphics path. No browser
  WebGL or WebEngine fallback is part of this target.

Exit gate: a native Qt map launches and renders on the ROCK 5B.

### 1. Data and map foundation

- Port tile-manifest parsing and content/version validation.
- Add a U.S. source family alongside the European OpenFlightMaps country pipeline; do not represent the U.S. as an OpenFlightMaps country.
- Ingest FAA NASR/CIFP/chart/obstacle products and live NOAA AWC/NWS, FAA NOTAM/SUA, radar, satellite, traffic and environmental feeds according to each source's permitted cadence.
- Normalize provenance, observed/issued/updated times, validity windows, units, source attribution and staleness with `@open-vfr/shared/liveData`.
- Keep source-specific access gates, terms, rate limits, and operational/non-operational restrictions explicit. See `docs/us-live-data-sources.md` and the end-to-end architecture in `docs/us-data-pipeline-design.md`.
- Select an OSM-derived tile provider or self-hosted tile source whose terms
  explicitly permit the required offline flight packages.
- Implement native offline package indexing, bounded downloads, integrity
  validation, retry/backoff and structured diagnostics.
- Define stable map item/source IDs and z-order for aviation overlays.
- Preserve OpenStreetMap attribution and the source-specific license notices.

Exit gate: the native map renders the chosen OSM-derived basemap online and
from a compliant offline package.

### 2. Aviation map

Port aerodromes, runways, navaids, reporting points, airspace, obstacles,
terrain, labels, selection, tap/hover behavior, altitude filtering, and
layer visibility. Preserve feature IDs and source attribution. Use native
QQuickItem overlays and benchmark large feature collections.

Exit gate: representative aviation datasets render and can be inspected
without browser dependencies. Use native QQuickItem overlays; avoid adding a Qt Location dependency unless the target platform ships a matching module.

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

- No Qt WebEngine, Chromium, Firefox, MapLibre GL JS, or MapLibre Native
  dependency is part of the native base-map implementation.
- The OSM raster renderer is a native QQuickPaintedItem and Qt Network
  component; it does not require Qt Location. Qt Quick still depends on the
  platform's native graphics stack, so validate rendering on the ROCK 5B
  rather than assuming browser WebGL and Qt graphics have identical failure
  modes.
- The public OSM standard tile service prohibits bulk downloading and offline
  prefetch. Never use it for offline packages. Use a self-hosted OSM-derived
  tile service or a provider whose terms explicitly permit offline use.
- Keep old clients until feature parity. Do not delete migrations, routes,
  schemas, or data pipeline code as part of the UI migration.
- Keep third-party licenses and data-source attribution visible and auditable.

## Current implementation status

- [x] Separate `migration/qt-native-client` branch created from
      `feature/us-environment-first-pass`.
- [x] Native Qt Quick application shell authored.
- [x] Base map implemented as a native Qt Quick OSM raster tile item.
- [x] Qt Location dependency removed; network tile requests are marshalled to the GUI thread.
- [x] Browser and MapLibre Native dependencies removed from the starter app.
- [x] Native migration boundaries and feature-parity gates documented.
- [ ] Qt toolchain compiled and version verified on ROCK 5B.
- [ ] OSM provider and graphics rendering validated on-device.
- [ ] Compliant offline map provider selected and tested.
- [x] U.S. authoritative data-source inventory and normalized freshness/provenance contract drafted.
- [x] NOAA AWC METAR/SPECI and TAF ingestion, normalized timestamps, freshness state and authenticated API endpoints.
- [x] NOAA AWC SIGMET, G-AIRMET, CWA and Alaska AIRMET ingestion and authenticated API endpoints.
- [x] NOAA AWC regional PIREP/AIREP ingestion with partial-coverage health and authenticated API endpoints.
- [x] NWS national active-alert ingestion with geometry/validity preservation and authenticated API endpoints.
- [x] NOAA MRMS radar and GOES GeoColor viewport image proxies with scan-time metadata.
- [ ] U.S. FAA NASR/CIFP/chart/DDOF static datasets ingested.
- [ ] FAA NMS NOTAM/TFR and SUA schedules integrated (subject to approvals/credentials).
- [ ] U.S. data feeds rendered as native Qt aviation/weather/environment overlays.
- [ ] OpenVFR aviation layers and tile manifest ported.
- [ ] Aviation and flight workflows ported.
- [ ] React clients at feature parity and retired.
