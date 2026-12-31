import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button, LoadingRows } from '@cloudrive/shared/ui'
import {
  IconPlus,
  IconRefresh,
  IconCloud,
  IconSearch,
  IconStack2,
  IconAdjustmentsHorizontal,
  IconFilter2,
  IconSortDescending,
  IconX,
  IconTag,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { parseAsString, useQueryStates } from 'nuqs'
import { useState, useRef } from 'react'
import { toast } from 'sonner'

import type { View, Preferences } from '@/lib/api/models/account-directory'

import { PageEmpty, PageError } from '@/components/block/common/page-status'
import { useAccountPins } from '@/components/layout/sidebar/use-account-pins'
import { queries } from '@/lib/api/queries'
import { useDirectoryPreferences } from '@/lib/api/queries/account-directory'
import { poolQueries } from '@/lib/api/queries/pools'

import { primaryButton } from '../drive/shared-controls'
import { AccountDetails } from './account-details'
import { Choice, outline, NameDialog, SavedViews, AssignPool } from './directory-controls'
import { directory, matches, tabs, sorts, groups, pageSize, type Entry } from './directory-model'
import { DirectoryTable } from './directory-table'
import { useRowActions } from './row-actions'
import { supportsUsage } from './usage'
import { useUsageRefresh } from './usage-refresh'

const empty = parseAsString.withDefault('')
const params = {
  q: empty,
  provider: empty,
  pool: empty,
  status: empty,
  filter: empty,
  label: empty,
  group: empty,
  sort: parseAsString.withDefault('status'),
  dir: parseAsString.withDefault('asc'),
}
const defaults = {
  q: '',
  provider: '',
  pool: '',
  status: '',
  filter: '',
  label: '',
  group: '',
  sort: 'status',
  dir: 'asc',
}
type Props = { ws: string; org: string; user: string; connect: () => void }
export function Directory({ ws, org, user, connect }: Props) {
  const accounts = useQuery(queries.storageAccounts.all(ws))
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const pools = useQuery(poolQueries.list(ws))
  const pins = useAccountPins(user, org, ws)
  const { preferences, update } = useDirectoryPreferences(ws, user)
  const prefs = preferences.data ?? { revision: 0, labels: {}, views: [] }
  const saving = update.isPending || !preferences.data || preferences.isError
  const [view, set] = useQueryStates(params)
  const [page, setPage] = useState(0)
  const [ids, select] = useState(new Set<string>())
  const [current, open] = useState('')
  const [dialog, show] = useState('')
  const [poolId, assign] = useState('')
  const [busy, setBusy] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  const entries = directory(
    accounts.data?.data ?? [],
    providers.data?.data ?? [],
    pools.isError ? [] : (pools.data ?? [])
  )
  const { rows, counts } = matches(entries, view, pins.pinned, prefs.labels)
  const index = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1))
  const visible = rows.slice(index * pageSize, (index + 1) * pageSize)
  const selected = rows.filter((r) => ids.has(r.a.id))
  const focused = rows.findIndex((r) => r.a.id === current)
  const eligible = selected.filter((r) => r.a.status === 'active' && supportsUsage(r.provider))
  const refresh = useUsageRefresh(ws, [], [], 0)
  const { menu, dialogs } = useRowActions(ws, refresh)
  const fetching = accounts.isFetching || providers.isFetching || pools.isFetching
  const reload = () => {
    void accounts.refetch()
    void providers.refetch()
    void pools.refetch()
    void preferences.refetch()
  }
  const change = (patch: Partial<View>) => {
    void set(patch)
    select(new Set())
    setPage(0)
    open('')
  }
  const toggle = (list: Entry[], on: boolean) =>
    select((prev) => {
      const next = new Set(prev)
      for (const { a } of list)
        if (on) next.add(a.id)
        else next.delete(a.id)
      return next
    })
  const save = (next: Preferences) => {
    if (saving) return
    update.mutate(next, { onSuccess: () => show(''), onError: toastAxiosError })
  }
  const go = (n: number) => {
    setPage(n)
    top.current?.scrollIntoView({ block: 'start' })
  }
  const inspect = (n: number) => {
    open(rows[n].a.id)
    setPage(Math.floor(n / pageSize))
  }
  const byProvider = new Map(entries.map((r) => [r.a.provider_id, r.providerName]))
  const labels = [...new Set(entries.flatMap((r) => prefs.labels[r.a.id] ?? []))]
  const poolOptions = pools.isError ? [] : (pools.data ?? [])
  const incomplete = !!accounts.data && entries.length < (accounts.data.metadata?.total ?? 0)
  return (
    <div
      ref={top}
      className="@container flex min-w-0 flex-col gap-3.5 text-sm font-nunito text-[#14243c] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff] lg:mx-6 lg:mt-1"
    >
      <header className="flex items-center flex-wrap gap-3">
        <h1 className="mr-auto text-[28px] font-black tracking-tight leading-10 max-sm:basis-full">
          Accounts
        </h1>
        <Button variant="outline" className={outline} disabled={fetching} onClick={reload}>
          <IconRefresh className={fetching ? 'animate-spin' : ''} />
          Refresh
        </Button>
        <Button className={primaryButton} onClick={connect}>
          <IconPlus />
          Connect account
        </Button>
      </header>
      {accounts.isError ? (
        <PageError message="Could not load accounts." retry={reload} />
      ) : accounts.isPending || providers.isPending ? (
        <LoadingRows count={5} label="Loading accounts…" />
      ) : !entries.length ? (
        <div className="rounded-2xl border border-dashed py-16 text-center">
          <IconCloud className="mx-auto mb-3 size-7 text-primary" />
          <h2 className="font-extrabold text-lg">No accounts connected yet</h2>
          <p className="text-muted-foreground">
            Connect your first cloud provider to see its usage here.
          </p>
        </div>
      ) : (
        <>
          {preferences.isError && (
            <p role="alert">
              Labels and saved views unavailable.{' '}
              <button className="text-primary" onClick={() => void preferences.refetch()}>
                Retry
              </button>
            </p>
          )}
          {(pools.isError || providers.isError || incomplete) && (
            <p role="alert">
              {pools.isError && 'Pool details unavailable. '}
              {providers.isError && 'Provider details unavailable. '}
              {incomplete && 'Some accounts are missing. Refresh to retry.'}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-3 border-b">
            <div className="grid w-full grid-cols-2 gap-x-2 @min-[38rem]:flex @min-[38rem]:w-auto @min-[38rem]:gap-6">
              {Object.entries(tabs).map(([key, title]) => (
                <button
                  key={key}
                  className="flex flex-wrap cursor-pointer items-center gap-2 min-h-12 font-extrabold text-muted-foreground aria-pressed:text-primary border-b-2 border-transparent aria-pressed:border-primary focus-visible:ring-inset"
                  aria-pressed={(view.status || 'all') === key}
                  onClick={() => change({ status: key === 'all' ? '' : key })}
                >
                  {title}
                  <span className="text-xs rounded-md px-2 py-0.5 bg-muted">
                    {counts[key as keyof typeof counts]}
                  </span>
                </button>
              ))}
            </div>
            <SavedViews
              disabled={saving}
              views={prefs.views}
              apply={change}
              save={() => show('view')}
              remove={(name) =>
                save({ ...prefs, views: prefs.views.filter((v) => v.name !== name) })
              }
            />
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex min-w-0 items-center gap-2.5 rounded-[10px] border px-3 h-[38px] max-md:h-11 basis-full @min-[62rem]:basis-[28%] focus-within:ring-1 ring-primary">
              <IconSearch className="size-4 shrink-0 text-muted-foreground" />
              <input
                type="search"
                aria-label="Search accounts"
                placeholder="Search name, email or endpoint"
                value={view.q}
                onChange={(e) => change({ q: e.target.value })}
                className="min-w-0 flex-1 outline-none placeholder:text-muted-foreground"
              />
            </label>
            <Choice
              title="Provider"
              value={view.provider}
              options={[...byProvider]}
              icon={<IconCloud />}
              change={(provider) => change({ provider })}
            />
            <Choice
              title="Pool"
              value={view.pool}
              options={[
                ['none', 'No pool'],
                ...poolOptions.map((p): [string, string] => [p.id, p.name]),
              ]}
              icon={<IconStack2 />}
              change={(pool) => change({ pool })}
            />
            <Choice
              title="Filters"
              value={view.label ? 'label:' + view.label : view.filter}
              options={[
                ['pinned', 'Pinned'],
                ['unknown', 'Quota unknown'],
                ...labels.map((l): [string, string] => ['label:' + l, l]),
              ]}
              icon={<IconAdjustmentsHorizontal />}
              change={(v) =>
                change(
                  v.startsWith('label:')
                    ? { label: v.slice(6), filter: '' }
                    : { filter: v, label: '' }
                )
              }
            />
            <div className="ml-auto flex flex-wrap gap-2.5 max-w-full">
              <Choice
                title="Group by"
                value={view.group}
                options={Object.entries(groups)}
                icon={<IconFilter2 />}
                change={(group) => change({ group })}
              />
              <Choice
                title="Sort"
                value={view.sort}
                options={Object.entries(sorts)}
                icon={<IconSortDescending />}
                change={(sort) =>
                  change({
                    sort,
                    dir:
                      sort === view.sort
                        ? view.dir === 'asc'
                          ? 'desc'
                          : 'asc'
                        : ['status', 'display_name', 'provider'].includes(sort)
                          ? 'asc'
                          : 'desc',
                  })
                }
                clearable={false}
              />
            </div>
          </div>
          {!!selected.length && (
            <div className="flex flex-wrap items-center gap-2.5 rounded-[10px] border border-primary/25 bg-primary/[.08] px-3 py-2 font-extrabold">
              <button
                className="core-action grid place-items-center cursor-pointer text-primary"
                aria-label="Clear selection"
                onClick={() => select(new Set())}
              >
                <IconX className="size-4" />
              </button>
              {selected.length} selected
              {visible.every((r) => ids.has(r.a.id)) && selected.length === visible.length
                ? ' on this page'
                : ''}
              {!incomplete && selected.length < rows.length && (
                <button
                  className="border-l border-primary/25 pl-3 cursor-pointer text-primary"
                  onClick={() => toggle(rows, true)}
                >
                  Select all {rows.length} matching accounts
                </button>
              )}
              <div className="ml-auto flex flex-wrap items-center gap-2 [&_button]:h-8 max-md:[&_button]:h-11">
                <Button
                  variant="outline"
                  className={outline}
                  disabled={busy || !eligible.length}
                  title={'Refresh ' + eligible.length + ' active accounts'}
                  onClick={async () => {
                    setBusy(true)
                    try {
                      for (let i = 0; i < eligible.length; i += 2)
                        await Promise.all(eligible.slice(i, i + 2).map((r) => refresh(r.a.id)))
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  <IconRefresh className={busy ? 'animate-spin' : ''} />
                  Refresh usage
                </Button>
                <Button
                  variant="outline"
                  className={outline}
                  disabled={saving}
                  onClick={() => show('label')}
                >
                  <IconTag />
                  Add label
                </Button>
                {poolOptions.length ? (
                  <Choice
                    title="Assign to pool"
                    value=""
                    options={poolOptions.map((p) => [p.id, p.name])}
                    icon={<IconStack2 />}
                    change={assign}
                    clearable={false}
                  />
                ) : (
                  <Button variant="outline" className={outline} disabled title="No available pools">
                    <IconStack2 />
                    Assign to pool
                  </Button>
                )}
              </div>
            </div>
          )}
          {visible.length ? (
            <>
              <AutoUsage key={JSON.stringify([index, view])} ws={ws} rows={visible} />
              <DirectoryTable
                rows={visible}
                total={rows.length}
                page={index}
                view={view}
                change={change}
                go={go}
                selected={ids}
                toggle={toggle}
                current={current}
                open={open}
                pin={pins.togglePin}
                pinned={pins.isPinned}
                labels={prefs.labels}
                menu={(r) => menu(r.a, r.name, r.provider)}
              />
            </>
          ) : (
            <div className="rounded-xl border">
              <PageEmpty icon={IconSearch} message="No matching accounts." size="section">
                <button className="text-primary cursor-pointer" onClick={() => change(defaults)}>
                  Reset filters
                </button>
              </PageEmpty>
            </div>
          )}
          {focused >= 0 && (
            <AccountDetails
              key={current}
              row={rows[focused]}
              ws={ws}
              refresh={refresh}
              pinned={pins.isPinned(current)}
              toggle={pins.togglePin}
              previous={focused ? () => inspect(focused - 1) : undefined}
              next={focused < rows.length - 1 ? () => inspect(focused + 1) : undefined}
              close={() => open('')}
            />
          )}
          {dialog && (
            <NameDialog
              busy={update.isPending}
              label={dialog === 'label'}
              close={() => show('')}
              save={(name) => {
                if (dialog === 'view') {
                  if (prefs.views.some((v) => v.name === name)) {
                    toast.error('Choose a different name.')
                    return
                  }
                  save({ ...prefs, views: [...prefs.views, { name, view }] })
                } else {
                  const labels = { ...prefs.labels }
                  for (const { a } of selected)
                    labels[a.id] = [...new Set([...(labels[a.id] ?? []), name])]
                  save({ ...prefs, labels })
                }
              }}
            />
          )}
          {poolId && (
            <AssignPool
              ws={ws}
              id={poolId}
              selected={selected}
              close={() => assign('')}
              done={() => {
                assign('')
                select(new Set())
              }}
            />
          )}
          {dialogs}
        </>
      )}
    </div>
  )
}
function AutoUsage({ ws, rows }: { ws: string; rows: Entry[] }) {
  useUsageRefresh(
    ws,
    rows.map((r) => r.a),
    rows.flatMap((r) => (r.provider ? [r.provider] : [])),
    0
  )
  return null
}
