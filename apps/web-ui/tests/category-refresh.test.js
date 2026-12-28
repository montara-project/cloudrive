import { QueryClient, InfiniteQueryObserver } from '@tanstack/react-query'
import { expect, setSystemTime, test } from 'bun:test'

import { categoryRefresh } from '../src/lib/api/queries/category-refresh'

const status = (indexed, files = 0) => ({
  indexing: indexed < 2,
  indexed_accounts: indexed,
  total_accounts: 2,
  indexing_accounts: ['a', 'b'].slice(indexed).map((account_id) => ({ account_id, files })),
})

async function fixture(count) {
  const client = new QueryClient()
  const queryKey = ['categories']
  const calls = []
  const observer = new InfiniteQueryObserver(client, {
    queryKey,
    initialPageParam: 0,
    retry: false,
    getNextPageParam: (_, pages) => pages.length,
    queryFn: ({ pageParam }) => {
      calls.push(pageParam)
      if (pageParam === count) throw new Error('expired')
      return { data: [pageParam], metadata: status(0) }
    },
  })
  const unsubscribe = observer.subscribe(() => {})
  await observer.refetch()
  for (let i = 1; i < count; i++) await observer.fetchNextPage()
  calls.length = 0
  const listing = categoryRefresh(client, queryKey)
  return {
    observer,
    calls,
    listing,
    close() {
      listing.cancel()
      unsubscribe()
      client.clear()
    },
  }
}

test('one of two accounts finishes, one refresh replays both pages without resetting them', async () => {
  const { observer, calls, listing, close } = await fixture(2)
  try {
    listing.update(status(0, 1))
    listing.update(status(1, 2))
    listing.update(status(1, 2))
    listing.update(status(1, 3))
    await Bun.sleep(600)
    expect(calls).toEqual([0, 1])
    expect(observer.getCurrentResult().data.pageParams).toEqual([0, 1])
  } finally {
    close()
  }
})

test('no automatic replay beyond three pages, even on final completion', async () => {
  const { observer, calls, listing, close } = await fixture(4)
  try {
    listing.update(status(1))
    listing.update(status(2))
    await Bun.sleep(600)
    expect(calls).toEqual([])
    expect(observer.getCurrentResult().data.pages.at(-1).metadata.indexing).toBe(false)
  } finally {
    close()
  }
})

test('queued refresh and later events preserve next-page errors', async () => {
  const { observer, calls, listing, close } = await fixture(1)
  try {
    listing.update(status(1))
    await observer.fetchNextPage()
    listing.update(status(1, 2))
    await Bun.sleep(600)
    expect(calls).toEqual([1])
    expect(observer.getCurrentResult().isFetchNextPageError).toBe(true)
  } finally {
    close()
  }
})

test('file counts refresh at most once per minute and timestamps alone do not refresh', async () => {
  const { calls, listing, close } = await fixture(1)
  try {
    setSystemTime(Date.now() + 61000)
    listing.update(status(0))
    await Bun.sleep(20)
    expect(calls).toEqual([])
    listing.update(status(0, 1))
    await Bun.sleep(20)
    listing.update(status(0, 2))
    await Bun.sleep(20)
    expect(calls).toEqual([0])
  } finally {
    setSystemTime()
    close()
  }
})

test('loss of a drive clears even long cursor chains immediately', async () => {
  const { observer, calls, listing, close } = await fixture(4)
  try {
    listing.update({
      ...status(0),
      sources: [{ account_id: 'a', source: 'shared_drive', drive_id: 'd' }],
    })
    listing.update({ ...status(0), sources: [] })
    expect(observer.getCurrentResult().data).toBeUndefined()
    await Bun.sleep(20)
    expect(calls).toEqual([0])
  } finally {
    close()
  }
})
