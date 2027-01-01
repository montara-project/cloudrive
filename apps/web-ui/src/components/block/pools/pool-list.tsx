import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import {
  IconCloud,
  IconFolder,
  IconHistory,
  IconLayoutDashboard,
  IconSortDescending,
  IconUsers,
} from '@tabler/icons-react'
import { useState, type ReactNode } from 'react'

import type { Pool, PoolDisabled } from '@/lib/api/models/pools'

import { PageEmpty } from '@/components/block/common/page-status'

import type { usePoolContents } from './pool-contents'

import { Choice, listHeader, Search } from '../drive/shared-controls'
import { PoolDisabledList } from './pool-disabled'
import { accountLabel, filterPools, poolLabels } from './pool-model'
import { Capacity, freeSpace, HealthBadge, PoolIcon, poolTabs } from './pool-parts'

const sorts = new Map([
  ['attention', 'Needs attention first'],
  ['name', 'Name'],
  ['free', 'Most free space'],
])
const columns =
  '@min-[52rem]:grid-cols-[minmax(0,1.4fr)_minmax(132px,0.95fr)_0.7fr_1.2fr_0.65fr_auto] gap-x-2.5 @min-[65rem]:gap-x-4'
const actions = [
  ['files', 'Files', IconFolder],
  ['overview', 'Overview', IconLayoutDashboard],
  ['history', 'History', IconHistory],
] as const

type Props = {
  contents: ReturnType<typeof usePoolContents>
  pools: Pool[]
  disabled: PoolDisabled[]
  scan: ReactNode
  show: (id: string, view: 'files' | 'history' | 'overview') => void
  restore: (item: PoolDisabled) => void
}

export function PoolList({ contents, pools, disabled, scan, show, restore }: Props) {
  const [tab, setTab] = useState(pools.length ? 'active' : 'disabled')
  const [search, setSearch] = useState('')
  const [account, setAccount] = useState('')
  const [sort, setSort] = useState('attention')
  const healthy = pools.filter((p) => p.health === 'healthy').length
  const tabs = [
    ['active', 'Active pools', pools.length],
    ['attention', 'Needs attention', pools.length - healthy],
    ['healthy', 'Healthy', healthy],
    ['disabled', 'Disabled', disabled.length],
  ] as const
  const accounts = new Map([
    ['', 'All accounts'],
    ...pools.flatMap((p) => p.members.map((m) => [m.account_id, accountLabel(m)] as const)),
  ])
  const rows = filterPools(
    pools.filter(contents.matches),
    tab,
    search,
    accounts.has(account) ? account : '',
    sort
  )
  const names = poolLabels(pools)
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-b">
        <TabsList
          aria-label="Pool status"
          variant="line"
          className={
            poolTabs +
            ' -mb-px w-auto max-w-full flex-wrap border-0 @max-[37rem]:grid @max-[37rem]:w-full @max-[37rem]:grid-cols-2 @max-[37rem]:gap-0 @max-[37rem]:[&>button]:justify-center @max-[37rem]:[&>button]:whitespace-normal'
          }
        >
          {tabs.map(([key, label, count]) => (
            <TabsTrigger key={key} value={key}>
              {label}
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs tabular-nums">{count}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        {scan}
      </div>
      <TabsContent value="disabled" className="mt-4">
        <PoolDisabledList items={disabled} onRestore={restore} />
      </TabsContent>
      {tabs.slice(0, 3).map(([key]) => (
        <TabsContent key={key} value={key} className="mt-3.5 space-y-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Search
              label="Search by pool, folder or account"
              value={search}
              change={setSearch}
              className="flex-[1_1_270px] max-w-[370px] @max-[49rem]:basis-full @max-[49rem]:max-w-none"
            />
            {contents.controls}
            <Choice
              label="Accounts"
              icon={IconCloud}
              options={accounts}
              value={account}
              change={setAccount}
            />
            <div className="ml-auto max-w-full">
              <Choice
                label="Sort by"
                icon={IconSortDescending}
                options={sorts}
                value={sort}
                change={setSort}
              />
            </div>
          </div>
          <div className="rounded-[15px] border">
            <div className={listHeader + ' hidden @min-[52rem]:grid rounded-t-[14px] ' + columns}>
              <span>Pool and folder</span>
              <span>Health</span>
              <span>Ready accounts</span>
              <span>Storage used</span>
              <span>Free space</span>
              <span className="w-[176px] @min-[65rem]:w-[258px]" />
            </div>
            <ul className="divide-y">
              {rows.map((item) => (
                <li
                  key={item.id}
                  data-pool-id={item.id}
                  className={
                    'grid items-center min-h-[68px] px-4 py-2.5 hover:bg-primary/5 gap-y-2 @max-[52rem]:grid-cols-[minmax(0,1fr)_auto] @max-[28rem]:grid-cols-1 ' +
                    columns
                  }
                >
                  <button
                    className="flex min-w-0 items-center gap-3 text-left wrap-anywhere focus-visible:ring-2 hover:text-primary"
                    onClick={() => show(item.id, 'files')}
                  >
                    <PoolIcon />
                    <span className="min-w-0">
                      <span className="block text-[15px] font-extrabold">{names.get(item.id)}</span>
                      <span className="block text-[13px] text-muted-foreground">
                        {item.folder_name}
                      </span>
                      {contents.label(item)}
                    </span>
                  </button>
                  <HealthBadge health={item.health} />
                  <span className="inline-flex items-center gap-2 font-bold tabular-nums">
                    <IconUsers className="size-4 text-muted-foreground" />
                    {item.members.filter((m) => m.can_upload).length} of {item.members.length}
                    <span className="@min-[52rem]:sr-only">ready</span>
                  </span>
                  <Capacity value={item.capacity} label={'Storage used by ' + item.name} />
                  <span className="font-bold tabular-nums">
                    {freeSpace(item.capacity.free_bytes)}
                    <span className="@min-[52rem]:sr-only"> free</span>
                  </span>
                  <div className="flex flex-wrap justify-end gap-1 @min-[52rem]:w-[176px] @min-[65rem]:w-[258px] @min-[52rem]:@max-[65rem]:[&_svg]:hidden @max-[28rem]:justify-between @max-[28rem]:border-t">
                    {contents.menu(item)}
                    {actions.map(([view, label, Icon]) => (
                      <Button
                        key={view}
                        variant="ghost"
                        size="sm"
                        aria-label={label + ' for ' + names.get(item.id)}
                        className="gap-1.5 px-2 @min-[52rem]:@max-[65rem]:px-1.5 text-[13px] font-bold @max-[19rem]:px-0 text-muted-foreground hover:bg-primary/10 hover:text-primary max-md:h-11"
                        onClick={() => show(item.id, view)}
                      >
                        <Icon />
                        {label}
                      </Button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            {!rows.length && (
              <PageEmpty
                message={
                  search || account ? 'No pools match these filters.' : 'No pools in this view.'
                }
                size="section"
              />
            )}
          </div>
        </TabsContent>
      ))}
    </Tabs>
  )
}
