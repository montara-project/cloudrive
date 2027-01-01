import { toastAxiosError } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconFolderShare, IconRotate } from '@tabler/icons-react'

import type { PoolDisabled } from '@/lib/api/models/pools'

import { PageEmpty } from '@/components/block/common/page-status'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { useUnhideFolder } from '@/lib/api/queries/manager-cleanup'

type Props = {
  items: PoolDisabled[]
  onRestore: (item: PoolDisabled) => void
}

export function PoolDisabledList({ items, onRestore }: Props) {
  const { wsId } = useWorkspaceContext()
  const unhide = useUnhideFolder(wsId)
  if (!items.length) return <PageEmpty message="No disabled pools." size="section" />
  return (
    <section data-pool-disabled-list>
      <p className="mt-1 text-xs text-muted-foreground">
        Allow auto-detection to show a folder again, or restore it as a pool. Restore trashed
        folders in Google Drive first.
      </p>
      <ul className="mt-3 divide-y rounded-xl border bg-background">
        {items.map((item) => (
          <li
            key={item.folder_id}
            data-disabled-folder={item.folder_id}
            className="flex flex-wrap items-center justify-between gap-2 p-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <IconFolderShare className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">{item.name}</p>
                <a
                  href={
                    'https://drive.google.com/drive/folders/' + encodeURIComponent(item.folder_id)
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-primary underline-offset-4 hover:underline"
                >
                  Open in Google Drive
                </a>
              </div>
            </div>
            <Button
              size="sm"
              className="ml-auto"
              variant="ghost"
              disabled={unhide.isPending}
              onClick={() => unhide.mutate(item.folder_id, { onError: toastAxiosError })}
            >
              Allow auto-detection
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => onRestore(item)}>
              <IconRotate />
              Restore
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
