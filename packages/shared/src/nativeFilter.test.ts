import { describe, it, expect } from 'vitest'
import { nativeFilter } from './nativeFilter'
import { basemapStack } from './basemapStack'

describe('nativeFilter', () => {
  it('leaves a sound expression filter as the same array', () => {
    const f = ['all', ['==', ['get', 'kind'], 'a'], ['!', ['in', ['get', 'kind'], ['literal', ['x', 'y']]]], ['has', 'name']]
    expect(nativeFilter(f)).toBe(f)
  })
  it('rewrites the legacy multi-value "in" without losing a value (the form the Protomaps theme uses)', () => {
    expect(nativeFilter(['in', 'kind', 'forest', 'wood', 'park'])).toEqual(['in', ['get', 'kind'], ['literal', ['forest', 'wood', 'park']]])
    expect(nativeFilter(['in', 'kind', 'beach'])).toEqual(['in', ['get', 'kind'], ['literal', ['beach']]])
    expect(nativeFilter(['!in', 'kind', 'a', 'b'])).toEqual(['!', ['in', ['get', 'kind'], ['literal', ['a', 'b']]]])
  })
  it('rewrites legacy comparisons, $type / $id and has / !has', () => {
    expect(nativeFilter(['==', 'kind', 'hospital'])).toEqual(['==', ['get', 'kind'], 'hospital'])
    expect(nativeFilter(['!=', 'kind', 'x'])).toEqual(['!=', ['get', 'kind'], 'x'])
    expect(nativeFilter(['>', 'min_zoom', 5])).toEqual(['>', ['get', 'min_zoom'], 5])
    expect(nativeFilter(['==', '$type', 'Polygon'])).toEqual(['==', ['geometry-type'], 'Polygon'])
    expect(nativeFilter(['==', '$id', 7])).toEqual(['==', ['id'], 7])
    expect(nativeFilter(['!has', 'is_bridge'])).toEqual(['!', ['has', 'is_bridge']])
    expect(nativeFilter(['==', 'kind', null])).toEqual(['!', ['has', 'kind']])
  })
  it('rewrites inside all / any / ! and turns none into not-any', () => {
    expect(nativeFilter(['all', ['has', 'is_tunnel'], ['!has', 'is_bridge'], ['in', 'kind', 'a', 'b'], ['==', ['get', 'x'], 1]]))
      .toEqual(['all', ['has', 'is_tunnel'], ['!', ['has', 'is_bridge']], ['in', ['get', 'kind'], ['literal', ['a', 'b']]], ['==', ['get', 'x'], 1]])
    expect(nativeFilter(['none', ['==', 'a', 1], ['has', 'b']])).toEqual(['!', ['any', ['==', ['get', 'a'], 1], ['has', 'b']]])
  })
  it('keeps a real collator and an expression "in"', () => {
    const c = ['==', ['get', 'n'], 'x', ['collator', { 'case-sensitive': false }]]
    expect(nativeFilter(c)).toBe(c)
    const i = ['in', ['get', 'k'], ['literal', ['a', 'b']]]
    expect(nativeFilter(i)).toBe(i)
  })
  it('cuts an expression comparison whose 4th element is not a collator (last line of defence)', () => {
    const fixed: string[] = []
    expect(nativeFilter(['==', ['get', 'k'], 'a', 'b'], (_b, kind) => fixed.push(kind))).toEqual(['==', ['get', 'k'], 'a'])
    expect(nativeFilter(['in', 'k', 'a', 'b'], (_b, kind) => fixed.push(kind))).toEqual(['in', ['get', 'k'], ['literal', ['a', 'b']]])
    expect(fixed).toEqual(['cut', 'legacy'])
  })
  it('passes non-arrays and other operators through', () => {
    expect(nativeFilter(undefined)).toBeUndefined()
    const f = ['has', 'a']
    expect(nativeFilter(f)).toBe(f)
  })
})

describe('nativeFilter on the basemap stack', () => {
  // The Protomaps theme layers are written in the legacy syntax; the native map reads them through the predicate parser.
  const layers = basemapStack('se', { landuse: false, pylons: true })
  const legacy = (x: unknown): boolean => {
    if (!Array.isArray(x)) return false
    const op = x[0]
    if (op === '!has' || op === '!in' || op === 'none') return true
    if (['==', '!=', '<', '<=', '>', '>=', 'in'].includes(op as string)) return typeof x[1] === 'string' || (x.length > 3 && !(Array.isArray(x[3]) && x[3][0] === 'collator'))
    return x.slice(1).some(legacy)
  }
  it('has legacy filters to begin with (so the test means something)', () => {
    expect(layers.some((l) => legacy(l.filter))).toBe(true)
  })
  it('leaves none of them in the legacy syntax', () => {
    for (const l of layers) expect(legacy(nativeFilter(l.filter)), l.id).toBe(false)
  })
  it('keeps every value of a multi-value "in"', () => {
    const l = layers.find((x) => x.id.startsWith('landuse_park@'))!
    const values = (l.filter as unknown[]).slice(2)
    expect(values.length).toBeGreaterThan(3)
    expect(JSON.stringify(nativeFilter(l.filter))).toContain(JSON.stringify(values))
  })
})
