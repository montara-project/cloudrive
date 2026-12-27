import { useMemo, useSyncExternalStore } from 'react'

import type { DriveAction, DriveEntry } from '@/lib/api/services/types/s3'

// Local bookmarks include legacy Google favorites until explicitly removed.
const storageKey = (wsId: string) => `cloudrive.starred.${wsId}`

// Folder IDs end in / so a prefix can coexist with a file of the same name.
export function starredId(
  accountId: string,
  name: string,
  prefix = '',
  type: DriveEntry['type'] = 'file'
) {
  const path = prefix.replace(/^\//, '')
  return `${accountId}/${path && !path.endsWith('/') ? path + '/' : path}${name}${type === 'folder' ? '/' : ''}`
}

export function pinnedIds(entries: DriveEntry[], local: string[]) {
  return [
    ...new Set([
      ...entries
        .filter((e) => e.type === 'folder' && !e.unlinked && !e.read_only)
        .map((e) => starredId(e.account_id, e.name, e.prefix, e.type)),
      ...local,
    ]),
  ]
}

export function sidebarFolders(ids: string[]) {
  const items = []
  for (const id of ids) {
    if (!id.endsWith('/')) continue
    const start = id.indexOf('/')
    const prefix = id.slice(start + 1)
    const name = prefix.slice(0, -1).split('/').pop()
    if (start < 1 || !name) continue
    if (items.length === 7) return { items, hasMore: true }
    items.push({ id, name, account: id.slice(0, start), prefix })
  }
  return { items, hasMore: false }
}

export function starredFolders(ids: string[]) {
  const folders = new Map<string, { account: string; prefix: string }>()
  for (const entry of ids) {
    const id = entry.replace(/\/$/, '')
    const start = id.indexOf('/')
    const end = id.lastIndexOf('/')
    if (start < 1 || end === id.length - 1) continue
    folders.set(id.slice(0, end + 1), {
      account: id.slice(0, start),
      prefix: id.slice(start + 1, end + 1),
    })
  }
  return [...folders.values()]
}

const EMPTY: string[] = []

// Parsed lists are cached per workspace so `getSnapshot` can return a stable
// reference — `useSyncExternalStore` re-renders on every identity change, and
// re-parsing on each read would loop forever.
const cache = new Map<string, string[]>()
const listeners = new Map<string, Set<() => void>>()

function read(wsId: string): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey(wsId))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    // A corrupted entry should cost the user their bookmarks, not the page.
    return EMPTY
  }
}

function getSnapshot(wsId: string): string[] {
  const cached = cache.get(wsId)
  if (cached) return cached

  const ids = typeof window === 'undefined' ? EMPTY : read(wsId)
  cache.set(wsId, ids)
  return ids
}

function subscribe(wsId: string, onChange: () => void) {
  const forWorkspace = listeners.get(wsId) ?? new Set<() => void>()
  forWorkspace.add(onChange)
  listeners.set(wsId, forWorkspace)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== storageKey(wsId)) return
    cache.delete(wsId)
    forWorkspace.forEach((listener) => listener())
  }
  window.addEventListener('storage', onStorage)

  return () => {
    forWorkspace.delete(onChange)
    if (forWorkspace.size === 0) listeners.delete(wsId)
    window.removeEventListener('storage', onStorage)
  }
}

export function workspaceStars(wsId: string) {
  return {
    subscribe: (onChange: () => void) => subscribe(wsId, onChange),
    getSnapshot: () => (wsId ? getSnapshot(wsId) : EMPTY),
    toggle(entryId: string) {
      if (!wsId) return
      const ids = getSnapshot(wsId)
      const next = ids.includes(entryId)
        ? ids.filter((entry) => entry !== entryId)
        : [...ids, entryId]
      save(wsId, next)
    },
  }
}

export function useStarred(wsId: string | undefined) {
  const store = useMemo(() => workspaceStars(wsId ?? ''), [wsId])
  const ids = useSyncExternalStore(store.subscribe, store.getSnapshot, () => EMPTY)
  return { ids, toggle: store.toggle }
}

function save(id: string, next: string[]) {
  cache.set(id, next)
  try {
    window.localStorage.setItem(storageKey(id), JSON.stringify(next))
  } catch {
    // Quota or a locked-down browser: keep the in-memory view usable.
  }
  listeners.get(id)?.forEach((listener) => listener())
}

// Google folder mutations also change the paths of bookmarked descendants.
// S3 can have both a file and a prefix with the same name.
export function updatedStars(ids: string[], request: DriveAction) {
  const { action, account, key } = request
  if (action === 'download' || action === 'upload' || action === 'folder') return ids
  const source = starredId(account, key)
  const split = key.lastIndexOf('/') + 1
  const target =
    action === 'rename'
      ? starredId(account, request.destination, key.slice(0, split))
      : action === 'move'
        ? starredId(account, key.slice(split), request.destination)
        : null
  const next = ids.flatMap((id) => {
    if (id !== source && (action === 'delete' || !id.startsWith(source + '/'))) return [id]
    return target ? [target + id.slice(source.length)] : []
  })
  return [...new Set(next)]
}

export function syncStars(wsId: string, request: DriveAction) {
  const ids = getSnapshot(wsId)
  const next = updatedStars(ids, request)
  if (ids.length !== next.length || ids.some((id, index) => id !== next[index])) save(wsId, next)
}
