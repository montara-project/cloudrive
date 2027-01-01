import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from '@cloudrive/shared/ui'
import { IconUsers } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import {
  Ban,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Ellipsis,
  Info,
  ListFilter,
  Mail,
  Search,
  UserMinus,
  UsersRound,
} from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { PageEmpty } from '@/components/block/common/page-status'
import { queries } from '@/lib/api/queries'

import { filterInvitations, filterMembers, invitationStatus, organizationDate } from './directory'

type Member = Models.OrganizationMember
type Invitation = Models.OrganizationInvitation
type Props = {
  orgId: string
  userId?: string
  manage: boolean
  members: Member[]
  invitations: Invitation[]
  loading: boolean
  retry?: () => void
}
const colors = [
  'bg-[#deefff] text-[#0062ab]',
  'bg-[#e0f5ed] text-[#00664e]',
  'bg-[#efe6ff] text-[#6942b4]',
  'bg-[#ffebdf] text-[#994200]',
  'bg-[#fde4ef] text-[#a6214c]',
]
const roles = ['owner', 'admin', 'member']
const statuses = ['pending', 'accepted', 'rejected', 'revoked', 'expired']
const pageSize = 25
const box =
  'h-[38px] rounded-[9px] border-border bg-background text-[14px] font-bold shadow-none max-sm:h-11'
const rowStyle =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-y-2 px-4 py-4 text-[14.5px] @3xl:px-[20px] @3xl:py-2'
const memberStyle =
  rowStyle +
  ' min-h-[62px] @3xl:grid-cols-[minmax(0,350fr)_minmax(0,267fr)_minmax(130px,232fr)_minmax(100px,202fr)_49px]'
const inviteStyle =
  rowStyle +
  ' min-h-[65px] @3xl:grid-cols-[minmax(0,336fr)_minmax(75px,135fr)_minmax(107px,165fr)_minmax(100px,180fr)_minmax(100px,185fr)_99px]'
const heading =
  'hidden min-h-[44px] bg-[#f6f9fc] text-[14px] font-extrabold text-muted-foreground @3xl:grid dark:bg-muted'

async function copyEmail(email: string) {
  try {
    await navigator.clipboard.writeText(email)
    toast.success('Email copied')
  } catch {
    toast.error('Could not copy. Select the email and copy it manually.')
  }
}

