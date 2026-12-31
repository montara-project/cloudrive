import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { Button } from '@cloudrive/shared/ui'
import {
  IconChevronDown,
  IconChevronRight,
  IconAlertCircle,
  IconRefresh,
  IconPlayerPause,
  IconPlayerPlay,
  IconRotateClockwise,
  IconCircleCheck,
  IconCirclePause,
  IconClock,
} from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import type { SyncAccount } from '@/hooks/use-sync-monitor'
import type { SyncAction } from '@/lib/api/services/sync'
import type { SourceProgress } from '@/lib/api/services/types/s3'

import { useSyncControl } from '@/lib/api/queries/sync'
import { originLabel } from '@/lib/category-sources'

import { ProviderLogo } from '../manager/manager-account'
import { connectionProviders } from '../storage/connection-providers'
import { availableActions, statuses } from './sync-model'
import { Timestamp } from './timestamp'

const labels = {
  sync: 'Sync now',
  retry: 'Retry',
  pause: 'Pause',
  resume: 'Resume',
  reindex: 'Reindex',
}
const icons = {
  indexed: IconCircleCheck,
  failed: IconAlertCircle,
  warning: IconAlertCircle,
  indexing: IconRefresh,
  paused: IconCirclePause,
  queued: IconClock,
}
const controls = {
  sync: IconRefresh,
  retry: IconRotateClockwise,
  pause: IconPlayerPause,
  resume: IconPlayerPlay,
  reindex: IconRefresh,
}
export const colors = {
  indexed: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  failed: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  warning: 'bg-orange-500/10 text-orange-700 dark:text-orange-400',
  indexing: 'bg-sky-500/10 text-primary',
  queued: 'bg-slate-400/15 text-muted-foreground',
  paused: 'bg-slate-400/15 text-muted-foreground',
}

function fileCount(count: number) {
  return count.toLocaleString() + (count === 1 ? ' file' : ' files')
}

type RowProps = {
  item: SyncAccount
  orgId: string
  wsId: string
  focused: boolean
  refresh: () => void
  canManage: boolean
  sources: SourceProgress[]
}

export function AccountRow({ item, orgId, wsId, focused, refresh, canManage, sources }: RowProps) {
  const [open, setOpen] = useState(focused)
  const name = item.account_name || item.account_id
  const actions = availableActions(item.status, canManage)
  const [confirm, setConfirm] = useState(false)
  const command = useSyncControl(wsId)
  const run = (action: SyncAction) =>
    command.mutate(
      { account_id: item.account_id, action },
      {
        onSuccess: () => toast.success(`${labels[action]} request accepted`),
        onError: () =>
          toast.error(
            `Could not apply “${labels[action]}”. Check your permissions and account status.`
          ),
        onSettled: refresh,
      }
    )
  const primary = item.status === 'indexing' || item.status === 'queued' ? 'pause' : actions[0]
  const Status = icons[item.status]
  const Action = controls[primary]
  const Chevron = open ? IconChevronDown : IconChevronRight
  return (
    <tbody data-sync-account={item.account_id} className="border-t">
      <tr className="min-h-[60px] max-md:py-2 hover:bg-muted/50">
        <td className="px-3 py-1.5 @2xl:px-5">
          <button
            className="flex min-h-10 w-full cursor-pointer items-center gap-2 text-left"
            aria-expanded={open}
            aria-label={`Details for ${name}`}
            onClick={() => setOpen(!open)}
          >
            <Chevron className="size-4 shrink-0" />
            <ProviderLogo slug={item.provider_slug} />
            <span className="min-w-0">
              <span className="block truncate font-bold">{name}</span>
              <span className="block truncate text-[13px] text-muted-foreground capitalize">
                {connectionProviders.get(item.provider_slug)?.name ??
                  item.provider_slug.replaceAll('_', ' ')}
              </span>
            </span>
          </button>
        </td>
        <td>
          <span
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] font-extrabold ${colors[item.status]}`}
          >
            <Status size={15} />
            {statuses[item.status]}
          </span>
          <div className="text-xs @min-[600px]:hidden">{fileCount(item.files)}</div>
        </td>
        <td className="hidden font-bold tabular-nums @min-[600px]:table-cell">
          {item.files.toLocaleString()}
        </td>
        <td className="hidden @min-[768px]:table-cell">
          <Timestamp value={item.updated_at} />
        </td>
        <td className="pr-3 text-right @max-[510px]:col-span-full">
          {canManage && (
            <Button
              variant="ghost"
              className="h-10 px-2 font-extrabold text-primary hover:text-primary max-md:h-11"
              disabled={command.isPending}
              onClick={() => run(primary)}
            >
              <Action />
              {labels[primary]}
            </Button>
          )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5} className="col-span-full bg-muted/40 p-3">
            <div className="space-y-3">
              <div className="text-xs @min-[768px]:hidden">
                Last updated · <Timestamp value={item.updated_at} />
              </div>
              {item.failure && <p>Issue · {item.failure.replaceAll('_', ' ')}</p>}
              <h3 className="font-semibold">Sources</h3>
              {sources.length ? (
                <ul className="divide-y">
                  {sources.map((source) => (
                    <li
                      key={JSON.stringify([source.source, source.drive_id])}
                      className="flex flex-wrap justify-between gap-2 py-2"
                    >
                      <span>
                        {originLabel(source) || 'Storage'} · {fileCount(source.files)}
                      </span>
                      <span>
                        {item.status === 'paused'
                          ? 'Paused'
                          : source.failure
                            ? source.failure.replaceAll('_', ' ')
                            : source.indexing
                              ? 'Indexing'
                              : source.indexed
                                ? 'Indexed'
                                : 'Queued'}{' '}
                        · <Timestamp value={source.updated_at} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">No source details yet.</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {actions
                  .filter((a) => a !== primary)
                  .map((action) => (
                    <Button
                      key={action}
                      variant="outline"
                      disabled={command.isPending}
                      onClick={() => (action === 'reindex' ? setConfirm(true) : run(action))}
                    >
                      {labels[action]}
                    </Button>
                  ))}
                {canManage && (
                  <SimpleAlertDialog
                    title="Reindex account?"
                    description={`Scan all sources in ${name} again? This may take a while. Your files will stay in storage.`}
                    open={confirm}
                    onOpenChange={setConfirm}
                    variant="primary"
                    confirmText="Start reindex"
                    onConfirm={() => run('reindex')}
                  />
                )}
                {!focused && (
                  <Link
                    to="/settings/sync"
                    search={{
                      org: orgId,
                      ws: wsId,
                      account: item.account_id,
                    }}
                    className="ml-auto font-medium text-primary underline"
                  >
                    View activity
                  </Link>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </tbody>
  )
}
