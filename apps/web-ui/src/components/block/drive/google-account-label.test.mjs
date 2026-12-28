import { expect, test } from 'bun:test'

import { googleAccountLabel } from './google-account-label'

test('keeps the full Google identity and separates identical usernames', () => {
  const display_name = 'Google Drive — alex@example.com'
  const accounts = [
    { id: 'a123456', display_name },
    { id: 'b123456', account_email: 'alex@example.org' },
  ]
  expect(googleAccountLabel(accounts, 'a123456', display_name)).toEqual({
    short: 'alex',
    suffix: '· a123456',
    full: 'alex@example.com',
  })
  expect(googleAccountLabel(accounts, 'b123456', 'alex@example.org').suffix).toBe('· b123456')
  expect(accounts[0].display_name).toBe(display_name)
})

test('preserves aliases, email details and metadata fallback', () => {
  const accounts = [{ id: 'a', display_name: 'Studio', account_email: 'alex@example.org' }]
  expect(googleAccountLabel(accounts, 'a', 'Studio')).toMatchObject({
    short: 'Studio',
    full: 'Studio · alex@example.org',
  })
  expect(googleAccountLabel([], 'b', 'alex@example.org').short).toBe('alex')
  expect(googleAccountLabel([], 'b', 'Google Drive').short).toBe('Google Drive')
})
