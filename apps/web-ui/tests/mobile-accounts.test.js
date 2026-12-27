import { expect, test } from 'bun:test'

import {
  mobileAccounts,
  preferenceKey,
  quickAccounts,
} from '../src/components/layout/sidebar/mobile-account-data'

const links = Array.from({ length: 500 }, (_, index) => ({
  id: String(index + 1),
  display_name: 'Google Drive — Google Drive — team' + (index + 1) + '@example.com',
  slug: 'google_drive',
  providerName: 'Google Drive',
  href: index === 6 ? '/storage' : '/drive',
}))

test('quick access includes selection before pinned, recent and fallback accounts', () => {
  const accounts = mobileAccounts(links)
  const prefs = { pinned: ['missing', '7', '17', '17'], recent: ['437', '5'] }
  expect(quickAccounts(accounts, '437', prefs).map((a) => a.id)).toEqual(['437', '17', '5'])
  expect(quickAccounts(accounts, '', prefs).map((a) => a.id)).toEqual(['17', '437', '5'])
  expect(
    quickAccounts(accounts, '437', { pinned: ['1', '2', '3'], recent: [] }).map((a) => a.id)
  ).toEqual(['437', '1', '2'])
  expect(quickAccounts(accounts, '', { pinned: [], recent: [] }).map((a) => a.id)).toEqual([
    '1',
    '2',
    '3',
  ])
  expect(accounts[436].name).toBe('team437')
  expect(accounts[436].identity).toBe(links[436].display_name)
})

test('mobile aliases are unique across the workspace and keep meaningful hyphens', () => {
  const [first, second, bucket] = mobileAccounts([
    { ...links[0], account_email: 'team1@example.com' },
    { ...links[1], display_name: 'team1@example.org' },
    {
      id: 'b',
      display_name: 'B2-Versa01',
      source: { endpoint: 's3.backblazeb2.com', region: 'west', bucket: 'photos' },
    },
  ])
  expect(first.name).toBe('team1 · 1')
  expect(second.name).toBe('team1 · 2')
  expect(first.identity).toBe('team1@example.com')
  expect(bucket.name).toBe('B2-Versa01')
  expect(bucket.provider).toBe('B2')
  expect(bucket.identity).toContain('photos')
  expect(bucket.search).toContain('s3.backblazeb2.com')
})

test('storage keys require a complete context and isolate every dimension', () => {
  expect(preferenceKey('', 'o', 'w')).toBe('')
  expect(
    new Set([
      preferenceKey('u', 'o', 'w'),
      preferenceKey('u2', 'o', 'w'),
      preferenceKey('u', 'o2', 'w'),
      preferenceKey('u', 'o', 'w2'),
      preferenceKey('u:o', 'x', 'w'),
      preferenceKey('u', 'o:x', 'w'),
    ]).size
  ).toBe(6)
})
