import type { FreshnessPolicy, LiveDataSource } from './liveData'

export type USDataAccess =
  | 'public'
  | 'free-api-key'
  | 'faa-registration'
  | 'faa-contract'

export type USDataRefreshMode = 'release-cycle' | 'poll' | 'subscription' | 'on-demand'

export type USDataUse =
  | 'aviation-source'
  | 'supplemental-awareness'
  | 'environmental-context'
  | 'development-only'

export interface USDataSourceSpec {
  source: LiveDataSource
  access: USDataAccess
  refreshMode: USDataRefreshMode
  /** Recommended minimum poll interval. Null means honor provider cache headers or use a subscription. */
  pollIntervalMs: number | null
  cadence: string
  use: USDataUse
  /** Default UI freshness only; product-specific validity still takes precedence. */
  freshness?: FreshnessPolicy
}

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour

/** Initial U.S. source registry. Every feed remains separately attributable. */
export const US_DATA_SOURCES: readonly USDataSourceSpec[] = [
  {
    source: {
      id: 'faa.nasr',
      agency: 'Federal Aviation Administration',
      product: '28-Day NASR Subscription',
      url: 'https://www.faa.gov/air_traffic/flight_info/aeronav/Aero_Data/NASR_Subscription/',
    },
    access: 'public',
    refreshMode: 'release-cycle',
    pollIntervalMs: day,
    cadence: '28-day effective cycle',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 28 * day, staleAfterMs: 56 * day },
  },
  {
    source: {
      id: 'faa.cifp',
      agency: 'Federal Aviation Administration',
      product: 'Coded Instrument Flight Procedures',
      url: 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/',
    },
    access: 'public',
    refreshMode: 'release-cycle',
    pollIntervalMs: day,
    cadence: '28-day effective cycle',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 28 * day, staleAfterMs: 56 * day },
  },
  {
    source: {
      id: 'faa.vfr-charts',
      agency: 'Federal Aviation Administration',
      product: 'Digital Visual Charts / VFR Raster Charts',
      url: 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/',
    },
    access: 'public',
    refreshMode: 'release-cycle',
    pollIntervalMs: day,
    cadence: '56-day chart cycle',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 56 * day, staleAfterMs: 112 * day },
  },
  {
    source: {
      id: 'faa.ddof',
      agency: 'Federal Aviation Administration',
      product: 'Daily Digital Obstacle File',
      url: 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/DailyDOF/',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: day,
    cadence: 'Daily file and daily change file',
    use: 'aviation-source',
    freshness: { anchor: 'sourceUpdatedAtMs', freshForMs: day, staleAfterMs: 2 * day },
  },
  {
    source: {
      id: 'faa.nms',
      agency: 'Federal Aviation Administration',
      product: 'NOTAM Management Service distribution API',
      url: 'https://www.faa.gov/about/initiatives/notam',
    },
    access: 'faa-contract',
    refreshMode: 'poll',
    pollIntervalMs: 200_000,
    cadence: 'Near-real-time delta feed; obey the account-specific NMS agreement',
    use: 'aviation-source',
    freshness: { anchor: 'sourceUpdatedAtMs', freshForMs: 5 * minute, staleAfterMs: 15 * minute },
  },
  {
    source: {
      id: 'faa.sua-gateway',
      agency: 'Federal Aviation Administration',
      product: 'Special Use Airspace Schedule Data Gateway',
      url: 'https://sua.faa.gov/ops/docs/suagwDataFmt.html',
    },
    access: 'faa-registration',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'Schedule data refreshed once per minute',
    use: 'aviation-source',
    freshness: { anchor: 'sourceUpdatedAtMs', freshForMs: 2 * minute, staleAfterMs: 5 * minute },
  },
  {
    source: {
      id: 'faa.swim.scds',
      agency: 'Federal Aviation Administration',
      product: 'SWIM Cloud Distribution Service public dataset catalogue',
      url: 'https://portal.swim.faa.gov/',
    },
    access: 'faa-contract',
    refreshMode: 'subscription',
    pollIntervalMs: null,
    cadence: 'Message subscription; individual service cadence applies',
    use: 'development-only',
  },
  {
    source: {
      id: 'noaa.awc',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Aviation Weather Center Data API',
      url: 'https://aviationweather.gov/data/api/',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'Current cache products updated about once per minute; individual reports have their own issue times',
    use: 'aviation-source',
  },
  {
    source: {
      id: 'noaa.awc.metar',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Current U.S. METAR/SPECI bulk cache',
      url: 'https://aviationweather.gov/data/cache/metars.cache.csv.gz',
      license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'Bulk cache refreshed once per minute; each station report has its own observation time',
    use: 'aviation-source',
    freshness: { anchor: 'observedAtMs', freshForMs: 15 * minute, staleAfterMs: 90 * minute },
  },
  {
    source: {
      id: 'noaa.awc.taf',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Current U.S. TAF bulk cache',
      url: 'https://aviationweather.gov/data/cache/tafs.cache.xml.gz',
      license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'Bulk cache refreshed about once per minute; each forecast has a separate issue and validity window',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 6 * hour, staleAfterMs: 18 * hour, expireAtValidityEnd: true },
  },
  {
    source: {
      id: 'noaa.awc.pirep',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Current AIREP / PIREP bulk cache',
      url: 'https://aviationweather.gov/api/data/pirep?format=geojson',
      license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'Regional GeoJSON snapshots polled once per minute; AWC bulk cache also refreshes once per minute',
    use: 'aviation-source',
    freshness: { anchor: 'observedAtMs', freshForMs: 60 * minute, staleAfterMs: 3 * hour },
  },
  {
    source: {
      id: 'noaa.awc.sigmet',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Current SIGMET bulk cache',
      url: 'https://aviationweather.gov/api/data/airsigmet?format=geojson',
      license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'Current SIGMET cache refreshed once per minute',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 60 * minute, staleAfterMs: 4 * hour, expireAtValidityEnd: true },
  },
  {
    source: {
      id: 'noaa.awc.gairmet',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Current CONUS G-AIRMET bulk cache',
      url: 'https://aviationweather.gov/api/data/gairmet?format=geojson',
      license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'Current CONUS G-AIRMET cache refreshed once per minute; each forecast is a time-specific snapshot',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 3 * hour, staleAfterMs: 12 * hour, expireAtValidityEnd: true },
  },
  {
    source: {
      id: 'noaa.awc.cwa',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Center Weather Advisories',
      url: 'https://aviationweather.gov/api/data/cwa?format=geojson',
      license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: 5 * minute,
    cadence: 'Short-lived regional advisories; up to two-hour validity, hourly issue cadence when needed',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 30 * minute, staleAfterMs: 2 * hour, expireAtValidityEnd: true },
  },
  {
    source: {
      id: 'noaa.awc.tcf',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Terminal Convective Forecast',
      url: 'https://aviationweather.gov/api/data/tcf?format=geojson',
      license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: 30 * minute,
    cadence: 'Forecast product issued approximately every two hours',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 2 * hour, staleAfterMs: 4 * hour, expireAtValidityEnd: true },
  },
  {
    source: {
      id: 'noaa.awc.alaska-airmet',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Alaska AIRMETs',
      url: 'https://aviationweather.gov/api/data/airmet?format=geojson',
      license: 'U.S. Government work; public domain under 17 U.S.C. § 105',
      attribution: 'NOAA/NWS Aviation Weather Center',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: 5 * minute,
    cadence: 'Regional Alaska advisory product; honor issue/validity times',
    use: 'aviation-source',
    freshness: { anchor: 'issuedAtMs', freshForMs: 2 * hour, staleAfterMs: 8 * hour, expireAtValidityEnd: true },
  },
  {
    source: {
      id: 'noaa.nws',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'National Weather Service API',
      url: 'https://www.weather.gov/documentation/services-web-api',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: null,
    cadence: 'Honor HTTP cache headers and product lifecycle',
    use: 'aviation-source',
  },
  {
    source: {
      id: 'noaa.mrms',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Multi-Radar/Multi-Sensor base reflectivity mosaic',
      url: 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: 5 * minute,
    cadence: 'Image service updates every five minutes',
    use: 'aviation-source',
    freshness: { anchor: 'observedAtMs', freshForMs: 10 * minute, staleAfterMs: 20 * minute },
  },
  {
    source: {
      id: 'noaa.nexrad',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'NEXRAD Level II / Level III',
      url: 'https://www.ncei.noaa.gov/products/radar/next-generation-weather-radar',
    },
    access: 'public',
    refreshMode: 'subscription',
    pollIntervalMs: null,
    cadence: 'Per radar volume/product; ingest regionally or on demand',
    use: 'aviation-source',
  },
  {
    source: {
      id: 'noaa.goes',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Merged GOES-East / GOES-West GeoColor latest imagery',
      url: 'https://satellitemaps.nesdis.noaa.gov/arcgis/rest/services/Most_Recent_MERGEDGC/ImageServer',
      license: 'Public NOAA data; preserve attribution and do not imply endorsement',
      attribution: 'NOAA',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: 5 * minute,
    cadence: 'CONUS scans about every five minutes; mesoscale cadence depends on selected sector',
    use: 'aviation-source',
    freshness: { anchor: 'observedAtMs', freshForMs: 10 * minute, staleAfterMs: 20 * minute },
  },
  {
    source: {
      id: 'nasa.firms',
      agency: 'National Aeronautics and Space Administration',
      product: 'Fire Information for Resource Management System active fire data',
      url: 'https://firms.modaps.eosdis.nasa.gov/usfs/api/area/',
      attribution: 'NASA FIRMS',
    },
    access: 'free-api-key',
    refreshMode: 'poll',
    pollIntervalMs: 5 * minute,
    cadence: 'Ultra-real-time under 60 seconds after overpass in much of U.S./Canada; NRT within 60 minutes',
    use: 'environmental-context',
    freshness: { anchor: 'observedAtMs', freshForMs: hour, staleAfterMs: 6 * hour },
  },
  {
    source: {
      id: 'nifc.wfigs',
      agency: 'National Interagency Fire Center',
      product: 'WFIGS / IRWIN current incidents and perimeters',
      url: 'https://data-nifc.opendata.arcgis.com/',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: 15 * minute,
    cadence: 'Current incidents service advertises a 15-minute refresh',
    use: 'environmental-context',
    freshness: { anchor: 'sourceUpdatedAtMs', freshForMs: 30 * minute, staleAfterMs: 2 * hour },
  },
  {
    source: {
      id: 'usgs.3dep',
      agency: 'U.S. Geological Survey',
      product: '3D Elevation Program / Elevation Point Query Service',
      url: 'https://epqs.nationalmap.gov/v1/docs',
    },
    access: 'public',
    refreshMode: 'on-demand',
    pollIntervalMs: null,
    cadence: 'Query on demand; source resolution and vintage vary by location',
    use: 'aviation-source',
  },
  {
    source: {
      id: 'usgs.3dhp',
      agency: 'U.S. Geological Survey',
      product: '3D Hydrography Program',
      url: 'https://www.usgs.gov/3d-hydrography-program/access-3dhp-data-products',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: 90 * day,
    cadence: 'Web services receive new elevation-derived hydrography quarterly',
    use: 'environmental-context',
  },
  {
    source: {
      id: 'noaa.nws.active-alerts',
      agency: 'National Oceanic and Atmospheric Administration / National Weather Service',
      product: 'National active alerts GeoJSON',
      url: 'https://api.weather.gov/alerts/active',
      license: 'U.S. Government public data; preserve source attribution',
      attribution: 'NOAA / National Weather Service',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'National active-alert index; NWS recommends no more frequent than 30-second polling',
    use: 'environmental-context',
    freshness: { anchor: 'issuedAtMs', freshForMs: 2 * hour, staleAfterMs: 12 * hour, expireAtValidityEnd: true },
  },
  {
    source: {
      id: 'noaa.coops',
      agency: 'National Oceanic and Atmospheric Administration',
      product: 'Center for Operational Oceanographic Products and Services API',
      url: 'https://api.tidesandcurrents.noaa.gov/api/dev',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: 6 * minute,
    cadence: 'Common station observations at six-minute intervals',
    use: 'environmental-context',
    freshness: { anchor: 'observedAtMs', freshForMs: 12 * minute, staleAfterMs: 30 * minute },
  },
  {
    source: {
      id: 'epa.airnow',
      agency: 'Environmental Protection Agency',
      product: 'AirNow current observations and forecasts',
      url: 'https://docs.airnowapi.org/webservices/',
    },
    access: 'free-api-key',
    refreshMode: 'poll',
    pollIntervalMs: hour,
    cadence: 'Hourly observations and forecast products',
    use: 'environmental-context',
  },
  {
    source: {
      id: 'usgs.earthquake',
      agency: 'U.S. Geological Survey',
      product: 'ComCat real-time GeoJSON feeds',
      url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php',
    },
    access: 'public',
    refreshMode: 'poll',
    pollIntervalMs: minute,
    cadence: 'GeoJSON summary feeds update every minute',
    use: 'environmental-context',
    freshness: { anchor: 'sourceUpdatedAtMs', freshForMs: 2 * minute, staleAfterMs: 15 * minute },
  },
] as const satisfies readonly USDataSourceSpec[]

const US_DATA_SOURCE_BY_ID = new Map<string, USDataSourceSpec>(
  US_DATA_SOURCES.map((entry) => [entry.source.id, entry] as const),
)

export function getUSDataSource(id: string): USDataSourceSpec | undefined {
  return US_DATA_SOURCE_BY_ID.get(id)
}
