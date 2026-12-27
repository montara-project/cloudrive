type Account = { id: string; display_name?: string; account_email?: string }

// Compute against the whole workspace so filtering never renames a destination.
export function accountLabels(accounts: readonly Account[]) {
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
