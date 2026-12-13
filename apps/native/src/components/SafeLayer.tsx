/**
 * <Layer> of @maplibre/maplibre-react-native with its filter made safe for MapLibre Native iOS (@open-vfr/shared/nativeFilter):
 * a filter the iOS parser chokes on is an uncaught exception at style load, which no JS can catch and which repeats at every start.
 * Use this instead of the library's Layer for every layer with a filter.
 */
import React, { useMemo } from 'react'
import { Layer as MapLibreLayer, type LayerProps } from '@maplibre/maplibre-react-native'
import { sanitizeNativeFilter } from '@open-vfr/shared/nativeFilter'
import { noteFilterFix } from '../utils/filterFixes'

export function Layer(props: LayerProps) {
  const { id, filter } = props as LayerProps & { filter?: unknown }
  const safe = useMemo(() => sanitizeNativeFilter(filter, (before) => {
    noteFilterFix(String(id))
    console.warn(`[map] filter of layer ${String(id)} cut back for iOS: ${JSON.stringify(before).slice(0, 300)}`)
  }), [filter, id])
  return <MapLibreLayer {...({ ...props, filter: safe } as LayerProps)} />
}
