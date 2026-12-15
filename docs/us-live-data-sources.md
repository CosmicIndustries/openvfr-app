# U.S. live data coverage and ingestion plan

## Goal and operating rule

For the end-to-end architecture, normalized schema, freshness lifecycle, API contracts, native map layers and release gates, see the [U.S. data pipeline design](us-data-pipeline-design.md).

Build a U.S.-wide environmental and aviation picture from authoritative federal
and interagency sources, with the freshest legal/available update cadence for
each product. "Live" is product-specific: a satellite scan, a METAR, a NOTAM,
a chart edition and a terrain model do not have the same update lifecycle.

Every imported record must preserve its source, observed/issued/updated time,
validity window and local retrieval time. The registry is a prioritized starter
catalog, not a claim that every federal agency endpoint has been integrated. All normalized timestamps are UTC
epoch milliseconds. **Retrieval time must never be displayed as the observation
time.** If the upstream observation time is missing, freshness is unknown; do
not relabel it fresh just because the app downloaded it moments ago.

This is supplemental situational awareness, not a certified source of
navigation or regulatory compliance. Flight-critical content must remain
cross-checkable against the current FAA publications, NOTAM briefing and
weather products.

## Source matrix

| Layer | Primary authority / product | Best available cadence | Access and implementation notes |
|---|---|---:|---|
| Airports, runways, communications, frequencies, navaids, fixes, airways, class airspace | FAA 28-Day NASR Subscription (CSV, AIXM, shape) | 28-day effective cycle | Bulk authoritative baseline. Import by release/effective date; preserve FAA identifiers, datum, source record and cycle. NASR's published groups include airports, ATC, airways, airspace, fixes, frequencies, NAV and weather locations. [NASR subscription](https://www.faa.gov/air_traffic/flight_info/aeronav/Aero_Data/NASR_Subscription/) |
| IFR procedures and coded terminal/enroute data | FAA CIFP / ARINC 424 | 28 days | Raw ARINC data requires a real parser and data dictionary/spec compliance. Not a shortcut for VFR chart depiction. [CIFP](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/) |
| VFR sectionals, TACs, helicopter charts and chart supplements | FAA digital visual charts / DAFD | 56 days | Georeferenced GeoTIFFs are available; retain edition/effective dates and chart legend. [VFR raster charts](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/) |
| Known obstacles | FAA Daily Digital Obstacle File (DDOF) and daily change file | Daily | Prefer the daily zipped .dat DDOF and daily change file over the slower 56-day DOF. Retain accuracy code, height AGL/MSL, lighting, marking, ID and source issue date. [Daily DOF](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/DailyDOF/) |
| Obstacle construction notices | FAA weekly construction notices | Weekly | Merge as provisional/new construction notices; do not pretend a proposed obstacle is a verified completed obstacle. [Obstacle data](https://www.faa.gov/air_traffic/flight_info/aeronav/obst_data/) |
| NOTAMs and TFRs | FAA NOTAM Management Service (NMS) distribution API; FAA active TFR list | Near real time | API access must be requested from FAA (7-AWA-NAIMES@faa.gov). Credentials, data rights and production rate limits must be confirmed from the granted integration docs. Use one shared poller/cache, not one upstream call per app user. FAA states the public active TFR list is updated in real time; use an approved machine interface rather than scraping a display page. [FAA NMS access](https://www.faa.gov/about/initiatives/notam) · [FAA TFR information](https://www.faa.gov/uas/getting_started/temporary_flight_restrictions) |
| Special-use airspace schedules / MTR reservations | FAA SUA Schedule Data Gateway | Once per minute | Registered access required. Includes scheduled activations for the next 24 hours; treat schedule as a schedule, not proof the airspace is currently active. [SUA Gateway format](https://sua.faa.gov/ops/docs/suagwDataFmt.html) |
| Aviation observations, forecasts and advisories | NOAA Aviation Weather Center Data API | Cache products refreshed about once per minute | METAR, TAF, PIREP/AIREP, SIGMET, G-AIRMET, CWA, TCF, airport/station info and related aviation products. Use bulk cache files for national feeds; the API is capped at 100 requests/minute. Send an application User-Agent and do not issue one query per client. [AWC API](https://aviationweather.gov/data/api/) |
| General forecasts, observations and hazard alerts | National Weather Service API | Event-/product-driven | `api.weather.gov` provides forecasts, observations and alerts. Respect response cache headers and provide a descriptive User-Agent/contact. [NWS API](https://www.weather.gov/documentation/services-web-api) |
| National radar mosaic | NOAA/NWS MRMS base reflectivity image service | 5 minutes | Use as the national composite/raster layer; display scan time and mosaic age. [MRMS image service](https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer) |
| Individual radar volumes | NEXRAD Level II / Level III | Per radar volume/product | Preserve radar site, volume start/end and product time. Larger raw volumes are best ingested regionally/on demand, not downloaded nationally on every client. [NCEI NEXRAD](https://www.ncei.noaa.gov/products/radar/next-generation-weather-radar) |
| Satellite imagery and derived cloud/environment products | NOAA GOES-19 (East) and GOES-18 (West), ABI and GLM via NOAA Open Data Dissemination (NODD) | CONUS scans about every 5 minutes; selected mesoscale sectors can be much faster | Raw product files are open on public cloud buckets and appear as available. Products include cloud/moisture imagery, cloud-top height/temperature, aerosol/smoke/dust, fire/hotspot, rainfall/QPE and GLM lightning. Decode NetCDF/NetCDF4 with scan start/end metadata; create local, properly georeferenced raster tiles. A selected mesoscale sector is not national coverage. [GOES product catalogue](https://www.nesdis.noaa.gov/our-satellites/currently-flying/goes-east-west/goes-r-series-data-products) · [GOES NODD](https://registry.opendata.aws/noaa-goes/) · [NCEI ABI/GLM data](https://www.ncei.noaa.gov/products/goes-terrestrial-weather-abi-glm) |
| Satellite fire detections | NASA FIRMS MODIS / VIIRS | Ultra-real-time under 60 seconds after overpass in much of U.S./Canada; NRT generally within 60 minutes | Requires a free FIRMS map key for API area queries; the documented default budget is 5,000 transactions per 10-minute interval. Detections are sensor pixels, not verified fire perimeters. RT/URT detections are later superseded or removed. [FIRMS API](https://firms.modaps.eosdis.nasa.gov/usfs/api/area/) |
| Wildfire incidents and mapped perimeters | NIFC / IRWIN / WFIGS | Current incident service advertised at 15 minutes | Merge with FIRMS but keep distinct source types: detections, incident points and operational perimeters are different geometries and confidence levels. Perimeters may lag ground conditions. [NIFC open data](https://data-nifc.opendata.arcgis.com/) |
| Terrain elevation | USGS 3DEP / National Map EPQS | Query on demand; source resolution varies spatially | 1 m lidar DEMs exist where covered; seamless 1/3 arc-second elsewhere. Preserve vertical datum and source/resolution. EPQS is interpolated, not a surveyed monument elevation. [EPQS API](https://epqs.nationalmap.gov/v1/docs) |
| Rivers, lakes and hydrography | USGS 3D Hydrography Program (3DHP) | Web services updated quarterly | The current program is replacing legacy NHD products; use 3DHP services/products rather than designing new workflows around retired NHD maintenance. [3DHP data](https://www.usgs.gov/3d-hydrography-program/access-3dhp-data-products) |
| Coastal water levels, winds, pressure and currents | NOAA CO-OPS Data API | Common observations at 6-minute intervals; some map products 15 minutes | Query only relevant stations/variables. Water levels require an explicit vertical datum; distinguish preliminary from verified data. [CO-OPS API](https://api.tidesandcurrents.noaa.gov/api/dev) |
| Air quality / smoke context | EPA AirNow | Hourly observations and forecasts | API key required. Supplemental environmental context, not a direct aviation ceiling/visibility substitute. [AirNow API](https://docs.airnowapi.org/webservices/) |
| Earthquakes | USGS ComCat GeoJSON summary feeds | Updated every minute | Low-cost national hazard overlay. Use event update time and review status; events can be revised or deleted. [USGS GeoJSON feeds](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) |

## FAA access gates and limits

- NMS production API access is not anonymous public access. Request access, record the agreement/terms, and use the exact rate limits and delta/bootstrap rules issued with the credentials.
- FAA's public SWIFT/SWIM cloud distribution contains digital NOTAM, special-activity airspace, weather, surveillance and flight/flow datasets, but the FAA explicitly marks SWIFT Cloud Distribution Service data **not for operational use**. It is useful for development/validation only unless a separate operational data agreement expressly permits the intended use. [SWIFT portal](https://portal.swim.faa.gov/) · [Getting SWIM access](https://www.faa.gov/air_traffic/technology/swim/products/get_connected)
- SUA Gateway is a separate registration path; a minute-refreshed schedule is still not an ATC clearance or confirmed activation.
- OpenSky/OGN traffic is useful supplemental coverage, but neither represents every aircraft or a guaranteed national surveillance picture. FAA SWIM surveillance/flight tracks require the applicable data access agreement.

## Freshness and normalized representation

Machine-readable sources: `@open-vfr/shared/usDataSources`. Shared normalized contract and freshness evaluator: `@open-vfr/shared/liveData`.

For every record, retain:

- `observedAtMs`: when the sensor/station/aircraft observation happened;
- `issuedAtMs`: when the agency published/issued the report or forecast;
- `sourceUpdatedAtMs`: source's modification timestamp, where supplied;
- `validFromMs` / `validUntilMs`: operational/effective window;
- `retrievedAtMs`: when OpenVFR fetched it;
- stable source ID, source product, endpoint, attribution/licence and original ID.

All timestamps are UTC epoch milliseconds. Unknown remains null; never fill an absent source time with `Date.now()`. Assess freshness at display time using a product-specific policy:

| Product | Freshness anchor | Starting policy (tune with observed source behavior) |
|---|---|---|
| METAR / PIREP | observation time | Fresh 15 min; aging to 90 min; then stale |
| TAF | issue time + valid window | retain until valid-until; show issue age separately |
| SIGMET / G-AIRMET / CWA / TFR / NOTAM | validity window + source update | expire at valid-until/cancel; stale if the feed poller is behind |
| MRMS / NEXRAD | scan/product time | fresh 10 min; stale after 20 min |
| GOES ABI / GLM | scan end time | fresh 10 min; stale after 20 min |
| ADS-B / OGN | position time, not response time | source-specific; position age shown per target |
| NASR / CIFP / VFR chart | published/effective cycle | valid only for the applicable FAA cycle/edition |
| Daily DOF | source release/update date | stale after the next missed daily refresh; DDOF age always visible |
| FIRMS / fire incident | sensor detection time or incident update time | retain source age and fire status separately |
| 3DEP / 3DHP | source dataset date/version | static/periodic; do not label it "live" |

The starting thresholds are UI policy, not guarantees from the agencies. Tune them per feed after ingesting real samples and record the feed's last successful poll, upstream timestamp, failures and backoff.

## Implemented ingestion adapters

### NOAA AWC national METAR/SPECI and TAF snapshots

The first two live U.S. adapters are implemented in `apps/api/src/usAviationWeather.ts`. AWC currently documents the METAR CSV/XML and TAF XML cache files as complete datasets refreshed once per minute; polling uses these shared cache files instead of issuing one request per station.

- Upstream: `https://aviationweather.gov/data/cache/metars.cache.csv.gz`.
- Polling: one shared API-process poller, with a 60-second minimum interval, conditional `ETag` / `If-Modified-Since` requests, request timeout and bounded retry backoff.
- Scope: U.S. states and inhabited territories. The cache is worldwide; station identifier family and approximate U.S. geographic bounds are both checked so nearby Canadian/Mexican stations are not accidentally added.
- Deduplication: one latest observation per station ID.
- Normalized fields: station ID, coordinates, raw METAR, observation time, temperature (°C), dewpoint (°C), wind direction/speed/gust (degrees/kt), visibility (statute miles), altimeter (inHg), sea-level pressure (hPa), weather string, flight category, cloud layers (cover + ft AGL), and elevation (ft MSL).
- Time handling: each report keeps its AWC observation time; the HTTP cache's Last-Modified time and local retrieval time remain separate. Missing or timezone-naive observation times are discarded, not replaced with download time.
- Failover: a failed or malformed refresh never replaces the last good snapshot. Feed status separately reports starting/fresh/stale/unavailable; each METAR independently receives fresh/aging/stale/unknown status using its observation time.
- API: authenticated `GET /api/us/metars` returns the snapshot. Optional `?bbox=south,west,north,east` filters the response; `?limit=` is bounded to 15,000. Authenticated `GET /api/us/metars/status` exposes feed health and poll timestamps.
- TAF upstream: `https://aviationweather.gov/data/cache/tafs.cache.xml.gz`.
- TAF records preserve raw forecast text, issue time, valid-from and valid-until timestamps. They are not assigned a fictitious observation time.
- TAF freshness uses issue age plus the validity window: future-start forecasts are `not-yet-valid`; a report past valid-until is `expired`, even when the cache was freshly downloaded.
- The authenticated API exposes `GET /api/us/tafs` and `GET /api/us/tafs/status`, with the same optional `bbox=south,west,north,east` and bounded limit pattern as METARs.
- These endpoints are **not yet drawn as Qt map overlays**. Native rendering and client-side refresh are the next integration step.

The API server's normal Better Auth session/database setup still applies. This feed does not require an AWC API key, but the existing Hono API process still requires its configured PostgreSQL `DATABASE_URL`.

Run the API unit tests and typecheck without starting the API or needing a database:

```sh
corepack pnpm@12.23.0 --filter api test
corepack pnpm@12.23.0 --filter api typecheck
```

### National Weather Service active alerts

The national NWS alert adapter is implemented in `apps/api/src/usNwsAlerts.ts`.

- Upstream: `https://api.weather.gov/alerts/active` (GeoJSON).
- Polling: one shared API-process poller at 60-second minimum. NWS recommends no more frequent than 30-second polling; the adapter sends the required descriptive User-Agent and honors HTTP cache headers / ETags.
- Normalized fields: alert ID, event, headline, description, instructions, area description, severity, urgency, certainty, category, response, affected zones, SAME/UGC geocodes and original GeoJSON geometry.
- Time handling: `sent` is the issue time; `effective` / `onset` define the valid start; `expires` / `ends` define the valid end. These are kept distinct from the local retrieval time.
- Expired alerts are marked `expired` at the exact end of their validity window. Alerts lacking a source timestamp remain `unknown`; the downloader never manufactures a timestamp.
- Authenticated API: `GET /api/us/alerts` and `GET /api/us/alerts/status`. Optional `bbox=south,west,north,east` filters by geometry envelope and `limit` is bounded to 5,000.
- The endpoint is not yet rendered in the Qt map. It is a national alert stream, not a direct replacement for FAA NOTAMs, TFRs, or aviation-specific SIGMET/G-AIRMET products.

### NOAA AWC SIGMET, G-AIRMET and CWA advisories

Four aviation hazard products are polled as independent GeoJSON feeds by
`apps/api/src/usAviationAdvisories.ts`:

- SIGMET: `/api/data/airsigmet?types=sigmet&format=geojson`, minimum one-minute poll.
- G-AIRMET: `/api/data/gairmet?format=geojson`, minimum one-minute poll. Forecasts are time-specific snapshots issued at 3-hour intervals, with updates as needed.
- CWA: `/api/data/cwa?format=geojson`, minimum five-minute poll. CWAs are short-duration regional advisories, valid up to two hours.
- Alaska AIRMET: `/api/data/airmet?format=geojson`, minimum five-minute poll; Alaska coverage only.

Authenticated snapshots are exposed at `GET /api/us/sigmets`,
`GET /api/us/gairmets`, and `GET /api/us/cwa`; each has a matching
`/status` endpoint. Source properties and GeoJSON geometries are retained
without flattening polygons or lines into points. Issue time, valid-from,
valid-until, HTTP update time and local retrieval time are normalized
separately. Empty feature collections are valid (no active product), while
malformed responses preserve the last good snapshot.

These feeds are ingested but are not yet rendered as native Qt map layers.

- Alaska AIRMET: `/api/data/airmet?format=geojson`, separate Alaska-only source polled every five minutes; not combined with CONUS G-AIRMETs.

### NOAA AWC PIREP / AIREP reports

The U.S. PIREP/AIREP adapter is implemented in `apps/api/src/usPireps.ts`.

- Upstream: AWC Data API PIREP GeoJSON endpoint, queried by regional bounding box with an age window.
- Coverage: seven CONUS cells plus Alaska, Hawaii, Puerto Rico/U.S. Virgin Islands, Guam/Northern Mariana Islands, and American Samoa.
- Polling: 12 regional requests per refresh, 60-second minimum cadence, within AWC's published 100-requests/minute service limit. Each region keeps its own ETag, Last-Modified, next-refresh time and last-good snapshot.
- Freshness: observed time is the anchor (fresh up to 60 minutes, stale beyond three hours). AWC receipt time and local retrieval time remain separate.
- Normalized fields include report type (UA/UUA/AIREP), raw observation, aircraft type, station/FIR, latitude/longitude, flight level (hundreds of feet), normalized altitude in feet, temperature °C, winds in degrees/knots, visibility in statute miles, weather string and the complete original properties object.
- The API caps most responses at 400 records. A region returning 400 records is retained but marked partial/stale in the feed-health endpoint rather than being silently described as complete.
- Authenticated endpoints: `GET /api/us/pireps` and `GET /api/us/pireps/status`. Optional `bbox=south,west,north,east`; maximum response limit 20,000.
- PIREPs are pilot reports of actual encountered conditions; AIREPs are often routine/automated aircraft observations. A missing location or observation time is not manufactured; such records cannot be treated as map-positioned/fresh. See [AWC product guidance](https://aviationweather.gov/help/data/) and [PIREP format guidance](https://aviationweather.gov/help/pirep/).

The endpoint is available to the API but is not yet drawn as a native Qt overlay.

### NOAA MRMS radar and GOES GeoColor imagery

Viewport image proxies are implemented in `apps/api/src/usRasterImagery.ts`.

- MRMS base reflectivity: NOAA/NWS ImageServer, five-minute product cadence, four-hour rolling time window, coverage including CONUS, Alaska, Hawaii, Caribbean and Guam. The service time extent is the timestamp anchor; metadata is refreshed by the API at a two-minute minimum interval.
- Merged GOES GeoColor: NOAA/NESDIS ImageServer combining GOES-East and GOES-West, adding imagery approximately every 10–15 minutes depending on scan mode. Service time extent is preserved as the scan timestamp; metadata refresh minimum is five minutes.
- Authenticated metadata: `GET /api/us/radar/mrms/status` and `GET /api/us/satellite/goes-geocolor/status`.
- Authenticated raster images: `GET /api/us/radar/mrms/image?bbox=south,west,north,east&width=1024&height=768` and `GET /api/us/satellite/goes-geocolor/image?... `. The server proxies only the requested viewport, validates dimensions (256–1024 px) and returns a PNG with `X-OpenVFR-Observed-At`, `X-OpenVFR-Retrieved-At`, `X-OpenVFR-Freshness`, source and attribution headers.
- Satellite imagery is a raster contextual layer; it is not a substitute for METAR/TAF, radar, official weather products or a certified weather briefing. ImageServer timestamps and outages are surfaced; missing times remain unknown.
- These image endpoints are available to the API but are not yet drawn as native Qt layers.

## U.S. rollout order

1. **Flight-critical core:** NASR airports/runways/frequencies/navaids/airspace; daily DDOF; AWC METAR/TAF/PIREPs/SIGMET/G-AIRMET/CWA; NMS NOTAM/TFR; SUA schedule when credentials are available.
2. **Live environment:** NWS alerts/observations/forecasts; MRMS radar; GOES ABI/GLM; FIRMS and NIFC incidents.
3. **Terrain and environmental context:** 3DEP elevation, 3DHP hydrography, CO-OPS coastal observations, AirNow, USGS earthquakes.
4. **Coverage improvement:** approved FAA SWIM feeds or other explicitly licensed surveillance providers; never present test-only SWIFT data as operational.

Do not add U.S. to the European `SUPPORTED_REGION_CODES` / OpenFlightMaps pipeline. U.S. products have different authorities, release cadences and schemas; implement them as a parallel source family, then normalize to the shared feature/temporal contract.
