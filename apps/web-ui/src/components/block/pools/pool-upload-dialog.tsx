import { cn, formatBytes, hrefToLocation } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconUpload } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import type { Pool } from '@/lib/api/models/pools'

import { AccountIdentity } from '@/components/layout/account-identity'
import { parsePoolRef } from '@/lib/api/pool-ref'
import { poolQueries } from '@/lib/api/queries/pools'

import type { PoolTarget } from './pool-queue'

import { ConnectionDialogShell } from '../storage/connection-dialog-shell'
import { inputStyle } from '../storage/connection-fields'
import { VirtualFolderStep } from '../virtual-pools/folder-step'
import { usePoolDestinations } from '../virtual-pools/use-pool-destinations'
import { PoolFolderBrowser, usePoolFolder } from './pool-folder-browser'
import { poolUploadTarget } from './pool-model'
import { isGone, Notice } from './pool-parts'
import { usePoolUploads } from './pool-upload-context'

type Props = {
  wsId: string
  /** Files already chosen elsewhere. When empty, the dialog asks for them. */
  files: File[]
  upload: (files: File[], target: PoolTarget) => void
  close: () => void
}

export function PoolUploadDialog({
  wsId,
  files,
  destination = '',
  upload,
  close,
}: Props & { destination?: string }) {
  const [value, setValue] = useState(destination)
  const [footer, setFooter] = useState<HTMLElement | null>(null)
  const { virtual } = usePoolUploads()
  const { pools, loading, error, retry } = usePoolDestinations(wsId)
  const selected = pools.find((pool) => pool.id === value)
  const picked = selected && parsePoolRef(selected.id)
  const groups = [
    { label: 'Virtual pools', items: pools.filter((pool) => pool.kind === 'virtual') },
    { label: 'Google shared pools', items: pools.filter((pool) => pool.kind === 'shared') },
  ].filter((group) => group.items.length)
  return (
    <ConnectionDialogShell
      open
      onOpenChange={(next) => !next && close()}
      wide={false}
      oauth={false}
      busy={false}
      title="Upload to a storage pool"
      description={
        files.length
          ? `${files.length} ${files.length === 1 ? 'file' : 'files'} · ${formatBytes(files.reduce((sum, file) => sum + file.size, 0))}`
          : 'Choose a pool and a folder. The pool picks the account for each file.'
      }
      onSubmit={(e) => e.preventDefault()}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={close}
            className="h-11 rounded-full border-border px-[18px] font-bold shadow-none sm:h-[42px] sm:text-[14.5px]"
          >
            Cancel
          </Button>
          <span ref={setFooter} className="contents" />
        </>
      }
    >
      <div className="mt-4 space-y-3">
        {loading ? (
          <BusyLabel>Loading storage pools…</BusyLabel>
        ) : pools.length ? (
          <Select value={selected?.id ?? ''} onValueChange={setValue}>
            <SelectTrigger
              aria-label="Storage pool"
              className={cn(
                inputStyle,
                'h-[50px] w-full min-w-0 px-[15px] text-left font-bold data-[state=open]:border-[#0078D4] data-[state=open]:ring-1 data-[state=open]:ring-[#0078D4] sm:text-[15px] [&>span]:min-w-0 [&>span]:flex-1'
              )}
            >
              <SelectValue placeholder="Select a storage pool" />
            </SelectTrigger>
            <SelectContent className="max-w-[calc(100vw-16px)]">
              {groups.map((group) => (
                <SelectGroup key={group.label}>
                  <SelectLabel>{group.label}</SelectLabel>
                  {group.items.map(({ id, name, slug, provider }) => (
                    <SelectItem key={id} value={id} textValue={name} className="wrap-anywhere">
                      <AccountIdentity wrap name={name} slug={slug} provider={provider} />
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        ) : error ? null : (
          <p>
            No storage pools yet.{' '}
            <Link
              {...hrefToLocation(`/pools?${new URLSearchParams({ ws: wsId })}`)}
              onClick={close}
              className="text-primary underline"
            >
              Open Storage Pools
            </Link>
          </p>
        )}
        {!loading && !!error && <Notice error={error} retry={retry} />}
        {picked?.kind === 'virtual' && virtual ? (
          <VirtualFolderStep
            key={picked.id}
            wsId={wsId}
            poolId={picked.id}
            files={files}
            footer={footer}
            upload={(chosen, prefix) =>
              virtual.upload({ id: picked.id, name: selected!.name }, chosen, prefix)
            }
            close={close}
          />
        ) : picked ? (
          <Destination
            key={picked.id}
            wsId={wsId}
            poolId={picked.id}
            files={files}
            footer={footer}
            upload={upload}
            close={close}
          />
        ) : null}
      </div>
    </ConnectionDialogShell>
  )
}

type Footer = { footer: HTMLElement | null }
type DestinationProps = Props & Footer & { poolId: string }

function Destination({ poolId, ...props }: DestinationProps) {
  // The list keeps stored status. This read checks the accounts now.
  const query = useQuery({ ...poolQueries.get(props.wsId, poolId), refetchOnWindowFocus: false })
  if (query.isPending) return <BusyLabel>Checking accounts…</BusyLabel>
  if (!query.data || isGone(query.error))
    return <Notice error={query.error} retry={() => void query.refetch()} />
  return <FolderStep pool={query.data} {...props} />
}

function FolderStep({ wsId, pool, files, footer, upload, close }: Props & Footer & { pool: Pool }) {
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
      {footer &&
        createPortal(
          <Button
            type="button"
            variant="primary"
            className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]"
            disabled={!view.ready || !canUpload}
            onClick={() => (files.length ? send(files) : input.current?.click())}
          >
            <IconUpload />
            {files.length ? 'Upload here' : 'Choose files'}
          </Button>,
          footer
        )}
    </>
  )
}
