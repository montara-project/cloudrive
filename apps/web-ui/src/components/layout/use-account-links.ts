import { useQuery } from '@tanstack/react-query'

import { accountBrand } from '@/components/block/storage/storage-source'
import { queries } from '@/lib/api/queries'

import { accountLabels } from './account-labels'

export function useAccountLinks(wsId: string) {
  const accounts = useQuery(queries.storageAccounts.all(wsId))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const labels = accountLabels(accounts.data?.data ?? [], providers.data?.data)
  return {
    loading: accounts.isLoading || providers.isLoading,
    failed: accounts.isError || providers.isError,
    links: (accounts.data?.data ?? []).map((account) => {
      const provider = providers.data?.data.find((p) => p.id === account.provider_id)
      const readable = account.status === 'active' && provider?.is_active
      return {
        ...account,
        label: labels.get(account.id)!,
        slug: provider?.slug,
        brand: accountBrand(account, provider?.slug, provider?.protocol),
        providerName: provider?.name,
        href: readable ? `/drive?account=${encodeURIComponent(account.id)}` : '/storage',
      }
    }),
  }
}
