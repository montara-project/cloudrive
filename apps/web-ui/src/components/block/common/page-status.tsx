import { BusyLabel, Button, Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@cloudrive/shared/ui'
import { IconAlertTriangle } from '@tabler/icons-react'

import { outlinePill } from '@/components/layout/page-header'

const heights = { page: 'min-h-[40vh]', section: 'min-h-40' }
export type StatusSize = keyof typeof heights

/** Centered loading state for a whole page, or for one section of it. */
export function PageLoading({ label, size = 'page' }: { label: string; size?: StatusSize }) {
  return (
    <div
      className={`flex flex-col items-center justify-center p-4 text-center text-sm text-muted-foreground ${heights[size]}`}
    >
      <BusyLabel>{label}</BusyLabel>
    </div>
  )
}

/** Centered error state. Leave out `retry` when trying again cannot help. */
export function PageError({
  message,
  retry,
  size = 'page',
}: {
  message: string
  retry?: () => void
  size?: StatusSize
}) {
  return (
    <Empty role="alert" className={`p-4 wrap-anywhere ${heights[size]}`}>
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-12 rounded-full text-muted-foreground"
          aria-hidden
        >
          <IconAlertTriangle />
        </EmptyMedia>
        <EmptyTitle className="text-base">{message}</EmptyTitle>
      </EmptyHeader>
      {retry && (
        <Button type="button" variant="outline" className={outlinePill} onClick={retry}>
          Try again
        </Button>
      )}
    </Empty>
  )
}
