import { useQuery } from '@tanstack/react-query'

import { accountLabels } from '@/components/layout/account-labels'
import { queries } from '@/lib/api/queries'

export function useGoogleAccounts(wsId: string) {
  const accounts = useQuery(queries.storageAccounts.list(wsId, { offset: 0, limit: 100 }))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const google = providers.data?.data.find((p) => p.slug === 'google_drive' && p.is_active)
  return {
    names: accountLabels(accounts.data?.data ?? []),
    loading: accounts.isLoading || providers.isLoading,
    failed: accounts.isError || providers.isError,
    accounts: (accounts.data?.data ?? []).filter(
      (a) => a.provider_id === google?.id && a.status === 'active'
    ),
  }
}
