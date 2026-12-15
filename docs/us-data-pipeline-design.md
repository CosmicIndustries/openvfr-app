# U.S. Aviation and Environmental Data Pipeline — Design

**Status:** Draft engineering design  
**Last reviewed:** 2026-12-15  
**Implementation branch:** `migration/qt-native-client`  
**Scope:** U.S. aviation, weather, traffic, terrain, and environmental data for the native Qt client.

## 1. Design intent

Build a U.S.-wide flight-environment picture from authoritative, attributable sources and keep it as current as each source's real publication cadence, access terms, and rate limits allow.

"Live" is not one global setting. A METAR is an observation, a TAF is a forecast with a validity interval, a NOTAM is an operational notice, an NWS warning is a time-bounded alert, an obstacle file is a versioned dataset, and a satellite image is a scan. They must not share one arbitrary cache TTL or be treated as interchangeable evidence.

The system must:

1. Preserve the original source identity and source record ID.
2. Keep observation, issue, source-update, validity, and local-ingestion times separate.
3. Normalize units, coordinates, identifiers, and common metadata without discarding the original report.
4. Assess freshness at read/render time using a product-specific policy.
5. Preserve cancellation, amendment, supersession, and expiry semantics.
6. Never silently turn missing, stale, invalid, or inaccessible data into valid-looking data.
7. Keep the native client independent of upstream agencies; clients consume the authenticated OpenVFR API.
8. Make operational limitations and source terms visible to the developer and user.

This is an electronic-flight-bag situational-awareness design, not a claim of FAA certification or a replacement for official preflight briefings, current charts, NOTAM briefings, ATC instructions, or approved onboard equipment.

## 2. Architecture at a glance

```mermaid
flowchart TD
  A[FAA / NOAA / NWS / USGS / NASA / EPA / NIFC] --> B[Source adapters]
  B --> C[Parse and validate]
  C --> D[Normalize identifiers, units, geometry and time]
  D --> E[Deduplicate and reconcile revisions]
  E --> F[Snapshot cache and durable store]
  F --> G[Authenticated Hono API]
  G --> H[Qt data repository]
  H --> I[Layer models and freshness state]
  I --> J[Native OSM map and aviation overlays]
  I --> K[Briefing, warnings and detail panels]
  L[Source registry and freshness policies] --> B
  L --> I
  M[Feed health / metrics / logs] --- B
  M --- F
  M --- G
```

### 2.1 Source adapters

Each feed has its own adapter. An adapter owns:

- upstream URL/product and access requirements;
- User-Agent, authentication, and provider-specific request headers;
- allowed polling/subscription cadence;
- decompression and format parsing;
- source ID and source record ID extraction;
- source-time extraction;
- schema and range validation;
- normalization and deduplication;
- revision/cancellation behavior;
- retry/backoff and conditional-fetch state.

An adapter must not own map presentation rules. The same normalized data should support map drawing, lists, route briefings, alerting, local caching, and future clients.

### 2.2 Ingestion coordinator

A coordinator schedules adapters according to the source registry. It should poll bulk snapshots once, not issue one upstream request per map symbol or app user. It should use provider validators such as ETag and Last-Modified where supported, honor Cache-Control, and apply bounded timeouts and exponential backoff.

The current prototype runs one timer/poller per feed inside the API process. That is adequate for a single-instance development deployment. Before running multiple API replicas, move scheduling behind a database lease or PostgreSQL advisory lock so only one instance performs each upstream poll. Other API replicas should read the same accepted snapshot.

### 2.3 Storage and serving

**Prototype:** in-memory last-good snapshots in the API process.

**Production target:**

- Keep the most recent normalized snapshot available for fast API reads.
- Persist feed health and source cursors/validators across restarts.
- Persist versioned static datasets and their manifest metadata.
- Retain event/revision history where cancellations or auditability matter.
- Store large raster products and raw source archives in object storage or a tile/raster store rather than in ordinary API response rows.
- Use PostgreSQL for relational metadata and selected feature payloads. Add PostGIS only when the deployment explicitly provides and tests the extension; do not make the initial native build depend on an assumed PostGIS installation.
- Publish data through the authenticated API. Qt must not connect directly to PostgreSQL or call FAA/NOAA services directly.

