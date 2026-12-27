import { accountLabels } from '@/components/layout/account-labels'

function compact(name: string, email?: string) {
  const alias = name.trim().replace(/^Google Drive\s*[—–-]\s*/i, '')
  const value = /^Google Drive$/i.test(alias) && email ? email : alias || email || 'Google Drive'
  return value.replace(/^([^@\s]+)@[^@\s]+$/, '$1')
}

export function googleAccountLabel(
  accounts: Parameters<typeof accountLabels>[0],
  id: string,
  label: string
) {
  const email = accounts.find((a) => a.id === id)?.account_email?.trim()
  const full = email && !label.includes(email) ? label + ' · ' + email : label
  const aliases = accounts.map((a) => ({
    id: a.id,
    display_name: compact(a.display_name ?? '', a.account_email?.trim()),
  }))
  const short = aliases.find((a) => a.id === id)?.display_name ?? compact(label)
  const unique = accountLabels(aliases).get(id)
  const suffix = unique?.slice(short.length).trim()
  return { short, suffix, full }
}
