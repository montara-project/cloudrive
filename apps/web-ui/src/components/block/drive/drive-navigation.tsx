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
import {
  createContext,
  useContext,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { AccountIdentity } from '@/components/layout/account-identity'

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
  const back = index > first
  const forward = index < last
  const value = useMemo(() => ({ back, forward }), [back, forward])
  return <HistoryContext.Provider value={value}>{children}</HistoryContext.Provider>
}

export function DriveNavigation({
  filters,
  name,
  slug,
  brand,
  browse,
  segments,
  folderIds,
}: {
  filters: ReturnType<typeof useDriveFilters>
  browse?: {
    root: string
    depth: number
    navigate: (depth: number) => void
    disableSearch: boolean
  }
  slug?: string
  brand?: string
  name: string
  segments: string[]
  folderIds?: string[]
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
        folderId: depth > 0 ? (folderIds?.[depth - 1] ?? null) : null,
        prefix: depth > 0 ? segments.slice(0, depth).join('/') + '/' : null,
        q: null,
        type: null,
        time: null,
      },
      { history: 'push' }
    )
  return (
    <div className="flex shrink-0 items-center gap-1 [&_button_svg]:max-w-[20px] [&_button_svg]:max-h-[20px] pb-[8px]">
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
            className="size-[32px] disabled:opacity-35"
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
          <span key={i} className="flex min-w-0 shrink-0 max-w-full items-center">
            {i > 0 && <IconChevronRight className="size-3.5 text-muted-foreground" />}
            <button
              type="button"
              title={label}
              aria-current={i === all.length - 1 ? 'page' : undefined}
              className="flex min-w-0 min-h-[32px] @max-[21rem]/toolbar:px-0 cursor-pointer items-center gap-2 rounded px-2 text-muted-foreground hover:bg-muted aria-[current]:font-semibold aria-[current]:text-foreground"
              onClick={() => (browse ? browse.navigate(i) : navigate(i - 1))}
            >
              {!i && <IconCloud className="size-4.5 text-primary @max-[21rem]/toolbar:hidden" />}
              <span className="max-w-[36vw] truncate">
                {!browse && i === 1 ? (
                  <AccountIdentity name={label} brand={brand} slug={slug} />
                ) : (
                  label
                )}
              </span>
            </button>
          </span>
        ))}
      </nav>
      {browse && !expanded && (
        <Button
          variant="ghost"
          size="icon"
          className="size-[36px] sm:hidden"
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
      {browse && (
        <div
          className={
            'relative sm:ml-2 sm:block sm:w-[28%] sm:max-w-96 sm:flex-none ' +
            (expanded ? 'min-w-0 flex-1' : 'hidden')
          }
        >
          <IconSearch className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-3 size-4 text-muted-foreground" />
          <Input
            ref={search}
            type="search"
            className="min-h-[34px] rounded-lg text-base md:text-sm pl-9"
            disabled={browse?.disableSearch}
            aria-label="Search loaded items in this folder"
            placeholder="Search loaded items"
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
      )}
      {expanded && (
        <Button
          variant="ghost"
          size="icon"
          className="size-[36px] sm:hidden"
          aria-label="Close search"
          onClick={() => expand(false)}
        >
          <IconX />
        </Button>
      )}
    </div>
  )
}
