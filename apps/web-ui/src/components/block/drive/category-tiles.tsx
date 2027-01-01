import { IconLock, IconPlayerPlayFilled } from '@tabler/icons-react'
import { lazy, Suspense, useState } from 'react'

import type { CategoryEntry } from '@/lib/api/services/types/s3'

import { entryKey } from '@/lib/api/services/types/s3'
import { externalSource, googleFileLink } from '@/lib/category-sources'

import type { useDriveActions } from './drive-actions'

import { CategoryThumbnail } from './category-thumbnail'

const DrivePreview = lazy(() =>
  import('./drive-preview').then(({ DrivePreview }) => ({ default: DrivePreview }))
)

type Props = {
  files: CategoryEntry[]
  available: CategoryEntry[]
  enabled: (file: CategoryEntry) => boolean
  actions: ReturnType<typeof useDriveActions>
}

const tileClass =
  'group relative block size-full cursor-pointer overflow-hidden rounded-sm focus-visible:ring-2 focus-visible:ring-primary'

function Tile({
  file,
  enabled,
  wsId,
  open,
}: {
  file: CategoryEntry
  enabled: boolean
  wsId: string
  open: () => void
}) {
  const href = enabled ? undefined : googleFileLink(file)
  const content = (
    <>
      <CategoryThumbnail tile wsId={wsId} file={file} enabled={enabled} />
      {file.category === 'video' && (
        <IconPlayerPlayFilled
          aria-hidden
          className="absolute top-1.5 left-1.5 size-6 rounded-full bg-black/60 p-1.5 text-white"
        />
      )}
      {(file.read_only || externalSource(file)) && (
        <span
          role="img"
          aria-label="Read-only"
          className="absolute top-1.5 right-1.5 rounded-full bg-black/60 p-1 text-white"
        >
          <IconLock className="size-3" />
        </span>
      )}
      <span
        aria-hidden
        className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-2 py-1 text-left text-xs font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {file.name}
      </span>
    </>
  )
  return (
    <li className="aspect-square min-w-0 overflow-hidden">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={file.name}
          aria-label={'Buka ' + file.name + ' di Google Drive'}
          className={tileClass}
        >
          {content}
        </a>
      ) : (
        <button
          type="button"
          disabled={!enabled}
          title={file.name}
          aria-label={'Preview ' + file.name}
          className={tileClass + ' disabled:cursor-default disabled:opacity-60'}
          onClick={open}
        >
          {content}
        </button>
      )}
    </li>
  )
}

export function CategoryTiles({ files, available, enabled, actions }: Props) {
  const [selected, select] = useState<CategoryEntry>()
  const readPath = selected && externalSource(selected) ? selected.id : undefined
  const ordered = [...files.filter(enabled), ...files.filter((file) => !enabled(file))]
  return (
    <>
      <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {ordered.map((file) => (
          <Tile
            key={entryKey(file)}
            file={file}
            enabled={enabled(file)}
            wsId={actions.wsId}
            open={() => select(file)}
          />
        ))}
      </ul>
      {selected && (
        <Suspense fallback={null}>
          <DrivePreview
            byAccount={actions.byAccount}
            pendingAction={actions.pendingAction}
            entry={selected}
            entries={available}
            wsId={actions.wsId}
            prefix=""
            readPath={readPath}
            close={() => select(undefined)}
            run={actions.run}
          />
        </Suspense>
      )}
    </>
  )
}
