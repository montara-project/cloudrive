import { expect, test } from 'bun:test'

import { accountLabels } from '../src/components/layout/account-labels'

test('workspace labels prefer the alias and disambiguate shared email and missing names', () => {
  const accounts = [
    { id: 'one', display_name: ' B2-Versa01 ', account_email: 'team@example.test' },
    { id: 'a123456', display_name: ' ', account_email: 'team@example.test' },
    { id: 'b123456', account_email: 'team@example.test' },
    { id: 'abc123456' },
  ]
  const labels = accountLabels(accounts)
  expect([...labels.values()]).toEqual([
    'B2-Versa01',
    'team@example.test · a123456',
    'team@example.test · b123456',
    'Account · 123456',
  ])
  expect(accountLabels(accounts.reverse())).toEqual(labels)
})
