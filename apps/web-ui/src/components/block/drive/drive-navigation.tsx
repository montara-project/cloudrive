import { Button, Input } from '@cloudrive/shared/ui'
import {
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconChevronRight,
  IconSearch,
  IconX,
  IconCloud,
} from '@tabler/icons-react'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { createContext, useContext, type ReactNode, useEffect, useRef, useState } from 'react'

import type { useDriveFilters } from './drive-filters'

const HistoryContext = createContext({ back: false, forward: false })

// Keep the bounds mounted when All Files switches to a Google read path.
export function DriveHistory({ children }: { children: ReactNode }) {
  const index = useRouterState({ select: (s) => s.location.state.__TSR_index })
  const [first] = useState(index)
  const [last, setLast] = useState(index)
  const router = useRouter()
  useEffect(
    () =>
      router.history.subscribe(({ action, location }) => {
        if (action.type === 'PUSH') setLast(location.state.__TSR_index)
      }),
    [router]
  )
  return (
    <HistoryContext.Provider value={{ back: index > first, forward: index < last }}>
      {children}
    </HistoryContext.Provider>
  )
}

export function DriveNavigation({
  filters,
  name,
  browse,
  segments,
}: {
  filters: ReturnType<typeof useDriveFilters>
  browse?: {
    root: string
    depth: number
    navigate: (depth: number) => void
    disableSearch: boolean
  }
  name: string
  segments: string[]
}) {
  const [{ account, q }, set] = filters
  const { back, forward } = useContext(HistoryContext)
  const [expanded, expand] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const path = useRef<HTMLElement>(null)
  const prefix = segments.join('/')
  useEffect(() => {
    if (path.current) path.current.scrollLeft = path.current.scrollWidth
  }, [account, prefix])
  const navigate = (depth: number) =>
    void set(
      {
        account: depth < 0 ? null : account,
        prefix: depth > 0 ? segments.slice(0, depth).join('/') + '/' : null,
        q: null,
        type: null,
        time: null,
      },
      { history: 'push' }
    )
  return (
    <div className="flex items-center gap-1 pb-2">
      <div className={expanded ? 'hidden sm:flex' : 'flex'}>
        {(
          [
            ['Back', IconArrowLeft, !back, () => history.back()],
            ['Forward', IconArrowRight, !forward, () => history.forward()],
            [
              'Up',
              IconArrowUp,
              !browse && !account && !q,
              () =>
                browse
                  ? browse.navigate(browse.depth - 1)
                  : q
                    ? void set({ q: null })
                    : navigate(segments.length - 1),
            ],
          ] as const
        ).map(([label, Icon, disabled, action]) => (
          <Button
            key={label}
            variant="ghost"
            size="icon"
            className="size-8 disabled:opacity-35"
            aria-label={label}
            title={label}
            disabled={disabled}
            onClick={action}
          >
            <Icon className="size-4.5" />
          </Button>
        ))}
      </div>
      <nav
        ref={path}
        aria-label="Folder path"
        className={
          'min-w-0 flex-1 items-center gap-0.5 overflow-x-auto rounded-lg border px-1 text-sm whitespace-nowrap [scrollbar-width:none] sm:flex ' +
          (expanded ? 'hidden' : 'flex')
        }
      >
        {(browse
          ? [browse.root, ...segments]
          : ['All Files', ...(account ? [name, ...segments] : [])]
        ).map((label, i, all) => (
          <span key={i} className="flex items-center">
            {i > 0 && <IconChevronRight className="size-3.5 text-muted-foreground" />}
            <button
              type="button"
              title={label}
              aria-current={i === all.length - 1 ? 'page' : undefined}
              className="flex h-8 cursor-pointer items-center gap-2 rounded px-2 text-muted-foreground hover:bg-muted aria-[current]:font-semibold aria-[current]:text-foreground"
              onClick={() => (browse ? browse.navigate(i) : navigate(i - 1))}
            >
              {!i && <IconCloud className="size-4.5 text-primary" />}
              <span className="max-w-[36vw] truncate">{label}</span>
            </button>
          </span>
        ))}
      </nav>
      {!expanded && (
        <Button
          variant="ghost"
          size="icon"
          className="sm:hidden"
          disabled={browse?.disableSearch}
          aria-label="Show search"
          onClick={() => {
            expand(true)
            requestAnimationFrame(() => search.current?.focus())
          }}
        >
          <IconSearch />
        </Button>
      )}
      <div
        className={
          'relative sm:ml-2 sm:block sm:w-[28%] sm:max-w-96 sm:flex-none ' +
          (expanded ? 'flex-1' : 'hidden')
        }
      >
        <IconSearch className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input
          ref={search}
          type="search"
          className="h-[34px] rounded-lg pl-9"
          disabled={browse?.disableSearch}
          aria-label={browse ? 'Search loaded items in this folder' : 'Search files'}
          placeholder={
            browse ? 'Search loaded items' : account ? 'Search ' + name : 'Search all files'
          }
          value={q}
          onChange={(e) => void set({ q: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              void set({ q: null })
              expand(false)
            }
          }}
        />
      </div>
      {expanded && (
        <Button
          variant="ghost"
          size="icon"
          className="sm:hidden"
          aria-label="Close search"
          onClick={() => expand(false)}
        >
          <IconX />
        </Button>
      )}
    </div>
  )
}
