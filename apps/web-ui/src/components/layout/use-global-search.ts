import { hrefToLocation } from '@cloudrive/shared/lib'
import { useSidebar } from '@cloudrive/shared/ui'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Server } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import type { DriveEntry } from '@/lib/api/services/types/s3'

import { useChanges704 } from '@/components/block/drive/tools704-sync'
import { s3Guides } from '@/components/block/storage/s3-guides'
import { useAccountPins } from '@/components/layout/sidebar/use-account-pins'
import { NAV_FILES, NAV_STORAGE, SIDEBAR_MENU } from '@/data/sidebar-menu'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { useAccountLinks } from './use-account-links'

const NAV_ITEMS = [
  ...NAV_FILES,
  ...NAV_STORAGE,
  { title: 'S3 Gateway', url: '/settings/s3', icon: Server },
  ...SIDEBAR_MENU.navSetting,
]

export type GlobalSearchState = {
  containerRef: React.RefObject<HTMLDivElement | null>
  listId: string
  desktopInputRef: React.RefObject<HTMLInputElement | null>
  mobileInputRef: React.RefObject<HTMLInputElement | null>
  accounts: ReturnType<typeof useAccountLinks>['links']
  accountRows: SearchRow[]
  activateRow: (row: SearchRow) => void
  advanced: string | undefined
  canSearchFiles: boolean
  closeSearch: (clear?: boolean) => void
  fileEntries: DriveEntry[]
  fileRows: SearchRow[]
  filesQuery: { isFetching: boolean; isError: boolean }
  indexedAt: string | undefined
  go: (url: string) => void
  google: { id: string; name: string }[]
  input: string
  isPinned: (id: string) => boolean
  matchingAccounts: GlobalSearchState['accounts']
  navRows: SearchRow[]
  onInputKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
  rowIndex: (key: string) => number
  rows: SearchRow[]
  safeActiveIndex: number
  setActiveIndex: React.Dispatch<React.SetStateAction<number>>
  setAdvanced: React.Dispatch<React.SetStateAction<string | undefined>>
  setInput: React.Dispatch<React.SetStateAction<string>>
  setOpen: (value: boolean) => void
  setOpenMobile: (value: boolean) => void
  togglePin: (id: string) => void
  visibleAccounts: GlobalSearchState['accounts']
  wsId: string
}

export type SearchRow =
  | { kind: 'account'; id: string; key: string }
  | { kind: 'account-more'; key: string }
  | { kind: 'file'; key: string; url: string; index: number }
  | { kind: 'file-all'; key: string; url: string }
  | { kind: 'google-advanced'; key: string }
  | { kind: 'nav'; key: string; url: string; title: string; icon?: typeof Server }

function useDebouncedValue(value: string, delay = 220) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay])
  return debounced
}

/**
 * State behind the global search panel: the input term, the accounts, live
 * drive and navigation rows it resolves to, and every way the panel closes or
 * navigates. Kept out of the component so the markup stays a rendering of it.
 */
