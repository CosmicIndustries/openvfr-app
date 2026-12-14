# US environment preview

The preview is served as a static page by the existing web app:

```sh
pnpm install
docker compose up -d db api postgrest
pnpm dev
# open http://localhost:5173/us-environment.html
```

Sign in to OpenVFR first: station weather uses the existing authenticated `GET /api/weather?icao=KJAX` endpoint and its server-side NOAA cache. Enter a four-character ICAO station identifier to retrieve its METAR and TAF. Select a map coordinate to query USGS 3DEP elevation at that point. The map uses OpenStreetMap tiles for geographic orientation.

The NOAA Aviation Weather Center API explicitly disallows browser CORS, so the preview intentionally uses OpenVFR's server-side proxy rather than calling NOAA directly. NOAA documents worldwide METAR/TAF coverage, rate limits, and its API restrictions at https://aviationweather.gov/data/api/.

This is a first live-query US preview, **not** the US OpenVFR aviation data pipeline. FAA NASR airport/runway data, FAA airspace, FAA Digital Obstacle File, FAA charts, FAA NOTAM integration, national environmental ingestion, a provenance archive, and coupled world-state simulation are not yet connected. It is not for navigation or airspace compliance.

The USGS elevation query is made directly to the USGS EPQS endpoint. Provider availability and response changes can affect the preview. It does not yet archive observations or use the canonical provenance store described in the data-fabric plan.
