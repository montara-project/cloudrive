import { useQuery } from '@tanstack/react-query'

import { accountBrand } from '@/components/block/storage/storage-source'
import { accountLabels } from '@/components/layout/account-labels'
import { queries } from '@/lib/api/queries'

/** Active accounts the transfer engine can read and write: Google Drive and S3-compatible. */
export function useTransferAccounts(wsId: string) {
  const accounts = useQuery(queries.storageAccounts.all(wsId))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const names = accountLabels(accounts.data?.data ?? [], providers.data?.data)
  return {
    loading: accounts.isLoading || providers.isLoading,
    error: accounts.error ?? providers.error,
    retry: () => {
      void accounts.refetch()
      void providers.refetch()
    },
    accounts: (accounts.data?.data ?? []).flatMap((account) => {
      const provider = providers.data?.data.find((p) => p.id === account.provider_id)
      if (!provider?.is_active || account.status !== 'active') return []
      if (provider.slug !== 'google_drive' && provider.protocol !== 's3_compatible') return []
      return [
        {
          email: account.account_email,
          id: account.id,
          name: names.get(account.id)!,
          slug: provider.slug,
          brand: accountBrand(account, provider.slug, provider.protocol),
          provider: provider.name,
        },
      ]
    }),
  }
}
export type TransferAccount = ReturnType<typeof useTransferAccounts>['accounts'][number]
