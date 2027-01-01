import { IconCheck, IconLock, IconPlayerPlayFilled } from '@tabler/icons-react'
import { useRef, useEffect, type DOMAttributes } from 'react'

import type { CategoryEntry } from '@/lib/api/services/types/s3'

import { entryKey } from '@/lib/api/services/types/s3'
import { externalSource, googleFileLink } from '@/lib/category-sources'

import type { usePoolSelection } from '../pools/pool-batch'
import type { useDriveActions } from './drive-actions'

import { CategoryThumbnail } from './category-thumbnail'

type Props = {
  files: CategoryEntry[]
  selection: ReturnType<typeof usePoolSelection<CategoryEntry>>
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
  selection,
}: {
  file: CategoryEntry
  enabled: boolean
  wsId: string
  selection: Props['selection']
  open: () => void
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false)
  const cancel = () => clearTimeout(timer.current)
  useEffect(() => cancel, [])
  const id = entryKey(file)
  const checked = selection.has(id)
  const href = enabled ? undefined : googleFileLink(file)
  const gestures: DOMAttributes<HTMLElement> = {
    onPointerDown(e) {
      held.current = false
      if (e.pointerType !== 'touch') return
      cancel()
      timer.current = setTimeout(() => {
        held.current = true
        selection.toggle(id, false)
      }, 500)
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu(e) {
      if (held.current) e.preventDefault()
    },
    onClickCapture(e) {
      if (held.current || e.shiftKey) {
        e.preventDefault()
        e.stopPropagation()
        if (!held.current) selection.toggle(id, true, true)
        held.current = false
      }
    },
  }
  const content = (
    <>
      <CategoryThumbnail tile wsId={wsId} file={file} enabled={enabled} />
      {file.category === 'video' && (
        <IconPlayerPlayFilled
          aria-hidden
          className="absolute bottom-1.5 right-1.5 size-6 rounded-full bg-black/60 p-1.5 text-white"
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
    <li className="group/tile relative aspect-square min-w-0 overflow-hidden select-none">
      {href ? (
        <a
          {...gestures}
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
          {...gestures}
          disabled={!enabled}
          title={file.name}
          aria-label={'Preview ' + file.name}
          className={tileClass + ' disabled:cursor-default disabled:opacity-60'}
          onClick={open}
        >
          {content}
        </button>
      )}
      {checked && (
        <span className="pointer-events-none absolute inset-0 rounded-sm bg-primary/15 ring-2 ring-inset ring-primary" />
      )}
      <button
        type="button"
        {...gestures}
        role="checkbox"
        aria-checked={checked}
        aria-label={'Select ' + file.name}
        className={
          'absolute top-0 left-0 grid size-11 cursor-pointer place-items-center focus-visible:ring-2 focus-visible:ring-inset group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 ' +
          (selection.selected.length ? '' : 'opacity-0')
        }
        onClick={() => selection.toggle(id, false)}
      >
        <span
          className={
            'grid size-5 place-items-center rounded border-2 border-white shadow ' +
            (checked ? 'bg-primary text-primary-foreground' : 'bg-black/40')
          }
        >
          {checked && <IconCheck size={16} />}
        </span>
      </button>
    </li>
  )
}

export function CategoryTiles({ files, available, enabled, actions, selection }: Props) {
  return (
    <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {files.map((file) => (
        <Tile
          key={entryKey(file)}
          file={file}
          selection={selection}
          enabled={enabled(file)}
          wsId={actions.wsId}
          open={() => actions.openPreview({ entry: file, entries: available })}
        />
      ))}
    </ul>
  )
}
