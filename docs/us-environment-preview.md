# US environment preview

Open `/us-environment.html` from the web app's static public directory after starting the normal Vite app:

```sh
pnpm install
pnpm dev
# open http://localhost:5173/us-environment.html
```

This is an intentionally small, live-query US prototype. It uses one geographic context (the selected map coordinate) to request:
- NOAA Aviation Weather Center METAR and TAF for an ICAO station, or nearby METAR stations around a clicked coordinate.
- USGS 3DEP Elevation Point Query Service for ground elevation at the selected coordinate.
- OpenStreetMap tiles for geographic orientation.

It does **not** claim to be the US OpenVFR aviation data pipeline. FAA NASR airport/runway data, FAA airspace, FAA Digital Obstacle File, charts, and FAA NOTAM integration are not yet connected. The preview labels that limitation in the UI. Do not use it for navigation or airspace compliance.

The prototype uses public provider endpoints directly from the browser. Provider CORS, rate limits, availability, and response schema changes can affect it. It does not cache or archive observations and does not yet have the canonical provenance store described in the data-fabric plan.