A restart must not require all feeds to be re-downloaded before the map can show the last accepted snapshot. Persisted data must still be assessed for freshness before display.

## 3. Source registry and data classes

The registry in `packages/shared/src/usDataSources.ts` is the machine-readable inventory. Each entry describes a stable source ID, authority, product, URL, access class, refresh mode, cadence, use classification, and default freshness policy.

The registry is not a statement that every listed feed is already ingested. It is the planned source contract and rollout inventory.

### 3.1 U.S. aviation baseline

| Product | Authority | Intended refresh / validity model | Role |
|---|---|---|---|
| Airports, runways, frequencies, navaids, fixes, airways, airspace | FAA NASR | 28-day effective cycle | Primary static aviation database |
| Coded instrument procedures | FAA CIFP | 28-day cycle | Procedure data; requires a validated ARINC 424 parser |
| VFR sectionals, TACs, helicopter charts | FAA digital visual charts | Chart edition/effective dates, commonly 56-day cycle | Chart display and visual reference |
| Obstacles | FAA Daily Digital Obstacle File (DDOF) and daily changes | Daily release | Prefer daily file for updates; keep standard 56-day DOF as a separate editioned product |
| NOTAMs / TFRs | FAA NMS distribution | Account-specific near-real-time delta cadence | Flight-critical operational notices |
| SUA schedules / MTR reservations | FAA SUA Schedule Gateway | Schedule refresh about once per minute where authorized | Scheduled activity; not proof of actual activation or clearance |
| Surveillance / flight data | FAA SWIM or approved provider | Feed-specific subscription | Only with permitted data rights and operational-use status |

FAA's public SWIFT Cloud Distribution Service data is marked **not for operational use**. Do not promote it to an operational layer unless a distinct data agreement expressly permits that use. OpenSky/OGN are supplemental traffic sources, not complete surveillance.

### 3.2 Aviation weather

| Product | Source | Intended refresh | Time anchor |
|---|---|---:|---|
| METAR / SPECI | NOAA AWC complete cache | Cache file updated once per minute | Observation time |
| TAF | NOAA AWC complete cache | Cache file updated once per minute | Issue time plus valid-from/to |
| PIREP / AIREP | NOAA AWC complete cache | Cache file updated once per minute | Report/observation time |
| SIGMET | NOAA AWC complete cache | Cache file updated once per minute | Issue time plus valid-to |
| CONUS G-AIRMET | NOAA AWC complete cache | Cache file updated once per minute | Issue time, forecast period, valid-to |
| Alaska AIRMET | NOAA AWC API/product | Product-specific | Issue time plus validity |
| CWA | NOAA AWC | Product-specific; short-lived | Issue time plus validity |
| TCF | NOAA AWC | Issued approximately every two hours | Issue time plus valid period |
| PIREP / AIREP | NOAA AWC Data API, queried by bounded regional GeoJSON windows | 12 region requests per refresh, 60-second minimum | Observation time; expose region-level completeness and staleness |
| General forecasts, observations, alerts | NWS API | Event/product/cache-driven | Source issue/update and validity |
| Radar composite | NOAA MRMS | Product scan cadence, commonly five minutes | Scan/product time |
| Individual radar volumes | NEXRAD Level II/III | Per site and volume | Volume start/end and product time |
| Satellite imagery / lightning | NOAA GOES ABI/GLM | Scan-mode dependent | Scan start/end |

AWC explicitly recommends using its complete cache files for large datasets rather than issuing many frequent queries. Its current documentation lists the METAR, TAF, SIGMET, G-AIRMET, and aircraft-report cache files as updated once per minute and sets a maximum of 100 API requests per minute. Use one bulk poller and no per-station fan-out.

### 3.3 Environmental context

| Layer | Source | Intended refresh | Interpretation |
|---|---|---:|---|
| Active watches, warnings, advisories | NWS Alerts API | Shared poll no faster than the published 30-second minimum; prototype uses 60 seconds | Preserve alert polygon, severity, urgency, certainty, issue/update and expiration |
| Active fire detections | NASA FIRMS MODIS/VIIRS | Sensor overpass / near-real-time product cadence | Point/pixel detections, not verified perimeters |
| Fire incidents and perimeters | NIFC / IRWIN / WFIGS | Provider service cadence | Operational incident records; perimeter may lag |
| Terrain | USGS 3DEP / EPQS | Versioned source products and on-demand elevation queries | Preserve vertical datum, source resolution and vintage |
| Hydrography | USGS 3DHP | Product release/service cadence | Environmental context; not a water-landing suitability guarantee |
| Coastal observations | NOAA CO-OPS | Station/product cadence | Preserve datum and preliminary/verified status |
| Air quality / smoke context | EPA AirNow | Hourly product cadence | Environmental context; not a ceiling/visibility substitute |
| Earthquakes | USGS ComCat | Summary feeds update every minute | Event data can be revised; preserve review/update status |

