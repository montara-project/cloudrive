import { Button, Spinner } from '@cloudrive/shared/ui'
import { IconFolderPlus } from '@tabler/icons-react'
import { useState } from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'

import type { Location, Target } from './drive-destination-picker'

import { usePoolUploads } from '../pools/pool-upload-context'
import { DriveDestinationPicker, DriveQuota, newFolderTask } from './drive-destination-picker'
import { UploadMenu, useUploadDrop } from './upload-menu'

export { DriveDestinationPicker, DriveQuota, newFolderTask }
export type DestinationProps = Location & {
  wsId: string
  targets: Target[]
  busy: boolean
  creatingFolder?: boolean
  /** Answers whether the folder was created. */
  create: (target: Target, prefix: string, name: string) => Promise<boolean>
  context: string
  /** `hero` draws the dashboard's two pills instead of the row toolbar. */
  variant?: 'default' | 'hero'
}
type Props = DestinationProps & { send: (files: File[], target: Target, prefix: string) => void }

export function DriveDestination({
  wsId,
  targets,
  account,
  prefix,
  busy,
  creatingFolder,
  send,
  create,
  context,
  variant = 'default',
}: Props) {
  const hero = variant === 'hero'
  const { openUpload } = usePoolUploads()
  const [pending, setPending] = useState<
    'folder' | { open: (send: (files: File[]) => void) => void } | 'choose' | File[]
  >()
  // The dashboard retains a visible destination. Virtual Drive views require
  // explicit confirmation for every action, even after a previous upload.
  const [dashboard, setDashboard] = useState<Location>()
  const location = context ? { account, prefix } : dashboard
  const target = targets.find((t) => t.id === location?.account)
  const path = location?.prefix ?? ''
  const folderTargets = targets.filter((t) => t.kind !== 's3_compatible')
  function add(files: File[]) {
    if (!files.length || pending !== undefined) return
    if (target) send(files, target, path)
    else if (!account) setPending(files)
  }
  useUploadDrop(context ? add : undefined)
  if (account && !target) return null
  return (
    <>
      {!context && !hero && (
        <>
          <Button
            className="h-auto min-h-9 whitespace-normal wrap-anywhere"
            variant="outline"
            onClick={() => setPending('choose')}
          >
            {target ? 'Change destination' : 'Choose destination'}
          </Button>
          {target && (
            <>
              <span className="max-w-full break-all text-sm">
                <AccountIdentity
                  wrap
                  name={target.name}
                  slug={target.slug}
                  brand={target.brand}
                  provider={target.provider}
                />
                /{path}
              </span>
              <DriveQuota account={target.id} />
            </>
          )}
        </>
      )}
      {folderTargets.length > 0 && target?.kind !== 's3_compatible' && (
        <Button
          size={hero ? 'lg' : 'sm'}
          className={
            hero
              ? (context ? '' : 'order-2 ') +
                'h-10 rounded-full border-[#D8E3F0] bg-white px-4.5 font-bold text-[#0F172B] hover:bg-[#F2F7FD] dark:border-[#26324A] dark:bg-[#152036] dark:text-[#EEF2F7]'
              : context
                ? 'max-sm:size-[32px] max-sm:p-0'
                : ''
          }
          variant={context && !hero ? 'ghost' : 'outline'}
          aria-busy={creatingFolder}
          aria-label={
            creatingFolder ? 'Creating folder…' : context ? 'New folder' : 'Create folder'
          }
          title="New folder"
          disabled={busy}
          onClick={() => setPending('folder')}
        >
          {creatingFolder ? <Spinner /> : <IconFolderPlus className="size-4.5" />}
          {context ? (
            <span className="hidden sm:inline">New folder</span>
          ) : hero ? (
            'New folder'
          ) : (
            'Create folder'
          )}
        </Button>
      )}
      <UploadMenu
        compact={!!context}
        size={hero ? 'lg' : 'sm'}
        disabled={!context && !target && !hero}
        title="Drop files or upload"
        beforeFiles={target ? undefined : (open) => setPending({ open })}
        choose={add}
        className={
          hero
            ? (context ? '' : 'order-1 ') +
              'h-10 rounded-full bg-[#0078D4] px-4.5 font-bold text-white hover:bg-[#0069BF] dark:bg-[#4C9EFF] dark:text-[#081929]'
            : context
              ? '@max-[17rem]/toolbar:size-[36px] @max-[17rem]/toolbar:p-0'
              : undefined
        }
      />
      {!context && !hero && (
        <span className="text-xs text-muted-foreground">Drop files on Upload</span>
      )}
      {pending && (
        <DriveDestinationPicker
          wsId={wsId}
          initial={target ? location : dashboard}
          task={pending === 'folder' ? newFolderTask : undefined}
          targets={pending === 'folder' ? folderTargets : targets}
          files={Array.isArray(pending) ? pending : []}
          close={() => setPending(undefined)}
          toPool={
            openUpload && pending !== 'folder'
              ? (pool) => {
                  setPending(undefined)
                  openUpload(Array.isArray(pending) ? pending : [], pool)
                }
              : undefined
          }
          confirm={async (t, path, name) => {
            if (pending === 'folder') {
              if (await create(t, path, name)) setPending(undefined)
              return
            }
            if (!context) setDashboard({ account: t.id, prefix: path })
            if (Array.isArray(pending)) send(pending, t, path)
            else if (pending !== 'choose') pending.open((files) => send(files, t, path))
            setPending(undefined)
          }}
        />
      )}
    </>
  )
}
