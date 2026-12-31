import {
  BusyLabel,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@cloudrive/shared/ui'
import { IconAlertTriangle, IconFolderOpen } from '@tabler/icons-react'
import { type ReactNode } from 'react'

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

/** Centered empty state. `children` holds an optional action, such as clearing filters. */
export function PageEmpty({
  icon: Icon = IconFolderOpen,
  message,
  description,
  size = 'page',
  role,
  children,
}: {
  icon?: typeof IconFolderOpen
  message: string
  description?: string
  size?: StatusSize
  role?: 'alert'
  children?: ReactNode
}) {
  return (
    <Empty role={role} className={`p-4 wrap-anywhere ${heights[size]}`}>
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="size-12 rounded-full text-muted-foreground"
          aria-hidden
        >
          <Icon />
        </EmptyMedia>
        <EmptyTitle className="text-base">{message}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children}
    </Empty>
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
    <PageEmpty role="alert" icon={IconAlertTriangle} message={message} size={size}>
      {retry && (
        <Button type="button" variant="outline" className={outlinePill} onClick={retry}>
          Try again
        </Button>
      )}
    </PageEmpty>
  )
}
