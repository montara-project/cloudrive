import { expect, test } from 'bun:test'

import {
  desktopAccounts,
  groupedAccounts,
  visibleAccounts,
} from '../src/components/layout/sidebar/desktop-account-data'

const google = {
  slug: 'google_drive',
  providerName: 'Google Drive',
  href: '/drive',
  status: 'active',
}
const bucket = { slug: 's3', providerName: 'S3 Compatible', href: '/drive', status: 'active' }
const ids = (rows) => rows.map((a) => a.id)

test('workspace sort precedes paging, search and selection reach every account', () => {
  const links = Array.from({ length: 500 }, (_, i) => ({
    ...google,
    id: String(500 - i),
    account_email: (i % 2 ? 'Team' : 'team') + (500 - i) + '@example.com',
    display_name: 'Group ' + (i + 1),
  }))
  const group = (q = '', sort = 'email', pins = []) =>
    groupedAccounts(desktopAccounts(links, sort), q, new Set(pins))[0][1]
  expect(ids(visibleAccounts(group(), '437', 5))).toEqual(['1', '2', '3', '4', '5', '437'])
  expect(ids(visibleAccounts(group('', 'name'), '500', 3))).toEqual(['500', '499', '498'])
  expect(ids(group(' TEAM437@'))).toEqual(['437'])
  expect(ids(visibleAccounts(group('', 'email', ['437', '1']), '', 3))).toEqual(['1', '437', '2'])
})

test('both sorts retain brand groups and stable, unique aliases with missing and duplicate emails', () => {
  const links = [
    {
      ...google,
      id: '10',
      display_name: 'Google Drive — Google Drive — Alpha',
      account_email: 'z10@example.org',
    },
    { ...bucket, id: 'b', source: { endpoint: 's3.us-west-002.backblazeb2.com', bucket: 'media' } },
    { ...google, id: '3', display_name: 'Beta' },
    { ...bucket, id: 's', source: { endpoint: 'my.example.org', bucket: 'misc' } },
    {
      ...google,
      id: '2',
      display_name: 'Alpha',
      account_email: 'z10@example.org',
      href: '/storage',
      status: 'expired',
    },
    { ...bucket, id: 'a', settings: { brand: 'b2' }, display_name: 'Archive' },
    { ...google, id: '4', display_name: 'Zulu', account_email: 'Z2@example.org' },
  ]
  const rows = desktopAccounts(links, 'name')
  expect(rows[0].name).toBe('Alpha · 10')
  expect(rows[4].name).toBe('Alpha · 2')
  expect(rows[4].issue).toBe('expired')
  expect(rows[1].title).toContain('media')
  for (const sort of ['name', 'email']) {
    const groups = groupedAccounts(desktopAccounts(links, sort), '', new Set(['s']))
    expect(groups.map(([provider, group]) => [provider, group.length])).toEqual([
      ['Backblaze B2', 2],
      ['Google Drive', 4],
      ['S3 Compatible', 1],
    ])
    expect(ids(groups[1][1])).toEqual(
      sort === 'email' ? ['3', '4', '2', '10'] : ['2', '10', '3', '4']
    )
    expect(
      groupedAccounts(desktopAccounts([...links].reverse(), sort), '', new Set(['s']))
    ).toEqual(groups)
  }
  expect(groupedAccounts(rows, 'b2', new Set())[0][1]).toHaveLength(2)
  expect(groupedAccounts(rows, 'Alpha', new Set())[0][1]).toHaveLength(2)
})

test('primary labels follow the sort key and duplicate emails stay distinct after filtering', () => {
  const links = [
    { ...google, id: '1', display_name: 'Zulu', account_email: '  a@example.org ' },
    { ...google, id: '2', display_name: 'Alpha', account_email: 'z@example.org' },
    { ...google, id: '3', display_name: 'Beta', account_email: ' ' },
    { ...google, id: '4', display_name: 'Gamma', account_email: 'z@example.org' },
  ]
  const list = (sort, q = '') => groupedAccounts(desktopAccounts(links, sort), q, new Set())[0][1]
  expect(list('email').map((a) => a.name)).toEqual([
    'a@example.org',
    'Beta',
    'z@example.org · 2',
    'z@example.org · 4',
  ])
  expect(list('name').map((a) => a.name)).toEqual(['Alpha', 'Beta', 'Gamma', 'Zulu'])
  expect(list('email', 'Gamma')[0].name).toBe('z@example.org · 4')
  expect(list('email')[0].title).toContain('Zulu')
  expect(list('name')[0].title).toContain('z@example.org')
})
