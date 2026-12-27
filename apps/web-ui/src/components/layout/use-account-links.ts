import { useQuery } from '@tanstack/react-query'

import { queries } from '@/lib/api/queries'

export function useAccountLinks(wsId: string) {
  const accounts = useQuery(queries.storageAccounts.list(wsId, { offset: 0, limit: 100 }))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  return {
    loading: accounts.isLoading || providers.isLoading,
    failed: accounts.isError || providers.isError,
    links: (accounts.data?.data ?? []).map((account) => {
      const provider = providers.data?.data.find((p) => p.id === account.provider_id)
      const readable = account.status === 'active' && provider?.is_active
      return {
        ...account,
        slug: provider?.slug,
        href: readable ? `/drive?account=${encodeURIComponent(account.id)}` : '/storage',
      }
    }),
  }
}
