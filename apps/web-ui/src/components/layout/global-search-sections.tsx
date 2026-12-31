import { cn } from '@cloudrive/shared/lib'
import {
  ArrowRight,
  CornerDownLeft,
  FileText,
  Folder,
  KeyRound,
  Loader2,
  ListFilter,
  Pin,
  Search,
} from 'lucide-react'

import googleDrive from '@/assets/googleDrive.svg'
import { formatRelTime } from '@/components/block/settings/s3-parts'
import { s3Guides } from '@/components/block/storage/s3-guides'
import { AccountIcon } from '@/components/layout/account-identity'

import type { GlobalSearchState, SearchRow } from './use-global-search'

function SectionHeader({ label, count }: { label: string; count?: string | number }) {
  return (
    <div className="flex items-center gap-2.5 px-3 pb-2.5">
      <span className="font-nunito text-[11px] font-extrabold tracking-[1px] text-[#5B7089] uppercase dark:text-[#8FA3BF]">
        {label}
      </span>
      {count !== undefined && (
        <span className="font-nunito text-xs font-extrabold text-[#405773] tabular-nums dark:text-[#CBD5E1]">
          {count}
        </span>
      )}
    </div>
  )
}

/** One account: open it, reconnect it, or pin it — all from the result row. */
function AccountRow({
  account,
  active,
  pinned,
  onOpen,
  onPin,
  onHover,
}: {
  account: GlobalSearchState['accounts'][number]
  active: boolean
  pinned: boolean
  onOpen: () => void
  onPin: () => void
  onHover: () => void
}) {
  const inactive = account.href === '/storage'
  const provider =
    s3Guides.get(account.brand ?? '')?.name ?? account.providerName ?? account.slug ?? 'Storage'
  const subtitle = `${provider} · ${account.account_email || account.source?.bucket || account.external_account_id || account.display_name}`

  return (
    <div
      onMouseEnter={onHover}
      className={cn(
        'flex min-h-[62px] items-center gap-[13px] rounded-[10px] px-3.5 py-2 transition-colors',
        active ? 'bg-[#E9F4FF] dark:bg-[#14294A]' : 'hover:bg-[#F5F9FF] dark:hover:bg-[#192438]'
      )}
    >
      <button
        type="button"
        role="option"
        aria-selected={active}
        onClick={onOpen}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-[13px] text-left focus-visible:outline-none"
      >
        {account.slug === 'google_drive' ? (
          <img alt="" src={googleDrive} className="size-6 shrink-0" />
        ) : (
          <span className="grid size-6 shrink-0 place-items-center">
            <AccountIcon
              brand={account.brand}
              slug={account.slug}
              provider={account.providerName}
            />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-nunito text-[15px] leading-[1.25] font-extrabold text-[#14243D] dark:text-[#EEF2F7]">
            {account.label}
          </span>
          <span className="block truncate font-nunito text-[13px] leading-[1.3] font-semibold text-[#526781] dark:text-[#9FB0C9]">
            {subtitle}
          </span>
        </span>
      </button>

      {inactive ? (
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[#FFF0EE] px-2.5 py-1 font-nunito text-[12px] font-extrabold text-[#BE3A31] transition-colors hover:bg-[#FFE1DD] dark:bg-[#3B1816] dark:text-[#FCA5A5]"
        >
          <KeyRound className="size-3.5" aria-hidden="true" />
          Reconnect
        </button>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label={pinned ? `Unpin ${account.label}` : `Pin ${account.label}`}
            title={pinned ? 'Unpin account' : 'Pin account'}
            onClick={onPin}
            className={cn(
              'inline-flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:size-11',
              pinned
                ? 'bg-[#DCEEFF] text-[#0067BB] dark:bg-[#1E3B63] dark:text-[#7EC0FF]'
                : active
                  ? 'text-[#0067BB] hover:bg-[#DCEEFF] dark:text-[#7EC0FF] dark:hover:bg-[#1E3B63]'
                  : 'text-[#5B7089] opacity-70 hover:bg-[#EBF2FA] hover:opacity-100 focus-visible:opacity-100 md:[@media(hover:hover)]:opacity-0 md:[@media(hover:hover)]:focus-visible:opacity-100 dark:text-[#9FB0C9]'
            )}
          >
            <Pin className={cn('size-4', pinned && 'fill-current')} aria-hidden="true" />
          </button>
          {active && (
            <span className="hidden items-center gap-1 font-nunito text-[12.5px] font-bold text-[#0067BB] sm:inline-flex dark:text-[#7EC0FF]">
              Open account
              <CornerDownLeft className="size-3.5" aria-hidden="true" />
            </span>
          )}
        </div>
      )}
    </div>
  )
}

export function AccountResults({ state }: { state: GlobalSearchState }) {
  const { accountRows, matchingAccounts, visibleAccounts } = state
  if (accountRows.length === 0) return null
  const more = accountRows.some((r) => r.kind === 'account-more')

  return (
    <section className="mb-3 border-b border-[#dfe8f2] dark:border-border">
      <SectionHeader label="Accounts" count={matchingAccounts.length} />
      <div className="space-y-1">
        {visibleAccounts.map((acc) => {
          const idx = state.rowIndex(`acc:${acc.id}`)
          return (
            <AccountRow
              key={acc.id}
              account={acc}
              active={idx === state.safeActiveIndex}
              pinned={state.isPinned(acc.id)}
              onOpen={() => state.go(acc.href)}
              onPin={() => state.togglePin(acc.id)}
              onHover={() => state.setActiveIndex(idx)}
            />
          )
        })}
        {more && (
          <button
            type="button"
            role="option"
            aria-selected={state.safeActiveIndex === state.rowIndex('acc-more')}
            onMouseEnter={() => state.setActiveIndex(state.rowIndex('acc-more'))}
            onClick={() => state.activateRow({ kind: 'account-more', key: 'acc-more' })}
            className={cn(
              'flex min-h-[46px] w-full cursor-pointer items-center gap-3 rounded-[10px] px-3.5 py-2 text-left font-nunito text-[14px] font-extrabold text-[#0067BB] transition-colors dark:text-[#7EC0FF]',
              state.safeActiveIndex === state.rowIndex('acc-more')
                ? 'bg-[#E9F4FF] dark:bg-[#14294A]'
                : 'hover:bg-[#F5F9FF] dark:hover:bg-[#192438]'
            )}
          >
            <ListFilter className="size-[18px] shrink-0" aria-hidden />
            <span className="mr-auto">
              View {matchingAccounts.length} {matchingAccounts.length === 1 ? 'match' : 'matches'}{' '}
              in Accounts
            </span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  )
}

export function FileResults({ state }: { state: GlobalSearchState }) {
  const { canSearchFiles, fileEntries, filesQuery } = state
  if (state.fileRows.length === 0) return null

  return (
    <section className="mb-3">
      <SectionHeader
        label="Files and folders"
        count={canSearchFiles ? (filesQuery.isFetching ? '...' : fileEntries.length) : undefined}
      />
      <div className="space-y-1">
        {canSearchFiles && filesQuery.isFetching && fileEntries.length === 0 && (
          <div className="flex items-center gap-2.5 px-3.5 py-3 font-nunito text-[13px] font-semibold text-[#526781] dark:text-[#9FB0C9]">
            <Loader2
              className="size-4 animate-spin text-[#0067BB] dark:text-[#7EC0FF]"
              aria-hidden="true"
            />
            Searching files for “{state.input}”...
          </div>
        )}
        {canSearchFiles && filesQuery.isError && (
          <p className="px-3.5 py-2 font-nunito text-[13px] font-semibold text-[#BE3A31] dark:text-[#FCA5A5]">
            Could not load file matches. Try again or search in All Files.
          </p>
        )}
        {fileEntries.map((entry) => {
          const idx = state.rowIndex(`file:${entry.account_id}:${entry.id}`)
          const active = idx === state.safeActiveIndex
          const parentPath = entry.prefix?.replace(/\/$/, '')
          const location = `${entry.account_name || 'Drive'} · ${parentPath || 'Root'}`
          const Icon = entry.type === 'folder' ? Folder : FileText
          const row = state.rows[idx]

          return (
            <button
              key={`${entry.account_id}:${entry.id}`}
              type="button"
              role="option"
              aria-selected={active}
              onMouseEnter={() => state.setActiveIndex(idx)}
              onClick={() => row && state.activateRow(row)}
              className={cn(
                'flex min-h-[55px] w-full cursor-pointer items-center gap-3.5 rounded-[10px] px-[15px] py-2 text-left transition-colors',
                active
                  ? 'bg-[#E9F4FF] dark:bg-[#14294A]'
                  : 'hover:bg-[#F5F9FF] dark:hover:bg-[#192438]'
              )}
            >
              <Icon
                className="size-[21px] shrink-0 text-[#0067BB] dark:text-[#7EC0FF]"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-nunito text-[14px] leading-[1.25] font-extrabold text-[#14243D] dark:text-[#EEF2F7]">
                  {entry.name}
                </span>
                <span className="block truncate font-nunito text-[13px] leading-[1.3] font-semibold text-[#526781] dark:text-[#9FB0C9]">
                  {location}
                </span>
              </span>
            </button>
          )
        })}
        {canSearchFiles && state.indexedAt && (
          <p className="px-3.5 py-1 font-nunito text-[12px] font-semibold text-muted-foreground">
            Indexed results · updated {formatRelTime(state.indexedAt)}
          </p>
        )}
        {canSearchFiles && (
          <button
            type="button"
            role="option"
            aria-selected={state.safeActiveIndex === state.rowIndex('file-all')}
            onMouseEnter={() => state.setActiveIndex(state.rowIndex('file-all'))}
            onClick={() =>
              state.activateRow({
                kind: 'file-all',
                key: 'file-all',
                url: `/drive?q=${encodeURIComponent(state.input.trim())}`,
              })
            }
            className={cn(
              'flex min-h-[42px] w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3.5 py-2 text-left font-nunito text-[13px] font-extrabold text-[#0067BB] transition-colors dark:text-[#7EC0FF]',
              state.safeActiveIndex === state.rowIndex('file-all')
                ? 'bg-[#E9F4FF] dark:bg-[#14294A]'
                : 'hover:bg-[#F5F9FF] dark:hover:bg-[#192438]'
            )}
          >
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Search all files for “{state.input.trim()}”</span>
            <ArrowRight className="ml-auto size-3.5 shrink-0" aria-hidden="true" />
          </button>
        )}
        {state.wsId && state.google.length > 0 && (
          <button
            type="button"
            role="option"
            aria-selected={state.safeActiveIndex === state.rowIndex('google-advanced')}
            onMouseEnter={() => state.setActiveIndex(state.rowIndex('google-advanced'))}
            onClick={() => state.activateRow({ kind: 'google-advanced', key: 'google-advanced' })}
            className={cn(
              'flex min-h-[42px] w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-3.5 py-2 text-left font-nunito text-[13px] font-bold text-[#344963] transition-colors dark:text-[#CBD5E1]',
              state.safeActiveIndex === state.rowIndex('google-advanced')
                ? 'bg-[#E9F4FF] text-[#0067BB] dark:bg-[#14294A] dark:text-[#7EC0FF]'
                : 'hover:bg-[#F5F9FF] dark:hover:bg-[#192438]'
            )}
          >
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <span>Advanced Google Drive search</span>
          </button>
        )}
      </div>
    </section>
  )
}

export function NavigationResults({ state }: { state: GlobalSearchState }) {
  if (state.navRows.length === 0) return null

  return (
    <section>
      <SectionHeader label="Navigation" />
      <div className="space-y-0.5">
        {state.navRows.map((row) => {
          if (row.kind !== 'nav') return null
          const idx = state.rowIndex(row.key)
          const active = idx === state.safeActiveIndex
          const Icon = row.icon ?? Folder
          return (
            <button
              key={row.key}
              type="button"
              role="option"
              aria-selected={active}
              onMouseEnter={() => state.setActiveIndex(idx)}
              onClick={() => state.activateRow(row as SearchRow)}
              className={cn(
                'flex min-h-[40px] w-full cursor-pointer items-center gap-3 rounded-[10px] px-3.5 py-1.5 text-left font-nunito text-[14px] font-bold text-[#344963] transition-colors max-md:min-h-[44px] dark:text-[#CBD5E1]',
                active
                  ? 'bg-[#E9F4FF] text-[#0067BB] dark:bg-[#14294A] dark:text-[#7EC0FF]'
                  : 'hover:bg-[#F5F9FF] dark:hover:bg-[#192438]'
              )}
            >
              <Icon className="size-[17px] shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{row.title}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function NoResults() {
  return (
    <div className="px-4 py-8 text-center">
      <p className="font-nunito text-[14px] font-extrabold text-[#14243D] dark:text-[#EEF2F7]">
        No matches found
      </p>
      <p className="mt-1 font-nunito text-[13px] font-semibold text-[#526781] dark:text-[#9FB0C9]">
        Try a different file name, folder, account email, or page.
      </p>
    </div>
  )
}
