import { expect, test } from 'bun:test'

import {
  distributionSharePercent,
  formatPoolAutoNotice,
  poolDriveUrl,
  poolPreviewFormat,
  poolViewHref,
  sortPoolsByName,
  validPoolItemName,
} from '../src/components/block/pools/pool-model'

test('validPoolItemName enforces safe Google Drive item names', () => {
  expect(validPoolItemName('Budget 2026.pdf')).toBe(true)
  expect(validPoolItemName('  Notes  ')).toBe(true)
  expect(validPoolItemName('')).toBe(false)
  expect(validPoolItemName('   ')).toBe(false)
  expect(validPoolItemName('.')).toBe(false)
  expect(validPoolItemName('..')).toBe(false)
  expect(validPoolItemName('a/b')).toBe(false)
  expect(validPoolItemName('a\\b')).toBe(false)
  expect(validPoolItemName('bad\nname')).toBe(false)
  expect(validPoolItemName('x'.repeat(256))).toBe(false)
  expect(validPoolItemName('x'.repeat(255))).toBe(true)
})

test('poolDriveUrl and poolViewHref safely encode IDs and preserve org/ws context', () => {
  expect(poolDriveUrl('abc&123')).toBe('https://drive.google.com/open?id=abc%26123')
  expect(poolViewHref('p1', { orgId: 'o1', wsId: 'w1', view: 'files' })).toBe(
    '/pools?org=o1&ws=w1&pool=p1&view=files'
  )
  expect(poolViewHref('p1', { wsId: 'w1' })).toBe('/pools?ws=w1&pool=p1&view=files')
  expect(poolViewHref('p1', { orgId: 'o1', wsId: 'w1', view: 'overview' })).toBe(
    '/pools?org=o1&ws=w1&pool=p1&view=overview'
  )
})

test('sortPoolsByName sorts alphabetically without mutating input', () => {
  const input = [
    { id: '2', name: 'zeta' },
    { id: '3', name: 'Alpha' },
    { id: '1', name: 'alpha' },
  ]
  const sorted = sortPoolsByName(input)
  expect(sorted.map((p) => p.id)).toEqual(['1', '3', '2'])
  expect(input.map((p) => p.id)).toEqual(['2', '3', '1'])
})

test('formatPoolAutoNotice stays quiet when nothing changed and reports honest partial status', () => {
  expect(formatPoolAutoNotice(undefined)).toBeNull()
  expect(formatPoolAutoNotice({ created: 0, partial: false, skipped: 0 })).toBeNull()
  expect(formatPoolAutoNotice({ created: 0, partial: false, skipped: 2 })).toBeNull()
  expect(formatPoolAutoNotice({ created: 1, partial: false, skipped: 0 })).toBe(
    'Added 1 virtual drive.'
  )
  expect(formatPoolAutoNotice({ created: 3, partial: true, skipped: 1 })).toBe(
    'Added 3 virtual drives. Some accounts or folders could not be checked.'
  )
  expect(formatPoolAutoNotice({ created: 0, partial: true, skipped: 1 })).toBe(
    'Auto-sync was partial. Some accounts or folders could not be checked.'
  )
})

test('distributionSharePercent handles bytes, unknown sizes, and empty folders honestly', () => {
  expect(distributionSharePercent(0, 0, 0, 0)).toBe(0)
  expect(distributionSharePercent(25, 100, 1, 4)).toBe(25)
  expect(distributionSharePercent(0, 0, 1, 4)).toBe(25)
  expect(distributionSharePercent(200, 100, 1, 1)).toBe(100)
})

test('poolPreviewFormat maps regular and Google native files to safe preview kinds', () => {
  expect(poolPreviewFormat({ name: 'photo.png', mime_type: 'image/png' }).kind).toBe('image')
  expect(poolPreviewFormat({ name: 'report.pdf', mime_type: 'application/pdf' }).kind).toBe('pdf')
  expect(poolPreviewFormat({ name: 'clip.mp4', mime_type: 'video/mp4' }).kind).toBe('video')
  expect(poolPreviewFormat({ name: 'song.mp3', mime_type: 'audio/mpeg' }).kind).toBe('audio')
  expect(poolPreviewFormat({ name: 'notes.md', mime_type: 'text/markdown' }).kind).toBe('text')
  expect(
    poolPreviewFormat({ name: 'Spec', mime_type: 'application/vnd.google-apps.document' })
  ).toMatchObject({ kind: 'pdf', filename: 'Spec.pdf', download: true })
  expect(
    poolPreviewFormat({ name: 'Survey', mime_type: 'application/vnd.google-apps.form' })
  ).toMatchObject({ kind: 'fallback', download: false })
})

test('poolQueries define scoped live disabled, distribution, and preview queries', async () => {
  const prevWindow = globalThis.window
  globalThis.window = { __ENV__: {}, location: { origin: 'http://localhost' } }
  try {
    const { poolQueries, poolDisabledKey } = await import('../src/lib/api/queries/pools')
    expect(poolQueries.disabled('ws-1').queryKey).toEqual(poolDisabledKey('ws-1'))
    expect(poolQueries.disabled('').enabled).toBe(false)
    expect(poolQueries.disabled('ws-1').refetchOnWindowFocus).toBe(false)
    expect(poolQueries.disabled('ws-1').retry).toBe(false)

    const distWaiting = poolQueries.distribution('ws-1', 'p-1', 'root-1', false)
    expect(distWaiting.enabled).toBe(false)
    const distReady = poolQueries.distribution('ws-1', 'p-1', 'root-1', true)
    expect(distReady.enabled).toBe(true)
    expect(distReady.queryKey).toEqual(['pools', 'ws-1', 'p-1', 'distribution', 'root-1'])
    expect(distReady.refetchOnWindowFocus).toBe(false)
    expect(distReady.retry).toBe(false)

    const preview = poolQueries.preview('ws-1', 'p-1', 'f-1', 'root-1', 24)
    expect(preview.queryKey).toEqual(['pools', 'ws-1', 'p-1', 'preview', 'f-1', 'root-1', 24])
    expect(preview.gcTime).toBe(0)
    expect(preview.retry).toBe(false)
    expect(preview.refetchOnWindowFocus).toBe(false)
  } finally {
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
  }
})
