import { SimpleDialog } from '@cloudrive/shared/block'
import { axiosErrorMessage, formatBytes } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import type {
  CleanupAction,
  CleanupItem,
  CleanupKeep,
  CleanupResult,
} from '@/lib/api/dtos/manager-cleanup'

import { cleanupKey } from '@/lib/api/queries/manager-cleanup'
import { managerCleanup } from '@/lib/api/services/manager-cleanup'

import { itemKey, runBatches } from './cleanup-model'
import { ConfirmDialog } from './confirm-dialog'
import { count } from './parts'

const text = {
  trash: {
    title: 'Move to Trash?',
    done: 'moved to Trash',
    confirm: 'Move to Trash',
    help: 'You can restore these items. They keep using space until the Trash is emptied.',
  },
  restore: {
    title: 'Restore from Trash?',
    done: 'restored',
    confirm: 'Restore',
    help: 'These items return to their original folders.',
  },
  delete: {
    title: 'Delete permanently?',
    done: 'deleted permanently',
    confirm: 'Delete permanently',
    help: 'These files are gone for everyone and cannot be recovered.',
  },
} satisfies Record<CleanupAction, object>

export default function CleanupReview({
  wsId,
  action,
  category,
  targets,
  close,
  finished,
}: {
  wsId: string
  action: CleanupAction
  category: string
  targets: { item: CleanupItem; keep?: CleanupKeep }[]
  close: () => void
  finished: () => void
}) {
  const client = useQueryClient()
  // Results refresh the list behind the dialog, so keep exactly what was reviewed.
  const [reviewed] = useState(targets)
  const [sent, setSent] = useState(0)
  const [results, setResults] = useState<CleanupResult[]>()
  const run = useMutation({
    retry: false,
    mutationFn: () =>
      runBatches(
        reviewed.map(({ item, keep }) => ({
          account_id: item.account_id,
          file_id: item.file_id,
          version: item.version,
          keep,
        })),
        (batch) =>
          action === 'delete'
            ? managerCleanup.remove(wsId, batch)
            : managerCleanup.act(wsId, action, category, batch),
        axiosErrorMessage,
        setSent
      ),
    onSuccess: (list) => {
      setResults(list)
      finished()
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: cleanupKey(wsId) })
      void client.invalidateQueries({ queryKey: ['drive', wsId] })
      void client.invalidateQueries({ queryKey: ['s3/recent-files', wsId] })
    },
  })
  const copy = text[action]
  const names = new Map(reviewed.map(({ item }) => [itemKey(item), item.name]))
  const items = reviewed.map(({ item }) => item)
  const exposed = items.filter((item) => item.shared || item.public_link).length
  const pooled = items.filter((item) => item.in_pool).length
  if (results) {
    const failed = results.filter((result) => !result.ok)
    return (
      <SimpleDialog
        open
        onOpenChange={(open) => !open && close()}
        title={failed.length ? 'Finished with problems' : 'Finished'}
        description={`${count(results.length - failed.length, 'item')} ${copy.done}.`}
      >
        <div className="space-y-4">
          {failed.length > 0 && (
            <div role="alert" className="space-y-2">
              <p>{count(failed.length, 'item')} not confirmed:</p>
              <ul className="scrollbar-seamless max-h-60 divide-y overflow-y-auto rounded-[11px] border border-border">
                {failed.map((result) => (
                  <li key={itemKey(result)} className="p-2 wrap-anywhere">
                    <p className="font-medium">{names.get(itemKey(result))}</p>
                    <p className="text-xs">{result.error || 'The change was not made.'}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex justify-end">
            <Button
              type="button"
              variant="primary"
              className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]"
              onClick={close}
            >
              Close
            </Button>
          </div>
        </div>
      </SimpleDialog>
    )
  }
  return (
    <ConfirmDialog
      title={copy.title}
      description={copy.help}
      phrase={action === 'delete' ? 'DELETE PERMANENTLY' : undefined}
      confirmText={`${copy.confirm} (${items.length})`}
      destructive={action !== 'restore'}
      pending={run.isPending}
      close={close}
      onConfirm={() => run.mutate()}
    >
      <p className="font-medium">
        {count(items.length, 'item')},{' '}
        {formatBytes(items.reduce((sum, item) => sum + (item.size ?? 0), 0))}
      </p>
      {action !== 'restore' && exposed > 0 && (
        <p role="alert">{count(exposed, 'item')} shared with other people, who will lose access.</p>
      )}
      {action !== 'restore' && pooled > 0 && (
        <p role="alert">{count(pooled, 'item')} used by a virtual drive.</p>
      )}
      <ul className="scrollbar-seamless max-h-52 divide-y overflow-y-auto rounded-[11px] border border-border">
        {items.map((item) => (
          <li key={itemKey(item)} className="p-2">
            <p className="font-medium wrap-anywhere">{item.name}</p>
            <p className="text-xs text-muted-foreground wrap-anywhere">
              {item.kind === 'folder' ? 'Empty folder' : formatBytes(item.size)} ·{' '}
              {item.account_name}
              {item.key && ` · ${item.key}`}
            </p>
          </li>
        ))}
      </ul>
      {run.isPending && items.length > 25 && (
        <p role="status">
          {sent} of {items.length} finished
        </p>
      )}
    </ConfirmDialog>
  )
}
