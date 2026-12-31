import { SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { Button } from '@cloudrive/shared/ui'
import { IconChevronRight, IconFolderPlus } from '@tabler/icons-react'
import { useState } from 'react'

import { PoolItemNameSchema } from '@/lib/api/dtos/pools'

import { prefixCrumbs } from './model'

export function PrefixPath({ prefix, open }: { prefix: string; open: (prefix: string) => void }) {
  const crumbs = [{ name: 'Root', prefix: '' }, ...prefixCrumbs(prefix)]
  return (
    <nav
      aria-label="Folder path"
      className="flex min-w-0 flex-1 basis-full flex-wrap items-center text-sm @lg:basis-0"
    >
      {crumbs.map((crumb, i) => (
        <span key={crumb.prefix} className="flex min-w-0 items-center">
          {i > 0 && <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />}
          <button
            type="button"
            title={crumb.name}
            disabled={i === crumbs.length - 1}
            aria-current={i === crumbs.length - 1 ? 'location' : undefined}
            onClick={() => open(crumb.prefix)}
            className="min-h-8 max-w-48 truncate rounded px-1.5 enabled:text-muted-foreground enabled:hover:bg-accent focus-visible:ring-2 disabled:font-medium pointer-coarse:min-h-11"
          >
            {crumb.name}
          </button>
        </span>
      ))}
    </nav>
  )
}

/** A pool has no empty folders. This opens a new path, and the first upload creates it. */
export function NewFolderButton({
  prefix,
  open,
}: {
  prefix: string
  open: (prefix: string) => void
}) {
  const [naming, setNaming] = useState(false)
  const form = useAppForm({
    defaultValues: { name: '' },
    validators: { onSubmit: PoolItemNameSchema },
    onSubmit: ({ value }) => {
      setNaming(false)
      form.reset()
      open(prefix + value.name.trim() + '/')
    },
  })
  return (
    <>
      <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(true)}>
        <IconFolderPlus /> New folder
      </Button>
      <SimpleDialog
        title="New folder"
        description="The folder is saved with the first file you upload into it."
        open={naming}
        onOpenChange={setNaming}
        size="sm"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            // React bubbles events through portals, so an outer form would submit too.
            e.stopPropagation()
            void form.handleSubmit()
          }}
        >
          <form.AppField
            name="name"
            children={(field) => <field.TextField label="Folder name" asterisk />}
          />
          <div className="flex flex-wrap justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]"
              onClick={() => setNaming(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]"
            >
              Open folder
            </Button>
          </div>
        </form>
      </SimpleDialog>
    </>
  )
}
