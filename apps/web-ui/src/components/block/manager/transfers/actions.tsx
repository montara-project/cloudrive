import { Button } from '@cloudrive/shared/ui'
import { IconCopy, IconScissors } from '@tabler/icons-react'
import { useId } from 'react'

import { blocked, count, pathLabel, type Draft } from './model'
import { totals } from './totals'

/** One direction: what is selected, where it goes, and Copy or Move. */
export function Actions({
  draft,
  prefer = 'copy',
  name,
  start,
}: {
  draft: Omit<Draft, 'operation'>
  prefer?: Draft['operation']
  name: (account: string) => string | undefined
  start: (draft: Draft) => void
}) {
  const id = useId()
  const { items, source, destination } = draft
  const reason = {
    copy: blocked({ ...draft, operation: 'copy' }),
    move: blocked({ ...draft, operation: 'move' }),
  }
  const problem = reason.copy || reason.move
  const target =
    destination.account && `${name(destination.account) ?? ''} ${pathLabel(destination.trail)}`
  const size = totals(items).text
  return (
    <div
      role="group"
      aria-label={`Selected in ${name(source) ?? 'an unavailable account'}`}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3"
    >
      <div role="status" className="min-w-0 flex-1 basis-56 text-sm wrap-anywhere">
        <p className="font-medium">
          {count(items.length, 'item')}
          {size && ` · ${size}`}
        </p>
        <p className="text-xs text-muted-foreground">
          From {name(source) ?? 'an unavailable account'}
          {target && ` to ${target}`}
        </p>
        {problem && (
          <p id={id} className="text-xs">
            {problem}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        {(['copy', 'move'] as const).map((operation) => {
          const label = operation === 'copy' ? 'Copy' : 'Move'
          return (
            <Button
              key={operation}
              variant={prefer === operation ? 'primary' : 'outline'}
              className="min-h-11"
              disabled={!!reason[operation]}
              aria-label={target ? `${label} to ${target}` : label}
              aria-describedby={reason[operation] ? id : undefined}
              onClick={() => start({ ...draft, operation })}
            >
              {operation === 'copy' ? <IconCopy /> : <IconScissors />} {label}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

/** Stays at the bottom of the screen while the folders scroll. */
export const ActionBar = ({ children }: { children: React.ReactNode }) => (
  <section
    aria-label="Transfer actions"
    className="sticky bottom-0 z-10 max-h-[50dvh] divide-y overflow-y-auto rounded-xl border bg-background pb-[env(safe-area-inset-bottom)] shadow-lg"
  >
    {children}
  </section>
)
