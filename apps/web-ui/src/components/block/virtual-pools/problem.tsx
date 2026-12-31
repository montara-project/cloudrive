import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'

import { outlinePill } from '@/components/layout/page-header'

/** Any member may read virtual pools, so unlike the shared pools a refusal says what the server said. */
export function Problem({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 wrap-anywhere">{axiosErrorMessage(error)}</span>
      <Button type="button" variant="outline" className={outlinePill} onClick={retry}>
        Try again
      </Button>
    </div>
  )
}
