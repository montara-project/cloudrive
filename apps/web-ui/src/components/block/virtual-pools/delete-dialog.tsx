import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { toast } from 'sonner'

import type { VirtualPool } from '@/lib/api/models/virtual-pools'

import { useVirtualPoolMutations } from '@/lib/api/queries/virtual-pools'

export function DeletePoolDialog({
  wsId,
  pool,
  close,
  deleted,
}: {
  wsId: string
  pool?: VirtualPool
  close: () => void
  deleted?: () => void
}) {
  const { remove } = useVirtualPoolMutations(wsId)
  return (
    <SimpleAlertDialog
      open={!!pool}
      onOpenChange={(open) => !open && close()}
      title={`Delete “${pool?.name ?? ''}”?`}
      description="Only an empty pool that no S3 bucket uses can be deleted. The connected accounts stay connected."
      confirmText="Delete pool"
      onConfirm={() => {
        if (!pool) return
        remove.mutate(pool.id, {
          onSuccess: () => {
            toast.success('Pool deleted')
            deleted?.()
          },
          onError: toastAxiosError,
        })
      }}
    />
  )
}
