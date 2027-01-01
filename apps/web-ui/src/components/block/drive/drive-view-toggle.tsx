import { cn } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { IconGridDots, IconLayoutGrid, IconList } from '@tabler/icons-react'
import { useState } from 'react'

import type { SortField, SortOrder } from './drive-display'

export function useDriveDisplay() {
  const [view, changeView] = useState(() =>
    typeof window !== 'undefined' && window.localStorage.getItem('drive:view') === 'grid'
      ? 'grid'
      : 'list'
  )
  function setView(value: string) {
    changeView(value)
    localStorage.setItem('drive:view', value)
  }
  return { view, setView, ...useDriveSort() }
}

// Each category tab remembers its own view.
export function useCategoryView(tab: string, initial: string) {
  const key = 'categories:view:' + tab
  const [views, setViews] = useState<Record<string, string>>({})
  const saved = typeof window !== 'undefined' ? window.localStorage.getItem(key) : null
  function setView(value: string) {
    setViews({ ...views, [key]: value })
    localStorage.setItem(key, value)
  }
  return { view: views[key] ?? saved ?? initial, setView }
}

export function useDriveSort() {
  const [sort, setSort] = useState<SortOrder>({ field: 'modified', direction: 'desc' })
  function changeSort(field: SortField) {
    setSort({
      field,
      direction:
        sort.field === field
          ? sort.direction === 'desc'
            ? 'asc'
            : 'desc'
          : field === 'name'
            ? 'asc'
            : 'desc',
    })
  }
  return { sort, changeSort }
}

export function DriveViewToggle({
  view,
  setView,
  tiles,
}: Pick<ReturnType<typeof useDriveDisplay>, 'setView'> & { view: string; tiles?: boolean }) {
  return (
    <div className="ml-[4px] flex rounded-lg bg-muted p-[2px]">
      {(
        [
          ['list', IconList, 'List view'],
          ['grid', IconLayoutGrid, 'Grid view'],
          ...(tiles ? [['tiles', IconGridDots, 'Tiles view'] as const] : []),
        ] as const
      ).map(([value, Icon, label]) => (
        <Button
          key={value}
          variant="ghost"
          size="icon"
          className={cn('size-[28px]', view === value && 'bg-background text-primary shadow-sm')}
          aria-label={label}
          aria-pressed={view === value}
          title={label}
          onClick={() => setView(value)}
        >
          <Icon />
        </Button>
      ))}
    </div>
  )
}
