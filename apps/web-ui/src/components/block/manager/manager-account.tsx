import type { CapacityAccount } from '@/lib/api/dtos/manager-capacity'

import { AccountIcon } from '@/components/layout/account-identity'
import { accountName } from '@/components/layout/account-name'

import { connectionProviders } from '../storage/connection-providers'

export function ProviderLogo({ slug }: { slug: string }) {
  const provider = connectionProviders.get(slug)
  return provider ? (
    <img src={provider.src} className="size-5 shrink-0 object-contain" alt={provider.name} />
  ) : (
    <AccountIcon slug={slug} />
  )
}

export const accountLabel = (a: CapacityAccount) =>
  accountName(a.name, a.email ?? undefined, a.provider) || 'Account'
