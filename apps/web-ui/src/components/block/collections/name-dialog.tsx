import { SimpleAlertScrollableDialogForm } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'

import type { Collection } from '@/lib/api/models/collection'

import { CollectionNameSchema } from '@/lib/api/dtos/collection'
import { useCollectionMutations } from '@/lib/api/queries/collections'

/** Creates a collection, or renames the given one. */
export function CollectionNameDialog({
  wsId,
  collection,
  close,
}: {
  wsId: string
  collection?: Collection
  close: () => void
}) {
  const { create, rename } = useCollectionMutations(wsId)
  const form = useAppForm({
    defaultValues: { name: collection?.name ?? '' },
    validators: { onSubmit: CollectionNameSchema },
    onSubmit: async ({ value }) => {
      const name = value.name.trim()
      try {
        if (collection) await rename.mutateAsync({ id: collection.id, name })
        else await create.mutateAsync(name)
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SimpleAlertScrollableDialogForm
      open
      size="md"
      onOpenChange={(open) => !open && close()}
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
      title={collection ? 'Rename collection' : 'New collection'}
      description="Everyone in this workspace can see its collections."
      confirmText={collection ? 'Rename' : 'Create collection'}
      loading={create.isPending || rename.isPending}
    >
      <form.AppField
        name="name"
        children={(field) => (
          <field.TextField
            label="Collection name"
            placeholder="Taxes 2026"
            asterisk
            maxLength={100}
            autoFocus
          />
        )}
      />
    </SimpleAlertScrollableDialogForm>
  )
}
