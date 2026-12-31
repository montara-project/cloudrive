import { SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { cn } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconChevronRight, IconFolderOpen, IconFolderPlus } from '@tabler/icons-react'
import { useState } from 'react'

import { PoolItemNameSchema } from '@/lib/api/dtos/pools'

import { poolHeading } from '../pools/pool-parts'
import { PoolInput } from './form-parts'
import { prefixCrumbs } from './model'

export function PrefixPath({
  prefix,
  open,
  large,
}: {
  prefix: string
  open: (prefix: string) => void
  /** Page heading size, instead of the compact one for dialogs. */
  large?: boolean
}) {
  const crumbs = [{ name: 'Root', prefix: '' }, ...prefixCrumbs(prefix)]
  return (
    <nav
      aria-label="Folder path"
      className="flex min-w-0 flex-1 basis-full flex-wrap items-center text-sm @lg:basis-0"
    >
      {large && <IconFolderOpen className="mr-1 size-5 shrink-0 text-primary" aria-hidden />}
      {crumbs.map((crumb, i) => (
        <span key={crumb.prefix} className="flex min-w-0 items-center">
          {i > 0 && <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />}
          <button
            type="button"
            title={crumb.name}
            disabled={i === crumbs.length - 1}
            aria-current={i === crumbs.length - 1 ? 'location' : undefined}
            onClick={() => open(crumb.prefix)}
            className={cn(
              'min-h-8 max-w-48 truncate rounded px-1.5 enabled:text-muted-foreground enabled:hover:bg-accent focus-visible:ring-2 disabled:font-bold pointer-coarse:min-h-11',
              large && poolHeading + ' max-w-80 disabled:font-extrabold'
            )}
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
  className,
}: {
  prefix: string
  open: (prefix: string) => void
  /** Set for the outlined page button. Dialogs keep the compact one. */
  className?: string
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
      <Button
        type="button"
        size={className ? 'md' : 'sm'}
        variant={className ? 'outline' : 'ghost'}
        className={className}
        onClick={() => setNaming(true)}
      >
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
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            // React bubbles events through portals, so an outer form would submit too.
            e.stopPropagation()
            void form.handleSubmit()
          }}
        >
          <form.AppField name="name" children={() => <PoolInput label="Folder name" />} />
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
