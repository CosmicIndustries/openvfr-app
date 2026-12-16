# Changelog (CosmicIndustries fork)

Fork of OpenVFR/openvfr-app. `main` here matches upstream as of the fork (2026-12-14); upstream's own history is in the git log. This file covers this fork's own work.

_Started 2026-12-16 under the Mandatory Change Documentation Protocol. Entries before that date were reconstructed from the git history and pull requests; anything marked **(inferred)** was not stated in a commit or PR and should be checked._

## 2026-12-16
- Added CHANGELOG.md, SYSTEM_STATE.md, DECISIONS.md and ROLLBACK.md on `main` (documentation only).

## 2026-12-14 to 2026-12-15
- Branch `feature/us-environment-first-pass`, draft PR #1: experimental US environment preview at `/us-environment.html`, using the existing OpenVFR weather endpoint for METAR/TAF and a USGS 3DEP elevation query.
- Branch `migration/qt-native-client` (based on the branch above), draft PR #2: native Qt Quick/QML client in `apps/qt` with an OSM raster tile map, no embedded browser.
