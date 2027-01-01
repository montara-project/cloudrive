import type { DriveEntry } from '../services/types/s3'

/** Every token already used for the account. The last one is next. */
export type TrashCursor = { account: string; tokens: string[] }
type Listing = { data: DriveEntry[]; metadata: Record<string, unknown> }

const BATCH = 8

/** Reads the next page of up to eight accounts at once. The others wait for the next call. */
export async function trashPage(
  cursors: TrashCursor[],
  load: (account: string, token: string) => Promise<Listing>
) {
  const batch = cursors.slice(0, BATCH)
  const results = await Promise.allSettled(
    batch.map(({ account, tokens }) => load(account, tokens.at(-1)!))
  )
  const first = results[0]
  if (first.status === 'rejected' && results.every((r) => r.status === 'rejected'))
    throw first.reason
  const page = {
    data: [] as DriveEntry[],
    partial: false,
    failed: [] as string[],
    next: cursors.slice(BATCH),
  }
  results.forEach((result, i) => {
    const { account, tokens } = batch[i]
    if (result.status === 'rejected') {
      page.failed.push(account)
      return
    }
    const { data, metadata } = result.value
    const next = metadata.next_token
    page.data.push(...data)
    if (metadata.partial) page.partial = true
    if (typeof next !== 'string' || !next) return
    // A repeated token would never end.
    if (tokens.includes(next)) page.partial = true
    else page.next.push({ account, tokens: [...tokens, next] })
  })
  return page
}
