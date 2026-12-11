'use client'

import { useSyncExternalStore } from 'react'

const FALLBACK = 'cloudrive.us.ci/drive?q=roadmap'

function subscribe() {
  return () => {}
}

function getSnapshot() {
  return `${window.location.host}/drive?q=roadmap`
}

export function HeroUrl() {
  const url = useSyncExternalStore(subscribe, getSnapshot, () => FALLBACK)

  return (
    <p className="flex h-8 min-w-0 flex-1 items-center truncate rounded-lg bg-[#f1f5f9] px-3 font-mono text-xs text-[#475569]">
      {url}
    </p>
  )
}
