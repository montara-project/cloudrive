import { useQuery } from '@tanstack/react-query'

import { accountLabels } from '@/components/layout/account-labels'
import { queries } from '@/lib/api/queries'

export function useGoogleAccounts(wsId: string) {
  const accounts = useQuery(queries.storageAccounts.all(wsId))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const google = providers.data?.data.find((p) => p.slug === 'google_drive' && p.is_active)
  const connected = (accounts.data?.data ?? []).filter((a) => a.provider_id === google?.id)
  return {
    canConnect: !!google && !google.connect_restricted,
    hasConnection: connected.length > 0,
    names: accountLabels(accounts.data?.data ?? [], providers.data?.data),
    loading: accounts.isLoading || providers.isLoading,
    failed: accounts.isError || providers.isError,
    accounts: connected.filter((a) => a.status === 'active'),
  }
}
