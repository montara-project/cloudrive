import { SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { IconTags } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'

import type { NewCollectionItem } from '@/lib/api/models/collection'

import { pillPrimary } from '@/components/block/common/link-parts'
import { PageError, PageLoading } from '@/components/block/common/page-status'
import { CollectionNameSchema } from '@/lib/api/dtos/collection'
import { collectionQueries, useCollectionMutations } from '@/lib/api/queries/collections'

export function AddToCollection({
  wsId,
  item,
  pick,
  close,
}: {
  wsId: string
  close: () => void
} & (
  | { item: NewCollectionItem; pick?: never }
  | { item: string; pick: (id: string, name: string) => void }
)) {
  const list = useQuery(collectionQueries.list(wsId))
  const { create, addItem } = useCollectionMutations(wsId)
  const busy = create.isPending || addItem.isPending
  async function add(id: string, name: string) {
    if (typeof item === 'string') return pick?.(id, name)
    await addItem.mutateAsync({ id, item })
    toast.success(`Added to ${name}`)
    close()
  }
  const form = useAppForm({
    defaultValues: { name: '' },
    validators: { onSubmit: CollectionNameSchema },
    onSubmit: async ({ value }) => {
      try {
        const made = await create.mutateAsync(value.name.trim())
        await add(made.id, made.name)
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  return (
    <SimpleDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
      title="Add to collection"
      description="Collections group files from any account. The file stays where it is."
    >
      <div className="flex flex-col gap-4">
        <p className="font-medium wrap-anywhere">{typeof item === 'string' ? item : item.name}</p>
        {list.isPending ? (
          <PageLoading label="Loading collections…" size="section" />
        ) : list.isError ? (
          <PageError
            message="Could not load collections."
            retry={() => void list.refetch()}
            size="section"
          />
        ) : (
          list.data.length > 0 && (
            <ul
              aria-label="Collections"
              className="max-h-[min(16rem,40vh)] divide-y overflow-y-auto rounded-xl border"
            >
              {list.data.map(({ id, name }) => (
                <li key={id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void add(id, name).catch(toastAxiosError)}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 text-left font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-60"
                  >
                    <IconTags className="size-4.5 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0 truncate" title={name}>
                      {name}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        )}
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <form.AppField
            name="name"
            children={(field) => (
              <field.TextField label="New collection" placeholder="Taxes 2026" maxLength={100} />
            )}
          />
          <div className="flex justify-end">
            <Button type="submit" className={pillPrimary} disabled={busy}>
              {busy ? <BusyLabel>Adding…</BusyLabel> : 'Create and add'}
            </Button>
          </div>
        </form>
      </div>
    </SimpleDialog>
  )
}