Four AWC aviation-advisory feeds (SIGMET, CONUS G-AIRMET, CWA, and Alaska AIRMET) now have a shared geometry/time-preserving adapter. The Alaska AIRMET remains a separate regional product; it is not combined with CONUS G-AIRMETs.

Detailed URLs, access notes, and provider documentation are in [U.S. live data sources](us-live-data-sources.md).

## 4. Normalized record contract

The current shared contract is `@open-vfr/shared/liveData`. Version 1 uses:

```ts
interface NormalizedLiveRecord<TPayload> {
  schemaVersion: 1
  id: string
  source: LiveDataSource
  temporal: {
    observedAtMs: number | null
    issuedAtMs: number | null
    sourceUpdatedAtMs: number | null
    retrievedAtMs: number
    validFromMs: number | null
    validUntilMs: number | null
  }
  payload: TPayload
}
```

All timestamp fields are UTC Unix epoch milliseconds. A timestamp is null when the source does not provide a reliable value. The ingestion timestamp is never substituted for an unknown observation or issue time.

### 4.1 Stable identity

- `source.id` is a stable machine identifier, such as `noaa.awc.metar` or `noaa.nws.active-alerts`.
- `record.id` is stable within its source and identifies the upstream record/revision according to that product's identity rules.
- Do not identify a record by display text, array position, or a mutable label.
- When a source amends an existing record, preserve its source identity and update/revision semantics.
- Where upstream IDs are not stable, define and test a deterministic composite key from the documented source fields; record the key strategy in the adapter.

### 4.2 Temporal semantics

| Field | Meaning | Example use |
|---|---|---|
| `observedAtMs` | Time the physical measurement/report occurred | METAR, PIREP, radar scan, satellite scan, ADS-B position |
| `issuedAtMs` | Time the forecast, alert, advisory, or report was issued | TAF, SIGMET, NOTAM, NWS alert |
| `sourceUpdatedAtMs` | Upstream modification/update time | NWS alert amendment, file Last-Modified |
| `retrievedAtMs` | Time OpenVFR fetched/accepted the source payload | Feed diagnostics and ingestion lag |
| `validFromMs` | Inclusive beginning of its operational/forecast validity | TAF, NOTAM, warning, SUA schedule |
| `validUntilMs` | Exclusive end of validity | Forecast/advisory/notice expiry |

Timestamps must be parsed with an explicit UTC designator or numeric timezone offset. Timezone-naive timestamps are rejected or retained as unknown until an adapter can establish their timezone under a documented source rule.

### 4.3 Spatial and unit semantics

- Geographic coordinates use WGS 84 decimal degrees; GeoJSON coordinate order is longitude, latitude.
- Altitude fields must state their reference: AGL, MSL, pressure altitude, or flight level. Never merge them into a generic altitude number.
- Winds use degrees true and knots unless a source-specific field explicitly requires another convention.
- Temperature uses Celsius internally; convert for presentation only.
- Visibility uses statute miles for U.S. aviation weather.
- Pressure stores both source value/unit and a normalized value where safe (for example altimeter in inHg and sea-level pressure in hPa).
- Preserve datum/resolution/vintage for elevation and chart/terrain products.
- Preserve the raw report or source payload in addition to normalized fields for audit and re-decoding.

### 4.4 Geometry and schema evolution

Version 1 keeps source-specific geometry inside the payload (for example NWS alert GeoJSON). That is sufficient for the first adapters but is not the final common geometry model.

For the next schema revision, promote spatial metadata to a common envelope:

```ts
interface NormalizedSpatial {
  crs: 'OGC:CRS84'
  geometry: GeoJSON.Geometry | null
  bbox: [west: number, south: number, east: number, north: number] | null
}
```

