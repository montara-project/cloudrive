import { SimpleAlertDialog, SimpleDialog } from '@cloudrive/shared/block'
import { BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconChevronRight,
  IconServer,
  IconExternalLink,
  IconLock,
  IconPlus,
} from '@tabler/icons-react'
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import type { Entry703, Scope703 } from '@/lib/api/dtos/access703'

import { PageEmpty } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import { accessQueries703 } from '@/lib/api/queries/access703'

import type { useGoogleAccounts } from './google-accounts'

import { plural } from '../dashboard/dashboard-model'
import { AccessButton703, GoogleIcon, googleLink } from './access703'
import { Name703 } from './access703-forms'
import {
  GoogleAccount,
  listHeader,
  Pager,
  primaryButton,
  Search,
  SortMenu,
  usePage,
  useSharedSort,
} from './shared-controls'

export function useAccessRole703() {
  const { orgId } = useWorkspaceContext()
  const session = useSession()
  const members = useQuery(queries.organizations.members.all(orgId))
  const role =
    !members.isError && members.data?.data.find((m) => m.user_id === session.data?.user.id)?.role
  return { owner: role === 'owner', editable: role === 'owner' || role === 'admin' }
}

type Google = ReturnType<typeof useGoogleAccounts>
function restricted(a: Google['accounts'][number]) {
  const root = a.settings?.root_folder_id
  return !!root && root !== 'root'
}

export function SharedDrives703({ wsId, google }: { wsId: string; google: Google }) {
  const [term, search] = useState('')
  const [selected, select] = useState('')
  const accounts = google.accounts.filter((a) =>
    [google.names.get(a.id), a.account_email].some((x) =>
      x?.toLowerCase().includes(term.trim().toLowerCase())
    )
  )
  const page = usePage(accounts.length, 10)
  const shown = accounts.slice(page.start, page.end)
  const active =
    shown.find((a) => a.id === selected && !restricted(a)) ?? shown.find((a) => !restricted(a))
  return (
    <div className="grid items-stretch gap-5 @min-[52rem]:grid-cols-[27%_minmax(0,1fr)]">
      <section className="flex min-w-0 flex-col rounded-[15px] border">
        <h2 className="px-4 pt-4 text-[17px] font-black">
          Google accounts{' '}
          <span className="ml-1 text-sm text-muted-foreground font-semibold">
            {accounts.length}
          </span>
        </h2>
        <Search
          className="m-3"
          label="Search name or email"
          value={term}
          change={(v) => {
            search(v)
            page.set(0)
          }}
        />
        <div className="flex flex-col gap-1 px-2 pb-3 @max-[52rem]:max-h-48 @max-[52rem]:overflow-y-auto">
          {shown.map((a) => {
            const locked = restricted(a)
            return (
              <button
                key={a.id}
                className="flex min-h-[60px] w-full items-center gap-3 rounded-[10px] px-3 text-left enabled:hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
                aria-pressed={active?.id === a.id}
                disabled={locked}
                onClick={() => select(a.id)}
              >
                <GoogleAccount />
                <span className="mr-auto min-w-0 wrap-anywhere font-extrabold">
                  {google.names.get(a.id)}
                  {a.account_email && (
                    <span className="block text-[13px] text-muted-foreground font-normal">
                      {a.account_email}
                    </span>
                  )}
                </span>
                {locked ? (
                  <IconLock
                    aria-label="Restricted to a folder"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                ) : (
                  active?.id === a.id && <IconCheck className="size-4 shrink-0" />
                )}
              </button>
            )
          })}
          {!accounts.length && <p className="p-3">No matching accounts.</p>}
        </div>
        {!!accounts.length && <Pager page={page} total={accounts.length} label="accounts" />}
      </section>
      <section className="flex min-w-0 flex-col rounded-[15px] border">
        {active ? (
          <DriveList
            key={active.id}
            wsId={wsId}
            account={active.id}
            name={google.names.get(active.id)!}
          />
        ) : (
          <PageEmpty message="Choose an unrestricted Google account." size="section" />
        )}
        <p className="mt-auto flex items-center gap-2 border-t p-5 text-[13px] text-muted-foreground">
          <IconLock className="size-4 shrink-0" />
          Accounts limited to a folder can’t browse shared drives.
        </p>
      </section>
    </div>
  )
}

