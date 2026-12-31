import { expect, test } from 'bun:test'

import { runBatch, toggleRange } from '../src/components/block/pools/pool-batch'
import { PublicLinkSchema, splitTypes, UploadLinkSchema } from '../src/lib/api/dtos/link-guards'
import { linkGuards } from '../src/lib/api/models/public-link'
import { shareAuth } from '../src/lib/api/services/public-access'

test('batch keeps going after a failure and reports each item once', async () => {
  const files = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
  const results = []
  let running = 0
  let peak = 0
  await runBatch(
    files,
    async ({ id }) => {
      peak = Math.max(peak, ++running)
      await Promise.resolve()
      running--
      if (id === 'b') throw new Error('denied')
    },
    (result) => results.push(result)
  )
  expect(results.map((r) => r.file.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  expect(results.filter((r) => r.error)).toEqual([{ file: { id: 'b' }, error: 'denied' }])
  expect(peak).toBe(3)
})

test('range selection follows the clicked row', () => {
  const ids = ['a', 'b', 'c', 'd']
  const pick = (selected, id, anchor) => [...toggleRange(ids, new Set(selected), id, anchor)].sort()
  expect(pick(['a'], 'c', 'a')).toEqual(['a', 'b', 'c'])
  expect(pick(['a', 'b', 'c'], 'a', 'c')).toEqual([])
  expect(pick([], 'd')).toEqual(['d'])
  expect(pick([], 'd', 'gone')).toEqual(['d'])
})

test('the share header carries unicode passwords', () => {
  expect(shareAuth('t')).toBe('Share t')
  const [, token, password] = shareAuth('t', 'pässwörd?>~').split(' ')
  expect(token).toBe('t')
  expect(password).toMatch(/^[\w-]+$/)
  expect(Buffer.from(password, 'base64url').toString()).toBe('pässwörd?>~')
})

test('link form limits', () => {
  const link = (value) =>
    PublicLinkSchema.safeParse({ days: 7, password: '', max_downloads: '', ...value }).success
  expect(link({})).toBe(true)
  expect(link({ password: 'short' })).toBe(false)
  for (const max_downloads of ['0', '-1', '1.5', '100001'])
    expect(link({ max_downloads })).toBe(false)
  const drop = (value) =>
    UploadLinkSchema.safeParse({
      name: 'x',
      days: 7,
      max_files: '1',
      max_size_mb: '1',
      allowed_types: '',
      ...value,
    }).success
  expect(drop({ allowed_types: '.PDF, image/*' })).toBe(true)
  expect(drop({ allowed_types: 'pdf' })).toBe(false)
  expect(drop({ max_files: '' })).toBe(false)
  expect(splitTypes(' .PDF,image/*  .txt')).toEqual(['.pdf', 'image/*', '.txt'])
})

test('guard summary', () => {
  const link = { has_password: false, max_downloads: null, download_count: 4 }
  expect(linkGuards(link)).toBe('')
  expect(linkGuards({ ...link, has_password: true, max_downloads: 5 })).toBe(
    'Password · 4 of 5 downloads used'
  )
  expect(linkGuards({ ...link, max_downloads: 4 })).toBe('Download limit reached')
})
