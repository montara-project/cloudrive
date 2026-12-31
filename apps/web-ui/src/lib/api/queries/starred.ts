import type { DriveEntry, DriveResources } from '../services/types/s3'

export async function loadStars(
  wsId: string,
  accounts: string[],
  signal: AbortSignal,
  metadata: DriveResources['metadata'],
  view: 'starred' | 'shared' = 'starred'
) {
  const entries: DriveEntry[] = []
  let partial = false
  // Keep the existing eight-account concurrency limit when merging Google listings.
  for (let i = 0; i < accounts.length; i += 8) {
    await Promise.all(
      accounts.slice(i, i + 8).map(async (account) => {
        let token = ''
        const seen = new Set<string>()
        try {
          do {
            if (seen.has(token)) {
              partial = true
              break
            }
            seen.add(token)
            const { data: page } = await metadata(wsId, { account, view, term: '', token }, signal)
            entries.push(...page.data)
            partial ||= !!page.metadata.partial
            token = String(page.metadata.next_token ?? '')
          } while (token)
        } catch (error) {
          if (signal.aborted) throw error
          partial = true
        }
      })
    )
  }
  return { entries, partial }
}
