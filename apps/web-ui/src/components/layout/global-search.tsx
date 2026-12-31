import { cn } from '@cloudrive/shared/lib'
import { Search } from 'lucide-react'
import { createContext } from 'react'

import { Search704 } from '@/components/block/drive/tools704-search'

import { AccountResults, FileResults, NavigationResults, NoResults } from './global-search-sections'
import { useGlobalSearch } from './use-global-search'

export const SearchOpenContext = createContext<(open: boolean) => void>(() => {})

export function SearchButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-[11px] border border-[#DEE6F0] bg-[#F5F8FC] px-3.5 font-nunito text-[13.5px] font-semibold text-[#536881] transition-colors hover:border-[#C2D4E8] hover:bg-white max-md:min-h-[44px] dark:border-[#243248] dark:bg-[#0D131F] dark:text-[#9FB0C9] dark:hover:bg-[#192438]"
    >
      <Search className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 truncate text-left">Search files, folders and accounts</span>
      <kbd className="hidden rounded-[5px] border border-[#DAE3EE] bg-white px-1.5 py-0.5 font-sans text-[11px] font-bold text-[#536881] sm:inline-block dark:border-[#2A3B54] dark:bg-[#131B2B] dark:text-[#9FB0C9]">
        ⌘ K
      </kbd>
    </button>
  )
}

/**
 * Header-anchored inline global search with translucent backdrop and floating
 * results panel covering accounts (with inline pin/unpin), live drive search,
 * Google Drive advanced search, and quick navigation. State lives in
 * `useGlobalSearch`, the sections in `global-search-sections`.
 */
