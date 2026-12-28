import { IconCheck, IconMoon, IconSun } from '@tabler/icons-react'
import { useRef, useState } from 'react'

import { MockDrive } from './appearance-parts'

export function SplitPreview({ resolvedTheme }: { resolvedTheme?: string }) {
  const [split, setSplit] = useState(50)
  const splitRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  return (
    <div
      ref={splitRef}
      className="relative mx-auto @container aspect-[1192/392] min-h-56 w-full max-w-[1192px] touch-none overflow-hidden rounded-xl border border-border shadow-xs select-none"
      role="slider"
      aria-label="Preview split between light and dark"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(split)}
      tabIndex={0}
      onPointerMove={(event) => {
        if (!draggingRef.current || !splitRef.current) return
        const rect = splitRef.current.getBoundingClientRect()
        setSplit(Math.min(92, Math.max(8, ((event.clientX - rect.left) / rect.width) * 100)))
      }}
      onPointerUp={() => {
        draggingRef.current = false
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') setSplit((v) => Math.max(8, v - 4))
        if (event.key === 'ArrowRight') setSplit((v) => Math.min(92, v + 4))
      }}
    >
      <div className="absolute inset-0">
        <MockDrive dark={false} />
      </div>
      <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
        <MockDrive dark />
      </div>
      <div
        className="absolute inset-y-0 w-[60px] -translate-x-1/2 bg-gradient-to-r from-transparent via-primary/15 to-transparent"
        style={{ left: `${split}%` }}
        aria-hidden="true"
      />
      <div
        className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-primary"
        style={{ left: `${split}%` }}
        aria-hidden="true"
      />
      <button
        type="button"
        aria-label="Drag to compare light and dark"
        onPointerDown={(event) => {
          draggingRef.current = true
          ;(event.target as HTMLElement).setPointerCapture?.(event.pointerId)
        }}
        className="absolute top-1/2 left-1/2 flex h-9 w-[92px] -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center gap-1.5 rounded-full border-2 border-primary bg-card shadow-[0_4px_12px_rgba(15,23,43,0.2)]"
        style={{ left: `${split}%` }}
      >
        <IconSun className="size-3.5 text-amber-800 dark:text-amber-200" aria-hidden="true" />
        <span className="flex flex-col gap-[2px]" aria-hidden="true">
          <span className="h-[2px] w-3 rounded-full bg-primary" />
          <span className="h-[2px] w-3 rounded-full bg-primary" />
        </span>
        <IconMoon className="size-3.5 text-muted-foreground" aria-hidden="true" />
      </button>
      <span className="absolute bottom-2 left-2 @md:bottom-4 @md:left-4 max-w-[calc(100%-1rem)] inline-flex items-center gap-1.5 rounded-full bg-[#0f172b] px-2.5 py-1 text-xs font-bold text-white">
        <IconCheck className="size-3" aria-hidden="true" />
        {resolvedTheme === 'dark' ? 'Dark · selected' : 'Light · selected'}
      </span>
      <span className="absolute right-4 bottom-4 hidden @md:inline-flex items-center rounded-full bg-white px-2.5 py-1 text-xs font-bold text-[#0f172b] shadow-xs">
        {resolvedTheme === 'dark' ? 'Light · drag to try' : 'Dark · drag to try'}
      </span>
    </div>
  )
}
