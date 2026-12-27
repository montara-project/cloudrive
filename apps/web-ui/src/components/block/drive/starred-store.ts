import { useSyncExternalStore } from 'react'

import type { DriveAction } from '@/lib/api/services/types/s3'

// ── Starred files, stored per workspace ────────────────────────────────────
//
// The API has no favorites endpoint yet, so a star is a local bookmark: the
// file's account ID and full path is kept in localStorage against the workspace that saw
// it. That keeps the view honest — it only ever lists objects it can still
// verify against a live listing — and it survives reloads without pretending
// to be shared across devices.

const storageKey = (wsId: string) => `cloudrive.starred.${wsId}`

/** Keep the original root-level IDs and qualify nested files by their parent. */
export function starredId(accountId: string, name: string, prefix = '') {
  const path = prefix.replace(/^\//, '')
  return `${accountId}/${path && !path.endsWith('/') ? path + '/' : path}${name}`
}

export function starredFolders(ids: string[]) {
  const folders = new Map<string, { account: string; prefix: string }>()
  for (const id of ids) {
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

/**
 * useStarred reads and writes this browser's bookmarks for one workspace.
 * Returns the ids plus a `toggle` that persists and notifies every reader.
 */
export function useStarred(wsId: string | undefined) {
  const id = wsId ?? ''
  const ids = useSyncExternalStore(
    (onChange) => subscribe(id, onChange),
    () => getSnapshot(id),
    () => EMPTY
  )

  const toggle = (entryId: string) => {
    if (!wsId) return
    const next = ids.includes(entryId)
      ? ids.filter((entry) => entry !== entryId)
      : [...ids, entryId]

    save(id, next)
  }

  return { ids, toggle }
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