Do not silently move or rename version-1 payload fields. Introduce a new `schemaVersion`, add an explicit compatibility mapper, update fixtures, and verify both old and new clients before changing the API response.

## 5. Freshness, validity, and confidence

Freshness is assessed at display time using `assessLiveDataFreshness`, not calculated once at download and stored forever.

### 5.1 Required states

| State | Meaning | UI behavior |
|---|---|---|
| `fresh` | Source anchor is inside the product's fresh window and validity is active | Normal display with source time |
| `aging` | Older than the fresh window, but inside stale threshold | Keep visible with age label / subdued styling |
| `stale` | Source anchor exceeds stale threshold | Warning state; never style as current |
| `expired` | Current time is at or beyond `validUntilMs` | Remove from active layer; retain in history when useful |
| `not-yet-valid` | Current time is before `validFromMs` | Show only in forecast/time-enabled views |
| `unknown` | Required source time is absent/unparseable | Caution; never infer freshness from retrieval time |
| `clock-skew` | Source timestamp implausibly lies in the future | Quarantine or display a timestamp warning |

Feed health and individual record freshness are separate. A healthy poller can contain an old METAR; a failed poll can leave a useful last-good snapshot whose records are still individually fresh for a short time.

### 5.2 Starting freshness policies

These are initial UI policies, not promises made by the data provider. Tune them from real source samples and flight-test review.

| Product | Anchor | Initial fresh window | Initial stale threshold | Validity rule |
|---|---|---:|---:|---|
| METAR / SPECI | Observation | 15 min | 90 min | No separate validity end |
| PIREP / AIREP | Report/observation | 60 min | 3 h | Source-specific |
| TAF | Issue | 6 h | 18 h | Expire at valid-until; respect future valid-from |
| SIGMET | Issue/update | 60 min | 4 h | Expire/cancel by source validity |
| G-AIRMET / AIRMET | Issue | 3 h | 12 h | Forecast time slice matters |
| NWS alert | Issue/update | 2 h | 12 h | Expire at source expiration; honor cancellations/updates |
| Radar | Scan/product time | 10 min | 20 min | Latest scan is not a forecast |
| GOES imagery | Scan end time | 10 min | 20 min | Preserve scan start/end |
| ADS-B / OGN position | Position time | Source-specific | Source-specific | Drop/mark old positions; do not keep moving targets current |
| NASR / CIFP | Publication/effective cycle | Current cycle | Superseded cycle | Effective cycle, not download date |
| VFR chart | Edition/effective date | Current edition | Superseded edition | Edition validity |
| FAA DDOF | Release/update date | 1 day | 2 days | Daily revision |
| Terrain / hydrography | Dataset version | Product-specific | Product-specific | Static/periodic, not live |

### 5.3 Operational source state

Each feed status must include:

- `state`: starting, fresh, stale, unavailable, or disabled;
- last attempt and last successful fetch;
- source Last-Modified/version/cursor where supplied;
- next scheduled refresh;
- accepted record count and rejected-record count;
- last error category and retry/backoff state;
- current source access/credential state.

Do not expose credentials, user data, or sensitive upstream request headers in feed diagnostics.

## 6. Ingestion lifecycle and failure handling

Recommended adapter cycle:

1. **Schedule:** read the source registry and compute the allowed next attempt.
2. **Fetch:** use HTTPS, source User-Agent, auth where required, validators and bounded timeout.
3. **Decode:** decompress within a size limit and enforce content type/format expectations.
4. **Parse:** use a product-specific parser and preserve raw data.
5. **Validate:** check schema, mandatory fields, ranges, coordinates, source timestamps, and product-specific invariants.
6. **Normalize:** apply unit conversions, stable IDs, WGS84 geometry and temporal fields.
7. **Reconcile:** deduplicate, apply amendments/cancellations, and remove superseded items from active views.
8. **Commit atomically:** publish a complete accepted snapshot; never expose a half-parsed update.
9. **Assess:** compute feed health and per-record freshness at request/render time.
10. **Observe:** emit structured metrics and error summaries.

On timeout, 429, 5xx, malformed data, or invalid decompression:

