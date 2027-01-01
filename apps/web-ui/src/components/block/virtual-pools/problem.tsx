import type { ReactNode } from 'react'

import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconAlertTriangle } from '@tabler/icons-react'

import { PageError, type StatusSize } from '@/components/block/common/page-status'
import { outlinePill } from '@/components/layout/page-header'

/** Any member may read virtual pools, so unlike the shared pools a refusal says what the server said. */
export function Problem({
  error,
  retry,
  size,
}: {
  error: unknown
  retry: () => void
  /** Set it to center the message in an otherwise empty page or section. */
  size?: StatusSize
}) {
  const message = axiosErrorMessage(error)
  if (size) return <PageError message={message} retry={retry} size={size} />
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 wrap-anywhere">{message}</span>
      <Button type="button" variant="outline" className={outlinePill} onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

export function WarningNote({ role, children }: { role?: 'alert'; children: ReactNode }) {
  return (
    <p
      role={role}
      className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
    >
      <IconAlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  )
}
