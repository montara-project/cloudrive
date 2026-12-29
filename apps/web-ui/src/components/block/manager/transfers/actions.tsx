import { Button } from '@cloudrive/shared/ui'
import { IconCopy, IconScissors } from '@tabler/icons-react'
import { useId } from 'react'

import { blocked, count, pathLabel, type Draft } from './model'
import { remaining, totals } from './totals'

/** One direction: what is selected, where it goes, and Copy or Move. */
export function Actions({
  available,
  clear,
  draft,
  prefer = 'copy',
  name,
  start,
}: {
  available?: number | null
  clear?: () => void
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
  const { text: size, bytes, exact } = totals(items)
  return (
    <div
      role="group"
      aria-label={`Selected in ${name(source) ?? 'an unavailable account'}`}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3"
    >
      <div role="status" className="min-w-0 flex-1 basis-56 text-sm wrap-anywhere">
        <p className="font-extrabold">
          {count(items.length, items.some((i) => i.folder) ? 'item' : 'file')}
          {size && ` · ${size}`}
          {target && ' → ' + target}
        </p>
        <p className="text-xs text-muted-foreground">
          {available != null
            ? remaining(available, bytes, exact) +
              (bytes <= available ? ' available after transfer.' : '')
            : 'From ' + (name(source) ?? 'an unavailable account')}
        </p>
        {problem && (
          <p id={id} className="text-xs">
            {problem}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {clear && (
          <Button variant="ghost" className="text-primary" onClick={clear}>
            Clear selection
          </Button>
        )}
        {(['move', 'copy'] as const).map((operation) => {
          const label = operation === 'copy' ? 'Copy' : 'Move'
          return (
            <Button
              key={operation}
              variant={prefer === operation ? 'primary' : 'outline'}
              className={
                'min-h-10 max-w-60 rounded-full border-border px-4 shadow-none ' +
                (operation === prefer
                  ? 'bg-[#0078d4] text-white hover:bg-blue-700'
                  : 'text-primary')
              }
              disabled={!!reason[operation]}
              aria-label={target ? `${label} to ${target}` : label}
              aria-describedby={reason[operation] ? id : undefined}
              onClick={() => start({ ...draft, operation })}
            >
              {operation === 'copy' ? <IconCopy /> : <IconScissors />}{' '}
              <span className="truncate">
                {label}
                {operation === 'copy' && name(destination.account)
                  ? ' to ' + name(destination.account)
                  : ''}
              </span>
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
    className="sticky bottom-0 z-10 max-h-[50dvh] divide-y overflow-y-auto rounded-xl bg-[#edf5ff] p-1 dark:bg-blue-950"
  >
    {children}
  </section>
)