- keep the last good snapshot;
- record the failed attempt and a bounded error category;
- honor Retry-After when provided, otherwise use exponential backoff with jitter and a maximum delay;
- do not reset the source freshness clock merely because a fetch succeeded with an unchanged 304;
- distinguish `not modified` from new source content;
- do not convert a failed fetch into an empty collection.

An empty active-alert collection is valid only when the upstream response is a structurally valid successful snapshot containing zero active alerts.

## 7. API contract

All data endpoints remain behind existing Better Auth session checks. The Qt client obtains credentials through the existing supported auth flow and sends authenticated API requests. No new anonymous endpoint is introduced for feed data.

### 7.1 Implemented snapshot endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/us/metars` | U.S. METAR/SPECI snapshot |
| `GET /api/us/metars/status` | METAR feed health |
| `GET /api/us/tafs` | U.S. TAF snapshot |
| `GET /api/us/tafs/status` | TAF feed health |
| `GET /api/us/alerts` | NWS active-alert snapshot |
| `GET /api/us/alerts/status` | NWS alert feed health |
| `GET /api/us/sigmets`, `/api/us/gairmets`, `/api/us/cwa`, `/api/us/ak-airmets` and corresponding `/status` paths | AWC aviation advisory snapshots and feed health |
| `GET /api/us/pireps`, `/api/us/pireps/status` | Region-partitioned PIREP/AIREP snapshot and per-region poll health |
| `GET /api/us/radar/mrms/status`, `/api/us/radar/mrms/image` | MRMS time metadata and authenticated viewport raster image |
| `GET /api/us/satellite/goes-geocolor/status`, `/api/us/satellite/goes-geocolor/image` | Merged GOES GeoColor time metadata and authenticated viewport raster image |

Spatial snapshot endpoints accept optional `bbox=south,west,north,east` and a bounded `limit`. The API must validate bounds and maximum result size before filtering/serializing.

### 7.2 Response envelope

Keep the response shape consistent:

```json
{
  "status": {
    "sourceId": "noaa.awc.metar",
    "state": "fresh",
    "recordCount": 0,
    "lastAttemptAtMs": null,
    "lastSuccessAtMs": null,
    "sourceUpdatedAtMs": null,
    "nextRefreshAtMs": null,
    "lastError": null
  },
  "count": 0,
  "records": []
}
```

The example shows the shape only; it is not a live feed result. Each record carries its own temporal values and freshness assessment. The API should eventually standardize the status envelope across all feed families rather than creating one shape per adapter.

### 7.3 Future incremental sync

National snapshots are acceptable for early feed families. For higher-volume products such as traffic, radar, and frequent position updates, add:

- viewport/route-region subscriptions;
- server-side spatial indexes;
- source sequence/cursor or snapshot version;
- changed/deleted record deltas;
- bounded client polling or a server push channel where it materially reduces latency;
- explicit reconnect and full-resnapshot behavior.

Do not add per-user upstream polling. User viewport requests filter OpenVFR's accepted cache.

## 8. Native Qt map integration

The current base map is `OsmMapItem`, a native `QQuickPaintedItem` using Qt Network and Web Mercator tile math. It already owns the map center, zoom, pan, tile cache, and tile request scheduling. It currently paints the OSM basemap only.

The aviation/environmental layers should be separate from base-map tile fetching.

### 8.1 Proposed native components

| Component | Responsibility |
|---|---|
| `MapViewState` | Shared center, zoom, viewport, Web Mercator transforms and scale |
| `DataRepository` | Authenticated API access, response decoding, ETag/local cache and retry |
| `LayerController` | Visibility, opacity, z-order, selected time, altitude filters and source status |
| `FeatureStore` | Stable IDs, deduplication, source/time metadata and spatial lookup |
| `OverlayRenderer` | Native geometry and symbol painting over the basemap |
| `FeaturePicker` | Hit-testing and selection for markers, lines and polygons |
| `FreshnessModel` | Feed status and per-record freshness exposed to QML |
| `DetailPanel` | Raw report, decoded fields, source link, issue/observation time and validity |

Use a transparent native overlay renderer that shares the exact projection and view state with `OsmMapItem`. Do not implement a second independent camera/projection. Keep layer visibility and style controls in QML; keep coordinate projection, geometry clipping, symbol layout and hit-testing in C++ where performance and deterministic behavior matter.

### 8.2 Layer order

Initial order from bottom to top:

