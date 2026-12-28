import type { ReactNode } from 'react'

import { IconLoader2 } from '@tabler/icons-react'

import { cn } from '../../lib/utils'
import { Skeleton } from './skeleton'

export function Spinner() {
  return <IconLoader2 aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />
}

export function BusyLabel({ children }: { children: ReactNode }) {
  return (
    <span role="status" className="inline-flex min-w-0 items-center justify-center gap-2">
      <Spinner />
      {children}
    </span>
  )
}

export function LoadingRows({
  count = 4,
  label,
  className,
  rowClassName,
  details = false,
}: {
  count?: number
  label: string
  className?: string
  rowClassName?: string
  details?: boolean
}) {
  return (
    <div className={className}>
      <span role="status" className="sr-only">
        {label}
      </span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden className={cn('flex min-h-10 items-center gap-2', rowClassName)}>
          <Skeleton className="size-5 shrink-0 rounded" />
          <div className="min-w-0 flex-1">
            <Skeleton className={i % 2 ? 'h-3 w-1/2' : 'h-3 w-3/4'} />
            {details && <Skeleton className="mt-2 h-2 w-1/3 @2xl:hidden" />}
          </div>
          {details && (
            <>
              <Skeleton className="hidden h-3 w-1/5 @2xl:block" />
              <Skeleton className="hidden h-3 w-1/6 @2xl:block" />
            </>
          )}
        </div>
      ))}
    </div>
  )
}
