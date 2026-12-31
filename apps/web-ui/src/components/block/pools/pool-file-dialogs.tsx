import { SimpleAlertScrollableDialogForm, SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Pool, PoolFile } from '@/lib/api/models/pools'

import { PoolItemNameSchema, type PoolItemNameFormDto } from '@/lib/api/dtos/pools'
import { usePoolFileMutations } from '@/lib/api/queries/pools'

import { PoolFolderBrowser, usePoolFolder } from './pool-folder-browser'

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
  const view = usePoolFolder(wsId, pool, browseId)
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
        <PoolFolderBrowser view={view} exclude={[file.id]} open={setBrowseId} />

        <div className="flex flex-wrap justify-end gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]"
            onClick={close}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]"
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
