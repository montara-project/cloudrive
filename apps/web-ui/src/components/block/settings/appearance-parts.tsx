import { cn } from '@cloudrive/shared/lib'
import { IconCheck } from '@tabler/icons-react'

import type { AppearanceAccent } from '@/lib/providers/appearance'

export const ACCENT_OPTIONS: Array<{
  value: AppearanceAccent
  label: string
  hex: string
}> = [
  { value: 'blue', label: 'Blue', hex: '#0078d4' },
  { value: 'teal', label: 'Teal', hex: '#0f766e' },
  { value: 'violet', label: 'Violet', hex: '#7c3aed' },
  { value: 'amber', label: 'Amber', hex: '#d97706' },
  { value: 'red', label: 'Red', hex: '#dc2626' },
]

export const MOCK_ROWS: Array<{
  name: string
  stored: string
  dot: string
  size: string
  modified: string
}> = [
  {
    name: 'Q4-board-deck.pdf',
    stored: 'Google Drive',
    dot: '#1a73e8',
    size: '8.4 MB',
    modified: 'Today 09:12',
  },
  {
    name: 'brand/hero@2x.png',
    stored: 'Backblaze B2',
    dot: '#22b07d',
    size: '3.1 MB',
    modified: 'Yesterday',
  },
  { name: 'Team-Charter.md', stored: 'OneDrive', dot: '#f0a90e', size: '12 KB', modified: '8 Dec' },
  {
    name: 'invoices/INV-0411.pdf',
    stored: 'Dropbox',
    dot: '#9b7bff',
    size: '220 KB',
    modified: '5 Dec',
  },
  {
    name: 'Product-demo.mp4',
    stored: 'Backblaze B2',
    dot: '#22b07d',
    size: '1.2 GB',
    modified: '2 Dec',
  },
  {
    name: 'Roadmap-2027.xlsx',
    stored: 'Google Drive',
    dot: '#1a73e8',
    size: '96 KB',
    modified: '28 Nov',
  },
]

export function MockDrive({ dark }: { dark: boolean }) {
  return (
    <div
      className={cn(
        'flex h-full w-full min-w-0 flex-col overflow-hidden',
        dark ? 'bg-[#0e1626] text-[#e5ebf3]' : 'bg-white text-[#0f172b]'
      )}
      aria-hidden="true"
    >
      <div
        className={cn(
          'flex min-h-14 shrink-0 items-center justify-between gap-2 border-b px-2 @md:px-5',
          dark ? 'border-[#223049]' : 'border-[#e2e8f0]'
        )}
      >
        <span
          className={cn(
            'hidden @xs:flex w-[180px] min-w-0 shrink items-center gap-2 overflow-hidden text-base font-extrabold',
            dark ? 'text-[#e5ebf3]' : 'text-[#0f172b]'
          )}
        >
          <span className="size-4 rounded-full bg-primary" />
          Cloudrive
        </span>
        <span
          className={cn(
            'hidden @lg:flex min-h-9 min-w-0 flex-1 items-center truncate rounded-lg border px-3 text-sm',
            dark
              ? 'border-[#223049] bg-[#121c2f] text-[#b6c7df]'
              : 'border-[#e2e8f0] bg-[#f8fafc] text-[#3c4b60]'
          )}
        >
          Search across 4 storage accounts
        </span>
        <span className="flex min-h-9 max-w-full items-center rounded-full bg-primary px-3.5 text-sm font-bold text-primary-foreground">
          ↑ Upload
        </span>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            'relative flex w-[28%] min-w-[110px] shrink-0 flex-col gap-1 overflow-hidden border-r p-3 @max-2xl:hidden',
            dark ? 'border-[#223049]' : 'border-[#e2e8f0]'
          )}
        >
          {['Home', 'My Drive', 'Shared', 'Recent', 'Starred', 'Trash'].map((item, i) => (
            <span
              key={item}
              className={cn(
                'flex h-8 items-center rounded-lg px-2.5 text-sm',
                i === 1
                  ? dark
                    ? 'bg-[#16283f] font-bold text-[#7cc0f5]'
                    : 'bg-[#e3f0fb] font-bold text-[#003c72]'
                  : dark
                    ? 'text-[#e5ebf3]'
                    : 'text-[#0f172b]'
              )}
            >
              {item}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1 px-2 py-2">
          <div
            className={cn(
              'grid grid-cols-1 @3xl:grid-cols-[minmax(0,1fr)_11rem_5rem_8rem] @max-3xl:[&>span:not(:first-child)]:hidden gap-2 border-b px-3 py-2 text-xs font-bold',
              dark ? 'border-[#223049] text-[#b6c7df]' : 'border-[#e2e8f0] text-[#3c4b60]'
            )}
          >
            <span>Name</span>
            <span>Stored in</span>
            <span>Size</span>
            <span>Modified</span>
          </div>
          {MOCK_ROWS.map((row, i) => (
            <div
              key={row.name}
              className={cn(
                'grid grid-cols-1 @3xl:grid-cols-[minmax(0,1fr)_11rem_5rem_8rem] @max-3xl:[&>span:not(:first-child)]:hidden items-center gap-2 rounded-lg px-3 py-[9px] text-sm',
                i === 0 && (dark ? 'bg-[#16283f]' : 'bg-[#e3f0fb]')
              )}
            >
              <span
                className={cn(
                  'flex min-w-0 items-center gap-2 text-sm font-semibold',
                  dark ? 'text-[#e5ebf3]' : 'text-[#0f172b]'
                )}
              >
                <span
                  className={cn(
                    'size-2 shrink-0 rounded-[3px]',
                    dark ? 'bg-[#3d5a80]' : 'bg-[#cbd5e1]'
                  )}
                />
                <span className="truncate">{row.name}</span>
              </span>
              <span
                className={cn(
                  'flex items-center gap-1.5',
                  dark ? 'text-[#b6c7df]' : 'text-[#3c4b60]'
                )}
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: row.dot }}
                />
                {row.stored}
              </span>
              <span className={cn('truncate', dark ? 'text-[#b6c7df]' : 'text-[#3c4b60]')}>
                {row.size}
              </span>
              <span className={cn('truncate', dark ? 'text-[#b6c7df]' : 'text-[#3c4b60]')}>
                {row.modified}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function OptionCard({
  active,
  onSelect,
  children,
  accentHex,
}: {
  active: boolean
  onSelect: () => void
  children: React.ReactNode
  accentHex?: string
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        'flex w-full cursor-pointer flex-col rounded-xl border bg-white p-2.5 text-left shadow-xs transition-colors dark:bg-card',
        active ? 'border-[1.5px]' : 'border-border hover:border-muted-foreground/40'
      )}
      style={
        active
          ? { borderColor: accentHex ?? 'var(--primary)', backgroundColor: 'var(--sidebar-accent)' }
          : undefined
      }
    >
      {children}
    </button>
  )
}

export function SelectedCheck({ hex }: { hex: string }) {
  return (
    <span
      className="flex size-[18px] items-center justify-center rounded-full bg-white shadow-xs"
      aria-hidden="true"
    >
      <IconCheck className="size-[11px]" style={{ color: hex }} strokeWidth={3} />
    </span>
  )
}