export default function OrganizationDirectory(props: Props) {
  const { orgId, userId, manage, members, invitations, loading, retry } = props
  const [view, setView] = useQueryState('view')
  const invites = manage && view === 'invitations'
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [target, setTarget] = useState<Member | Invitation>()
  const update = useMutation(queries.organizations.members.update(orgId))
  const remove = useMutation(queries.organizations.members.remove(orgId))
  const revoke = useMutation(queries.organizations.invitations.delete(orgId))
  const matches = invites
    ? filterInvitations(invitations, q, filter)
    : filterMembers(members, q, filter)
  const total = matches.length
  const pages = Math.ceil(total / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  const rows = matches.slice(current * pageSize, (current + 1) * pageSize)
  const searchLabel = invites ? 'Search by email' : 'Search by name or email'
  const filterLabel = invites ? 'All statuses' : 'All roles'
  const reset = () => {
    setFilter('all')
    setQ('')
    setPage(0)
  }
  const revoking = target && 'expires_at' in target
  return (
    <section aria-label={invites ? 'Organization invitations' : 'Organization members'}>
      <div className="mb-[18px] flex flex-col gap-3 @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:border-b">
        <div className="border-b @3xl:border-0">
          <nav
            aria-label="Organization directory"
            className="-mb-px flex min-w-0 flex-wrap items-end gap-x-[20px] @lg:gap-x-[30px]"
          >
            {(
              [
                ['Members', UsersRound, members.length],
                ['Invitations', Mail, invitations.length],
              ] as const
            ).map(([label, Icon, count], i) => {
              if (i && !manage) return null
              const active = invites === Boolean(i)
              return (
                <button
                  type="button"
                  key={label}
                  aria-pressed={active}
                  className="flex h-[55px] items-center gap-[7px] border-b-2 border-transparent text-[14px] font-extrabold text-muted-foreground hover:text-primary aria-pressed:border-[#0078d4] aria-pressed:text-primary @sm:text-[15px]"
                  onClick={() => {
                    if (active) return
                    reset()
                    void setView(i ? 'invitations' : null)
                  }}
                >
                  <Icon size={17} />
                  {label}
                  <span
                    className={cn(
                      'inline-grid h-[24px] min-w-[24px] place-items-center rounded-md px-1 text-[13px]',
                      active ? 'bg-[#e4f2ff] dark:bg-primary/10' : 'bg-[#eef3fa] dark:bg-muted'
                    )}
                  >
                    {i && (loading || retry) ? '—' : count}
                  </span>
                </button>
              )
            })}
          </nav>
        </div>
        <div className="flex flex-wrap gap-[10px] @3xl:flex-nowrap">
          <div className="relative min-w-0 grow basis-[210px] @3xl:w-[265px] @3xl:flex-none">
            <Search
              size={16}
              className="pointer-events-none absolute top-1/2 left-[14px] -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label={searchLabel}
              className={cn(
                box,
                'w-full pl-[40px] text-[14px]! font-semibold placeholder:text-muted-foreground max-sm:text-[16px]!'
              )}
              placeholder={searchLabel}
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setPage(0)
              }}
            />
          </div>
          <Select
            value={filter}
            onValueChange={(value) => {
              setFilter(value)
              setPage(0)
            }}
          >
            <SelectTrigger
              aria-label={invites ? 'Invitation status' : 'Organization role filter'}
              className={cn(
                box,
                'w-auto grow @3xl:grow-0',
                invites ? 'min-w-[150px] @3xl:w-[150px]' : 'min-w-[127px] @3xl:w-[127px]'
              )}
            >
              <ListFilter size={16} />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{filterLabel}</SelectItem>
              {(invites ? statuses : roles).map((value) => (
                <SelectItem key={value} value={value} className="capitalize">
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {invites && loading ? (
        <Skeleton className="h-44" />
      ) : invites && retry ? (
        <p role="alert">
          Could not load invitations.{' '}
          <button className="text-primary" onClick={retry}>
            Retry
          </button>
        </p>
      ) : (
        <div className="divide-y overflow-hidden rounded-[14px] ring-1 ring-border ring-inset">
          <div aria-hidden className={cn(invites ? inviteStyle : memberStyle, heading)}>
            {(invites
              ? ['Email', 'Role', 'Status', 'Invited', 'Expires']
              : ['Member', 'Email', 'Organization role', 'Joined']
            ).map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          {!total && (
            <PageEmpty
              icon={IconUsers}
              message={
                q || filter !== 'all'
                  ? 'No matches.'
                  : invites
                    ? 'No invitations yet.'
                    : 'No members yet.'
              }
              size="section"
            >
              {(q || filter !== 'all') && (
                <button className="font-bold text-primary" onClick={reset}>
                  Reset filters
                </button>
              )}
            </PageEmpty>
          )}
          {rows.map((item, index) => {
            if ('expires_at' in item) {
              const status = invitationStatus(item)
              const pending = status === 'pending'
              const Icon = pending ? Clock : status === 'accepted' ? CheckCircle : Ban
              return (
                <article key={item.id} className={inviteStyle}>
                  <div className="col-span-full flex items-center gap-[13px] pr-3 font-bold @3xl:col-auto">
                    <Mail size={18} className="shrink-0 text-muted-foreground" />
                    {item.email}
                  </div>
                  <span className="font-bold capitalize">{item.role}</span>
                  <span
                    className={cn(
                      'inline-flex w-fit items-center gap-1.5 rounded-lg px-[10px] py-[4px] text-[13px] font-extrabold capitalize',
                      pending
                        ? 'bg-[#fff5df] text-[#955000] dark:bg-amber-950 dark:text-amber-200'
                        : status === 'accepted'
                          ? 'bg-[#e7f8ef] text-[#00784a] dark:bg-green-950 dark:text-green-200'
                          : 'bg-muted text-muted-foreground'
                    )}
                  >
                    <Icon size={14} />
                    {status}
                  </span>
                  <time
                    className="col-span-full text-muted-foreground @3xl:col-auto"
                    dateTime={item.created_at}
                  >
                    <span className="@3xl:hidden">Invited </span>
                    {organizationDate(item.created_at)}
                  </time>
                  <time className="text-muted-foreground" dateTime={item.expires_at}>
                    <span className="@3xl:hidden">Expires </span>
                    {organizationDate(item.expires_at)}
                  </time>
                  {pending && (
                    <button
                      className="flex min-h-10 items-center justify-self-end gap-1.5 font-bold text-destructive hover:underline"
                      aria-label={'Revoke invitation for ' + item.email}
                      onClick={() => setTarget(item)}
                    >
                      <Ban size={15} />
                      Revoke
                    </button>
                  )}
                </article>
              )
            }
            const self = item.user_id === userId
            const owner = item.role === 'owner'
            const editable = manage && !owner
            const name = item.display_name?.trim() || 'Organization member'
            const email = item.email?.trim() || ''
            const initials = name
              .split(/\s+/)
              .slice(0, 2)
              .map((word) => Array.from(word)[0])
              .join('')
              .toUpperCase()
            return (
              <article className={cn(memberStyle, 'group')} key={item.id}>
                <div className="flex min-w-0 items-center gap-[12px] pr-3">
                  <span
                    aria-hidden
                    className={cn(
                      'grid size-[36px] shrink-0 place-items-center rounded-full text-[13.5px] font-extrabold',
                      colors[(current * pageSize + index) % colors.length]
                    )}
                  >
                    {initials}
                  </span>
                  <span className="font-bold">{name}</span>
                  {self && (
                    <span className="rounded-md bg-[#e4f2ff] px-[8px] py-[2px] text-[12px] font-extrabold text-[#0064b6] dark:bg-primary/10 dark:text-primary">
                      You
                    </span>
                  )}
                </div>
                <div className="col-span-full flex min-w-0 items-center gap-2 pr-3 text-muted-foreground @3xl:col-auto">
                  <span title={email || undefined} className="min-w-0 select-all @3xl:truncate">
                    {email || '—'}
                  </span>
                  {email && (
                    <button
                      type="button"
                      title="Copy email"
                      aria-label={'Copy email for ' + name}
                      onClick={() => void copyEmail(email)}
                      className="grid size-9 shrink-0 place-items-center rounded-md text-primary hover:bg-[#e4f2ff] focus-visible:bg-[#e4f2ff] @3xl:size-7 dark:hover:bg-primary/10 @3xl:[@media(hover:hover)]:opacity-0 @3xl:[@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100!"
                    >
                      <Copy size={15} />
                    </button>
                  )}
                </div>
                {editable ? (
                  <Select
                    value={item.role}
                    disabled={update.isPending}
                    onValueChange={(role) =>
                      update.mutate(
                        { userId: item.user_id, role },
                        {
                          onSuccess: () => toast.success('Role updated'),
                          onError: (err) => toastAxiosError(err),
                        }
                      )
                    }
                  >
                    <SelectTrigger
                      aria-label={'Organization role for ' + name}
                      className="h-11 w-[126px] rounded-[8px] border-border text-[14px] font-bold capitalize shadow-none @3xl:h-[35px]"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="member">Member</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="flex items-center gap-[8px] font-extrabold capitalize">
                    {owner && <Crown size={17} className="text-[#a85e00] dark:text-amber-300" />}
                    {item.role}
                  </span>
                )}
                <time
                  className="text-[14px] text-muted-foreground @max-sm:col-span-full"
                  dateTime={item.created_at}
                >
                  <span className="@3xl:hidden">Joined </span>
                  {organizationDate(item.created_at)}
                </time>
                {editable && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="col-start-2 row-start-1 size-10 justify-self-end rounded-lg text-muted-foreground @3xl:col-auto @3xl:row-auto"
                        aria-label={'Member actions for ' + name}
                      >
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="rounded-xl p-1.5 font-nunito">
                      <DropdownMenuItem disabled={!email} onClick={() => void copyEmail(email)}>
                        <Copy />
                        Copy email
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onClick={() => setTarget(item)}>
                        <UserMinus />
                        Remove member
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </article>
            )
          })}
          {pages > 1 && (
            <div className="flex flex-wrap items-center justify-end gap-3 px-4 py-2 text-sm text-muted-foreground">
              <span className="mr-auto">
                Page {current + 1} of {pages}
              </span>
              <Button
                aria-label="Previous page"
                variant="ghost"
                size="xs"
                mode="icon"
                className="max-sm:size-8"
                disabled={!current}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <Button
                aria-label="Next page"
                variant="ghost"
                size="xs"
                mode="icon"
                className="max-sm:size-8"
                disabled={current + 1 >= pages}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}
      {invites && (
        <p className="mt-[18px] flex items-start gap-[10px] text-[14.5px] text-muted-foreground">
          <Info size={16} className="mt-0.5 shrink-0" />
          Only the invited email address can accept a link. Invitations expire after seven days.
        </p>
      )}
      {manage && target && (
        <SimpleAlertDialog
          open
          onOpenChange={(open) => {
            if (!open) setTarget(undefined)
          }}
          title={revoking ? 'Revoke invitation' : 'Remove member'}
          description={
            revoking
              ? 'Revoke the invitation for ' + target.email + '?'
              : 'Remove ' +
                (target.display_name || target.email || target.user_id) +
                ' from the organization? The S3 access keys they made stop working.'
          }
          confirmText={revoking ? 'Revoke' : 'Remove'}
          onConfirm={async () => {
            try {
              if (revoking) await revoke.mutateAsync(target.id)
              else await remove.mutateAsync(target.user_id)
              toast.success(revoking ? 'Invitation revoked' : 'Member removed')
              setTarget(undefined)
            } catch (error) {
              toastAxiosError(error)
            }
          }}
        />
      )}
    </section>
  )
}
