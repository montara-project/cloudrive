import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconPencil, IconUserPlus } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import {
  floorSquares,
  formatGB,
  humanizeUserId,
  initialsFor,
  type RoomUsage,
} from './workspaces-parts'

export function InsideRoom({
  room,
  members,
  accounts,
  orphanCount,
  currentUserId,
  onRename,
  onInvite,
  onRemoveMember,
}: {
  room: RoomUsage
  members: Models.WorkspaceMember[]
  accounts: Models.StorageAccount[]
  orphanCount: number
  currentUserId?: string
  onRename: () => void
  onInvite: () => void
  onRemoveMember: (m: Models.WorkspaceMember) => void
}) {
  const updateRole = useMutation(queries.workspaces.members.update(room.workspace.id))
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_420px]">
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-nunito text-[17px] font-bold">Inside {room.workspace.name}</h3>
            <p className="text-xs text-muted-foreground">
              Opened{' '}
              {new Date(room.workspace.created_at).toLocaleDateString('en-US', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}{' '}
              ·{room.isCurrent ? ' you are here now' : ' switch to enter'}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-[34px] rounded-full px-3 text-xs font-bold"
              onClick={onRename}
            >
              <IconPencil className="size-3.5" aria-hidden="true" />
              Rename
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-[34px] rounded-full px-3 text-xs font-bold"
              onClick={onInvite}
            >
              <IconUserPlus className="size-3.5" aria-hidden="true" />
              Invite
            </Button>
          </div>
        </div>

        <div>
          <p className="font-geist-mono text-[11px] font-bold tracking-[0.8px] text-muted-foreground">
            WHAT FILLS THE {room.usedGB} GB
          </p>
          <div
            className="mt-2.5 grid grid-cols-10 gap-1 sm:grid-cols-[repeat(25,minmax(0,1fr))]"
            aria-hidden="true"
          >
            {floorSquares(room)
              .slice(0, 25)
              .map((sq, i) => (
                <span
                  key={i}
                  className={cn(
                    'aspect-square rounded-[3px]',
                    sq.filled
                      ? 'bg-primary'
                      : sq.partial > 0
                        ? 'bg-primary/40'
                        : 'border border-[#cbd5e1] bg-white dark:bg-card'
                  )}
                />
              ))}
          </div>
          <p className="mt-2 text-[11.5px] text-muted-foreground">
            `${formatGB(room.usedBytes)} used of ${formatGB(room.totalBytes)} reported by connected
            providers.`
          </p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <p className="font-geist-mono text-[11px] font-bold tracking-[0.8px] text-muted-foreground">
              {members.length} {members.length === 1 ? 'PERSON' : 'PEOPLE'}
            </p>
            {members.slice(0, 4).map((m) => (
              <div key={m.user_id} className="flex flex-wrap items-center gap-2.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-white">
                  {initialsFor(humanizeUserId(m.user_id))}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">
                  {m.user_id === currentUserId
                    ? `${humanizeUserId(m.user_id)} (you)`
                    : humanizeUserId(m.user_id)}
                </span>
                <span className="text-[11px] text-muted-foreground capitalize">{m.role}</span>
                <Select
                  value={m.role}
                  onValueChange={async (role) => {
                    try {
                      await updateRole.mutateAsync({
                        userId: m.user_id,
                        role,
                      })
                      toast.success('Role updated')
                    } catch (error) {
                      toastAxiosError(error)
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label={`Role for ${humanizeUserId(m.user_id)}`}
                    size="xs"
                    className="w-auto shrink-0 capitalize"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['admin', 'member', 'viewer'].map((r) => (
                      <SelectItem className="capitalize" key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {m.user_id !== currentUserId && (
                  <button
                    type="button"
                    aria-label={`Remove ${humanizeUserId(m.user_id)}`}
                    className="shrink-0 cursor-pointer text-[11px] font-bold text-[#c02626] hover:underline"
                    onClick={() => onRemoveMember(m)}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            {members.length === 0 && (
              <p className="text-xs text-muted-foreground">No members listed yet.</p>
            )}
            {members.length > 4 && (
              <p className="text-[12.5px] font-semibold text-primary">
                + {members.length - 4} more
              </p>
            )}
            <button
              type="button"
              className="w-fit cursor-pointer text-[12.5px] font-semibold text-primary hover:underline"
              onClick={onInvite}
            >
              Manage members — invite by user ID
            </button>
          </div>

          <div className="flex flex-col gap-2">
            <p className="font-geist-mono text-[11px] font-bold tracking-[0.8px] text-muted-foreground">
              WHERE THE FILES STAY
            </p>
            {accounts.length === 0 && (
              <p className="text-xs text-muted-foreground">
                No storage connected to this room yet.
              </p>
            )}
            {accounts.slice(0, 2).map((acct) => (
              <div
                key={acct.id}
                className="flex items-center gap-2.5 rounded-[10px] border border-border bg-white px-2.5 py-2 dark:bg-card"
              >
                <span className="h-6 w-1 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-bold">
                    {acct.display_name}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {acct.account_email ?? acct.external_account_id}
                  </span>
                </span>
              </div>
            ))}
            <p className="text-xs leading-relaxed text-muted-foreground">
              Cloudrive keeps no copies. Switching rooms only changes which files you see.
            </p>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-6 shadow-xs">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-nunito text-[17px] font-bold">{room.workspace.name} usage</h3>
          <p className="text-xs text-muted-foreground">
            `${formatGB(room.usedBytes)} used of ${formatGB(room.totalBytes)} across connected
            providers.`
          </p>
        </div>

        <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{
              width: `${room.totalGB > 0 ? Math.min(100, (room.usedGB / room.totalGB) * 100) : 0}%`,
            }}
          />
        </div>
        <p className="text-[12px] text-muted-foreground">
          {room.totalGB - room.usedGB} GB free of the reported quota. Growth forecasts need history
          the API doesn&apos;t keep yet.
        </p>

        <div className="flex flex-col gap-2 border-t border-border pt-3 opacity-70">
          <p className="flex items-center justify-between gap-3 rounded-[10px] border border-border bg-white px-3 py-2.5 text-xs font-bold dark:bg-card">
            Move the wall — quota is the provider&apos;s, not ours
            <span className="font-geist-mono text-[10px] text-muted-foreground">NOT AVAILABLE</span>
          </p>
          <p className="flex items-center justify-between gap-3 rounded-[10px] border border-border bg-white px-3 py-2.5 text-xs font-bold dark:bg-card">
            Add from unassigned storage
            <span className="font-geist-mono text-[10px] text-muted-foreground">
              {orphanCount} ACCOUNT{orphanCount === 1 ? '' : 'S'}
            </span>
          </p>
        </div>
      </section>
    </div>
  )
}
