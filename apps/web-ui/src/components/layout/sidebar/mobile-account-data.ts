import type { useAccountLinks } from '../use-account-links'

import { s3Guides } from '../../block/storage/s3-guides'
import { brandFor, sourceLabel } from '../../block/storage/storage-source'
import { accountLabels } from '../account-labels'

type Account = ReturnType<typeof useAccountLinks>['links'][number]
export type MobileAccount = ReturnType<typeof mobileAccounts>[number]
export type Preferences = { pinned: string[]; recent: string[] }

export function preferenceKey(user: string, org: string, ws: string) {
  return user && org && ws ? 'cloudrive.accounts.' + JSON.stringify([user, org, ws]) : ''
}

export function readPreferences(key: string): Preferences {
  const ids = (values: unknown) =>
    Array.isArray(values)
      ? [...new Set(values.filter((v): v is string => typeof v === 'string'))]
      : []
  if (key) {
    try {
      const data = JSON.parse(localStorage.getItem(key) || '{}')
      return { pinned: ids(data.pinned), recent: ids(data.recent).slice(0, 3) }
    } catch {
      // Missing or unavailable browser storage leaves navigation usable.
    }
  }
  return { pinned: [], recent: [] }
}

export function alias(a: Account, provider: string) {
  let value = a.display_name?.trim() || ''
  for (const prefix of new Set([
    provider,
    a.providerName,
    a.slug === 'google_drive' ? 'Google Drive' : '',
  ])) {
    if (!prefix) continue
    while (value.toLowerCase().startsWith(prefix.toLowerCase())) {
      const rest = value.slice(prefix.length)
      const separator = /^\s*(?:[—–:]\s*|-\s+)/
      if (!separator.test(rest)) break
      value = rest.replace(separator, '')
    }
    if (value.toLowerCase() === prefix.toLowerCase() && a.account_email) value = ''
  }
  return (
    value ||
    a.account_email ||
    a.source?.bucket ||
    a.external_account_id ||
    a.display_name ||
    'Account'
  ).replace(/^([^@\s]+)@[^@\s]+$/, '$1')
}

export function mobileAccounts(links: Account[]) {
  const accounts = links.map((a) => {
    const brand = a.source && brandFor(a.source.endpoint, a.settings?.brand)
    const provider =
      (brand === 'b2' ? 'B2' : brand && s3Guides.get(brand)?.name) ||
      a.providerName ||
      a.slug ||
      a.provider_id
    const identity =
      (a.source && sourceLabel(a.source, brand)) ||
      a.account_email ||
      a.external_account_id ||
      a.display_name ||
      a.id
    const display_name = alias(a, provider)
    return {
      id: a.id,
      slug: a.slug,
      display_name,
      provider,
      identity,
      inactive: a.href === '/storage',
      status: a.status,
      search: [
        a.display_name,
        a.account_email,
        a.external_account_id,
        a.id,
        identity,
        a.providerName,
        provider,
        a.slug,
      ]
        .join(' ')
        .toLowerCase(),
    }
  })
  const labels = accountLabels(accounts)
  return accounts.map((a) => ({ ...a, name: labels.get(a.id)! }))
}

export function quickAccounts(accounts: MobileAccount[], selected: string, prefs: Preferences) {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const result: MobileAccount[] = []
  for (const id of new Set([selected, ...prefs.pinned, ...prefs.recent, ...byId.keys()])) {
    const account = byId.get(id)
    if (account && (!account.inactive || id === selected)) result.push(account)
    if (result.length === 3) break
  }
  return result
}