export function useGlobalSearch({
  open,
  setOpen,
}: {
  open: boolean
  setOpen: (value: boolean) => void
}) {
  const navigate = useNavigate()
  const listId = useId()
  // Refs live with the state that drives them: the keyboard shortcut focuses
  // whichever input the current breakpoint renders.
  const containerRef = useRef<HTMLDivElement>(null)
  const desktopInputRef = useRef<HTMLInputElement>(null)
  const mobileInputRef = useRef<HTMLInputElement>(null)
  const { wsId, orgId } = useWorkspaceContext()
  const { data: session } = useSession()
  const { isPinned, togglePin } = useAccountPins(session?.user.id || '', orgId, wsId)
  const { links: accounts } = useAccountLinks(wsId)
  const { setOpenMobile } = useSidebar()

  const google = useMemo(
    () =>
      accounts
        .filter((a) => a.slug === 'google_drive' && a.href.startsWith('/drive?'))
        .map((a) => ({ id: a.id, name: a.label })),
    [accounts]
  )
  useChanges704(
    wsId,
    google.map((a) => a.id)
  )

  const [input, setInput] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [advanced, setAdvanced] = useState<string>()
  const term = input.trim()
  const lowerTerm = term.toLowerCase()
  const debouncedTerm = useDebouncedValue(term, 220)
  const canSearchFiles = !!wsId && Array.from(term).length >= 2
  const canQueryFiles = !!wsId && Array.from(debouncedTerm).length >= 2

  const filesQuery = useInfiniteQuery({
    ...queries.drive.search(wsId, debouncedTerm),
    enabled: open && canQueryFiles,
  })

  const fileEntries = useMemo(() => {
    if (!canQueryFiles) return []
    return (filesQuery.data?.pages ?? []).flatMap((page) => page.data).slice(0, 6)
  }, [canQueryFiles, filesQuery.data])

  const indexed = canQueryFiles && filesQuery.data?.pages[0]?.metadata.index_updated_at
  const indexedAt = typeof indexed === 'string' ? indexed : undefined

  const matchingAccounts = useMemo(() => {
    if (!wsId) return []
    if (!lowerTerm) return accounts.slice(0, 5)
    return accounts.filter((account) => {
      const provider = s3Guides.get(account.brand ?? '')?.name ?? account.providerName ?? ''
      const haystack =
        `${provider} ${account.slug ?? ''} ${account.display_name} ${account.label} ${account.account_email ?? ''} ${account.id}`.toLowerCase()
      return haystack.includes(lowerTerm)
    })
  }, [wsId, accounts, lowerTerm])

  const visibleAccounts = matchingAccounts.slice(0, 5)

  const matchingNav = useMemo(() => {
    if (!lowerTerm) return NAV_ITEMS.slice(0, 6)
    return NAV_ITEMS.filter((item) => item.title.toLowerCase().includes(lowerTerm))
  }, [lowerTerm])

  const closeSearch = useCallback(
    (clear = false) => {
      setOpen(false)
      if (clear) setInput('')
      desktopInputRef.current?.blur()
      mobileInputRef.current?.blur()
    },
    [setOpen]
  )

  const go = useCallback(
    (url: string) => {
      setInput('')
      setOpen(false)
      setOpenMobile(false)
      desktopInputRef.current?.blur()
      mobileInputRef.current?.blur()
      const { to, search } = hrefToLocation(url)
      if (orgId) search.org = orgId
      if (wsId) search.ws = wsId
      void navigate({ to, search })
    },
    [navigate, orgId, wsId, setOpen, setOpenMobile]
  )

  const rows = useMemo<SearchRow[]>(() => {
    const list: SearchRow[] = []
    for (const acc of visibleAccounts) {
      list.push({ kind: 'account', id: acc.id, key: `acc:${acc.id}` })
    }
    if (
      matchingAccounts.length > 0 &&
      (lowerTerm || matchingAccounts.length > visibleAccounts.length)
    ) {
      list.push({ kind: 'account-more', key: 'acc-more' })
    }
    if (canSearchFiles) {
      fileEntries.forEach((entry, index) => {
        const params = new URLSearchParams()
        if (entry.account_id) params.set('account', entry.account_id)
        if (entry.type === 'folder' && entry.prefix) params.set('prefix', entry.prefix)
        else if (entry.prefix) params.set('prefix', entry.prefix)
        else params.set('q', entry.name)
        list.push({
          kind: 'file',
          key: `file:${entry.account_id}:${entry.id}`,
          url: `/drive?${params.toString()}`,
          index,
        })
      })
      list.push({
        kind: 'file-all',
        key: 'file-all',
        url: `/drive?q=${encodeURIComponent(term)}`,
      })
    }
    if (wsId && google.length > 0) {
      list.push({ kind: 'google-advanced', key: 'google-advanced' })
    }
    for (const item of matchingNav) {
      list.push({
        kind: 'nav',
        key: `nav:${item.title}`,
        url: item.url,
        title: item.title,
        icon: item.icon as unknown as typeof Server,
      })
    }
    return list
  }, [
    visibleAccounts,
    matchingAccounts.length,
    lowerTerm,
    canSearchFiles,
    fileEntries,
    term,
    wsId,
    google.length,
    matchingNav,
  ])

  const safeActiveIndex = rows.length ? Math.min(activeIndex, rows.length - 1) : 0

  // Global keyboard shortcut: Cmd/Ctrl+K toggles, Escape closes when open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        if (open) {
          closeSearch(false)
        } else {
          setOpenMobile(false)
          setOpen(true)
          window.requestAnimationFrame(() => {
            if (window.matchMedia('(min-width: 768px)').matches) {
              desktopInputRef.current?.focus()
            } else {
              mobileInputRef.current?.focus()
            }
          })
        }
      } else if (event.key === 'Escape' && open) {
        event.preventDefault()
        closeSearch(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen, setOpenMobile, closeSearch])

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      if (window.matchMedia('(min-width: 768px)').matches) {
        desktopInputRef.current?.focus()
      } else {
        mobileInputRef.current?.focus()
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  const activateRow = (row: SearchRow) => {
    if (row.kind === 'account') {
      const acc = accounts.find((item) => item.id === row.id)
      if (acc) go(acc.href)
      return
    }
    if (row.kind === 'account-more') {
      go(term ? `/storage?q=${encodeURIComponent(term)}` : '/storage')
      return
    }
    if (row.kind === 'file' || row.kind === 'file-all' || row.kind === 'nav') {
      go(row.url)
      return
    }
    if (row.kind === 'google-advanced') {
      setAdvanced(term)
      setOpen(false)
      setInput('')
      setOpenMobile(false)
    }
  }

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((prev) =>
        rows.length ? (Math.min(prev, rows.length - 1) + 1) % rows.length : 0
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((prev) =>
        rows.length ? (Math.min(prev, rows.length - 1) - 1 + rows.length) % rows.length : 0
      )
    } else if (event.key === 'Enter' && rows[safeActiveIndex]) {
      event.preventDefault()
      activateRow(rows[safeActiveIndex])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeSearch(false)
    }
  }

  const accountRows = rows.filter((r) => r.kind === 'account' || r.kind === 'account-more')
  const fileRows = rows.filter(
    (r) => r.kind === 'file' || r.kind === 'file-all' || r.kind === 'google-advanced'
  )
  const navRows = rows.filter((r) => r.kind === 'nav')
  const rowIndex = (key: string) => rows.findIndex((r) => r.key === key)

  return {
    accounts,
    containerRef,
    listId,
    desktopInputRef,
    mobileInputRef,
    accountRows,
    activateRow,
    advanced,
    canSearchFiles,
    closeSearch,
    fileEntries,
    fileRows,
    filesQuery,
    go,
    google,
    indexedAt,
    input,
    isPinned,
    matchingAccounts,
    navRows,
    onInputKeyDown,
    rowIndex,
    rows,
    safeActiveIndex,
    setActiveIndex,
    setAdvanced,
    setInput,
    setOpen,
    setOpenMobile,
    togglePin,
    visibleAccounts,
    wsId,
  }
}
