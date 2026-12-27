import { cn } from '@cloudrive/shared/lib'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SidebarGroup,
  SidebarMenuSkeleton,
} from '@cloudrive/shared/ui'
import { Link, useLocation } from '@tanstack/react-router'
import { ChevronRight, Search } from 'lucide-react'
import { useQueryState } from 'nuqs'
import { useEffect, useRef, useState } from 'react'

import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { useAccountLinks } from '../use-account-links'
import { type AccountSort, desktopAccounts, groupedAccounts } from './desktop-account-data'
import { preferenceKey, readPreferences } from './mobile-account-data'
import ProviderGroup from './provider-group'

type Options = { sort: AccountSort; closed: string[]; open: boolean }

function readOptions(key: string): Options {
  try {
    const data = JSON.parse((key && localStorage.getItem(key + '.desktop')) || '{}')
    return {
      sort: data.sort === 'name' ? 'name' : 'email',
      closed: Array.isArray(data.closed) ? data.closed : [],
      open: data.open !== false,
    }
  } catch {
    return { sort: 'email', closed: [], open: true }
  }
}

function save(key: string, value: unknown) {
  try {
    if (!key) return false
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export default function NavAccounts() {
  const { orgId, wsId, isLoading } = useWorkspaceContext()
  const { data: session } = useSession()
  const key = preferenceKey(session?.user.id || '', orgId, wsId)
  if (isLoading) return <SidebarMenuSkeleton showIcon />
  return <Accounts key={key} storageKey={key} org={orgId} ws={wsId} />
}

function Accounts({ storageKey, org, ws }: { storageKey: string; org: string; ws: string }) {
  const { loading, failed, links } = useAccountLinks(ws)
  const [options, setOptions] = useState(() => readOptions(storageKey))
  const [pins, setPins] = useState(() => readPreferences(storageKey).pinned)
  const localOnly = useRef(false)
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) {
        localOnly.current = false
        setPins(readPreferences(storageKey).pinned)
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [storageKey])
  const [query, setQuery] = useState('')
  const [account] = useQueryState('account')
  const [prefix] = useQueryState('prefix')
  const path = prefix?.split('/').filter(Boolean).join('/')
  const drive = useLocation().pathname.replace(/\/$/, '') === '/drive'
  const selected = drive ? account || '' : ''
  const { open, closed, sort } = options
  const pinned = new Set(pins)
  const groups = groupedAccounts(desktopAccounts(links, sort), query, pinned)
  function update(changes: Partial<Options>) {
    const next = { ...options, ...changes }
    setOptions(next)
    if (storageKey) save(storageKey + '.desktop', next)
  }
  function togglePin(id: string) {
    const latest = readPreferences(storageKey)
    const current = localOnly.current ? pins : latest.pinned
    const next = current.includes(id) ? current.filter((p) => p !== id) : [id, ...current]
    setPins(next)
    localOnly.current = !save(storageKey, { ...latest, pinned: next })
  }
  return (
    <SidebarGroup className="border-t px-2 py-2">
      <div className="flex flex-wrap items-center justify-between px-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => update({ open: !open })}
          className="flex h-7 items-center gap-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          <ChevronRight className={cn('size-3.5', open && 'rotate-90')} />
          Accounts
        </button>
        <Link
          to="/storage"
          search={{ org, ws }}
          className="text-xs font-medium text-primary hover:underline"
        >
          Manage
        </Link>
      </div>
      {open &&
        (loading ? (
          <SidebarMenuSkeleton showIcon />
        ) : failed ? (
          <p role="alert" className="text-xs">
            Could not load storage accounts.
          </p>
        ) : !links.length ? (
          <Link to="/storage" search={{ org, ws }} className="p-2 text-xs text-primary">
            Connect a storage account
          </Link>
        ) : (
          <>
            <label className="mt-1 flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-2 focus-within:ring-2 focus-within:ring-ring">
              <Search className="size-3.5 shrink-0 text-muted-foreground" />
              <input
                type="search"
                aria-label="Find account"
                placeholder="Find account"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-w-0 flex-1 text-sm outline-none placeholder:text-muted-foreground"
              />
            </label>
            <div className="flex min-h-8 flex-wrap items-center justify-between px-1 text-xs text-muted-foreground">
              <span>Provider A–Z</span>
              <Select
                value={sort}
                onValueChange={(value) => update({ sort: value === 'name' ? 'name' : 'email' })}
              >
                <SelectTrigger
                  aria-label="Sort within provider"
                  size="xs"
                  className="w-auto max-w-full font-medium md:text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="email">Email A–Z</SelectItem>
                  <SelectItem value="name">Name A–Z</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {!groups.length && (
              <p role="status" className="p-2 text-xs">
                No matching accounts
              </p>
            )}
            {groups.map(([provider, rows]) => (
              <ProviderGroup
                key={provider}
                rows={rows}
                org={org}
                ws={ws}
                drive={drive}
                selected={selected}
                path={path ? path + '/' : ''}
                pinned={pinned}
                togglePin={togglePin}
                query={query}
                closed={closed.includes(provider)}
                onToggle={(hide) =>
                  update({
                    closed: hide
                      ? [...new Set([...closed, provider])]
                      : closed.filter((p) => p !== provider),
                  })
                }
              />
            ))}
          </>
        ))}
    </SidebarGroup>
  )
}
