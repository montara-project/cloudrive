import { expect, test } from 'bun:test'

import { accountLabels, listingLabels } from '../src/components/layout/account-labels'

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

import { accountName } from '../src/components/layout/account-name'

test('formats legacy and fallback identities and scopes cleanup to the provider', () => {
  for (const prefix of [
    'Google Drive',
    'OneDrive',
    'Dropbox',
    'Local',
    'Backblaze B2',
    'S3 Compatible',
    'SMB / Network Share',
  ]) {
    for (const separator of [' — ', ' – ', ' - ', '-', ': ']) {
      expect(accountName(prefix + separator + 'a-b@example.org')).toBe('a-b@example.org')
    }
  }
  expect(
    accountName(' Google Drive — GOOGLE DRIVE – Studio-4 ', 'owner@example.org', 'google_drive')
  ).toBe('Studio-4')
  expect(accountName('Google Drive', ' owner@example.org ', 'google_drive')).toBe(
    'owner@example.org'
  )
  expect(accountName('B2-Versa01', undefined, 's3_compatible')).toBe('B2-Versa01')
  expect(accountName('NAS — Media Share', undefined, 'smb')).toBe('NAS — Media Share')
  expect(accountName('Local — Archive', undefined, 'google_drive')).toBe('Local — Archive')
  expect(accountName('Work – Design - A', 'a@b.co')).toBe('Work – Design - A')
})

test('prefix removal precedes workspace-wide duplicate detection and does not edit inputs', () => {
  const accounts = Object.freeze([
    Object.freeze({
      id: 'a123456',
      display_name: 'Legacy Drive — alex@example.org',
      provider_id: 'provider',
    }),
    Object.freeze({ id: 'b123456', account_email: 'alex@example.org' }),
    Object.freeze({ id: 'c123456', display_name: 'alex@example.net' }),
  ])
  const labels = accountLabels(accounts, [{ id: 'provider', slug: 'legacy', name: 'Legacy Drive' }])
  expect([...labels.values()]).toEqual([
    'alex@example.org · a123456',
    'alex@example.org · b123456',
    'alex@example.net',
  ])
})

test('missing catalog entries remain distinct even if files repeat or providers differ', () => {
  const a = {
    account_id: 'a',
    account_name: 'Google Drive — Archive',
    provider_slug: 'google_drive',
  }
  const b = { account_id: 'b', account_name: 'Local – Archive', provider_slug: 'local' }
  expect([...listingLabels(new Map(), [a, a, b]).values()]).toEqual(['Archive · a', 'Archive · b'])
})
