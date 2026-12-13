/** Layers whose filter had to be cut back for the iOS parser (@open-vfr/shared/nativeFilter): named in the problem report. */
const fixed = new Set<string>()
export const noteFilterFix = (layerId: string): void => { if (fixed.size < 20) fixed.add(layerId) }
export const filterFixedLayers = (): string[] => [...fixed]
