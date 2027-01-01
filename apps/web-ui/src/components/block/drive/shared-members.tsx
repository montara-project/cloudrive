import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconArrowUp,
  IconCopy,
  IconDots,
  IconEye,
  IconShield,
  IconShieldCheck,
  IconUser,
  IconUserCog,
  IconUsers,
  IconSearch,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { format } from 'date-fns'
import { useState } from 'react'
import { toast } from 'sonner'

import type { WorkspaceMember } from '@/lib/api/models/member'

import { PageEmpty } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'

import { plural } from '../dashboard/dashboard-model'
import {
  Choice,
  Initials,
  listHeader,
  Pager,
  primaryButton,
  Search,
  SharedEmpty,
  SortMenu,
  usePage,
  useSharedSort,
} from './shared-controls'

export function ManageMembers({ wsId }: { wsId: string }) {
  return (
    <Button asChild className={primaryButton}>
      <Link to="/workspaces/$wsId" params={{ wsId }}>
        <IconUserCog />
        Manage members
      </Link>
    </Button>
  )
}

const roles = new Map([
  ['', 'All roles'],
  ['admin', 'Admin'],
  ['member', 'Member'],
  ['viewer', 'Viewer'],
])
const columns = 'grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_1.1fr_1fr_32px] gap-x-3'
function copyId(id: string) {
  if (!navigator.clipboard) {
    toast.error('Clipboard unavailable. Select and copy the user ID.')
    return
  }
  void navigator.clipboard.writeText(id).then(
    () => toast.success('User ID copied'),
    () => toast.error('Could not copy user ID')
  )
}

