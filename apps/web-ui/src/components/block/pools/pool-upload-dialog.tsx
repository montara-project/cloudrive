import { SimpleDialog } from '@cloudrive/shared/block'
import { formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconUpload } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'

import type { Pool } from '@/lib/api/models/pools'

import { poolQueries } from '@/lib/api/queries/pools'

import type { PoolTarget } from './pool-queue'

import { PoolFolderBrowser, usePoolFolder } from './pool-folder-browser'
import { poolLabels, poolUploadTarget, sortPoolsByName } from './pool-model'
import { isDenied, isGone, Notice } from './pool-parts'

type Props = {
  wsId: string
  /** Files already chosen elsewhere. When empty, the dialog asks for them. */
  files: File[]
  upload: (files: File[], target: PoolTarget) => void
  close: () => void
}

export function PoolUploadDialog({ wsId, files, upload, close }: Props) {
  const [poolId, setPoolId] = useState('')
  const list = useQuery({ ...poolQueries.list(wsId), refetchOnWindowFocus: false })
  const denied = isDenied(list.error)
  const pools = denied ? [] : sortPoolsByName(list.data ?? [])
  const labels = poolLabels(pools, true)
  const selected = pools.find((pool) => pool.id === poolId)
  return (
    <SimpleDialog
      open
      onOpenChange={(open) => !open && close()}
      title="Upload to Virtual Drive"
      description={
        files.length
          ? `${files.length} ${files.length === 1 ? 'file' : 'files'} · ${formatBytes(files.reduce((sum, file) => sum + file.size, 0))}`
          : 'Choose a virtual drive and folder. Smart upload uses the account with the most free space.'
      }
    >
      <div className="space-y-3">
        {list.isPending ? (
          <BusyLabel>Loading virtual drives…</BusyLabel>
        ) : denied || !list.data ? (
          <Notice error={list.error} retry={() => void list.refetch()} />
        ) : pools.length ? (
          <Select value={selected?.id ?? ''} onValueChange={setPoolId}>
            <SelectTrigger aria-label="Virtual drive" className="w-full min-w-0 text-left">
              <SelectValue placeholder="Select a virtual drive" />
            </SelectTrigger>
            <SelectContent className="max-w-[calc(100vw-16px)]">
              {pools.map((pool) => (
                <SelectItem key={pool.id} value={pool.id} className="wrap-anywhere">
                  {labels.get(pool.id)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p>
            No virtual drives yet.{' '}
            <Link
              {...hrefToLocation(`/pools?${new URLSearchParams({ ws: wsId })}`)}
              onClick={close}
              className="text-primary underline"
            >
              Open Storage Pools
            </Link>
          </p>
        )}
        {selected ? (
          <Destination
            key={selected.id}
            wsId={wsId}
            poolId={selected.id}
            files={files}
            upload={upload}
            close={close}
          />
        ) : (
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
          </div>
        )}
      </div>
    </SimpleDialog>
  )
}

type DestinationProps = Props & { poolId: string }

function Destination({ poolId, ...props }: DestinationProps) {
  // The list keeps stored status. This read checks the accounts now.
  const query = useQuery({ ...poolQueries.get(props.wsId, poolId), refetchOnWindowFocus: false })
  if (query.isPending) return <BusyLabel>Checking accounts…</BusyLabel>
  if (!query.data || isGone(query.error))
    return <Notice error={query.error} retry={() => void query.refetch()} />
  return <FolderStep pool={query.data} {...props} />
}

function FolderStep({ wsId, pool, files, upload, close }: Props & { pool: Pool }) {
  const input = useRef<HTMLInputElement>(null)
  const [folderId, setFolderId] = useState(pool.folder_id)
  const view = usePoolFolder(wsId, pool, folderId)
  const canUpload = pool.members.some((member) => member.can_upload)
  const send = (chosen: File[]) => {
    if (!chosen.length) return
    upload(chosen, poolUploadTarget(wsId, pool, folderId, view.crumbs))
    close()
  }
  return (
    <>
      <PoolFolderBrowser view={view} open={setFolderId} />
      {!canUpload && (
        <p role="alert">
          No account in this pool can receive uploads right now. Check its Overview.
        </p>
      )}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Files for virtual drive"
        onChange={(e) => send([...(e.target.files ?? [])])}
      />
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={!view.ready || !canUpload}
          onClick={() => (files.length ? send(files) : input.current?.click())}
        >
          <IconUpload />
          {files.length ? 'Upload here' : 'Choose files'}
        </Button>
      </div>
    </>
  )
}
