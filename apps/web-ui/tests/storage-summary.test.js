import { expect, test } from 'bun:test'

import { summaryText } from '../src/components/block/storage/usage'

test('known quota excludes used-only bytes, partial is a lower bound and unknown is counted', () => {
  const summary = {
    quota: { used_bytes: 20, total_bytes: 50 },
    used_only: { accounts: 2, used_bytes: 90, partial_accounts: 1 },
    unknown_accounts: 3,
  }
  expect(summaryText(summary, String)).toEqual({
    known: '20 / 50 · 30 free',
    usedOnly: '≥ 90',
    unchecked: '3',
  })
  summary.used_only.partial_accounts = 0
  expect(summaryText(summary, String).usedOnly).toBe('90')
  summary.quota.total_bytes = 0
  expect(summaryText(summary, String).known).toBe('—')
})
