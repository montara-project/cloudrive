import { useQuery } from '@tanstack/react-query'

import { queries } from '@/lib/api/queries'

export function useStorageUsage(wsId?: string) {
  const { data, isLoading } = useQuery(queries.storageAccounts.summary(wsId ?? ''))
  const total = data?.quota.total_bytes ?? 0
  return {
    isLoading,
    isQuotaLoading: false,
    total,
    used: data?.quota.used_bytes ?? 0,
    hasUsage: total > 0,
  }
}