export function SharedMembers({
  members,
  wsId,
  workspace,
  canManage,
}: {
  members: WorkspaceMember[]
  wsId: string
  workspace: string
  canManage: boolean
}) {
  const { data } = useSession()
  const [query, search] = useState('')
  const [role, filter] = useState('')
  const sort = useSharedSort('created_at')
  const term = query.trim().toLowerCase()
  const rows = members
    .map((m) => {
      const me = m.user_id === data?.user.id
      const name =
        m.display_name ||
        (me && [data.user.first_name, data.user.last_name].filter(Boolean).join(' ')) ||
        'Member ' + m.user_id.slice(0, 8)
      return { ...m, me, name }
    })
    .filter(
      (m) =>
        (!role || m.role === role) &&
        (m.name.toLowerCase().includes(term) || m.user_id.toLowerCase().includes(term))
    )
    .sort((a, b) => {
      const field = sort.field as 'name' | 'role' | 'created_at' | 'user_id'
      const diff =
        field === 'created_at'
          ? Date.parse(a.created_at) - Date.parse(b.created_at)
          : a[field].localeCompare(b[field])
      return (sort.asc ? diff : -diff) || a.user_id.localeCompare(b.user_id)
    })
  const page = usePage(rows.length, 12)
  const Arrow = sort.asc ? IconArrowUp : IconArrowDown
  if (!members.length)
    return (
      <SharedEmpty
        icon={IconUsers}
        title="No members listed"
        description={
          canManage
            ? 'Add teammates to ' +
              workspace +
              ' in Workspace settings. You can assign each person an Admin, Member or Viewer role.'
            : 'Ask a workspace admin to add teammates to ' + workspace + '.'
        }
      >
        {canManage && <ManageMembers wsId={wsId} />}
      </SharedEmpty>
    )
  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <Search
          label="Search by name or user ID"
          className="basis-96 grow max-w-96 @max-[42rem]:basis-full @max-[42rem]:max-w-none"
          value={query}
          change={(v) => {
            search(v)
            page.set(0)
          }}
        />
        <Choice
          label="Workspace role"
          icon={IconShield}
          options={roles}
          value={role}
          change={(v) => {
            filter(v)
            page.set(0)
          }}
        />
        <span className="ml-auto text-muted-foreground font-semibold @min-[45rem]:border-r @min-[45rem]:pr-3 @max-[30rem]:order-last">
          {plural(rows.length, 'member')}
        </span>
        <SortMenu
          sort={sort}
          options={{
            created_at: 'Date joined',
            name: 'Member',
            role: 'Workspace role',
            user_id: 'User ID',
          }}
        />
      </div>
      <div className="rounded-[15px] border">
        <div className={cn(listHeader, columns, 'hidden @min-[46rem]:grid rounded-t-[14px]')}>
          {Object.entries({
            name: 'Member',
            user_id: 'User ID',
            role: 'Workspace role',
            created_at: 'Date joined',
          }).map(([field, label]) => (
            <button
              key={field}
              className="flex items-center gap-2 hover:text-primary"
              onClick={() => sort.change(field)}
            >
              {label}
              {field === sort.field && (
                <Arrow
                  className="size-4 text-primary"
                  aria-label={sort.asc ? 'Ascending' : 'Descending'}
                />
              )}
            </button>
          ))}
        </div>
        <ul className="divide-y @min-[46rem]:border-t">
          {rows.slice(page.start, page.end).map((m) => {
            const Icon =
              m.role === 'admin' ? IconShieldCheck : m.role === 'member' ? IconUser : IconEye
            return (
              <li
                key={m.id}
                className={cn(
                  columns,
                  'group grid min-h-14 items-center px-4 py-1.5 hover:bg-primary/5 focus-within:bg-primary/5 @max-[46rem]:grid-cols-[minmax(0,1fr)_auto] @max-[46rem]:gap-y-1 @max-[46rem]:p-3'
                )}
              >
                <div className="flex items-center gap-3 font-bold wrap-anywhere">
                  <Initials name={m.name} />
                  {m.name}
                  {m.me && (
                    <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs text-primary">
                      You
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 text-muted-foreground @max-[46rem]:col-span-2">
                  <span
                    className="min-w-0 truncate select-all group-focus-within:whitespace-normal group-focus-within:wrap-anywhere"
                    title={m.user_id}
                  >
                    {m.user_id}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="core-action shrink-0 text-primary pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                    aria-label={'Copy user ID for ' + m.name}
                    title={'Copy ' + m.user_id}
                    onClick={() => copyId(m.user_id)}
                  >
                    <IconCopy />
                  </Button>
                </div>
                <span
                  className={cn(
                    'inline-flex items-center justify-self-start gap-1.5 rounded-md px-2 py-1 text-[13px] font-bold',
                    m.role === 'admin'
                      ? 'bg-primary/10 text-primary'
                      : m.role === 'member'
                        ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground'
                  )}
                >
                  <Icon className="size-3.5" />
                  {roles.get(m.role) ?? m.role}
                </span>
                <time
                  className="text-muted-foreground tabular-nums @max-[46rem]:col-span-2"
                  dateTime={m.created_at}
                  title={new Date(m.created_at).toLocaleString()}
                >
                  <span className="@min-[46rem]:hidden">Joined </span>
                  {format(m.created_at, 'MMM d, yyyy')}
                </time>
                <div className="@max-[46rem]:col-start-2 @max-[46rem]:row-start-1">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="core-action text-muted-foreground"
                        aria-label={'Actions for ' + m.name}
                        title={'Actions for ' + m.name}
                      >
                        <IconDots />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => copyId(m.user_id)}>
                        Copy user ID
                      </DropdownMenuItem>
                      {canManage && (
                        <DropdownMenuItem asChild>
                          <Link to="/workspaces/$wsId" params={{ wsId }}>
                            Manage members
                          </Link>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            )
          })}
        </ul>
        {rows.length ? (
          <Pager page={page} total={rows.length} label="members" />
        ) : (
          <PageEmpty icon={IconSearch} message="No members match these filters." size="section" />
        )}
      </div>
    </>
  )
}