1. OSM basemap and attribution;
2. terrain/elevation tint and hydrography;
3. airspace fill/outline and special-use airspace schedules;
4. airports, runways, navaids, fixes and route geometry;
5. obstacles and obstacle-construction notices;
6. radar and satellite rasters;
7. SIGMETs, G-AIRMETs, CWAs, NWS warning polygons and TFR/NOTAM geometry;
8. PIREP/AIREP markers and weather station symbols;
9. traffic targets/trails;
10. selection, labels, range rings and user annotations.

Do not make the map unreadable by showing every layer at full density simultaneously. Provide zoom-aware decluttering and useful default layer groups.

### 8.3 Map symbol and geometry rules

- METAR station symbols show flight category, wind barb, station ID, and observation age. A tap opens raw and decoded METAR.
- TAF stations show that a forecast is available; a tap opens forecast groups with validity times. Do not render a TAF as a current observation.
- PIREPs show altitude, time, phenomenon (turbulence/icing/other), intensity and report age when available.
- SIGMET/G-AIRMET/CWA/TFR/NWS geometries render with source and validity distinctions. Never infer geometry that the source did not provide.
- NOTAM schedules need source time, validity, vertical limits, affected area and cancellation/amendment handling.
- Obstacles show top elevation, AGL height, accuracy/verification metadata and lighting where supplied.
- Traffic targets show position age and source; stale targets decay or disappear according to product policy.
- All geometry is clipped to the viewport and queried by spatial extent. Very large national datasets must never be fully redrawn for every pointer movement.

## 9. OSM, raster, and offline policy

The OSM standard raster tile server is for normal interactive viewing under its usage policy. It is not a bulk offline tile source. Do not prefetch a national tile pyramid or build an offline download feature against `tile.openstreetmap.org`.

Offline flight packages must use either:

- self-hosted OSM-derived tiles, or
- a provider whose current written terms explicitly permit the requested offline download/cache behavior.

The tile/data package manifest must record provider, attribution, style/source version, zoom range, region, creation date, checksum, and license/terms reference. An offline package must include all required aviation data separately from the base map and expose the age/effective cycle of each dataset.

## 10. Security, privacy, and availability

- Keep upstream API credentials server-side; never ship them in Qt binaries or QML.
- Use one server-side poller per feed and enforce upstream quotas centrally.
- Authenticate client data routes with existing Better Auth sessions.
- Avoid logging raw user routes, exact user locations, or tokens in feed diagnostics.
- Bound downloaded body sizes, decompressed sizes, parser depth, record counts, geometry vertex counts, and response limits.
- Validate and sanitize upstream text before rendering it as rich text.
- Preserve raw source reports for audit, but do not execute or treat their contents as instructions.
- Separate public source records from per-user state (saved routes, dismissals, settings).
- Provide clear offline/last-updated status and never display stale feed data with a live/green status.

## 11. Test and release gates

Every adapter must have:

1. Realistic source fixtures with varied optional/missing fields.
2. UTC and explicit-offset timestamp tests; reject timezone-naive timestamps unless a documented source rule exists.
3. Unit/range/geometry validation tests.
4. Deduplication, amendment, cancellation, expiry and empty-snapshot tests.
5. Conditional request, 304, rate-limit, timeout, malformed-body and last-good-snapshot tests.
6. Freshness tests independent of fetch time.
7. API auth, bbox validation, result-limit and response-contract tests.
8. A recorded live-sample validation with retrieval date and source endpoint (without storing secrets).

Native layer acceptance:

- correct overlay projection at several zoom levels and high latitudes;
- correct geometry clipping and antimeridian behavior;
- stable performance when panning/zooming over dense airspace/alert regions;
- symbol decluttering and selection hit-testing;
- correct visible stale/expired/unknown indicators;
- graceful operation during network loss and recovery;
- visible source attribution and last update times.

Useful local checks from the repository root:

```sh
corepack pnpm@12.23.0 --filter api test
corepack pnpm@12.23.0 --filter api typecheck
corepack pnpm@12.23.0 --filter web test
```

These commands are verification steps; they are not evidence that the current branch has passed them. The present environment has not reported a successful CI run for the latest work.

## 12. Implementation status and next sequence

### Implemented in the migration branch

