import { expect, test } from 'bun:test'

import { accountHealth, nearCapacity, plural, providerUsage, storageUsed } from './dashboard-model'

const GIB = 1024 ** 3

const account = (id, more = {}) => ({
  id,
  organization_id: 'org',
  workspace_id: 'ws',
  provider_id: 'gdrive',
  owner_user_id: 'me',
  display_name: id,
  external_account_id: id,
  status: 'active',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...more,
})

const providers = [
  { id: 'gdrive', slug: 'google_drive', name: 'Google Drive', protocol: 'oauth2_cloud' },
  { id: 'dropbox', slug: 'dropbox', name: 'Dropbox', protocol: 'oauth2_cloud' },
].map((p) => ({ ...p, auth_type: 'oauth2', is_active: true }))

test('health counts active, sign-in and near-capacity accounts once each', () => {
  const accounts = [
    account('full', {
      usage: { used_bytes: 95, total_bytes: 100, partial: false, checked_at: '' },
    }),
    account('roomy', {
      usage: { used_bytes: 10, total_bytes: 100, partial: false, checked_at: '' },
    }),
    account('expired', { status: 'expired' }),
    account('revoked', { status: 'revoked' }),
    account('broken', { status: 'error' }),
    account('unknown', {
      usage: { used_bytes: 900, total_bytes: null, partial: false, checked_at: '' },
    }),
  ]
  const health = accountHealth(undefined, accounts)
  expect(health).toEqual({
    total: 6,
    healthy: 2,
    needSignIn: 2,
    nearCapacity: 1,
    failed: 1,
    signInStatus: 'expired',
  })
  expect(nearCapacity(accounts[5])).toBe(false)
  expect(nearCapacity({ ...accounts[0], status: 'expired' })).toBe(false)
})

test('server summary wins over row statuses and keeps its totals', () => {
  const health = accountHealth(
    {
      accounts_total: 128,
      by_status: { active: 123, expired: 3, error: 2 },
      by_provider: [],
      quota: { accounts: 120, used_bytes: 10, total_bytes: 20 },
      used_only: { accounts: 4, used_bytes: 3, partial_accounts: 1 },
      unknown_accounts: 4,
    },
    [account('one')]
  )
  expect(health.total).toBe(128)
  expect(health.healthy).toBe(123)
  expect(health.needSignIn).toBe(3)
  expect(health.failed).toBe(2)
})

test('provider usage groups by provider, biggest first, and keeps unknown providers', () => {
  const accounts = [
    account('a', {
      usage: { used_bytes: 2 * GIB, total_bytes: 4 * GIB, partial: false, checked_at: '' },
    }),
    account('b', {
      usage: { used_bytes: 3 * GIB, total_bytes: 6 * GIB, partial: false, checked_at: '' },
    }),
    account('c', {
      provider_id: 'dropbox',
      usage: { used_bytes: 1 * GIB, total_bytes: null, partial: false, checked_at: '' },
    }),
    account('d', { provider_id: 'gone' }),
  ]
  const usage = providerUsage(accounts, providers)
  expect(usage.map((u) => [u.id, u.accounts, u.used, u.total, u.measured])).toEqual([
    ['gdrive', 2, 5 * GIB, 10 * GIB, true],
    ['dropbox', 1, 1 * GIB, 0, true],
    ['gone', 1, 0, 0, false],
  ])
})

test('storage used adds accounts with and without a known quota', () => {
  const rows = [
    account('a', { usage: { used_bytes: 7, total_bytes: 1, partial: false, checked_at: '' } }),
  ]
  const summary = (quota, usedOnly) => ({
    accounts_total: 1,
    by_status: {},
    by_provider: [],
    quota,
    used_only: usedOnly,
    unknown_accounts: 0,
  })
  expect(
    storageUsed(
      summary(
        { accounts: 1, used_bytes: 5, total_bytes: 9 },
        { accounts: 1, used_bytes: 3, partial_accounts: 0 }
      ),
      rows
    )
  ).toBe(8)
  expect(
    storageUsed(
      summary(
        { accounts: 0, used_bytes: 0, total_bytes: 0 },
        { accounts: 1, used_bytes: 3, partial_accounts: 0 }
      ),
      rows
    )
  ).toBe(3)
  expect(storageUsed(undefined, rows)).toBe(7)
})

test('plural reads naturally for one and many', () => {
  expect(plural(1, 'account')).toBe('1 account')
  expect(plural(0, 'account')).toBe('0 accounts')
  expect(plural(2, 'provider')).toBe('2 providers')
})
