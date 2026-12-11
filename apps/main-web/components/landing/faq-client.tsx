'use client'

import { useState } from 'react'

import { SearchIcon } from '@/components/landing/icons'
import { DOCS_URL } from '@/lib/constants/site'

const RESULTS = [
  {
    q: 'Does Cloudrive copy or move my files?',
    a: 'No. Cloudrive is zero-copy: we index metadata and stream content on demand through the provider’s own API. Your files never leave their original location, and deleting a source disconnects it cleanly.',
    source: 'SOURCE · PROVIDER API · STREAMED ON DEMAND',
  },
  { q: 'How is this different from just mounting multiple drives?', a: null, source: null },
  { q: 'Is my data secure?', a: null, source: null },
  { q: 'What happens if I disconnect a provider?', a: null, source: null },
  { q: 'Can I self-host Cloudrive?', a: null, source: null },
] as const

export function FaqClient() {
  const [active, setActive] = useState(0)
  const first = RESULTS[0]

  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-white shadow-[0_30px_80px_-40px_rgba(15,23,43,0.25)]">
      <div className="flex items-center gap-3.5 bg-[#f7f9fb] px-6 py-[18px]">
        <SearchIcon className="size-[22px] shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-base font-extrabold text-foreground">
          copy or move my files?
        </span>
        <span aria-hidden="true" className="h-6 w-0.5 shrink-0 animate-pulse bg-primary" />
        <kbd className="shrink-0 rounded-lg border border-border bg-white px-3 py-1.5 font-mono text-[13px] font-bold text-[#62748e]">
          ⌘K
        </kbd>
        <span className="hidden shrink-0 text-xs font-bold text-[#8a97ab] sm:block">
          1 answer · 0.03s
        </span>
      </div>

      <div className="grid md:grid-cols-[300px_1fr]">
        <div className="border-b border-border bg-[#f7f9fb] p-[26px] md:border-r md:border-b-0">
          <p className="font-mono text-[11px] font-bold tracking-wider text-[#8a97ab]">
            RESULTS — 5 FOUND
          </p>
          <div className="mt-4 space-y-2.5">
            {RESULTS.map((r, i) => {
              const isActive = i === active
              return (
                <button
                  key={r.q}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActive(i)}
                  className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-3 text-left transition-colors duration-200 ${
                    isActive ? 'bg-white shadow-sm' : 'hover:bg-white/70'
                  }`}
                >
                  <span
                    className={`pt-px font-mono text-xs font-bold ${isActive ? 'text-primary' : 'text-[#8a97ab]'}`}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span
                    className={`text-[12.5px] leading-snug ${isActive ? 'font-extrabold text-foreground' : 'font-semibold text-[#62748e]'}`}
                  >
                    {r.q}
                  </span>
                  {isActive && (
                    <span className="ml-auto pt-px font-mono text-[#8a97ab]" aria-hidden="true">
                      ↵
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <p className="mt-5 font-mono text-[11px] font-bold text-[#8a97ab]">
            ESC to clear · ↑↓ to browse
          </p>
        </div>

        <div>
          <div className="border-b border-border px-7 py-[26px] md:px-7" aria-live="polite">
            <h3 className="text-base font-extrabold text-foreground">{RESULTS[active].q}</h3>
            {RESULTS[active].a ? (
              <>
                <p className="mt-2.5 max-w-[640px] text-[15px] leading-relaxed text-[#62748e]">
                  {RESULTS[active].a}
                </p>
                <p className="mt-3 font-mono text-[11px] font-bold tracking-wide text-primary">
                  {RESULTS[active].source}
                </p>
              </>
            ) : (
              <p className="mt-2.5 text-[15px] leading-relaxed text-[#62748e]">
                Full answer ships with the docs — search your clouds in the meantime. This entry is
                unwired in the redesign frame.
              </p>
            )}
          </div>
          {RESULTS.slice(1).map((r, idx) => {
            const i = idx + 1
            const isActive = i === active
            return (
              <button
                key={r.q}
                type="button"
                onClick={() => setActive(i)}
                aria-pressed={isActive}
                className={`flex w-full items-center justify-between border-b border-border px-7 py-[22px] text-left transition-colors duration-200 ${
                  isActive ? 'bg-[#f7fafd]' : 'bg-white hover:bg-[#f7fafd]'
                }`}
              >
                <span className="text-base font-extrabold text-foreground">{r.q}</span>
                <span className="font-mono text-xs text-[#8a97ab]" aria-hidden="true">
                  ↵
                </span>
              </button>
            )
          })}
          <p className="sr-only">{first.q}</p>
        </div>
      </div>

      <div className="flex flex-col items-start justify-between gap-3 bg-[#0b1220] px-6 py-4 sm:flex-row sm:items-center md:px-[26px]">
        <p className="text-[15px] text-[#9fb0c9]">
          Still stuck? Ask in the docs — or search your clouds.
        </p>
        <a
          href={DOCS_URL}
          className="inline-flex shrink-0 items-center gap-2 rounded-full bg-primary px-[18px] py-2.5 text-[15px] font-extrabold text-white transition-colors duration-200 hover:bg-[#106ebe]"
        >
          Search docs →
        </a>
      </div>
    </div>
  )
}
