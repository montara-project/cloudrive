import { cn } from '@cloudrive/shared/lib'
import {
  IconCloud,
  IconSearch,
  IconUpload,
  IconHome,
  IconDatabase,
  IconUsers,
  IconClock,
  IconStar,
  IconTrash,
  IconFileText,
  IconPhoto,
  IconFile,
  IconMovie,
  IconTable,
} from '@tabler/icons-react'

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

const navigation = [
  [IconHome, 'Home'],
  [IconDatabase, 'My Drive'],
  [IconUsers, 'Shared'],
  [IconClock, 'Recent'],
  [IconStar, 'Starred'],
  [IconTrash, 'Trash'],
] as const
const files = [IconFileText, IconPhoto, IconFile, IconFileText, IconMovie, IconTable]
const columns =
  'grid grid-cols-[1fr_22%] @min-[540px]:grid-cols-[1fr_28%_18%] @min-[800px]:grid-cols-[1fr_23%_13%_15%] items-center px-2'

export function MockDrive({
  dark,
  compact,
  accent,
}: {
  dark: boolean
  compact: boolean
  accent: string
}) {
  const selection = {
    backgroundColor: accent + (dark ? '38' : '19'),
    color: dark ? '#e6f3ff' : accent,
  }
  return (
    <div
      aria-hidden
      className={cn(
        'text-[0.8125rem] whitespace-nowrap [&_*]:border-inherit',
        dark
          ? 'border-[#26354c] bg-[#0e1626] text-[#d5e1ef]'
          : 'border-[#e2ebf5] bg-white text-[#0f172b]'
      )}
    >
      <div className="flex h-[54px] items-center gap-4 border-b px-4">
        <span className="flex items-center gap-2 text-[0.94rem] font-extrabold @min-[800px]:w-[15%]">
          <IconCloud size={22} color="#0078d4" />
          Cloudrive
        </span>
        <span
          className={cn(
            'flex h-9 min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-lg border px-3 text-xs',
            dark ? 'bg-[#131e32] text-[#afc1db]' : 'bg-[#f7f9fc] text-[#526781]'
          )}
        >
          <IconSearch size={15} className="shrink-0" />
          <span className="truncate">Search across 4 storage accounts</span>
        </span>
        <span
          style={{ background: accent }}
          className="hidden h-9 items-center gap-1 rounded-full px-4 font-bold text-white @min-[440px]:flex"
        >
          <IconUpload size={15} />
          Upload
        </span>
      </div>
      <div className="flex">
        <div className="hidden w-1/6 shrink-0 space-y-1 border-r px-3 py-4 @min-[800px]:block">
          {navigation.map(([Icon, label], i) => (
            <div
              key={label}
              style={i === 1 ? selection : undefined}
              className="flex h-[34px] items-center gap-2 rounded-lg px-2"
            >
              <Icon size={16} stroke={1.6} />
              {label}
            </div>
          ))}
        </div>
        <div className="min-w-0 flex-1 px-1.5 @min-[540px]:px-[18px]">
          <div
            className={cn(
              columns,
              'h-[35px] text-xs font-bold',
              dark ? 'text-[#afc1db]' : 'text-[#526781]'
            )}
          >
            <span>Name</span>
            <span className="hidden @min-[540px]:block">Stored in</span>
            <span>Size</span>
            <span className="hidden @min-[800px]:block">Modified</span>
          </div>
          {MOCK_ROWS.map(({ name, stored, dot, size, modified }, i) => {
            const Icon = files[i]
            return (
              <div
                key={name}
                className={cn(
                  columns,
                  compact ? 'h-[32px]' : 'h-[39.8px]',
                  i ? 'border-t last:border-b-0' : 'rounded-lg border'
                )}
                style={
                  i
                    ? undefined
                    : { backgroundColor: selection.backgroundColor, borderColor: accent + '55' }
                }
              >
                <span className="flex min-w-0 items-center gap-2 pr-2 font-bold">
                  <Icon
                    className="shrink-0"
                    size={16}
                    color={i ? (dark ? '#afc1db' : '#526781') : accent}
                  />
                  <span className="truncate">{name}</span>
                </span>
                <span className="hidden items-center gap-2 @min-[540px]:flex">
                  <span className="size-2 rounded-full" style={{ background: dot }} />
                  {stored}
                </span>
                <span className="font-mono">{size}</span>
                <span className="hidden @min-[800px]:block">{modified}</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
