/**
 * <Layer> of @maplibre/maplibre-react-native with its filter made safe for MapLibre Native iOS (@open-vfr/shared/nativeFilter):
 * the legacy filter syntax (the Protomaps theme layers) is rewritten to expressions, and a filter the iOS parser would still choke on
 * is cut back. Such a filter is an uncaught exception at style load, which no JS can catch and which repeats at every start.
 * Import <Layer> from here, not from the library, in every component that draws map layers.
 */
import React, { useMemo } from 'react'
import { Layer as MapLibreLayer, type LayerProps } from '@maplibre/maplibre-react-native'
import { nativeFilter } from '@open-vfr/shared/nativeFilter'
import { noteFilterFix } from '../utils/filterFixes'

export function Layer(props: LayerProps) {
  const { id, filter } = props as LayerProps & { filter?: unknown }
  const safe = useMemo(() => nativeFilter(filter, (before, kind) => {
    if (kind !== 'cut') return   // the legacy theme filters are rewritten on every start: expected, not worth a report
    noteFilterFix(String(id))
    console.warn(`[map] filter of layer ${String(id)} cut back for iOS: ${JSON.stringify(before).slice(0, 300)}`)
  }), [filter, id])
  return <MapLibreLayer {...({ ...props, filter: safe } as LayerProps)} />
}
