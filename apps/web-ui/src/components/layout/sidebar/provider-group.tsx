import { cn } from '@cloudrive/shared/lib'
import { Link } from '@tanstack/react-router'
import { ChevronRight, Star, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'

import { AccountIcon, AccountIdentity } from '@/components/layout/account-identity'

import { AccountSync } from '../indexing-status'
import AccountTree from './account-tree'
import { type DesktopAccount, visibleAccounts } from './desktop-account-data'

type Props = {
  rows: DesktopAccount[]
  org: string
  ws: string
  drive: boolean
  selected: string
  path: string
  pinned: Set<string>
  togglePin: (id: string) => void
  query: string
  closed: boolean
  onToggle: (closed: boolean) => void
}

const initial = 5

export default function ProviderGroup({
  rows,
  org,
  ws,
  drive,
  selected,
  path,
  pinned,
  togglePin,
  query,
  closed,
  onToggle,
}: Props) {
  const { provider, slug, brand } = rows[0]
  const trigger = useRef<HTMLButtonElement>(null)
  const active = rows.some((a) => a.id === selected)
  const [hiddenFor, setHiddenFor] = useState<string>()
  const [page, setPage] = useState({ query: '', limit: initial })
  const limit = page.query === query ? page.limit : initial
  const visible = visibleAccounts(rows, selected, limit)
  const context = JSON.stringify([query, selected])
  const open = !closed || ((!!query.trim() || active) && hiddenFor !== context)
  const remaining = rows.length - visible.length

  return (
    <section className="mb-1">
      <button
        type="button"
        ref={trigger}
        aria-expanded={open}
        onClick={() => {
          setHiddenFor(open ? context : undefined)
          onToggle(open)
        }}
        className={cn(
          'flex h-8 w-full items-center gap-1.5 rounded-md bg-sidebar-accent/50 px-1 text-xs font-semibold hover:bg-sidebar-accent',
          active && 'text-primary'
        )}
      >
        <ChevronRight className={cn('size-3.5 shrink-0', open && 'rotate-90')} />
        <AccountIcon slug={slug} provider={provider} brand={brand} />
        <span className="truncate" title={provider}>
          {provider}
        </span>
        <span className="ml-auto rounded-full bg-muted px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
          {rows.length}
        </span>
      </button>
      {open && (
        <ul>
          {visible.map((a) => {
            const pin = pinned.has(a.id)
            const action = (
              <button
                type="button"
                aria-label={(pin ? 'Unpin ' : 'Pin ') + a.name}
                aria-pressed={pin}
                className="grid size-7 shrink-0 place-items-center rounded text-muted-foreground hover:bg-primary/10 hover:text-primary aria-pressed:text-primary"
                onClick={(event) => {
                  const button = event.currentTarget
                  togglePin(a.id)
                  // Reordering can move a focused row or drop it beyond the page.
                  if (event.detail === 0) {
                    requestAnimationFrame(() =>
                      (button.isConnected ? button : trigger.current)?.focus()
                    )
                  }
                }}
              >
                <Star className={cn('size-3.5', pin && 'fill-current')} />
              </button>
            )
            if (drive && !a.issue)
              return (
                <AccountTree
                  key={a.id}
                  name={a.name}
                  brand={a.brand}
                  slug={a.slug}
                  provider={a.provider}
                  org={org}
                  ws={ws}
                  account={a.id}
                  current={selected === a.id ? path : null}
                  prefix=""
                  depth={0}
                  title={a.title}
                  action={action}
                />
              )
            return (
              <li key={a.id} className="flex items-center rounded-md hover:bg-sidebar-accent">
                <Link
                  to={a.issue ? '/storage' : '/drive'}
                  search={a.issue ? { org, ws } : { org, ws, account: a.id }}
                  title={a.issue ? a.title + ' · Inactive · ' + a.issue : a.title}
                  className="flex h-8 min-w-0 flex-1 items-center gap-1 pl-6 text-sm"
                >
                  <AccountIdentity
                    smallSuffix
                    brand={a.brand}
                    slug={a.slug}
                    provider={a.provider}
                    name={a.name}
                  />
                  {a.issue && (
                    <>
                      <TriangleAlert className="ml-auto size-3.5 shrink-0 text-amber-800 dark:text-amber-400" />
                      <span className="sr-only">Inactive · {a.issue} · Manage</span>
                    </>
                  )}
                </Link>
                {!a.issue && <AccountSync org={org} ws={ws} account={a.id} name={a.name} />}
                {action}
              </li>
            )
          })}
          {(remaining > 0 || limit > initial) && (
            <li>
              <button
                type="button"
                className="h-7 pl-6 text-xs font-medium text-primary hover:underline"
                onClick={() => setPage({ query, limit: remaining ? limit + 25 : initial })}
              >
                {remaining ? 'Show more (' + remaining + ')' : 'Show less'}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
