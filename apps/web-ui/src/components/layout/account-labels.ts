import { accountName } from './account-name'

type Account = { provider_id?: string; id: string; display_name?: string; account_email?: string }

// Compute against the whole workspace so filtering never renames a destination.
export function accountLabels(
  accounts: readonly Account[],
  providers: readonly { id: string; slug: string; name: string }[] = []
) {
  const byId = new Map(providers.map((p) => [p.id, p]))
  return distinctLabels(
    accounts.map((a) => {
      const provider = byId.get(a.provider_id ?? '')
      return {
        id: a.id,
        display_name: accountName(a.display_name, a.account_email, provider?.slug, provider?.name),
      }
    })
  )
}

export function distinctLabels(accounts: readonly Account[]) {
  const names = accounts.map((a) => a.display_name?.trim() || a.account_email?.trim() || 'Account')
  const groups = new Map<string, Account[]>()
  accounts.forEach((a, i) => {
    const group = groups.get(names[i])
    if (group) group.push(a)
    else groups.set(names[i], [a])
  })
  return new Map(
    accounts.map(({ id }, index) => {
      const name = names[index]
      const duplicates = groups.get(name)!
      if (duplicates.length === 1 && name !== 'Account') return [id, name]
      let length = 6
      while (
        length < id.length &&
        duplicates.some((other) => other.id !== id && other.id.slice(-length) === id.slice(-length))
      )
        length++
      return [id, name + ' · ' + id.slice(-length)]
    })
  )
}

// The file listing can arrive before the account catalog. Resolve each
// account once so equally named sources never collapse into one group.
export function listingLabels(
  workspace: ReadonlyMap<string, string>,
  entries: readonly { account_id: string; account_name: string; provider_slug?: string }[]
) {
  const names = new Map(workspace)
  let added = false
  for (const entry of entries) {
    if (names.has(entry.account_id)) continue
    names.set(entry.account_id, accountName(entry.account_name, undefined, entry.provider_slug))
    added = true
  }
  return added
    ? distinctLabels([...names].map(([id, display_name]) => ({ id, display_name })))
    : workspace
}
