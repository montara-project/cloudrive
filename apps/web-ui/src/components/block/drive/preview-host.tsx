import { lazy, Suspense, useState } from 'react'
import { toast } from 'sonner'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { entryKey } from '@/lib/api/services/types/s3'
import { externalSource } from '@/lib/category-sources'

import type { Request } from './gallery-batch'

import { usePoolSelection } from '../pools/pool-batch'
import { PoolBatchBar } from '../pools/pool-batch-bar'
import { validName, type useDriveActions } from './drive-actions'
import { triagePermissions } from './triage'

const Review = lazy(() => import('./gallery-batch'))

const Preview = lazy(() => import('./drive-preview').then((m) => ({ default: m.DrivePreview })))

type Actions = ReturnType<typeof useDriveActions>
export type Marks = { has: (id: string) => boolean; toggle: (id: string, range: boolean) => void }

export function PreviewList({ actions, files }: { actions: Actions; files: DriveEntry[] }) {
  const selection = usePoolSelection(files, actions.wsId, (file) => entryKey(file, actions.prefix))
  return (
    <>
      <PreviewHost actions={actions} selection={selection} />
      <GalleryBatch actions={actions} selection={selection} />
    </>
  )
}

export function PreviewHost({ actions, selection }: { actions: Actions; selection: Marks }) {
  const { preview, wsId, byAccount, prefix, pendingAction, run } = actions
  if (!preview) return null
  const { entry, entries } = preview
  return (
    <Suspense fallback={null}>
      <Preview
        key={wsId}
        entry={entry}
        entries={entries.filter(
          (e) =>
            !e.unlinked &&
            !e.shortcut &&
            (!e.read_only || !!externalSource(e)) &&
            e.type === 'file' &&
            validName(e.name) &&
            byAccount.has(e.account_id)
        )}
        {...{ wsId, byAccount, prefix, pendingAction, run, selection }}
        targets={actions.targets}
        close={() => actions.openPreview(undefined)}
      />
    </Suspense>
  )
}
export function GalleryBatch({
  actions,
  selection,
}: {
  actions: Actions
  selection: ReturnType<typeof usePoolSelection<DriveEntry>>
}) {
  const [request, setRequest] = useState<Request>()
  const { selected } = selection
  if (request)
    return (
      <Suspense fallback={null}>
        <Review
          actions={actions}
          request={request}
          clear={() => selection.set(false)}
          close={() => setRequest(undefined)}
        />
      </Suspense>
    )
  if (!selected.length || actions.preview) return null
  const kinds = new Map(actions.targets.map((t) => [t.id, t.kind]))
  const eligible = (action: Request['action']) =>
    selected.filter((file) => triagePermissions(file, kinds.get(file.account_id))[action])
  const trashable = eligible('trash')
  const offer = (action: Request['action']) => {
    const files = action === 'trash' ? trashable : eligible(action)
    if (!files.length) return
    return () => {
      if (action === 'move' && files.some((file) => file.account_id !== files[0].account_id))
        return toast.warning('Select files from one account to move them.', {
          position: 'top-center',
        })
      if (files.length < selected.length)
        toast.warning(
          `Skipping ${selected.length - files.length} read-only or unsupported items.`,
          { position: 'top-center' }
        )
      setRequest({ action, files })
    }
  }
  return (
    <>
      <div className="h-36 sm:h-20" />
      <PoolBatchBar
        warning={
          trashable.length < selected.length
            ? `${selected.length - trashable.length} read-only or unsupported for Trash`
            : undefined
        }
        floating
        selection={selection}
        move={offer('move')}
        trash={offer('trash')}
        collect={offer('collect')}
      />
    </>
  )
}
