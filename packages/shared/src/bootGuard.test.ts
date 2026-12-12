import { describe, it, expect } from 'vitest'
import { startBoot, shouldRunSafeMode, healthyRecord, parseBootRecord } from './bootGuard'

describe('bootGuard', () => {
  it('a first start finds nothing; the next finds one unhealthy start; safe mode only from the third start', () => {
    let rec = null as ReturnType<typeof parseBootRecord>
    const seen: boolean[] = []
    for (let i = 0; i < 3; i++) {
      const s = startBoot(rec, 'u1')
      seen.push(shouldRunSafeMode(s.found))
      rec = s.store
    }
    expect(seen).toEqual([false, false, true])
  })
  it('a healthy start resets the count', () => {
    const s = startBoot(startBoot(null, 'u1').store, 'u1')
    expect(s.found).toBe(1)
    expect(startBoot(healthyRecord('u1'), 'u1').found).toBe(0)
  })
  it('a different update starts at zero (a fix gets its chance)', () => {
    expect(startBoot({ id: 'u1', unhealthy: 5 }, 'u2')).toEqual({ found: 0, store: { id: 'u2', unhealthy: 1 } })
  })
  it('an unreadable record is no record', () => {
    expect(parseBootRecord('x')).toBeNull()
    expect(parseBootRecord({ id: 'a', unhealthy: -1 })).toBeNull()
    expect(parseBootRecord({ id: 'a', unhealthy: 2 })).toEqual({ id: 'a', unhealthy: 2 })
  })
})
