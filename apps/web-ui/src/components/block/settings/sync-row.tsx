import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { Button } from '@cloudrive/shared/ui'
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import type { SyncAccount } from '@/hooks/use-sync-monitor'
import type { SyncAction } from '@/lib/api/services/sync'
import type { SourceProgress } from '@/lib/api/services/types/s3'

import { useSyncControl } from '@/lib/api/queries/sync'
import { originLabel } from '@/lib/category-sources'

import { availableActions, statuses } from './sync-model'

const labels = {
  sync: 'Sync now',
  retry: 'Retry',
  pause: 'Pause',
  resume: 'Resume',
  reindex: 'Reindex',
}
const colors = {
  indexed: 'text-emerald-700 dark:text-emerald-400',
  failed: 'text-destructive',
  warning: 'text-orange-700 dark:text-orange-400',
  indexing: 'text-primary',
  queued: 'text-muted-foreground',
  paused: 'text-muted-foreground',
}

export function Timestamp({ value }: { value?: string }) {
  return (
    <time className="text-xs text-muted-foreground" dateTime={value}>
      {value ? new Date(value).toLocaleString() : 'Never'}
    </time>
  )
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
  const Chevron = open ? IconChevronDown : IconChevronRight
  return (
    <tbody data-sync-account={item.account_id} className="border-t">
      <tr>
        <td className="p-3">
          <button
            className="flex w-full items-center gap-2 text-left"
            aria-expanded={open}
            aria-label={`Details for ${name}`}
            onClick={() => setOpen(!open)}
          >
            <Chevron className="size-4 shrink-0" />
            <span className="min-w-0">
              <span className="block font-medium">{name}</span>
              <span className="text-xs text-muted-foreground capitalize">
                {item.provider_slug.replaceAll('_', ' ')}
              </span>
            </span>
          </button>
        </td>
        <td>
          <span className={`font-medium ${colors[item.status]}`}>{statuses[item.status]}</span>
          <div className="text-xs @md:hidden">{fileCount(item.files)}</div>
        </td>
        <td className="hidden tabular-nums @md:table-cell">{item.files.toLocaleString()}</td>
        <td className="hidden @2xl:table-cell">
          <Timestamp value={item.updated_at} />
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={4} className="col-span-full bg-muted/40 p-3">
            <div className="space-y-3">
              <div className="text-xs @2xl:hidden">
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
                {actions.length > 0 && (
                  <Controls
                    key={item.status === 'paused' ? 'paused' : 'active'}
                    item={item}
                    actions={actions}
                    wsId={wsId}
                    refresh={refresh}
                  />
                )}
                {!focused && (
                  <Link
                    to="/settings"
                    search={{
                      tab: 'sync',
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

function Controls({
  item,
  wsId,
  refresh,
  actions,
}: Pick<RowProps, 'item' | 'wsId' | 'refresh'> & { actions: SyncAction[] }) {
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
  return (
    <>
      {actions.map((action) => (
        <Button
          key={action}
          variant="outline"
          disabled={command.isPending}
          onClick={() => (action === 'reindex' ? setConfirm(true) : run(action))}
        >
          {labels[action]}
        </Button>
      ))}
      <SimpleAlertDialog
        title="Reindex account?"
        description={`Scan all sources in ${item.account_name || item.account_id} again? This may take a while. Your files will stay in storage.`}
        open={confirm}
        onOpenChange={setConfirm}
        variant="primary"
        confirmText="Start reindex"
        onConfirm={() => run('reindex')}
      />
    </>
  )
}
