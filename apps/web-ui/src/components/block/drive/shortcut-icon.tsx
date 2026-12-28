import type { ReactNode } from 'react'

import { IconArrowUpRight } from '@tabler/icons-react'

export function ShortcutIcon({ shortcut, children }: { shortcut?: boolean; children: ReactNode }) {
  if (!shortcut) return children
  return (
    <span className="relative inline-flex shrink-0 w-fit">
      {children}
      <span
        role="img"
        aria-label="Shortcut"
        title="Shortcut"
        className="absolute -bottom-0.5 -left-0.5 flex size-3.5 items-center justify-center rounded-full bg-background text-foreground shadow-sm ring-1 ring-border"
      >
        <IconArrowUpRight aria-hidden className="size-3" stroke={2.5} />
      </span>
    </span>
  )
}