function DriveList({ name, ...scope }: Scope703 & { name: string }) {
  const { owner, editable } = useAccessRole703()
  const [trail, set] = useState<Entry703[]>([])
  const [open, setOpen] = useState(false)
  const [pendingName, setPendingName] = useState('')
  const [term, search] = useState('')
  const sort = useSharedSort('name')
  const current = trail.at(-1)
  const list = useInfiniteQuery(accessQueries703.list(scope, current?.id))
  const { hasNextPage, isFetching, isError, fetchNextPage } = list
  useEffect(() => {
    if (term.trim() && hasNextPage && !isFetching && !isError) void fetchNextPage()
  }, [term, hasNextPage, isFetching, isError, fetchNextPage])
  const create = useMutation(accessQueries703.change(scope))
  const entries = (list.data?.pages.flatMap((p) => p.files ?? p.drives ?? []) ?? [])
    .filter((e) => e.name.toLowerCase().includes(term.trim().toLowerCase()))
    .sort(
      (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) * (sort.asc ? 1 : -1)
    )
  function navigate(next: Entry703[]) {
    set(next)
    search('')
  }
  const Arrow = sort.asc ? IconArrowUp : IconArrowDown
  return (
    <>
      <div className="flex items-center flex-wrap justify-between gap-3 px-5 pt-3.5">
        <div className="flex flex-wrap items-center gap-2 text-base font-bold text-muted-foreground wrap-anywhere min-h-10">
          <GoogleAccount name={name} />
          <IconChevronRight className="size-4" />
          <button
            className="text-foreground font-extrabold enabled:hover:underline"
            disabled={!current}
            onClick={() => navigate([])}
          >
            Shared drives
          </button>
          {trail.map((e, i) => (
            <button
              key={e.id}
              className="inline-flex max-w-full items-center gap-1 text-left enabled:hover:underline"
              disabled={i === trail.length - 1}
              onClick={() => navigate(trail.slice(0, i + 1))}
            >
              <IconChevronRight className="size-4 shrink-0" />
              {e.name}
            </button>
          ))}
        </div>
        {current
          ? editable && <AccessButton703 {...scope} id={current.id} accountName={name} />
          : owner && (
              <Button className={primaryButton} onClick={() => setOpen(true)}>
                <IconPlus />
                New shared drive
              </Button>
            )}
      </div>
      <SimpleDialog
        title="New shared drive"
        description={'Create a shared drive in ' + name + '.'}
        open={open}
        onOpenChange={setOpen}
      >
        <fieldset disabled={create.isPending}>
          <Name703
            label="Create shared drive"
            submit={(driveName) => {
              if (!create.isPending) setPendingName(driveName)
            }}
          />
          {create.isPending && <BusyLabel>Creating drive…</BusyLabel>}
        </fieldset>
      </SimpleDialog>
      <SimpleAlertDialog
        open={!!pendingName}
        onOpenChange={(next) => !next && setPendingName('')}
        onCancel={() => setPendingName('')}
        onConfirm={() => {
          const driveName = pendingName
          setPendingName('')
          create.mutate(
            { action: 'createDrive', name: driveName, confirm: driveName },
            {
              onSuccess: () => {
                setOpen(false)
                toast.success('Shared drive created')
              },
              onError: () =>
                toast.error(
                  'Could not confirm creation. Check your Google Workspace policy and refresh before retrying.'
                ),
            }
          )
        }}
        title="Create shared drive?"
        description={'Create shared drive “' + pendingName + '” in ' + name + '?'}
        confirmText="Create shared drive"
        variant="primary"
      />
      <div className="flex flex-wrap gap-3 items-center px-5 py-4">
        <Search
          className="mr-auto max-w-[335px] flex-[1_1_220px]"
          label={current ? 'Search this folder' : 'Search shared drives'}
          value={term}
          change={search}
        />
        <span className="font-semibold text-muted-foreground">
          {plural(entries.length, current ? 'item' : 'drive')}
          {list.hasNextPage ? ' loaded' : ''}
        </span>
        <SortMenu sort={sort} options={{ name: 'Name' }} />
      </div>
      <div className={listHeader + ' flex justify-between'}>
        <button className="inline-flex items-center gap-2" onClick={() => sort.change('name')}>
          {current ? 'Name' : 'Shared drive'}
          <Arrow
            className="size-4 text-primary"
            aria-label={sort.asc ? 'Ascending' : 'Descending'}
          />
        </button>
        Actions
      </div>
      {list.isLoading && <LoadingRows label="Loading shared drives…" count={5} />}
      {list.isError && (
        <p role="alert" className="p-4">
          Could not load shared drives. Check Google Workspace permissions and refresh.
        </p>
      )}
      {list.data?.pages.some((p) => p.incompleteSearch) && (
        <p role="alert" className="p-4">
          Google returned incomplete results.
        </p>
      )}
      {list.isSuccess && !list.hasNextPage && !entries.length && (
        <PageEmpty
          message={
            term
              ? 'No matches in loaded results.'
              : current
                ? 'This folder is empty.'
                : 'No shared drives.'
          }
          size="section"
        />
      )}
      <ul className="divide-y border-t empty:hidden">
        {entries.map((entry) => {
          const folder = !current || entry.mimeType === 'application/vnd.google-apps.folder'
          const icon = current ? (
            <GoogleIcon name={entry.name} mime={entry.mimeType} folder={folder} />
          ) : (
            <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary">
              <IconServer className="size-[19px]" />
            </span>
          )
          const style =
            'flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left font-bold wrap-anywhere hover:text-primary'
          return (
            <li
              key={entry.id}
              className="flex flex-wrap min-h-[61px] gap-x-2 items-center px-4 py-1 hover:bg-primary/5 focus-within:bg-primary/5"
            >
              {folder ? (
                <button className={style} onClick={() => navigate([...trail, entry])}>
                  {icon}
                  {entry.name}
                </button>
              ) : (
                <a className={style} target="_blank" rel="noreferrer" href={googleLink(entry.id)}>
                  {icon}
                  {entry.name}
                  <IconExternalLink className="size-4 shrink-0" />
                </a>
              )}
              {editable && (
                <AccessButton703
                  {...scope}
                  id={entry.id}
                  accountName={name}
                  itemName={entry.name}
                />
              )}
              {folder && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="core-action text-muted-foreground"
                  title={'Open ' + entry.name}
                  aria-label={'Open ' + entry.name}
                  onClick={() => navigate([...trail, entry])}
                >
                  <IconChevronRight />
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {list.hasNextPage && (
        <Button
          variant="outline"
          className="m-2 self-center"
          disabled={list.isFetching}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
        </Button>
      )}
    </>
  )
}
