import { test, expect } from 'vitest'
import { isTap } from './tapDetect'

test('a short, still touch is a tap', () => {
  expect(isTap({ x: 10, y: 10, t: 0 }, { x: 12, y: 11, t: 150 })).toBe(true)
})
test('a drag (a scroll) is not a tap', () => {
  expect(isTap({ x: 10, y: 10, t: 0 }, { x: 10, y: 60, t: 150 })).toBe(false)
})
test('a long press is not a tap', () => {
  expect(isTap({ x: 10, y: 10, t: 0 }, { x: 10, y: 10, t: 1500 })).toBe(false)
})
