import { expect, test } from 'bun:test'

import { runBatch, toggleRange } from '../src/components/block/pools/pool-batch'
import { canRetryDrop, dropOutcome } from '../src/components/block/share/drop-queue'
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

test('a 429 pauses the whole batch for Retry-After and repeats only the refused item', async () => {
  const files = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
  const limited = {
    isAxiosError: true,
    message: 'limited',
    response: { status: 429, headers: { 'retry-after': '7' } },
  }
  const calls = []
  const waits = []
  const results = []
  let release
  const all = runBatch(
    files,
    async ({ id }) => {
      calls.push(id)
      if (id === 'a' && calls.length === 1) throw limited
    },
    (result) => results.push(result),
    (ms) => {
      waits.push(ms)
      return new Promise((resolve) => (release = resolve))
    }
  )
  await Bun.sleep(5)
  const before = calls.length
  expect(before).toBeLessThan(files.length)
  await Bun.sleep(5)
  expect(calls).toHaveLength(before)
  expect(waits).toEqual([7000])
  release()
  await all
  expect(calls.sort()).toEqual(['a', 'a', 'b', 'c', 'd', 'e'])
  expect(results.filter((r) => r.error)).toEqual([])

  let tries = 0
  results.length = 0
  await runBatch(
    [{ id: 'x' }],
    async () => {
      tries++
      throw limited
    },
    (result) => results.push(result),
    async () => {}
  )
  expect(tries).toBe(5)
  expect(results).toHaveLength(1)
  expect(results[0].error).toBeTruthy()
})

test('a visitor cannot send a file again that may have arrived', () => {
  const retry = (upload) => canRetryDrop({ state: 'uploading', ...dropOutcome(upload) })
  for (const reason of ['unconfirmed', 'verification_failed'])
    expect(retry({ state: 'failed', reason })).toBe(false)
  expect(retry({ state: 'failed', reason: 'expired' })).toBe(true)
  expect(retry({ state: 'completed', reason: '' })).toBe(false)
  expect(canRetryDrop({ state: 'failed' })).toBe(true) // a lost answer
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
