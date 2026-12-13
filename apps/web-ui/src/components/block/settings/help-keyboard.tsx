import { cn } from '@cloudrive/shared/lib'
import { toast } from 'sonner'

import { SHORTCUTS } from './help-parts'

type KeyDef = {
  glyph: string
  w?: number
  action?: string
  dark?: boolean
  lit?: boolean
  small?: boolean
}

const ROW1: KeyDef[] = [
  { glyph: 'esc', w: 72, action: 'Drive', lit: true, small: true },
  ...['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='].map((g) => ({ glyph: g })),
  { glyph: 'delete', w: 72, small: true },
]
const ROW2: KeyDef[] = [
  { glyph: 'tab', w: 72, small: true },
  ...['Q', 'W', 'E', 'R', 'T', 'Y'].map((g) => ({ glyph: g })),
  { glyph: 'U', action: 'Upload', lit: true },
  ...['I', 'O', 'P'].map((g) => ({ glyph: g })),
  { glyph: '[', action: 'Sidebar', lit: true },
  { glyph: ']', action: 'Sidebar', lit: true },
  { glyph: '\\', w: 72 },
]
const ROW3: KeyDef[] = [
  { glyph: 'caps', w: 85, small: true },
  ...['A', 'S', 'D', 'F', 'G', 'H', 'J'].map((g) => ({ glyph: g })),
  { glyph: 'K', action: 'Search', lit: true },
  ...['L', ';', "'"].map((g) => ({ glyph: g })),
  { glyph: 'return', w: 111, small: true },
]
const ROW4: KeyDef[] = [
  { glyph: 'shift', w: 111, dark: true, small: true },
  ...['Z', 'X', 'C', 'V', 'B'].map((g) => ({ glyph: g })),
  { glyph: 'N', action: 'Folder', lit: true },
  { glyph: 'M' },
  { glyph: ',', action: 'Settings', lit: true },
  { glyph: '.' },
  { glyph: '/', action: 'Help', lit: true },
  { glyph: 'shift', w: 137, small: true },
]
const ROW5: KeyDef[] = [
  { glyph: 'fn', small: true },
  { glyph: 'ctrl', small: true },
  { glyph: 'opt', small: true },
  { glyph: '⌘', w: 59, dark: true },
  { glyph: ' ', w: 280 },
  { glyph: '⌘', w: 59, dark: true },
  { glyph: 'opt', small: true },
  { glyph: '←' },
  { glyph: '↓' },
  { glyph: '→' },
]

const ROWS = [ROW1, ROW2, ROW3, ROW4, ROW5]

function KeyCap({ def }: { def: KeyDef }) {
  const lit = def.lit
  return (
    <span
      className={cn(
        'flex h-[46px] shrink-0 flex-col items-center justify-center gap-px rounded-[10px] border text-center shadow-xs',
        lit
          ? 'border-primary bg-gradient-to-b from-primary to-[#005a9e] text-white'
          : def.dark
            ? 'border-zinc-800 bg-[#2f3a4a] text-white'
            : 'border-border bg-[#fbfcfd] text-muted-foreground dark:bg-card'
      )}
      style={{ width: def.w ?? 46 }}
      aria-hidden="true"
    >
      <span
        className={cn(
          'leading-none',
          def.small
            ? 'font-geist-mono text-[11px] font-medium'
            : def.glyph.length === 1
              ? 'text-[15px] font-medium'
              : 'font-geist-mono text-[11px] font-medium',
          lit && 'font-bold'
        )}
      >
        {def.glyph}
      </span>
      {def.action ? (
        <span className="font-geist-mono text-[9.5px] leading-none font-bold text-[#cfe6ff]">
          {def.action}
        </span>
      ) : null}
    </span>
  )
}

/** Mac-style keyboard deck (Pen `Keyboard` 798x278): lit keys are the design
 *  shortcut targets; only ⌘K is actually wired in the app today. Purely
 *  visual specimen — keys are not focusable controls. */
function KeyboardDeck() {
  return (
    <div
      className="flex w-full max-w-[798px] shrink-0 flex-col gap-[7px] overflow-x-auto rounded-2xl border border-border bg-[#dfe4ea] p-3 dark:bg-zinc-800"
      role="img"
      aria-label="Keyboard layout specimen: lit keys are the design shortcut targets; only Command K is wired today."
    >
      {ROWS.map((row, i) => (
        <div key={i} className="flex gap-[7px]">
          {row.map((def, j) => (
            <KeyCap key={`${def.glyph}-${j}`} def={def} />
          ))}
        </div>
      ))}
    </div>
  )
}

function ComboKey({ glyph }: { glyph: string }) {
  return (
    <span className="flex h-6 min-w-6 items-center justify-center rounded-md border border-border bg-card px-[7px] font-geist-mono text-[12px] font-semibold text-foreground shadow-xs">
      {glyph}
    </span>
  )
}

/**
 * Shortcut deck (Pen `Shortcut Deck`): keyboard specimen left, legend
 * right. `⌘K` row is highlighted amber in the design and is the one
 * shortcut that truly works (global-search). Other rows are design
 * targets — clicking them says so via toast.
 */
export function ShortcutDeck() {
  return (
    <section
      aria-label="Keyboard shortcuts"
      className="flex flex-wrap items-start gap-8 rounded-2xl border border-border bg-card p-7 shadow-xs"
    >
      <KeyboardDeck />
      <div className="flex min-w-[260px] flex-1 flex-col gap-1">
        <div className="flex flex-col gap-0.5 pb-2">
          <h3 className="text-[18px] font-bold text-foreground">Keyboard shortcuts</h3>
          <p className="text-[13px] text-muted-foreground">
            Lit keys do something. Press ? anywhere to see this list.
          </p>
        </div>
        {SHORTCUTS.map((row) => {
          const works = row.combo.join('') === '⌘K'
          return (
            <button
              key={row.action}
              type="button"
              onClick={() =>
                works
                  ? toast.success('Search files', {
                      description: 'Press ⌘K (or Ctrl+K) anywhere — this one is wired.',
                    })
                  : toast.info('Not wired yet', {
                      description: `${row.action} (${row.combo.join(' + ')}) is a design target — it does not work in the app yet.`,
                    })
              }
              className={cn(
                'flex items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/60',
                works && 'bg-[#fff7e6] dark:bg-amber-950/30'
              )}
            >
              <span className="flex w-24 shrink-0 gap-1" aria-hidden="true">
                {row.combo.map((g) => (
                  <ComboKey key={g} glyph={g} />
                ))}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-foreground">
                {row.action}
              </span>
              <span className="shrink-0 text-[12px] text-muted-foreground">{row.where}</span>
            </button>
          )
        })}
        <p className="pt-1 text-[11.5px] text-muted-foreground">
          Only ⌘K works today — the other lit keys are targets, not yet implemented.
        </p>
      </div>
    </section>
  )
}
