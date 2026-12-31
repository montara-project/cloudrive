import { useCallback, useSyncExternalStore } from 'react'

import { preferenceKey, readPreferences } from './mobile-account-data'

const PINS_EVENT = 'cloudrive:account-pins-change'
const EMPTY: string[] = []
const cache = new Map<string, { raw: string | null; ids: string[] }>()

function subscribe(onStoreChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith('cloudrive.accounts.')) {
      cache.clear()
      onStoreChange()
    }
  }
  const onLocal = () => onStoreChange()
  window.addEventListener('storage', onStorage)
  window.addEventListener(PINS_EVENT, onLocal)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(PINS_EVENT, onLocal)
  }
}

function getPinnedSnapshot(key: string): string[] {
  if (!key) return EMPTY
  try {
    const raw = localStorage.getItem(key)
    const cached = cache.get(key)
    if (cached && cached.raw === raw) return cached.ids
    const ids = readPreferences(key).pinned
    cache.set(key, { raw, ids })
    return ids
  } catch {
    return cache.get(key)?.ids ?? EMPTY
  }
}

export function useAccountPins(userId: string, orgId: string, wsId: string) {
  const key = preferenceKey(userId, orgId, wsId)
  const pinned = useSyncExternalStore(
    subscribe,
    () => getPinnedSnapshot(key),
    () => EMPTY
  )

  const togglePin = useCallback(
    (accountId: string) => {
      if (!key) return
      const latest = readPreferences(key)
      const current = cache.get(key)?.ids ?? latest.pinned
      const next = current.includes(accountId)
        ? current.filter((id) => id !== accountId)
        : [accountId, ...current]
      const payload = JSON.stringify({ ...latest, pinned: next })
      cache.set(key, { raw: payload, ids: next })
      try {
        localStorage.setItem(key, payload)
      } catch {
        // Keep the updated pin list in memory when storage is unavailable.
      }
      window.dispatchEvent(new CustomEvent(PINS_EVENT, { detail: { key } }))
    },
    [key]
  )

  const isPinned = useCallback((accountId: string) => pinned.includes(accountId), [pinned])

  return { pinned, isPinned, togglePin, storageKey: key }
}