export default function GlobalSearch({
  open,
  setOpen,
}: {
  open: boolean
  setOpen: (value: boolean) => void
}) {
  const state = useGlobalSearch({ open, setOpen })
  const { containerRef, desktopInputRef, listId, mobileInputRef } = state
  const isMac = typeof navigator !== 'undefined' && navigator.platform.includes('Mac')

  return (
    <>
      <div
        ref={containerRef}
        onKeyDownCapture={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            requestAnimationFrame(() => {
              containerRef.current
                ?.querySelector('[role="option"][aria-selected="true"]')
                ?.scrollIntoView({ block: 'nearest' })
            })
          }
        }}
        className="relative flex w-full max-w-[420px] items-center justify-end md:justify-center"
      >
        {/* Desktop inline search bar */}
        <div
          className={cn(
            'hidden h-10 w-full items-center gap-2.5 rounded-[11px] border pl-3.5 pr-2.5 transition-colors md:flex',
            open
              ? 'border-[1.5px] border-[#0078D4] bg-white dark:border-[#4C9EFF] dark:bg-[#131B2B]'
              : 'border-[#DEE6F0] bg-[#F5F8FC] hover:border-[#C2D4E8] dark:border-[#243248] dark:bg-[#0D131F] dark:hover:border-[#344A68]'
          )}
        >
          <Search
            className={cn(
              'size-4 shrink-0',
              open ? 'text-[#006ABF] dark:text-[#7EC0FF]' : 'text-[#536881] dark:text-[#9FB0C9]'
            )}
            aria-hidden="true"
          />
          <input
            ref={desktopInputRef}
            type="search"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label="Search files, folders and accounts"
            aria-keyshortcuts="Control+k Meta+k"
            maxLength={200}
            value={state.input}
            placeholder="Search files, folders and accounts"
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              state.setInput(e.target.value)
              state.setActiveIndex(0)
              if (!open) setOpen(true)
            }}
            onKeyDown={state.onInputKeyDown}
            className="min-w-0 flex-1 bg-transparent font-nunito text-[13.5px] font-semibold text-[#14243C] outline-none placeholder:text-[#536881] [&::-webkit-search-cancel-button]:hidden dark:text-[#EEF2F7] dark:placeholder:text-[#9FB0C9]"
          />
          {open ? (
            <button
              type="button"
              onClick={() => state.closeSearch(false)}
              className="shrink-0 cursor-pointer rounded-[5px] border border-[#DAE3EE] bg-[#F5F8FC] px-1.5 py-0.5 font-sans text-[11px] font-bold text-[#536881] transition-colors hover:bg-[#E8EFF7] hover:text-[#14243C] dark:border-[#2A3B54] dark:bg-[#192438] dark:text-[#CBD5E1] dark:hover:text-white"
            >
              Esc
            </button>
          ) : (
            <kbd className="shrink-0 rounded-[5px] border border-[#DAE3EE] bg-white px-1.5 py-0.5 font-sans text-[11px] font-bold text-[#536881] dark:border-[#2A3B54] dark:bg-[#131B2B] dark:text-[#9FB0C9]">
              {isMac ? '⌘ K' : 'Ctrl K'}
            </kbd>
          )}
        </div>

        {/* Mobile search icon button (44px tap target) */}
        <button
          type="button"
          aria-label="Search files, folders and accounts"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className="inline-flex size-11 cursor-pointer items-center justify-center rounded-[10px] text-[#344963] transition-colors hover:bg-[#F0F5FA] hover:text-[#14243C] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:hidden dark:text-[#CBD5E1] dark:hover:bg-[#192438]"
        >
          <Search className="size-5" aria-hidden="true" />
        </button>

        {/* Translucent backdrop + floating dropdown panel */}
        {open && (
          <>
            <div
              aria-hidden="true"
              onClick={() => state.closeSearch(false)}
              className="fixed inset-x-0 top-[68px] bottom-0 z-20 bg-[#122c4b]/18 dark:bg-black/45"
            />
            <div
              id={listId}
              role="listbox"
              aria-label="Global search results"
              className="fixed inset-x-3 top-[74px] z-40 overflow-hidden rounded-[16px] border border-[#DFE7F0] bg-white shadow-[0_12px_42px_#10294D30] md:inset-x-auto md:top-[62px] md:left-1/2 md:w-[690px] md:-translate-x-1/2 xl:absolute xl:top-[calc(100%+8px)] dark:border-[#243248] dark:bg-[#131B2B] dark:shadow-[0_12px_42px_#00000075]"
            >
              {/* Mobile input inside dropdown */}
              <div className="flex items-center gap-2 border-b border-[#E2E8F0] px-3.5 py-2.5 md:hidden dark:border-[#243248]">
                <Search
                  className="size-4 shrink-0 text-[#006ABF] dark:text-[#7EC0FF]"
                  aria-hidden="true"
                />
                <input
                  ref={mobileInputRef}
                  type="search"
                  aria-label="Search files, folders and accounts"
                  maxLength={200}
                  value={state.input}
                  placeholder="Search files, folders and accounts"
                  onChange={(e) => {
                    state.setInput(e.target.value)
                    state.setActiveIndex(0)
                  }}
                  onKeyDown={state.onInputKeyDown}
                  className="min-w-0 flex-1 bg-transparent font-nunito text-[15px] font-semibold text-[#14243C] outline-none placeholder:text-[#536881] [&::-webkit-search-cancel-button]:hidden dark:text-[#EEF2F7] dark:placeholder:text-[#9FB0C9]"
                />
                <button
                  type="button"
                  onClick={() => state.closeSearch(false)}
                  className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center rounded-md border border-[#DAE3EE] bg-[#F5F8FC] px-3 font-nunito text-xs font-bold text-[#536881] dark:border-[#2A3B54] dark:bg-[#192438] dark:text-[#CBD5E1]"
                >
                  Close
                </button>
              </div>

              <div className="scrollbar-seamless max-h-[min(560px,calc(100dvh-160px))] overflow-y-auto px-3 py-4 md:max-h-[min(453px,calc(100dvh-132px))]">
                <AccountResults state={state} />
                <FileResults state={state} />
                <NavigationResults state={state} />
                {state.rows.length === 0 && <NoResults />}
              </div>

              {/* Keyboard hint footer */}
              <div className="hidden h-12 items-center gap-5 border-t border-[#DFE7F0] bg-[#F6F9FC] px-6 font-nunito text-[12px] font-bold text-[#536881] sm:flex dark:border-[#243248] dark:bg-[#0D131F] dark:text-[#9FB0C9]">
                <span className="inline-flex items-center gap-1.5">
                  <kbd className="rounded border border-[#DAE3EE] bg-white px-1.5 py-0.5 text-[11px] dark:border-[#2A3B54] dark:bg-[#131B2B]">
                    ↑ ↓
                  </kbd>
                  Navigate
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <kbd className="rounded border border-[#DAE3EE] bg-white px-1.5 py-0.5 text-[11px] dark:border-[#2A3B54] dark:bg-[#131B2B]">
                    ↵
                  </kbd>
                  Open
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <kbd className="rounded border border-[#DAE3EE] bg-white px-1.5 py-0.5 text-[11px] dark:border-[#2A3B54] dark:bg-[#131B2B]">
                    Esc
                  </kbd>
                  Close
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {state.advanced !== undefined && state.google.length > 0 && (
        <Search704
          key={state.wsId}
          accounts={state.google}
          initial=""
          term={state.advanced}
          close={() => state.setAdvanced(undefined)}
        />
      )}
    </>
  )
}
