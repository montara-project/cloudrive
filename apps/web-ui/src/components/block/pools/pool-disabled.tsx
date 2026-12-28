import { Button } from '@cloudrive/shared/ui'
import { IconFolderShare, IconRotate } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'

import type { PoolDisabled } from '@/lib/api/models/pools'

import { poolQueries } from '@/lib/api/queries/pools'

type Props = {
  wsId: string
  onRestore: (item: PoolDisabled) => void
}

export function PoolDisabledList({ wsId, onRestore }: Props) {
  const disabled = useQuery(poolQueries.disabled(wsId))
  if (!disabled.data?.length) return null

  return (
    <details data-pool-disabled-list className="rounded-2xl border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium select-none">
        Disabled pools ({disabled.data.length})
      </summary>
      <p className="mt-1 text-xs text-muted-foreground">
        These shared folders were removed from Cloudrive and will not be re-added automatically.
        Restore any folder to verify live access and add it back.
      </p>
      <ul className="mt-3 divide-y rounded-xl border bg-background">
        {disabled.data.map((item) => (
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
            <Button type="button" variant="outline" size="sm" onClick={() => onRestore(item)}>
              <IconRotate />
              Restore
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}
