import { expect, test } from 'bun:test'

import { collapseGoogleCopies } from '../src/components/block/drive/drive-display'

const file = {
  id: 'g1',
  name: 'plan.pdf',
  type: 'file',
  account_id: 'a',
  provider_slug: 'google_drive',
}

test('one Google ID across accounts keeps the My Drive row in its first position', () => {
  const shared = { ...file, read_only: true }
  const unlinked = { ...file, account_id: 'c', unlinked: true }
  const mine = { ...file, account_id: 'b' }
  const other = { ...file, id: 'g2' }
  expect(collapseGoogleCopies([shared, other, unlinked, mine])).toEqual([mine, other])
  expect(collapseGoogleCopies([mine, shared])).toEqual([mine])
  expect(collapseGoogleCopies([shared, unlinked])).toEqual([shared])
  expect(collapseGoogleCopies([file, mine])).toEqual([file])
  // The source alone marks a copy as outside My Drive, in either order.
  const bySource = { ...file, source: 'shared_with_me' }
  const owned = { ...mine, source: 'my_drive' }
  for (const kept of [mine, owned]) {
    expect(collapseGoogleCopies([bySource, kept])).toEqual([kept])
    expect(collapseGoogleCopies([kept, bySource])).toEqual([kept])
  }
})

test('names, missing IDs and other providers never merge', () => {
  const rows = [
    file,
    { ...file, id: 'g2' },
    { ...file, id: '' },
    { ...file, id: '', account_id: 'b' },
    { ...file, provider_slug: 'dropbox' },
    { ...file, provider_slug: 'dropbox', account_id: 'b' },
  ]
  expect(collapseGoogleCopies(rows)).toEqual(rows)
})

test('each virtual drive has its own category listing and sends pool_id with other filters', async () => {
  const previous = globalThis.window
  globalThis.window = { __ENV__: {}, location: { origin: 'http://localhost' } }
  try {
    const { driveQueries } = await import('../src/lib/api/queries/drive')
    const { services } = await import('../src/lib/api/services')
    const filters = { category: 'pdf', source: 'my_drive', accounts: 'a', pool_id: 'p1' }
    const query = driveQueries.categories('ws', filters)
    expect(query.queryKey).not.toEqual(
      driveQueries.categories('ws', { ...filters, pool_id: 'p2' }).queryKey
    )
    const original = services.s3.drive.categories
    let sent
    services.s3.drive.categories = async (_, params) => {
      sent = params
      return { data: { data: [], metadata: {} } }
    }
    try {
      await query.queryFn({ pageParam: 'next', signal: new AbortController().signal })
    } finally {
      services.s3.drive.categories = original
    }
    expect(sent).toEqual({ ...filters, cursor: 'next' })
  } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
})
