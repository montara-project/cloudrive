import { test, expect } from 'bun:test'

import { capacityCells, capacityUnit, GB } from '../src/components/block/settings/workspaces-parts'

test('compares workspace capacities using one scale and preserves fractional usage', () => {
  const unit = capacityUnit(1000 * GB)
  expect(unit).toBe(10 * GB)
  expect(capacityCells(610 * GB, 1000 * GB, unit).filter(Boolean)).toHaveLength(61)
  expect(capacityCells(240 * GB, 600 * GB, unit)).toHaveLength(60)
  expect(capacityCells(5 * GB, 10 * GB, unit)).toEqual([0.5])
  expect(capacityCells(0, 0, unit)).toEqual([])
  const large = 12500 * GB
  expect(capacityCells(large, large, capacityUnit(large)).length).toBeLessThanOrEqual(100)
})
