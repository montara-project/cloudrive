import { SimpleAlertScrollableDialogForm, SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconChevronRight, IconFolder } from '@tabler/icons-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Pool, PoolFile } from '@/lib/api/models/pools'

import { PoolItemNameSchema, type PoolItemNameFormDto } from '@/lib/api/dtos/pools'
import { poolQueries, usePoolFileMutations } from '@/lib/api/queries/pools'

import { Notice } from './pool-parts'

type NewFolderProps = {
  wsId: string
  poolId: string
  folderId: string
  folderName: string
  close: () => void
}

export function PoolNewFolderDialog({ wsId, poolId, folderId, folderName, close }: NewFolderProps) {
  const { createFolder } = usePoolFileMutations(wsId, poolId)
  const form = useAppForm({
    defaultValues: { name: '' } as PoolItemNameFormDto,
    validators: { onSubmit: PoolItemNameSchema },
    onSubmit: async ({ value }) => {
      try {
        await createFolder.mutateAsync({ folder_id: folderId, name: value.name.trim() })
        toast.success('Folder created')
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && close()}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
      title="New folder"
      description={`Create a subfolder inside “${folderName}”.`}
      confirmText="Create folder"
      loading={createFolder.isPending}
    >
      <form.AppField
        name="name"
        children={(field) => (
          <field.TextField
            label="Folder name"
            placeholder="Untitled folder"
            asterisk
            maxLength={255}
            autoFocus
          />
        )}
      />
    </SimpleAlertScrollableDialogForm>
  )
}

type RenameProps = {
  wsId: string
  poolId: string
  folderId: string
  file: PoolFile
  close: () => void
}

export function PoolRenameDialog({ wsId, poolId, folderId, file, close }: RenameProps) {
  const { renameFile } = usePoolFileMutations(wsId, poolId)
  const form = useAppForm({
    defaultValues: { name: file.name } as PoolItemNameFormDto,
    validators: { onSubmit: PoolItemNameSchema },
    onSubmit: async ({ value }) => {
      const next = value.name.trim()
      if (next === file.name) {
        close()
        return
      }
      try {
        await renameFile.mutateAsync({
          fileId: file.id,
          body: { folder_id: folderId, name: next },
        })
        toast.success('Renamed')
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SimpleAlertScrollableDialogForm
      open
      onOpenChange={(open) => !open && close()}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
      title={`Rename ${file.is_folder ? 'folder' : 'file'}`}
      confirmText="Rename"
      loading={renameFile.isPending}
    >
      <form.AppField
        name="name"
        children={(field) => (
          <field.TextField label="New name" asterisk maxLength={255} autoFocus />
        )}
      />
    </SimpleAlertScrollableDialogForm>
  )
}

type MoveProps = {
  wsId: string
  pool: Pool
  sourceFolderId: string
  file: PoolFile
  close: () => void
}

export function PoolMoveDialog({ wsId, pool, sourceFolderId, file, close }: MoveProps) {
  const { moveFile } = usePoolFileMutations(wsId, pool.id)
  const [browseId, setBrowseId] = useState<string>(pool.folder_id)
  const query = useInfiniteQuery(
    poolQueries.files(wsId, pool.id, browseId === pool.folder_id ? undefined : browseId)
  )
  const pages = query.data?.pages ?? []
  const latest = pages.at(-1)?.metadata
  const crumbs = latest?.breadcrumbs?.length
    ? latest.breadcrumbs
    : [{ id: pool.folder_id, name: pool.folder_name }]
  const folders = [
    ...new Map(
      pages
        .flatMap((page) => page.data)
        .filter((item) => item.is_folder && item.id !== file.id)
        .map((item) => [item.id, item])
    ).values(),
  ]
  const canMoveHere = browseId !== sourceFolderId && browseId !== file.id

  const confirmMove = async () => {
    if (!canMoveHere) return
    try {
      await moveFile.mutateAsync({
        fileId: file.id,
        body: { folder_id: sourceFolderId, destination_id: browseId },
      })
      toast.success('Moved')
      close()
    } catch (error) {
      toastAxiosError(error)
    }
  }

  return (
    <SimpleDialog
      open
      onOpenChange={(open) => !open && close()}
      title={`Move “${file.name}”`}
      description="Choose a destination folder inside this virtual drive."
      size="md"
    >
      <div className="space-y-3">
        <nav aria-label="Destination path" className="flex flex-wrap items-center gap-0.5 text-xs">
          {crumbs.map((crumb, index) => (
            <span key={crumb.id} className="flex min-w-0 items-center">
              {index > 0 && (
                <IconChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto min-h-8 px-1.5 text-xs whitespace-normal wrap-anywhere"
                aria-current={index === crumbs.length - 1 ? 'page' : undefined}
                onClick={() => setBrowseId(crumb.id)}
              >
                {crumb.name}
              </Button>
            </span>
          ))}
        </nav>

        <div className="max-h-60 overflow-y-auto rounded-xl border">
          {query.isPending ? (
            <div className="p-3">
              <BusyLabel>Loading folders…</BusyLabel>
            </div>
          ) : query.isError ? (
            <div className="p-3">
              <Notice error={query.error} retry={() => void query.refetch()} />
            </div>
          ) : folders.length === 0 ? (
            <p className="p-3 text-xs text-muted-foreground">No subfolders here.</p>
          ) : (
            <ul className="divide-y">
              {folders.map((folder) => (
                <li key={folder.id}>
                  <button
                    type="button"
                    onClick={() => setBrowseId(folder.id)}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent"
                  >
                    <IconFolder className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 wrap-anywhere">{folder.name}</span>
                    <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.hasNextPage && (
            <div className="border-t p-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                Load more
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canMoveHere || moveFile.isPending}
            onClick={() => void confirmMove()}
          >
            {moveFile.isPending ? 'Moving…' : 'Move here'}
          </Button>
        </div>
      </div>
    </SimpleDialog>
  )
}
