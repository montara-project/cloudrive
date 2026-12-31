import { expect, test } from 'bun:test'

import {
  initialFilters,
  recentEntry,
  recentMatches,
  recentPeriod,
} from '../src/components/block/drive/recent-display'

const now = new Date(2026, 11, 29, 15)
const files = [
  {
    id: 'a',
    storage_account_id: 'studio',
    key: 'Ads/Winter.png',
    last_modified: '2026-12-29T13:00:00',
  },
  { bucket: 'studio', key: 'Web/Winter.mp4', last_modified: '2026-12-23T00:00:00' },
  {
    id: 'b',
    storage_account_id: 'studio',
    key: 'Winter.pdf',
    last_modified: '2026-12-22T23:59:59',
  },
].map(recentEntry)

test('Recent keeps bucket and account identities distinct and filters across batches', () => {
  const filters = { ...initialFilters, search: ' WINTER ', time: '7d', order: 'asc' }
  expect(recentMatches(files, filters, now)).toEqual([files[1], files[0]])
  expect(recentMatches(files, { ...filters, source: 'bucket:studio' }, now)).toEqual([files[1]])
  expect(
    recentMatches(
      [...Array(100).fill(files[2]), ...files],
      { ...initialFilters, type: 'media' },
      now
    )
  ).toEqual(files.slice(0, 2))
  expect(files[0].prefix).toBe('Ads/')
})

test('Recent groups by local calendar dates and Monday weeks', () => {
  expect(recentPeriod(files[0].last_modified, now)[0]).toBe('Today')
  expect(recentPeriod('2026-12-28T01:00:00', now)[0]).toBe('Yesterday')
  expect(recentPeriod(files[1].last_modified, now)).toEqual(['Last week', 'Dec 21 – 27'])
  expect(recentPeriod(files[1].last_modified, now, '7d')).toEqual(['Last week', 'Dec 23 – 27'])
  expect(recentPeriod('0001-01-01T00:00:00Z', now)[0]).toBe('Unknown date')
})
