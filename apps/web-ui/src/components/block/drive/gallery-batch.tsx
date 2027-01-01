import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { driveItem } from '@/lib/api/models/collection'
import { queries } from '@/lib/api/queries'
import { useCollectionMutations } from '@/lib/api/queries/collections'
import { changeQuery701, refreshFiles, fileChange } from '@/lib/api/queries/files701'
import { entryKey } from '@/lib/api/services/types/s3'

import type { useDriveActions } from './drive-actions'

import { AddToCollection } from '../collections/add-to-collection'
import { BatchDialog } from '../pools/pool-batch-dialog'
import { DriveDestinationPicker } from './drive-destination-picker'
import { type Directory } from './files701'
import Confirmation from './files701-confirm'
import { syncStars } from './starred-store'
import { triagePermissions } from './triage'

type Actions = ReturnType<typeof useDriveActions>
export type Request = { action: 'move' | 'trash' | 'collect'; files: DriveEntry[] }
export default function Review({
  actions,
  request,
  clear,
  close,
}: {
  actions: Actions
  request: Request
  clear: () => void
  close: () => void
}) {
  const { wsId, targets } = actions
  const { files, action } = request
  const moving = action === 'move'
  const target = targets.find((t) => t.id === files[0].account_id)
  const [folder, setFolder] = useState<Directory>()
  const [collection, setCollection] = useState<{ id: string; name: string }>()
  const client = useQueryClient()
  const change = useMutation(changeQuery701(wsId))
  const local = useMutation(queries.drive.execute(wsId, syncStars))
  const { addItem } = useCollectionMutations(wsId)
  if (action === 'collect' && !collection)
    return (
      <AddToCollection
        wsId={wsId}
        item={files.length + ' selected'}
        pick={(id, name) => setCollection({ id, name })}
        close={close}
      />
    )
  if (moving && !folder && target)
    return target.kind === 'google' ? (
      <Confirmation
        files={{ ...actions.files, close }}
        request={{ action: 'move', entries: files }}
        pickFolder={setFolder}
      />
    ) : (
      <DriveDestinationPicker
        wsId={wsId}
        targets={[target]}
        files={[]}
        initial={{ account: target.id, prefix: '' }}
        task={{
          title: 'Move files',
          description: 'Choose a destination folder.',
          confirm: 'Review move',
          busy: 'Opening…',
        }}
        close={close}
        confirm={(_, prefix) => setFolder({ prefix, id: '' })}
      />
    )
  return (
    <BatchDialog
      files={files}
      moving={moving}
      collection={collection?.name}
      close={close}
      itemKey={(file) => entryKey(file)}
      description={
        folder
          ? `Destination · /${folder.prefix}. Moving items can change inherited access.`
          : collection
            ? 'The original files stay in place.'
            : undefined
      }
      run={async (file) => {
        if (action === 'collect' && collection)
          return addItem.mutateAsync({
            id: collection.id,
            item: driveItem(file, file.prefix ?? ''),
          })
        if (
          action === 'collect' ||
          !triagePermissions(file, targets.find((t) => t.id === file.account_id)?.kind)[action] ||
          (moving && !folder)
        )
          throw new Error('Action unavailable')
        if (moving && target?.kind === 'local' && folder)
          return local.mutateAsync({
            action: 'move',
            account: file.account_id,
            key: (file.prefix ?? '') + file.name,
            destination: folder.prefix.replace(/\/$/, ''),
          })
        return change.mutateAsync(fileChange(file, action, folder))
      }}
      refresh={() => {
        clear()
        if (!collection) refreshFiles(client, wsId, files)
      }}
    />
  )
}
