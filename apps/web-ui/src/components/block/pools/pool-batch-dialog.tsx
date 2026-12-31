import { SimpleDialog } from '@cloudrive/shared/block'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconAlertTriangle, IconCircleCheck } from '@tabler/icons-react'
import { useState } from 'react'

import type { Pool, PoolFile } from '@/lib/api/models/pools'

import { usePoolFileMutations } from '@/lib/api/queries/pools'
import { poolServices } from '@/lib/api/services/pools'

import { runBatch, type BatchResult } from './pool-batch'
import { PoolFolderBrowser, usePoolFolder } from './pool-folder-browser'

type Props = {
  wsId: string
  pool: Pool
  action: 'move' | 'trash'
  sourceFolderId: string
  files: PoolFile[]
  close: () => void
}

const pill = 'h-11 rounded-full px-5 shadow-none sm:h-[42px]'
const items = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`

export function PoolBatchDialog({ wsId, pool, action, sourceFolderId, files, close }: Props) {
  const moving = action === 'move'
  const { refresh } = usePoolFileMutations(wsId, pool.id)
  const [destination, setDestination] = useState(pool.folder_id)
  const [results, setResults] = useState<BatchResult[]>()
  const [pending, setPending] = useState(0)
  const failed = results?.filter((result) => result.error) ?? []
  const done = (results?.length ?? 0) - failed.length

  const start = async (batch: PoolFile[]) => {
    setPending(batch.length)
    setResults((old) => old?.filter((result) => !result.error) ?? [])
    await runBatch(
      batch,
      (file) =>
        moving
          ? poolServices.moveFile(wsId, pool.id, file.id, {
              folder_id: sourceFolderId,
              destination_id: destination,
            })
          : poolServices.trashFile(wsId, pool.id, file.id, {
              folder_id: sourceFolderId,
              confirm: file.id,
            }),
      (result) => {
        setResults((old) => [...(old ?? []), result])
        setPending((count) => count - 1)
      }
    )
    refresh()
  }

  return (
    <SimpleDialog
      open
      onOpenChange={(open) => !open && !pending && close()}
      title={
        results
          ? moving
            ? 'Move items'
            : 'Move items to Trash'
          : moving
            ? `Move ${items(files.length)}`
            : `Move ${items(files.length)} to Trash?`
      }
      description={
        results
          ? undefined
          : moving
            ? 'Choose a destination folder inside this virtual drive.'
            : 'This moves the items to Google Drive Trash. You can restore them from Google Drive.'
      }
      size="md"
    >
      <div className="space-y-3">
        {results ? (
          <>
            <p role="status" className="font-bold">
              {pending ? (
                <BusyLabel>{`${results.length} of ${results.length + pending} finished…`}</BusyLabel>
              ) : (
                `${items(done)} moved${moving ? '' : ' to Trash'}` +
                (failed.length ? `, ${failed.length} failed` : '')
              )}
            </p>
            <Items
              results={[...failed, ...results.filter((result) => !result.error)]}
              label="Results"
            />
          </>
        ) : moving ? (
          <Destination
            wsId={wsId}
            pool={pool}
            folderId={destination}
            open={setDestination}
            exclude={files.map((file) => file.id)}
          />
        ) : (
          <Items results={files.map((file) => ({ file }))} label="Items to trash" plain />
        )}
        <div className="flex flex-wrap justify-end gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            className={pill + ' border-border font-bold'}
            disabled={pending > 0}
            onClick={close}
          >
            {results ? 'Close' : 'Cancel'}
          </Button>
          {!results ? (
            <Button
              type="button"
              variant={moving ? 'primary' : 'destructive'}
              className={
                pill +
                ' font-extrabold' +
                (moving ? ' bg-[#0078D4] text-white hover:bg-[#0069BF]' : '')
              }
              disabled={moving && destination === sourceFolderId}
              onClick={() => void start(files)}
            >
              {moving ? 'Move here' : 'Move to Trash'}
            </Button>
          ) : (
            failed.length > 0 && (
              <Button
                type="button"
                variant="primary"
                className={pill + ' bg-[#0078D4] font-extrabold text-white hover:bg-[#0069BF]'}
                disabled={pending > 0}
                onClick={() => void start(failed.map((result) => result.file))}
              >
                Retry {failed.length} failed
              </Button>
            )
          )}
        </div>
      </div>
    </SimpleDialog>
  )
}

type DestinationProps = {
  wsId: string
  pool: Pool
  folderId: string
  exclude: string[]
  open: (folderId: string) => void
}

// Mounted only while choosing, so moved items do not reload the browser.
function Destination({ wsId, pool, folderId, exclude, open }: DestinationProps) {
  return (
    <PoolFolderBrowser view={usePoolFolder(wsId, pool, folderId)} exclude={exclude} open={open} />
  )
}

function Items({
  results,
  label,
  plain,
}: {
  results: BatchResult[]
  label: string
  plain?: boolean
}) {
  return (
    <ul
      aria-label={label}
      className="scrollbar-seamless max-h-60 divide-y overflow-y-auto rounded-xl border text-sm"
    >
      {results.map(({ file, error }) => (
        <li key={file.id} className="flex items-start gap-2.5 px-3 py-2">
          {!plain &&
            (error ? (
              <IconAlertTriangle
                aria-label="Failed"
                className="mt-0.5 size-4 shrink-0 text-amber-600"
              />
            ) : (
              <IconCircleCheck
                aria-label="Done"
                className="mt-0.5 size-4 shrink-0 text-emerald-600"
              />
            ))}
          <span className="min-w-0 wrap-anywhere">
            {file.name}
            {error && <span className="block text-muted-foreground">{error}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}
