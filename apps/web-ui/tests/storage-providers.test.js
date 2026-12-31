import { expect, test } from 'bun:test'

import { providerUsage } from '../src/components/block/providers/model'

function account(used_bytes, total_bytes, quota_group, checked_at = '2025-01-01T00:00:00Z') {
  return {
    usage: { used_bytes, total_bytes, quota_group, checked_at, partial: false },
  }
}
test('connected providers count shared quotas once and keep usage-only accounts out of the limit', () => {
  expect(
    providerUsage([
      account(30, 100, 'team'),
      account(40, 100, 'team', '2025-01-02T00:00:00Z'),
      account(3, null),
      account(4, 10),
    ])
  ).toEqual({ used: 47, limit: 110, unknown: 1, partial: false })
})
test('unmeasured and partially measured accounts do not imply a known limit', () => {
  const a = account(8, null)
  a.usage.partial = true
  expect(providerUsage([a, {}])).toEqual({
    used: 8,
    limit: 0,
    unknown: 2,
    partial: true,
  })
})
