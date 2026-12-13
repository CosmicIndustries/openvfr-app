/**
 * Layer filters on MapLibre Native iOS. Its filter parser (NSPredicate+MLNAdditions.mm, predicateWithMLNJSONObject) reads a 4th element of a
 * comparison ("==", "!=", "<", "<=", ">", ">=", "in") as a collator, `["collator", {...}]`, and with anything else there throws
 * "unrecognized selector" -- an uncaught Objective-C exception at style load, so the app dies at every start (no JS can catch it).
 * Android and the web ignore extra elements, so such a filter only shows up on iOS. `sanitizeNativeFilter` cuts a comparison back to its
 * operator and two operands when its 4th element is not a collator, in the filter and inside all / any / none / !.
 */

const COMPARISON = new Set(['==', '!=', '<', '<=', '>', '>=', 'in'])
const COMBINATORS = new Set(['all', 'any', 'none', '!'])

const isCollator = (x: unknown): boolean =>
  Array.isArray(x) && x.length === 2 && x[0] === 'collator' && typeof x[1] === 'object' && x[1] !== null && !Array.isArray(x[1])

/** The filter safe for the iOS parser: the same array when nothing was wrong. `onFix` gets each cut-back filter (as it was). */
export function sanitizeNativeFilter(filter: unknown, onFix?: (before: unknown[]) => void): unknown {
  if (!Array.isArray(filter)) return filter
  const op = filter[0]
  if (typeof op === 'string' && COMPARISON.has(op)) {
    if (filter.length > 3 && !isCollator(filter[3])) {
      onFix?.(filter)
      return filter.slice(0, 3)
    }
    return filter
  }
  if (typeof op === 'string' && COMBINATORS.has(op)) {
    let changed = false
    const out = filter.map((x, i) => {
      if (i === 0) return x
      const y = sanitizeNativeFilter(x, onFix)
      if (y !== x) changed = true
      return y
    })
    return changed ? out : filter
  }
  return filter
}
