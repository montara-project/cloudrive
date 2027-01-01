import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { IconDots, IconPencil, IconPlus, IconTags, IconTrash } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useQueryState } from 'nuqs'
import { useState } from 'react'

import type { Collection } from '@/lib/api/models/collection'

import { pillPrimary } from '@/components/block/common/link-parts'
import { PageEmpty, PageError, PageLoading } from '@/components/block/common/page-status'
import PageHeader, { pageShell } from '@/components/layout/page-header'
import { useGatewayAccess } from '@/hooks/use-gateway-access'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { collectionQueries, useCollectionMutations } from '@/lib/api/queries/collections'

import { plural } from '../dashboard/dashboard-model'
import { CollectionItems } from './collection-items'
import { CollectionNameDialog } from './name-dialog'

export default function CollectionsContent() {
  const { orgId, wsId } = useWorkspaceContext()
  const canManage = useGatewayAccess(orgId)
  const [id, setId] = useQueryState('collection', { history: 'push' })
  return (
    <div className={pageShell + ' lg:mx-6 lg:mt-1'}>
      {!wsId ? (
        <PageEmpty message="Pick a workspace in the sidebar to see its collections." />
      ) : id ? (
        <CollectionItems key={id} id={id} canManage={canManage} back={() => void setId(null)} />
      ) : (
        <CollectionList
          key={wsId}
          wsId={wsId}
          canManage={canManage}
          open={(next) => void setId(next)}
        />
      )}
    </div>
  )
}

type Dialog = { kind: 'name'; collection?: Collection } | { kind: 'delete'; collection: Collection }

function CollectionList({
  wsId,
  canManage,
  open,
}: {
  wsId: string
  canManage: boolean
  open: (id: string) => void
}) {
  const query = useQuery(collectionQueries.list(wsId))
  const { remove } = useCollectionMutations(wsId)
  const [dialog, setDialog] = useState<Dialog>()
  const create = canManage && (
    <Button className={pillPrimary} onClick={() => setDialog({ kind: 'name' })}>
      <IconPlus /> New collection
    </Button>
  )
  return (
    <>
      <PageHeader
        title="Collections"
        description="Group files from any account without moving them."
        actions={!!query.data?.length && create}
      />
      {query.isPending ? (
        <PageLoading label="Loading collections…" />
      ) : query.isError ? (
        <PageError message="Could not load collections." retry={() => void query.refetch()} />
      ) : !query.data.length ? (
        <PageEmpty
          icon={IconTags}
          message="No collections yet"
          description="Create one, then choose Add to collection in the menu of any file."
        >
          {create}
        </PageEmpty>
      ) : (
        <ul className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {query.data.map((collection) => (
            <li
              key={collection.id}
              className="flex min-h-[76px] items-center gap-2 rounded-2xl border px-3.5 py-2 hover:bg-muted/40"
            >
              <button
                type="button"
                onClick={() => open(collection.id)}
                className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-left hover:text-primary focus-visible:ring-2"
              >
                <span className="grid size-[42px] shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <IconTags className="size-6" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-extrabold" title={collection.name}>
                    {collection.name}
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {plural(collection.item_count, 'item')}
                  </span>
                </span>
              </button>
              {canManage && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="max-md:size-11"
                      aria-label={`Actions for ${collection.name}`}
                    >
                      <IconDots />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setDialog({ kind: 'name', collection })}>
                      <IconPencil className="size-4" /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => setDialog({ kind: 'delete', collection })}
                    >
                      <IconTrash className="size-4" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog?.kind === 'name' && (
        <CollectionNameDialog
          wsId={wsId}
          collection={dialog.collection}
          close={() => setDialog(undefined)}
        />
      )}
      <SimpleAlertDialog
        open={dialog?.kind === 'delete'}
        onOpenChange={(isOpen) => !isOpen && setDialog(undefined)}
        title={`Delete “${dialog?.collection?.name ?? ''}”?`}
        description="This removes the collection only. Its files stay in their accounts."
        confirmText="Delete collection"
        onConfirm={() => {
          if (dialog?.kind !== 'delete') return
          remove.mutate(dialog.collection.id, {
            onSuccess: () => setDialog(undefined),
            onError: toastAxiosError,
          })
        }}
      />
    </>
  )
}
