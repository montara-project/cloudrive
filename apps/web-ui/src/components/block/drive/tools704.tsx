import { formatBytes } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@cloudrive/shared/ui'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState, useRef, useEffect } from 'react'
import { toast } from 'sonner'

import type { Revision704, ToolFile, Restore704 } from '@/lib/api/services/tools704'
import type { DriveEntry } from '@/lib/api/services/types/s3'

import { queries704, invalidate704 } from '@/lib/api/queries/tools704'

type Props = {
  wsId: string
  entry: Pick<DriveEntry, 'account_id' | 'id' | 'name'>
  editable: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}
export function Tools704(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-24px)] overflow-y-auto rounded-xl p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Google Drive tools</DialogTitle>
          <DialogDescription className="break-all">{props.entry.name}</DialogDescription>
        </DialogHeader>
        {props.open && <Details key={props.entry.account_id + ':' + props.entry.id} {...props} />}
      </DialogContent>
    </Dialog>
  )
}
const editors = new Map([
  ['application/vnd.google-apps.document', { title: 'Docs', path: 'document', formats: ['docx'] }],
  [
    'application/vnd.google-apps.spreadsheet',
    { title: 'Sheets', path: 'spreadsheets', formats: ['xlsx', 'csv'] },
  ],
  [
    'application/vnd.google-apps.presentation',
    { title: 'Slides', path: 'presentation', formats: ['pptx'] },
  ],
])
function Details({ wsId, entry, editable }: Props) {
  const api = queries704(wsId, entry.account_id)
  const item = useQuery(api.item(entry.id))
  const download = useMutation(api.download(entry.id))
  const [tab, setTab] = useState<'activity' | 'revisions'>()
  if (item.isPending) return <BusyLabel>Checking Google Drive permissions…</BusyLabel>
  if (!item.data || item.isError)
    return (
      <p role="alert">
        Unable to verify this item. Check its location and reconnect Google Drive in Storage if
        access expired.
      </p>
    )
  const file = item.data
  const editor = editors.get(file.mimeType)
  const id = encodeURIComponent(file.id)
  const href = editor
    ? 'https://docs.google.com/' + editor.path + '/d/' + id + '/edit'
    : 'https://drive.google.com/open?id=' + id
  const canRead = file.capabilities.canReadRevisions && !file.mimeType.endsWith('.folder')
  function save(format: string) {
    download.mutate(format, {
      onSuccess: (blob) => {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = file.name.replace(/[\\/]/g, '_') + '.' + format
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      },
    })
  }
  return (
    <div className="grid min-w-0 gap-4 text-sm">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" asChild>
          <a href={href} target="_blank" rel="noopener noreferrer">
            Open in Google {editor?.title ?? 'Drive'}
          </a>
        </Button>
        {editor &&
          file.capabilities.canDownload &&
          editor.formats.map((format) => (
            <Button
              key={format}
              size="sm"
              variant="outline"
              disabled={download.isPending}
              onClick={() => save(format)}
            >
              {download.isPending && download.variables === format ? (
                <BusyLabel>Exporting…</BusyLabel>
              ) : (
                'Export ' + format.toUpperCase()
              )}
            </Button>
          ))}
      </div>
      {editor && (
        <p className="text-muted-foreground">
          Google opens with your browser account.{' '}
          {file.capabilities.canDownload
            ? 'Exports are limited to 10 MB.'
            : 'Export is restricted.'}{' '}
          {editor.path === 'spreadsheets' && 'CSV includes the first sheet only.'}
        </p>
      )}
      {download.isError && (
        <p role="alert">Export failed. Check download permissions and Google’s 10 MB limit.</p>
      )}
      <div className="flex flex-wrap gap-2 border-t pt-3">
        {canRead && (
          <Button
            size="sm"
            variant="outline"
            aria-pressed={tab === 'revisions'}
            onClick={() => setTab('revisions')}
          >
            Version history
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          aria-pressed={tab === 'activity'}
          onClick={() => setTab('activity')}
        >
          Activity
        </Button>
      </div>
      {tab && <History key={tab} wsId={wsId} api={api} file={file} tab={tab} editable={editable} />}
    </div>
  )
}
function History({
  wsId,
  api,
  file,
  tab,
  editable,
}: {
  wsId: string
  api: ReturnType<typeof queries704>
  file: ToolFile
  tab: 'activity' | 'revisions'
  editable: boolean
}) {
  const history = useInfiniteQuery(api.pages(tab, { id: file.id }))
  const restore = useMutation(api.restore(file.id))
  const client = useQueryClient()
  const active = useQuery(api.active(file.id))
  const status = useQuery(api.status(active.data ?? ''))
  const cancelJob = useMutation(api.cancel())
  const job = status.data
  const running = !!active.data && !['done', 'failed', 'canceled'].includes(job?.state ?? '')
  useEffect(() => {
    if (isAxiosError(status.error) && status.error.response?.status === 404) {
      client.setQueryData(api.active(file.id).queryKey, '')
      toast.error('Restore status expired. Check Google Drive before trying again.')
    } else if (job && !running) {
      invalidate704(client, wsId)
      client.setQueryData(api.active(file.id).queryKey, '')
      if (job.state === 'done') toast.success('Version restored')
      else toast.error(job.message)
    }
  }, [job, running, client, wsId, api, file.id, status.error])
  const [choice, choose] = useState<Restore704>()
  const cancelButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (choice) cancelButton.current?.focus()
  }, [choice])
  const native = file.mimeType.startsWith('application/vnd.google-apps.')
  const revisions = history.data?.pages.flatMap((p) => p.revisions ?? []) ?? []
  const events = history.data?.pages.flatMap((p) => p.events ?? []) ?? []
  function select(rev: Revision704, copy: boolean) {
    choose({
      id: file.id,
      parent: file.parents?.[0] ?? '',
      copy,
      risk: !copy,
      revision: rev.id,
      head: file.headRevisionId ?? '',
      confirm: file.name,
      pin: !rev.keepForever,
    })
  }
  if (history.isPending) return <BusyLabel>Loading history…</BusyLabel>
  return (
    <div className="grid min-w-0 gap-3">
      {history.isError && (
        <p role="alert">
          {tab === 'activity'
            ? 'Activity unavailable. Ask the project administrator to check that the Drive Activity API is enabled. If permission is missing, the account manager can reconnect in Storage to grant read-only activity access.'
            : 'Google could not load versions. Check access and quota.'}
        </p>
      )}
      {tab === 'revisions' && (
        <p className="text-muted-foreground">
          {native
            ? 'Use version history in the Google editor to restore native files.'
            : 'Restore a matching file type as a new copy or, when available, as the current version.'}{' '}
          Google may omit older versions.
        </p>
      )}
      {running && (
        <div className="grid gap-2">
          {status.isError ? (
            <p role="alert">
              Status unavailable. Check Google Drive.{' '}
              <Button size="sm" onClick={() => void status.refetch()}>
                Retry status
              </Button>
            </p>
          ) : (
            <BusyLabel>
              {job?.state ?? 'Starting'} · {formatBytes(job?.bytes ?? 0)} /{' '}
              {formatBytes(job?.total ?? 0)}
            </BusyLabel>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={cancelJob.isPending}
            onClick={() =>
              cancelJob.mutate(active.data ?? '', { onSuccess: () => void status.refetch() })
            }
          >
            Cancel restore
          </Button>
          {cancelJob.isError && <p role="alert">Could not cancel. Check Google Drive.</p>}
        </div>
      )}
      {choice && (
        <div className="grid gap-3 rounded-lg border p-3" role="group" aria-label="Confirm restore">
          <p className="break-all">
            {choice.copy
              ? 'Create “' +
                choice.confirm +
                ' (restored ' +
                choice.revision +
                ')” in the same folder? The original content stays unchanged.'
              : 'Restore version ' +
                choice.revision +
                ' of “' +
                choice.confirm +
                '” as the current version? A concurrent edit may be superseded even after our last check.'}
          </p>
          {choice.pin && (
            <p>
              Google must keep this revision forever (up to 200 per file). This counts toward
              storage even if the restore fails.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={restore.isPending}
              ref={cancelButton}
              onClick={() => choose(undefined)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={
                restore.isPending ||
                choice.head !== file.headRevisionId ||
                choice.confirm !== file.name ||
                choice.parent !== file.parents?.[0] ||
                (choice.copy ? !file.copyAllowed : !file.capabilities.canModifyContent)
              }
              onClick={() =>
                restore.mutate(choice, {
                  onSettled: () => choose(undefined),
                })
              }
            >
              {restore.isPending ? (
                <BusyLabel>Restoring…</BusyLabel>
              ) : choice.copy ? (
                choice.pin ? (
                  'Keep forever and create copy'
                ) : (
                  'Confirm new copy'
                )
              ) : choice.pin ? (
                'Keep forever and restore'
              ) : (
                'Confirm restore'
              )}
            </Button>
          </div>
        </div>
      )}
      {restore.isError && (
        <p role="alert">
          {(isAxiosError(restore.error) && restore.error.response?.data?.message) ||
            'Restore could not be verified. Check Google Drive before trying again.'}
        </p>
      )}
      {!history.isError && !events.length && !revisions.length && (
        <p>No history returned on this page.</p>
      )}
      {events.map((event, index) => (
        <p key={index} className="border-b pb-2">
          <span className="capitalize">{event.action.replace(/([A-Z])/g, ' $1')}</span> ·{' '}
          {new Date(event.time).toLocaleString()}
        </p>
      ))}
      {revisions.map((rev) => (
        <div
          key={rev.id}
          className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"
        >
          <div className="min-w-0 break-all">
            {new Date(rev.modifiedTime).toLocaleString()}{' '}
            {rev.id === file.headRevisionId && '· Current'}
            <p className="text-xs text-muted-foreground">
              Version {rev.id} {!native && '· ' + formatBytes(Number(rev.size))}{' '}
              {rev.keepForever && '· Kept forever'}
            </p>
          </div>
          {!native &&
            editable &&
            file.parents?.length === 1 &&
            file.capabilities.canDownload &&
            file.headRevisionId &&
            file.headRevisionId !== rev.id &&
            rev.mimeType === file.mimeType && (
              <>
                {' '}
                {file.copyAllowed && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!choice || running}
                    onClick={() => select(rev, true)}
                  >
                    Restore as new copy
                  </Button>
                )}{' '}
                {file.capabilities.canModifyContent && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!choice || running}
                    onClick={() => select(rev, false)}
                  >
                    Restore current file
                  </Button>
                )}{' '}
              </>
            )}
        </div>
      ))}
      {history.hasNextPage && (
        <Button
          variant="outline"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more'}
        </Button>
      )}
    </div>
  )
}
