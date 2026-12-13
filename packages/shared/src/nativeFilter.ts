/**
 * Layer filters on MapLibre Native iOS. A <Layer> filter reaches Objective-C as an NSPredicate (MLNAdditions
 * predicateWithMLNJSONObject), which only knows the expression syntax. The old ("legacy") syntax, which the style JSON path and the
 * web read fine and which the Protomaps theme layers use, goes wrong there:
 *  - `["in", "kind", "a", "b", ...]` has a 4th element, which the parser reads as a collator, `["collator", {...}]`; anything else
 *    throws "unrecognized selector" -- an uncaught Objective-C exception at style load, so the app dies at every start;
 *  - `["==", "kind", "x"]` compares the two strings as constants (always false): the layer silently draws nothing;
 *  - `["!has", k]`, `["none", ...]`, `["!in", ...]` are no expressions at all.
 * `nativeFilter` rewrites the legacy forms to the expression forms with the same meaning (what style-spec's convertFilter does, kept to
 * the forms the parser takes) and cuts a comparison's 4th element when it is not a collator, in the filter and inside all / any / none / !.
 */

const COMPARISON = new Set(['==', '!=', '<', '<=', '>', '>=', 'in'])
const ORDERING = new Set(['<', '<=', '>', '>='])
const COMBINATORS = new Set(['all', 'any', 'none', '!'])

const isCollator = (x: unknown): boolean =>
  Array.isArray(x) && x.length === 2 && x[0] === 'collator' && typeof x[1] === 'object' && x[1] !== null && !Array.isArray(x[1])

/** The expression of a legacy property key (`$type` = geometry type, `$id` = feature id). */
const keyExpr = (k: string): unknown[] => (k === '$type' ? ['geometry-type'] : k === '$id' ? ['id'] : ['get', k])

/** A legacy comparison has a plain string key as its first operand and no expression operand (the same rule as style-spec's isExpressionFilter). */
function isLegacyComparison(f: unknown[]): boolean {
  const op = f[0]
  if (typeof f[1] !== 'string') return false
  if (op === 'in' || op === '!in') return f.length < 3 || !Array.isArray(f[2])
  if (op === '==' || op === '!=' || ORDERING.has(op as string)) return f.length >= 3 && !Array.isArray(f[2])
  return op === '!has'
}

function convertLegacy(f: unknown[]): unknown {
  const op = f[0] as string
  const key = f[1] as string
  if (op === '!has') return ['!', ['has', key]]
  if (op === 'in' || op === '!in') {
    const inn = ['in', keyExpr(key), ['literal', f.slice(2)]]
    return op === 'in' ? inn : ['!', inn]
  }
  const value = f[2]
  if (value === null) return op === '==' ? ['!', ['has', key]] : op === '!=' ? ['has', key] : f   // null only means "no property" for == / !=
  return [op, keyExpr(key), value]
}

/**
 * The filter safe for the iOS parser: the same array when nothing was wrong. `onFix` gets each filter that was changed (as it was): 'legacy' =
 * rewritten from the old syntax (expected, the theme layers), 'cut' = an expression comparison cut back (a filter nobody should write).
 */
export function nativeFilter(filter: unknown, onFix?: (before: unknown[], kind: 'legacy' | 'cut') => void): unknown {
  if (!Array.isArray(filter)) return filter
  const op = filter[0]
  if (typeof op !== 'string') return filter
  if (op === 'none') {                                   // no `none` in the predicate parser: not any of them
    onFix?.(filter, 'legacy')
    return ['!', ['any', ...filter.slice(1).map((x) => nativeFilter(x, onFix))]]
  }
  if (COMBINATORS.has(op)) {
    let changed = false
    const out = filter.map((x, i) => {
      if (i === 0) return x
      const y = nativeFilter(x, onFix)
      if (y !== x) changed = true
      return y
    })
    return changed ? out : filter
  }
  if (isLegacyComparison(filter)) {
    onFix?.(filter, 'legacy')
    return convertLegacy(filter)
  }
  if (COMPARISON.has(op) && filter.length > 3 && !isCollator(filter[3])) {
    onFix?.(filter, 'cut')
    return filter.slice(0, 3)
  }
  return filter
}
