# Decisions

## 2026-12-14: US data through the existing weather endpoint
PR #1 uses OpenVFR's authenticated weather endpoint for METAR/TAF because NOAA's API does not allow direct browser (CORS) calls.

## 2026-12-14: native Qt client without a browser engine
PR #2 uses Qt Quick/QML and Qt Network with a native painted OSM tile map, and avoids WebEngine, MapLibre and Qt Location.

## Fork policy
Work stays in this fork as drafts; nothing is proposed upstream without a separate decision.
