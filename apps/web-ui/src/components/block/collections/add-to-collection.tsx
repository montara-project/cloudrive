import { SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button, Input } from '@cloudrive/shared/ui'
import { IconFolder, IconTags } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { NewCollectionItem } from '@/lib/api/models/collection'

import { PageError, PageLoading } from '@/components/block/common/page-status'
import { CollectionNameSchema } from '@/lib/api/dtos/collection'
import { collectionQueries, useCollectionMutations } from '@/lib/api/queries/collections'

import { control, DialogField } from '../common/settings-form-dialog'
import { plural } from '../dashboard/dashboard-model'
import FileIcon from '../dashboard/file-icon'
import { primaryButton, Search } from '../drive/shared-controls'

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
  const [filter, setFilter] = useState('')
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
  const collections = list.data ?? []
  const term = filter.trim().toLowerCase()
  const filtered = collections.filter(({ name }) => !term || name.toLowerCase().includes(term))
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
        <div className="flex items-center gap-2.5 rounded-[10px] border bg-card px-3 py-2 text-sm font-bold text-[#14243c] dark:text-foreground">
          {typeof item === 'string' ? (
            <span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <IconTags className="size-[18px]" aria-hidden />
            </span>
          ) : item.is_folder ? (
            <span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <IconFolder className="size-[18px]" aria-hidden />
            </span>
          ) : (
            <FileIcon
              className="size-[30px] shrink-0 rounded-lg [&_svg]:size-[18px]"
              fileName={item.name}
              contentType={item.mime_type}
            />
          )}
          <span className="min-w-0 wrap-anywhere">
            {typeof item === 'string' ? item : item.name}
          </span>
        </div>
        {list.isPending ? (
          <PageLoading label="Loading collections…" size="section" />
        ) : list.isError ? (
          <PageError
            message="Could not load collections."
            retry={() => void list.refetch()}
            size="section"
          />
        ) : (
          collections.length > 0 && (
            <div className="flex flex-col gap-2.5">
              {collections.length > 6 && (
                <Search label="Filter collections" value={filter} change={setFilter} />
              )}
              <ul
                aria-label="Collections"
                className="scrollbar-seamless max-h-[min(16rem,40vh)] divide-y overflow-y-auto rounded-[12px] border"
              >
                {filtered.length ? (
                  filtered.map(({ id, name, item_count }) => (
                    <li key={id}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void add(id, name).catch(toastAxiosError)}
                        className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-60"
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                          <IconTags className="size-4.5" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1 truncate font-bold" title={name}>
                          {name}
                        </span>
                        <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                          {plural(item_count, 'item')}
                        </span>
                      </button>
                    </li>
                  ))
                ) : (
                  <li className="px-3 py-4 text-center text-[13px] text-muted-foreground">
                    No matching collections.
                  </li>
                )}
              </ul>
            </div>
          )
        )}
        <form
          className="flex flex-col gap-4 border-t pt-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <form.Field name="name">
            {(field) => {
              const errors = field.state.meta.errors
              return (
                <DialogField id="new-collection-name" label="New collection" errors={errors}>
                  <Input
                    id="new-collection-name"
                    required
                    maxLength={100}
                    placeholder="Taxes 2026"
                    className={control + ' h-11'}
                    value={field.state.value}
                    aria-invalid={!!errors.length}
                    aria-describedby={errors.length ? 'new-collection-name-error' : undefined}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </DialogField>
              )
            }}
          </form.Field>
          <div className="flex justify-end">
            <Button type="submit" className={primaryButton} disabled={busy}>
              {busy ? <BusyLabel>Adding…</BusyLabel> : 'Create and add'}
            </Button>
          </div>
        </form>
      </div>
    </SimpleDialog>
  )
}
