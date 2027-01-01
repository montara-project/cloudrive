import type { ReactNode } from 'react'

import { Button, Checkbox, Popover, PopoverContent, PopoverTrigger } from '@cloudrive/shared/ui'
import {
  IconKey,
  IconAlertTriangle,
  IconCircleCheck,
  IconChevronLeft,
  IconChevronRight,
  IconArrowDown,
  IconArrowUp,
} from '@tabler/icons-react'
import { Fragment } from 'react'

import type { View } from '@/lib/api/models/account-directory'

import { Logo, Pin, Usage } from './account-details'
import { pageSize, since, groupName, type Entry } from './directory-model'

const badges = {
  signin: ['Reconnect', IconKey, 'bg-red-500/10 text-red-700 dark:text-red-300'],
  near: ['Near capacity', IconAlertTriangle, 'bg-amber-500/10 text-amber-800 dark:text-amber-300'],
  healthy: ['Healthy', IconCircleCheck, 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'],
} as const
const grid =
  'grid items-center gap-x-3 px-4 @3xl:gap-x-2 @5xl:gap-x-4 grid-cols-[1rem_minmax(0,1fr)_auto] @3xl:grid-cols-[1rem_minmax(0,2.4fr)_minmax(6.75rem,1fr)_minmax(7rem,1.2fr)_3rem_7.5rem_6rem_calc(2*var(--action-size)+4px)]'
const headers = [
  ['display_name', 'Account'],
  ['provider', 'Provider'],
  ['used_bytes', 'Usage'],
  ['', 'Pool'],
  ['status', 'Status'],
  ['sync', 'Last sync'],
  ['', 'Actions'],
]
export function DirectoryTable({
  page,
  rows,
  total,
  view,
  change,
  go,
  selected,
  toggle,
  open,
  current,
  pin,
  pinned,
  menu,
  labels,
}: {
  page: number
  rows: Entry[]
  total: number
  view: View
  change: (v: Partial<View>) => void
  go: (n: number) => void
  selected: Set<string>
  toggle: (list: Entry[], on: boolean) => void
  open: (id: string) => void
  current: string
  pin: (id: string) => void
  pinned: (id: string) => boolean
  menu: (row: Entry) => ReactNode
  labels: Record<string, string[]>
}) {
  const count = rows.filter((r) => selected.has(r.a.id)).length
  const pages = Math.ceil(total / pageSize)
  return (
    <section aria-label="Accounts directory" className="border rounded-[15px] overflow-hidden">
      <div
        className={
          grid +
          ' border-b min-h-[38px] bg-[#f6f9fd] dark:bg-muted text-muted-foreground text-[13px] font-extrabold'
        }
      >
        <Checkbox
          className="size-4 rounded-[4px] border-slate-300 relative after:absolute after:-inset-2 max-md:after:-inset-3"
          aria-label="Select page"
          checked={count === rows.length ? true : count ? 'indeterminate' : false}
          onCheckedChange={(v) => toggle(rows, !!v)}
        />
        {headers.map(([sort, label]) => (
          <div className={sort === 'display_name' ? '' : 'hidden @3xl:block'} key={label}>
            {sort ? (
              <button
                className="flex items-center min-h-9 cursor-pointer gap-1 hover:text-primary"
                onClick={() =>
                  change({ sort, dir: view.sort === sort && view.dir === 'asc' ? 'desc' : 'asc' })
                }
              >
                {label}
                {view.sort === sort &&
                  (view.dir === 'asc' ? (
                    <IconArrowDown className="size-3.5" />
                  ) : (
                    <IconArrowUp className="size-3.5" />
                  ))}
              </button>
            ) : (
              label
            )}
          </div>
        ))}
      </div>
      <ul>
        {rows.map((r, i) => {
          const { a, name, identity, status } = r
          const [text, Icon, color] = badges[status]
          const picked = selected.has(a.id)
          const group = groupName(r, view.group)
          const email = a.account_email?.trim().toLowerCase()
          const duplicate =
            email &&
            (email === name.toLowerCase() || email === a.display_name?.trim().toLowerCase())
          const tags = labels[a.id]?.join(', ')
          return (
            <Fragment key={a.id}>
              {group && (!i || groupName(rows[i - 1], view.group) !== group) && (
                <li className="bg-muted px-4 py-2 font-bold wrap-anywhere">{group}</li>
              )}
              <li
                data-account-row={a.id}
                className={
                  grid +
                  ' border-b gap-y-1 py-2 @3xl:py-1 @3xl:min-h-[54px] hover:bg-primary/5 ' +
                  (current === a.id
                    ? 'bg-primary/10 shadow-[inset_2px_0_var(--primary)]'
                    : picked
                      ? 'bg-primary/[.06] '
                      : '')
                }
              >
                <Checkbox
                  className="size-4 rounded-[4px] border-slate-300 relative after:absolute after:-inset-2 max-md:after:-inset-3"
                  aria-label={'Select ' + name}
                  checked={picked}
                  onCheckedChange={(v) => toggle([r], !!v)}
                />
                <button
                  onClick={() => open(a.id)}
                  aria-label={'Details for ' + name}
                  className="min-w-0 max-md:min-h-11 text-left cursor-pointer hover:text-primary"
                >
                  <span className="block truncate text-[15px] font-extrabold" title={name}>
                    {name}
                  </span>
                  <span className="flex gap-1 text-xs min-w-0">
                    {!duplicate && (
                      <span className="text-muted-foreground truncate" title={identity}>
                        {identity}
                      </span>
                    )}
                    {tags && (
                      <span className="truncate text-primary" title={tags}>
                        {tags}
                      </span>
                    )}
                  </span>
                </button>
                <span className="flex gap-1.5 text-[13px] [&>*:first-child]:shrink-0 items-center min-w-0 col-start-2 @3xl:col-start-auto">
                  <Logo row={r} />
                  <span className="truncate" title={r.providerName}>
                    {r.providerName}
                  </span>
                </span>
                <div className="min-w-0 col-start-2 col-span-2 @min-[22rem]:col-span-1 @min-[22rem]:col-start-2 @3xl:col-start-auto tabular-nums text-[13px]">
                  <Usage row={r} />
                </div>
                <div className="col-start-2 col-span-2 @min-[22rem]:col-span-1 @min-[22rem]:col-start-3 @3xl:col-start-auto">
                  <span className="@3xl:hidden">Pool · </span>
                  {r.pools.length ? (
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="min-w-7 rounded-full bg-primary/10 px-2 py-1 text-xs font-bold tabular-nums text-primary cursor-pointer hover:bg-primary/20"
                          title={r.pools.map((pool) => pool.name).join(', ')}
                          aria-label={`Show pools for ${name} (${r.pools.length})`}
                        >
                          {r.pools.length}
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        aria-label={`Pools for ${name}`}
                        className="max-w-[calc(100vw-2rem)] p-3"
                      >
                        <ul className="max-h-60 overflow-y-auto space-y-1 text-sm wrap-anywhere">
                          {r.pools.map((pool) => (
                            <li key={pool.id}>{pool.name}</li>
                          ))}
                        </ul>
                      </PopoverContent>
                    </Popover>
                  ) : (
                    '—'
                  )}
                </div>
                <button
                  onClick={() => open(a.id)}
                  className={
                    'flex items-center max-w-full gap-1.5 rounded-lg px-2 py-1 font-extrabold text-xs cursor-pointer relative after:absolute after:-inset-y-2 @3xl:after:hidden after:inset-x-0 col-start-3 row-start-2 justify-self-end @3xl:justify-self-start @3xl:col-start-auto @3xl:row-start-auto ' +
                    color
                  }
                >
                  <Icon className="size-3.5" />
                  {text}
                </button>
                <span
                  className="truncate text-muted-foreground text-[13px] col-start-2 col-span-2 @3xl:col-span-1 @3xl:col-start-auto"
                  title={a.last_synced_at ?? undefined}
                >
                  <span className="@3xl:hidden">Last sync · </span>
                  {since(a.last_synced_at)}
                </span>
                <div className="flex justify-end gap-1 col-start-3 row-start-1 @3xl:col-start-auto @3xl:row-start-auto">
                  <Pin row={r} pinned={pinned(a.id)} toggle={pin} />
                  {menu(r)}
                </div>
              </li>
            </Fragment>
          )
        })}
      </ul>
      <footer className="px-4 min-h-[50px] flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        <span className="mr-auto">
          {page * pageSize + 1}–{page * pageSize + rows.length} of {total}{' '}
          {total === 1 ? 'account' : 'accounts'}
        </span>
        <span>
          Page {page + 1} of {pages}
        </span>
        <Button
          size="xs"
          mode="icon"
          variant="outline"
          className="max-sm:size-8 shadow-none"
          aria-label="Previous page"
          disabled={!page}
          onClick={() => go(page - 1)}
        >
          <IconChevronLeft className="size-3.5" />
        </Button>
        <Button
          size="xs"
          mode="icon"
          variant="outline"
          className="max-sm:size-8 shadow-none"
          aria-label="Next page"
          disabled={page + 1 >= pages}
          onClick={() => go(page + 1)}
        >
          <IconChevronRight className="size-3.5" />
        </Button>
      </footer>
    </section>
  )
}
