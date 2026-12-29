import { expect, test } from 'bun:test'

import { timeLeft, validLabel } from '../src/components/block/settings/sharing-parts'
test('link lifetime and expiration labels', () => {
  const start = '2026-12-28T15:00:00Z',
    end = '2026-12-29T15:00:00Z'
  const left = timeLeft(start, end, Date.parse(end) - 4 * 3600000)
  expect(left.label).toBe('4 hours')
  expect(left.urgent).toBe(true)
  expect(left.percent).toBeCloseTo(100 / 6)
  expect(timeLeft(start, end, Date.parse(start)).label).toBe('1 day')
  expect(timeLeft(start, end, Date.parse(end) + 1).percent).toBe(0)
  expect(validLabel(1)).toBe('1 day')
})
