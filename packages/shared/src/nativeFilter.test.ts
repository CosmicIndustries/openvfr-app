import { describe, it, expect } from 'vitest'
import { sanitizeNativeFilter } from './nativeFilter'

describe('sanitizeNativeFilter', () => {
  it('leaves a sound filter as the same array', () => {
    const f = ['all', ['==', ['get', 'kind'], 'a'], ['!', ['in', ['get', 'kind'], ['literal', ['x', 'y']]]]]
    expect(sanitizeNativeFilter(f)).toBe(f)
  })
  it('cuts a comparison with an extra element that is not a collator', () => {
    const fixed: unknown[][] = []
    expect(sanitizeNativeFilter(['in', ['get', 'k'], 'a', 'b'], (b) => fixed.push(b))).toEqual(['in', ['get', 'k'], 'a'])
    expect(fixed).toHaveLength(1)
  })
  it('keeps a real collator', () => {
    const f = ['==', ['get', 'n'], 'x', ['collator', { 'case-sensitive': false }]]
    expect(sanitizeNativeFilter(f)).toBe(f)
  })
  it('cuts inside all / any / !', () => {
    expect(sanitizeNativeFilter(['all', ['==', ['get', 'a'], 1], ['!', ['any', ['!=', ['get', 'b'], 1, 2]]]]))
      .toEqual(['all', ['==', ['get', 'a'], 1], ['!', ['any', ['!=', ['get', 'b'], 1]]]])
  })
  it('passes non-arrays and other operators through', () => {
    expect(sanitizeNativeFilter(undefined)).toBeUndefined()
    const f = ['has', 'a', 'b', 'c', 'd']
    expect(sanitizeNativeFilter(f)).toBe(f)
  })
})
