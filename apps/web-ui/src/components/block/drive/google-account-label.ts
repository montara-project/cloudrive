import { type accountLabels, distinctLabels } from '@/components/layout/account-labels'
import { accountName } from '@/components/layout/account-name'

function compact(name: string, email?: string) {
  const value = accountName(name, email, 'google_drive') || 'Google Drive'
  return value.replace(/^([^@\s]+)@[^@\s]+$/, '$1')
}

export function googleAccountLabel(
  accounts: Parameters<typeof accountLabels>[0],
  id: string,
  label: string
) {
  const email = accounts.find((a) => a.id === id)?.account_email?.trim()
  label = accountName(label, email, 'google_drive')
  const full = email && !label.includes(email) ? label + ' · ' + email : label
  const aliases = accounts.map((a) => ({
    id: a.id,
    display_name: compact(a.display_name ?? '', a.account_email?.trim()),
  }))
  const short = aliases.find((a) => a.id === id)?.display_name ?? compact(label)
  const unique = distinctLabels(aliases).get(id)
  const suffix = unique?.slice(short.length).trim()
  return { short, suffix, full }
}
