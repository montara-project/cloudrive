import { useEffect, useState } from 'react'

import type { PoolQueue } from './pool-queue'

import { DEFAULT_CHUNK, MAX_CHUNK } from './pool-chunk'

export const uploadModes = {
  save: { label: 'Save', files: 1, chunk: DEFAULT_CHUNK / 2 },
  balanced: { label: 'Balanced', files: 3, chunk: DEFAULT_CHUNK },
  fast: { label: 'Fast', files: 4, chunk: MAX_CHUNK },
} as const
export type UploadMode = keyof typeof uploadModes

const MODE = 'pools:upload-mode'
const AWAKE = 'pools:keep-awake'

// Storage can be missing or blocked. Then a choice lasts until the page closes.
function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The choice still applies to this page.
  }
}

export function savedMode(): UploadMode {
  const mode = read(MODE)
  return mode && Object.hasOwn(uploadModes, mode) ? (mode as UploadMode) : 'balanced'
}

export const canKeepAwake = () => typeof navigator !== 'undefined' && !!navigator.wakeLock

/** Holds a screen wake lock until the returned function is called. */
export function keepAwake() {
  let stopped = false
  let asking = false
  let lock: WakeLockSentinel | undefined
  const ask = async () => {
    if (stopped || asking || document.visibilityState !== 'visible' || (lock && !lock.released))
      return
    asking = true
    try {
      lock = await navigator.wakeLock?.request('screen')
      // The uploads may have finished while the browser was deciding.
      if (stopped) void lock?.release().catch(() => {})
    } catch {
      // Refused, for example on low battery. Asked again when the page is next shown.
    } finally {
      asking = false
    }
  }
  // The browser drops the lock whenever the page is hidden.
  const changed = () => void ask()
  document.addEventListener('visibilitychange', changed)
  void ask()
  return () => {
    stopped = true
    document.removeEventListener('visibilitychange', changed)
    void lock?.release().catch(() => {})
  }
}

export function useUploadSettings(queue: PoolQueue, uploading: boolean) {
  const [mode, setMode] = useState(savedMode)
  const [awake, setAwake] = useState(() => read(AWAKE) === '1')
  const holding = awake && uploading && canKeepAwake()
  useEffect(() => (holding ? keepAwake() : undefined), [holding])
  return {
    mode,
    setMode: (next: UploadMode) => {
      setMode(next)
      write(MODE, next)
      void queue.setLimit(uploadModes[next].files, uploadModes[next].chunk)
    },
    /** Missing when the browser cannot keep the screen on. */
    awake: canKeepAwake() ? awake : undefined,
    setAwake: (next: boolean) => {
      setAwake(next)
      write(AWAKE, next ? '1' : '0')
    },
  }
}
export type UploadSettings = ReturnType<typeof useUploadSettings>
