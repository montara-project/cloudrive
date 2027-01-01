import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { Input } from '@cloudrive/shared/ui'
import { IconCheck, IconPlus } from '@tabler/icons-react'
import { toast } from 'sonner'

import type { Collection } from '@/lib/api/models/collection'

import { CollectionNameSchema } from '@/lib/api/dtos/collection'
import { useCollectionMutations } from '@/lib/api/queries/collections'

import SettingsFormDialog, { control, DialogField } from '../common/settings-form-dialog'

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
        if (collection) {
          await rename.mutateAsync({ id: collection.id, name })
          toast.success('Collection renamed')
        } else {
          await create.mutateAsync(name)
          toast.success('Collection created')
        }
        close()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SettingsFormDialog
      title={collection ? 'Rename collection' : 'New collection'}
      description="Everyone in this workspace can see its collections. Files stay in their connected accounts."
      submit={
        collection ? (
          <>
            <IconCheck /> Save name
          </>
        ) : (
          <>
            <IconPlus /> Create collection
          </>
        )
      }
      busy={collection ? 'Saving…' : 'Creating…'}
      pending={create.isPending || rename.isPending}
      close={close}
      onSubmit={() => void form.handleSubmit()}
    >
      <form.Field name="name">
        {(field) => {
          const errors = field.state.meta.errors
          return (
            <DialogField id="collection-name" label="Collection name" errors={errors}>
              <Input
                id="collection-name"
                required
                autoFocus
                maxLength={100}
                placeholder="Taxes 2026"
                className={control + ' h-[46px]'}
                value={field.state.value}
                aria-invalid={!!errors.length}
                aria-describedby={errors.length ? 'collection-name-error' : undefined}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </DialogField>
          )
        }}
      </form.Field>
    </SettingsFormDialog>
  )
}