- [x] Shared normalized temporal envelope and freshness evaluator: `packages/shared/src/liveData.ts`.
- [x] U.S. source/access/cadence registry: `packages/shared/src/usDataSources.ts`.
- [x] NOAA AWC national METAR/SPECI CSV cache parser and shared poller.
- [x] NOAA AWC national TAF XML cache parser, issue/validity handling and shared poller.
- [x] Authenticated METAR and TAF snapshot/status endpoints.
- [x] NWS active-alert GeoJSON parser, geometry/time preservation, shared poller and authenticated API endpoints.
- [x] AWC SIGMET, G-AIRMET, CWA and Alaska AIRMET GeoJSON adapters and authenticated API routes.
- [x] Region-partitioned PIREP/AIREP adapter with per-region health and authenticated API routes.
- [x] MRMS radar and merged GOES GeoColor viewport image proxies with source scan timestamps and freshness metadata.
- [x] First-pass parser, freshness, feed-failure, viewport-validation and registry tests authored.
- [x] Native Qt OSM raster base-map item; the item uses Qt Quick + Qt Network and is separate from WebEngine/MapLibre.

### Designed but not yet complete

- [ ] Run API/shared tests and typechecks on a development machine or CI.
- [ ] Validate each parser against downloaded current AWC/NWS payloads, not fixtures alone.
- [ ] Persist normalized snapshots and feed health across process restarts.
- [ ] Add a multi-instance poller lease before horizontal scaling.
- [ ] Render METAR, TAF and NWS alert overlays in the Qt map.
- [ ] Add NWS alert, AWC advisory, PIREP and raster imagery overlays to the native map.
- [ ] Implement FAA NASR, DDOF, chart and CIFP ingestion.
- [ ] Obtain/verify FAA NMS and SUA Gateway access before implementing those live feeds.
- [ ] Add fire, terrain, hydrography, coastal, air-quality and earthquake data layers.
- [ ] Implement incremental sync/spatial filtering for high-volume traffic and raster products.
- [ ] Add compliant offline tile and aviation-data packages.
- [ ] Complete native feature parity before retiring web/React Native clients.

### Recommended immediate order

1. Validate all implemented AWC, NWS, PIREP and raster adapters with local tests and live sample payloads.
2. Add native METAR/TAF/PIREP/advisory/NWS overlays and MRMS/GOES raster layers using one shared map projection and layer controller.
3. Ingest FAA NASR and daily obstacle data as versioned static datasets.
4. Wire TFR/NOTAM and SUA after verifying the production access path and terms.
5. Add fire, terrain, hydrography and other environmental layers.
6. Persist snapshots, feed health and source versions before adding more API replicas.

## 13. Primary source references

- [NOAA Aviation Weather Center Data API and complete cache files](https://aviationweather.gov/data/api/)
- [NWS API documentation](https://www.weather.gov/documentation/services-web-api)
- [NWS Alerts API and polling guidance](https://www.weather.gov/documentation/services-web-alerts)
- [FAA NASR Subscription](https://www.faa.gov/air_traffic/flight_info/aeronav/Aero_Data/NASR_Subscription/)
- [FAA Daily Digital Obstacle File](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/DailyDOF/)
- [FAA Digital Obstacle File](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dof/)
- [FAA CIFP](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/)
- [FAA VFR Digital Products](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/)
- [FAA NOTAM information / NMS access](https://www.faa.gov/about/initiatives/notam)
- [FAA SUA Gateway data format](https://sua.faa.gov/ops/docs/suagwDataFmt.html)
- [NOAA MRMS radar products](https://www.ncei.noaa.gov/products/radar/next-generation-weather-radar)
- [NOAA GOES open data](https://registry.opendata.aws/noaa-goes/)
- [NASA FIRMS API](https://firms.modaps.eosdis.nasa.gov/usfs/api/area/)
- [USGS 3DEP Elevation Point Query Service](https://epqs.nationalmap.gov/v1/docs)
- [USGS 3D Hydrography Program](https://www.usgs.gov/3d-hydrography-program/access-3dhp-data-products)
- [NOAA CO-OPS API](https://api.tidesandcurrents.noaa.gov/api/dev)
- [EPA AirNow API](https://docs.airnowapi.org/webservices/)
- [USGS ComCat GeoJSON feeds](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php)
- [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/)

