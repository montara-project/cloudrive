import { accountName } from '@/components/layout/account-name'

import type { useAccountLinks } from '../use-account-links'

import { s3Guides } from '../../block/storage/s3-guides'
import { brandFor, sourceLabel } from '../../block/storage/storage-source'
import { distinctLabels } from '../account-labels'
import { alias } from './mobile-account-data'

type Links = ReturnType<typeof useAccountLinks>['links']
export type AccountSort = 'email' | 'name'
const { compare } = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

export function desktopAccounts(links: Links, sort: AccountSort) {
  const rows = links.map((a) => {
    const brand =
      a.source || a.settings?.brand
        ? brandFor(
            a.source?.endpoint,
            a.settings?.brand === 'other' ? undefined : a.settings?.brand
          )
        : undefined
    const provider =
      (brand && brand !== 'other' && s3Guides.get(brand)?.name) ||
      a.providerName ||
      a.slug ||
      a.provider_id
    const email = a.account_email?.trim()
    const display_name = alias(a, provider)
    const identity = [
      provider,
      accountName(a.display_name, a.account_email, a.slug, provider),
      display_name,
      email,
      a.source && sourceLabel(a.source, brand),
      a.external_account_id,
      a.id,
    ]
    const title = [...new Set(identity.filter(Boolean))].join(' · ')
    return {
      id: a.id,
      provider,
      slug: a.slug,
      s3: !!brand || a.slug?.startsWith('s3'),
      display_name: (sort === 'email' && email) || display_name,
      alias: display_name,
      email,
      title,
      search: [title, a.display_name, a.providerName, a.slug].join(' ').toLowerCase(),
      issue:
        a.href === '/storage'
          ? a.status === 'active'
            ? 'Inactive provider'
            : a.status || 'Inactive'
          : null,
    }
  })
  const labels = distinctLabels(rows)
  return rows.map((row) => ({ ...row, name: labels.get(row.id)! }))
}

export type DesktopAccount = ReturnType<typeof desktopAccounts>[number]

export function groupedAccounts(rows: DesktopAccount[], query: string, pinned: Set<string>) {
  const groups = new Map<string, DesktopAccount[]>()
  const term = query.trim().toLowerCase()
  for (const row of rows) {
    if (!row.search.includes(term)) continue
    const group = groups.get(row.provider)
    if (group) group.push(row)
    else groups.set(row.provider, [row])
  }
  for (const group of groups.values()) {
    group.sort(
      (a, b) =>
        Number(pinned.has(b.id)) - Number(pinned.has(a.id)) ||
        compare(a.display_name, b.display_name) ||
        compare(a.alias, b.alias) ||
        compare(a.email || '', b.email || '') ||
        compare(a.id, b.id)
    )
  }
  return [...groups].sort(([a], [b]) => compare(a, b))
}

export function visibleAccounts(rows: DesktopAccount[], selected: string, limit: number) {
  return rows.filter((a, i) => i < limit || a.id === selected)
}
