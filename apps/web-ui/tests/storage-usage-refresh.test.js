import { expect, test } from 'bun:test'

import { freshness, staleIds } from '../src/components/block/storage/usage'

test('only the ten oldest active snapshots beyond 15 minutes refresh', () => {
  const now = Date.now()
  const row = (id, age, status = 'active') => ({
    id,
    status,
    usage: age == null ? undefined : { checked_at: new Date(now - age).toISOString() },
  })
  const rows = Array.from({ length: 100 }, (_, i) => row(i, freshness + i + 1))
  expect(staleIds(rows, now)).toEqual([99, 98, 97, 96, 95, 94, 93, 92, 91, 90])
  expect(
    staleIds([row(1, null, 'expired'), row(2, freshness), row(3, 0), rows[0], row(4, null)], now)
  ).toEqual([4, 0])
})
