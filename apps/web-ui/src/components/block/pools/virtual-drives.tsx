import { cn, hrefToLocation } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import {
  IconAdjustmentsHorizontal,
  IconArrowRight,
  IconChevronDown,
  IconCloudUpload,
  IconFolder,
  IconFolderShare,
  IconStack2,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { parseAsString, useQueryStates } from 'nuqs'
import { useState } from 'react'

import { PageEmpty, PageError, PageLoading } from '@/components/block/common/page-status'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { poolQueries } from '@/lib/api/queries/pools'

import { useGoogleAccounts } from '../drive/google-accounts'
import { GoogleAccount, Search } from '../drive/shared-controls'
import { OriginalLocations, DriveIcon, driveTheme } from './original-locations'
import { usePoolContents } from './pool-contents'
import { PoolCreate } from './pool-create'
import { PoolFiles } from './pool-files'
import { driveLocations, poolHealth, poolLabels, sortPoolsByName } from './pool-model'
import { Notice, poolOutline, poolHeading, PoolIcon } from './pool-parts'
import { PoolSetup } from './pool-setup'
import { usePoolUploads } from './pool-upload-context'

export default function VirtualDrives() {
  const { orgId, wsId, isLoading } = useWorkspaceContext()
  return (
    <div
      className={cn(driveTheme, '@container flex min-w-0 flex-col gap-5 lg:mx-6 lg:mt-1 lg:-mb-1')}
    >
      {wsId ? (
        <DriveBrowser key={wsId} orgId={orgId} wsId={wsId} />
      ) : isLoading ? (
        <PageLoading label="Loading workspace…" />
      ) : (
        <PageEmpty message="Select a workspace to see its virtual drives." />
      )}
    </div>
  )
}

function DriveBrowser({ wsId, orgId }: { wsId: string; orgId: string }) {
  const list = useQuery(poolQueries.list(wsId))
  const [{ pool, folder }, select] = useQueryStates(
    { pool: parseAsString, folder: parseAsString },
    { history: 'push' }
  )
  const { queue } = usePoolUploads()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const drives = sortPoolsByName(list.isError ? [] : (list.data ?? []))
  const contents = usePoolContents(wsId, drives)
  const current = pool ? drives.find((p) => p.id === pool) : drives[0]
  const locations = useQuery({ ...poolQueries.locations(wsId), enabled: !!drives.length })
  const rows = locations.isError ? undefined : locations.data?.locations
  const grouped = rows && driveLocations(drives, rows)
  const labels = poolLabels(drives)
  const matches = drives
    .filter(contents.matches)
    .filter((d) =>
      [labels.get(d.id), d.folder_name].some((n) =>
        n?.toLowerCase().includes(query.trim().toLowerCase())
      )
    )
  const choose = (id: string) => {
    setExpanded(false)
    void select({ pool: id, folder: null })
  }
  const manage = hrefToLocation('/pools?' + new URLSearchParams({ org: orgId, ws: wsId }))
  return (
    <>
      {contents.dialog}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex-[1_1_380px]">
          <h1 className="text-[28px] font-black leading-10 tracking-tight max-sm:text-2xl">
            Virtual Drives
          </h1>
          {!!drives.length && (
            <p className="mt-1 text-muted-foreground">
              Browse shared folders across your Google Drive accounts. Files stay with their owners.
            </p>
          )}
        </div>
        {!!drives.length && (
          <div className="flex flex-wrap gap-3 @max-[23rem]:gap-2 @max-[20rem]:[&_svg]:hidden @max-[23rem]:[&_button]:px-2 @max-[23rem]:[&_a]:px-2">
            {current && (
              <OriginalLocations
                key={current.id}
                wsId={wsId}
                orgId={orgId}
                pool={current}
                rows={grouped && (grouped.get(current.folder_id) ?? [])}
                partial={!!locations.data?.partial}
                error={locations.error}
                retry={() => void locations.refetch()}
              />
            )}
            <Button variant="outline" className={poolOutline} asChild>
              <Link {...manage}>
                <IconAdjustmentsHorizontal />
                Manage pools
              </Link>
            </Button>
          </div>
        )}
      </header>
      {list.isPending ? (
        <PageLoading label="Loading virtual drives…" />
      ) : list.isError ? (
        <Notice error={list.error} retry={() => void list.refetch()} size="page" />
      ) : !drives.length ? (
        <FirstSetup wsId={wsId} orgId={orgId} created={choose} />
      ) : (
        <div className="border-t grid min-w-0 @min-[51rem]:grid-cols-[min(26%,302px)_minmax(0,1fr)]">
          <aside className="min-w-0 border-b @min-[51rem]:border-b-0 @min-[51rem]:border-r @min-[51rem]:pr-3 @min-[65rem]:pr-5 py-4 @min-[51rem]:pt-5">
            <Button
              variant="outline"
              className={poolOutline + ' w-full justify-between @min-[51rem]:hidden'}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <IconStack2 />
              <span className="truncate">
                {current ? labels.get(current.id) : 'Select a drive'}
              </span>
              <span className="ml-auto text-muted-foreground">All drives ({drives.length})</span>
              <IconChevronDown />
            </Button>
            <div
              className={cn(
                'space-y-4 max-h-[min(55dvh,30rem)] overflow-y-auto @min-[51rem]:max-h-none @min-[51rem]:overflow-visible',
                !expanded && current ? '@max-[51rem]:hidden' : '@max-[51rem]:mt-3'
              )}
            >
              <h2 className="font-extrabold text-lg @max-[51rem]:sr-only">
                All drives{' '}
                <span className="ml-1 text-[15px] text-muted-foreground font-semibold">
                  {drives.length}
                </span>
              </h2>
              <Search
                label="Search drives"
                value={query}
                change={setQuery}
                className="px-px [&_input]:h-10"
              />
              {contents.controls}
              <ul className="space-y-1 max-h-[max(340px,calc(100dvh-530px))] overflow-y-auto @max-[51rem]:max-h-none">
                {matches.map((d) => (
                  <li key={d.id} className="flex items-center">
                    <button
                      type="button"
                      aria-current={current?.id === d.id ? 'page' : undefined}
                      className="group flex min-w-0 flex-1 items-center gap-3 @max-[65rem]:gap-1.5 @max-[65rem]:px-1.5 rounded-xl text-left px-3 py-1.5 min-h-16 hover:bg-primary/5 aria-[current=page]:bg-primary/10 focus-visible:ring-2 focus-visible:ring-inset cursor-pointer"
                      onClick={() => choose(d.id)}
                    >
                      <DriveIcon />
                      <span className="min-w-0">
                        <strong
                          title={labels.get(d.id)}
                          className="block truncate text-[15px] group-aria-[current=page]:text-primary font-extrabold"
                        >
                          {labels.get(d.id)}
                        </strong>
                        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                          <span
                            className={cn(
                              'inline-flex gap-1.5 items-center font-bold',
                              d.health === 'healthy'
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-amber-800 dark:text-amber-300'
                            )}
                          >
                            <span className="size-1.5 rounded-full bg-current" />
                            {poolHealth[d.health]}
                          </span>
                          {contents.label(d)}
                        </span>
                      </span>
                    </button>
                    {contents.menu(d)}
                  </li>
                ))}
              </ul>
              {!matches.length && (
                <p className="text-muted-foreground">No drives match this search.</p>
              )}
              <div className="border-t pt-4 px-2 leading-5">
                <p className="flex items-center gap-2 font-extrabold">
                  <IconCloudUpload className="size-4 text-primary" />
                  Smart upload
                </p>
                <p className="mt-2 text-muted-foreground">
                  Cloudrive uses the eligible account with the most free space for each file.
                </p>
              </div>
            </div>
          </aside>
          <div className="min-w-0 pt-4 @min-[51rem]:pt-[18px] @min-[51rem]:pl-4 @min-[65rem]:pl-6">
            {current ? (
              <PoolFiles
                key={current.id}
                wsId={wsId}
                pool={current}
                folder={folder}
                open={(next) => void select({ pool: current.id, folder: next })}
                upload={(files, target) => void queue?.add(files, target)}
                refreshDrive={() => {
                  void list.refetch()
                  void locations.refetch()
                }}
              />
            ) : (
              <p role="alert">This drive is no longer available. Choose another drive.</p>
            )}
          </div>
        </div>
      )}
    </>
  )
}

function FirstSetup({
  wsId,
  orgId,
  created,
}: {
  wsId: string
  orgId: string
  created: (id: string) => void
}) {
  const google = useGoogleAccounts(wsId)
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const accounts = google.accounts.filter(
    (a) => !a.settings?.root_folder_id || a.settings.root_folder_id === 'root'
  )
  if (google.loading) return <PageLoading label="Loading accounts…" />
  if (google.failed)
    return <PageError message="Could not load Google accounts. Reload the page to try again." />
  return (
    <>
      <PoolSetup
        connected={!!accounts.length}
        create={() => setCreating(true)}
        openPools={() => void navigate({ to: '/pools', search: { org: orgId, ws: wsId } })}
      />
      {creating && (
        <PoolCreate
          wsId={wsId}
          accounts={accounts}
          restricted={!!google.accounts.length && !accounts.length}
          failed={google.failed}
          close={() => setCreating(false)}
          created={(p) => {
            setCreating(false)
            created(p.id)
          }}
        />
      )}
      <section className="space-y-3.5">
        <h2 className={poolHeading}>Example: one folder, two shortcuts</h2>
        <div className="flex flex-col items-center gap-6 rounded-[15px] border p-4 sm:p-6 @min-[51rem]:flex-row">
          <ul className="w-full divide-y @min-[51rem]:flex-1">
            {['Studio', 'Raw footage', 'Studio Backup'].map((name, i) => {
              const Icon = i ? IconFolderShare : IconFolder
              return (
                <li
                  key={name}
                  className="grid min-h-[53px] items-center gap-2 py-2 @min-[32rem]:grid-cols-[1fr_1.2fr_auto]"
                >
                  <strong className="flex items-center gap-2 font-extrabold">
                    <GoogleAccount />
                    {name}
                  </strong>
                  <span className="flex items-center gap-2 font-semibold">
                    <Icon className="size-4 text-primary" />
                    Campaign assets
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {i ? 'Shortcut' : 'Original folder'}
                  </span>
                </li>
              )
            })}
          </ul>
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/10 text-primary @max-[51rem]:rotate-90">
            <IconArrowRight />
          </span>
          <div className="flex flex-1 items-center gap-4">
            <PoolIcon />
            <div className="space-y-1.5">
              <h3 className={poolHeading}>Creative</h3>
              <p className="text-muted-foreground font-semibold">Campaign assets · 2 shortcuts</p>
              <p className="text-muted-foreground">
                All three locations open the same folder. Your files stay in Google Drive.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
