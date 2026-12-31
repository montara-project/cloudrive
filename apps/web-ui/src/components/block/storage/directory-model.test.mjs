import { test, expect } from 'bun:test'

import { directory, matches } from './directory-model'
const rows = directory(
  ['active', 'expired', 'active'].map((status, i) => ({
    status,
    id: String(i),
    provider_id: i === 2 ? 'b' : 'a',
    usage: { used_bytes: 90, total_bytes: i === 0 ? null : 100 },
    source: { endpoint: 'store' + i },
  })),
  [],
  [{ id: 'p', members: [{ account_id: '1' }] }]
)
test('directory prioritizes sign-in over capacity and counts only matching providers', () => {
  const view = { q: '', provider: 'a' }
  const result = matches(rows, view, [], {})
  expect(result.counts).toEqual({ all: 2, signin: 1, near: 0, healthy: 1 })
  expect(result.rows.map((r) => r.a.id)).toEqual(['1', '0'])
  expect(matches(rows, { ...view, status: 'healthy' }, [], {}).rows).toEqual([rows[0]])
})
test('pool, label, pin and endpoint filters intersect', () => {
  const view = { q: 'STORE', label: 'Review', pool: 'p', filter: 'pinned' }
  expect(matches(rows, view, ['1'], { 1: ['Review'] }).rows).toEqual([rows[1]])
  expect(matches(rows, view, [], { 1: ['Review'] }).rows).toEqual([])
})
