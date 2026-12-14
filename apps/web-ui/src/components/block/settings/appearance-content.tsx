import { Button, Switch } from '@cloudrive/shared/ui'
import { IconCloud, IconMoon, IconSun, IconSunMoon } from '@tabler/icons-react'
import { useTheme } from 'next-themes'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { useAppearance, type AppearancePrefs } from '@/lib/providers/appearance'

import { ACCENT_OPTIONS, OptionCard, SelectedCheck } from './appearance-parts'
import { SplitPreview } from './appearance-split'

const THEME_OPTIONS = [
  { value: 'light' as const, title: 'Light', sub: 'Bright and clean', icon: IconSun },
  { value: 'dark' as const, title: 'Dark', sub: 'Easy on the eyes', icon: IconMoon },
  { value: 'system' as const, title: 'System', sub: 'Follow device', icon: IconSunMoon },
]

const FONT_OPTIONS = [
  { value: 'small' as const, label: 'Small', px: '13 px', glyph: 22, sample: 10.25 },
  { value: 'medium' as const, label: 'Medium', px: '14 px', glyph: 28, sample: 11.07 },
  { value: 'large' as const, label: 'Large', px: '16 px', glyph: 34, sample: 12.3 },
] as const

/**
 * Settings — Appearance (Redesign): theme, density, font size, accent and
 * reduce motion for this device. Every choice previews live — density/font/
 * accent apply to the whole app immediately (AppearanceProvider), theme
 * goes through next-themes. Save persists to this device's localStorage
 * (already applied live); Cancel restores the prefs from before this visit.
 */
export default function AppearanceContent() {
  const { theme, setTheme, systemTheme, resolvedTheme } = useTheme()
  const { prefs, setPrefs } = useAppearance()

  const [draft, setDraft] = useState<AppearancePrefs>(() => ({
    ...prefs,
    theme: theme === 'system' ? 'system' : theme === 'dark' ? 'dark' : 'light',
  }))
  const [seededFor, setSeededFor] = useState(JSON.stringify(prefs))
  const savedKey = JSON.stringify(prefs)
  if (savedKey !== seededFor) {
    // First mount seeds the draft; later external changes (top-bar toggler)
    // keep the draft unless it matches the old saved value.
    setSeededFor(savedKey)
    setDraft((prev) =>
      JSON.stringify(prev) === JSON.stringify(JSON.parse(seededFor)) ? prefs : prev
    )
  }

  const dirty = useMemo(
    () =>
      draft.theme !== (theme === 'system' ? 'system' : theme === 'dark' ? 'dark' : 'light') ||
      draft.density !== prefs.density ||
      draft.fontSize !== prefs.fontSize ||
      draft.accent !== prefs.accent ||
      draft.reduceMotion !== prefs.reduceMotion,
    [draft, prefs, theme]
  )

  const deviceLabel = useMemo(() => {
    const ua = navigator.userAgent
    const device = /Macintosh/.test(ua)
      ? 'This MacBook'
      : /Windows/.test(ua)
        ? 'This PC'
        : 'This device'
    const browser = /Edg\//.test(ua)
      ? 'Edge'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'browser'
    return `${device} · ${browser}`
  }, [])
  const osTheme = systemTheme === 'dark' ? 'Dark' : 'Light'

  const applyDraft = (next: AppearancePrefs) => {
    setDraft(next)
    setPrefs(next)
    setTheme(next.theme)
  }

  const handleSave = () => {
    toast.success('Appearance saved on this device')
  }

  const handleCancel = () => {
    setDraft(prefs)
    setTheme(prefs.theme)
  }

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-xs text-muted-foreground">
            Settings&nbsp;&nbsp;/&nbsp;&nbsp;General&nbsp;&nbsp;/&nbsp;&nbsp;Appearance
          </p>
          <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
            Appearance
          </h2>
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            Theme, density and accent color for this device. Every choice below is tried on your
            real My Drive.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2 text-[12.5px] font-semibold shadow-xs">
          <IconCloud className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {deviceLabel}
        </span>
      </header>

      {/* Theme + split preview */}
      <section className="bg-fine-grid-board flex flex-col gap-4 rounded-2xl border border-border p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h3 className="font-nunito text-[17px] font-bold">Theme</h3>
            <p className="text-[12.5px] text-muted-foreground">
              How Cloudrive looks. System follows your OS setting, which is {osTheme} today.
            </p>
          </div>
          <div
            className="flex gap-1 rounded-xl bg-[#eef2f6] p-1 dark:bg-muted"
            role="radiogroup"
            aria-label="Theme"
          >
            {THEME_OPTIONS.map((opt) => {
              const active = draft.theme === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`${opt.title}: ${opt.sub}`}
                  onClick={() => applyDraft({ ...draft, theme: opt.value })}
                  className={`flex cursor-pointer items-center gap-2 rounded-[9px] px-3.5 py-2 text-left transition-colors ${
                    active
                      ? 'border-[1.5px] border-primary bg-white shadow-xs dark:bg-card'
                      : 'border-[1.5px] border-transparent hover:bg-white/60 dark:hover:bg-card/60'
                  }`}
                >
                  <opt.icon
                    className={`size-[15px] shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`}
                    aria-hidden="true"
                  />
                  <span className="flex flex-col leading-tight">
                    <span
                      className={`text-[13px] font-bold ${active ? 'text-[#0060ab] dark:text-primary' : ''}`}
                    >
                      {opt.title}
                    </span>
                    <span className="text-[10px] text-muted-foreground">{opt.sub}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <SplitPreview resolvedTheme={resolvedTheme} />
      </section>

      {/* Density / Font / Accent */}
      <div className="grid gap-5 lg:grid-cols-3">
        <section className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-5 shadow-xs">
          <div className="flex flex-col gap-0.5">
            <h3 className="font-nunito text-base font-bold">Density</h3>
            <p className="text-xs text-muted-foreground">
              Compact fits more files per screen. Counted on a 1080p display.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <OptionCard
              active={draft.density === 'compact'}
              onSelect={() => applyDraft({ ...draft, density: 'compact' })}
            >
              <DensityViewport rows={6} rowHeight={16} />
              <span className="mt-2 flex w-full items-center justify-between text-[11.5px]">
                <span className="font-bold">Compact</span>
                <span className="font-geist-mono text-muted-foreground">18 / screen</span>
              </span>
            </OptionCard>
            <OptionCard
              active={draft.density === 'comfortable'}
              onSelect={() => applyDraft({ ...draft, density: 'comfortable' })}
            >
              <DensityViewport rows={4} rowHeight={24} />
              <span className="mt-2 flex w-full items-center justify-between text-[11.5px]">
                <span
                  className={`font-bold ${draft.density === 'comfortable' ? 'text-primary' : ''}`}
                >
                  Comfortable
                </span>
                <span className="font-geist-mono text-muted-foreground">12 / screen</span>
              </span>
            </OptionCard>
          </div>
        </section>

        <section className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-5 shadow-xs">
          <div className="flex flex-col gap-0.5">
            <h3 className="font-nunito text-base font-bold">Font size</h3>
            <p className="text-xs text-muted-foreground">
              Scales text across the app. The file name is shown at each size.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {FONT_OPTIONS.map((opt) => (
              <OptionCard
                key={opt.value}
                active={draft.fontSize === opt.value}
                onSelect={() => applyDraft({ ...draft, fontSize: opt.value })}
              >
                <span className="flex h-[104px] flex-col items-start justify-end gap-1 overflow-hidden px-1">
                  <span
                    className={`font-nunito leading-none font-extrabold ${draft.fontSize === opt.value ? 'text-primary' : ''}`}
                    style={{ fontSize: opt.glyph }}
                  >
                    Aa
                  </span>
                  <span
                    className="font-semibold text-[#475569] dark:text-muted-foreground"
                    style={{ fontSize: opt.sample }}
                  >
                    Q4-deck.pdf
                  </span>
                </span>
                <span className="mt-2 flex w-full items-center justify-between text-[11.5px]">
                  <span
                    className={`font-bold ${draft.fontSize === opt.value ? 'text-primary' : ''}`}
                  >
                    {opt.label}
                  </span>
                  <span className="font-geist-mono text-muted-foreground">{opt.px}</span>
                </span>
              </OptionCard>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-5 shadow-xs">
          <div className="flex flex-col gap-0.5">
            <h3 className="font-nunito text-base font-bold">Accent color</h3>
            <p className="text-xs text-muted-foreground">
              Used for buttons, links and selection highlights.
            </p>
          </div>
          <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Accent color">
            {ACCENT_OPTIONS.map((opt) => {
              const active = draft.accent === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => applyDraft({ ...draft, accent: opt.value })}
                  className={`flex cursor-pointer flex-col overflow-hidden rounded-[10px] border bg-white text-left shadow-xs dark:bg-card ${
                    active ? 'border-2' : 'border-border hover:border-muted-foreground/40'
                  }`}
                  style={active ? { borderColor: opt.hex } : undefined}
                >
                  <span
                    className="relative flex h-[78px] items-start justify-end p-1.5"
                    style={{ backgroundColor: opt.hex }}
                  >
                    {active && <SelectedCheck hex={opt.hex} />}
                  </span>
                  <span className="flex w-full flex-col gap-1 px-1.5 pt-1.5 pb-2">
                    <span
                      className="h-3.5 w-full rounded-full"
                      style={{ backgroundColor: opt.hex }}
                      aria-hidden="true"
                    />
                    <span
                      className="h-[3px] w-5 rounded-full"
                      style={{ backgroundColor: opt.hex }}
                      aria-hidden="true"
                    />
                    <span
                      className={`truncate text-[11px] ${active ? 'font-bold text-foreground' : 'text-muted-foreground'}`}
                    >
                      {opt.label}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            {ACCENT_OPTIONS.find((o) => o.value === draft.accent)?.label} is on the Upload button,
            My Drive and the selected file in the preview above.
          </p>
        </section>
      </div>

      {/* Reduce motion */}
      <section className="flex flex-col gap-6 rounded-2xl border border-border bg-card p-5 shadow-xs lg:flex-row lg:items-center">
        <div className="flex w-full max-w-[320px] items-start gap-3">
          <Switch
            checked={draft.reduceMotion}
            onCheckedChange={(value) => applyDraft({ ...draft, reduceMotion: value })}
            aria-label="Reduce motion"
            className="mt-0.5 h-5 w-9 shrink-0 data-[state=unchecked]:bg-[#cbd5e1]"
          />
          <div className="min-w-0">
            <p className="font-nunito text-[15px] font-bold">Reduce motion</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {draft.reduceMotion
                ? 'On. Animations fade quickly instead of sliding.'
                : 'Off. Minimize animations and transitions.'}{' '}
              Your OS setting is also {draft.reduceMotion ? 'respected' : 'off'}.
            </p>
          </div>
        </div>

        <div className="grid flex-1 gap-3.5 sm:grid-cols-2">
          <div
            className={`flex items-center gap-3.5 rounded-xl border p-3 ${!draft.reduceMotion ? 'border-primary bg-[#f3f9fe] dark:bg-primary/10' : 'border-border opacity-70'}`}
          >
            <svg
              width="120"
              height="56"
              viewBox="0 0 120 56"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path d="M4 52H116M4 52V8" stroke="currentColor" strokeOpacity="0.25" />
              <path
                d="M6 48C30 48 44 44 64 28C84 12 98 6 114 6"
                stroke="var(--primary)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
            <div className="min-w-0">
              <p className="font-geist-mono text-[10px] font-bold tracking-[0.8px] text-primary">
                CURRENT
              </p>
              <p className="text-[13px] leading-snug font-bold">Panels slide in over 240 ms</p>
              <p className="text-[11.5px] leading-snug text-muted-foreground">
                File details, upload tray and menus ease in from the edge.
              </p>
            </div>
          </div>
          <div
            className={`flex items-center gap-3.5 rounded-xl border p-3 ${draft.reduceMotion ? 'border-primary bg-[#f3f9fe] dark:bg-primary/10' : 'border-border opacity-70'}`}
          >
            <svg
              width="120"
              height="56"
              viewBox="0 0 120 56"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path d="M4 52H116M4 52V8" stroke="currentColor" strokeOpacity="0.25" />
              <path
                d="M6 48H114"
                stroke="currentColor"
                strokeOpacity="0.5"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
            <div className="min-w-0">
              <p className="font-geist-mono text-[10px] font-bold tracking-[0.8px] text-muted-foreground">
                WHEN ON
              </p>
              <p className="text-[13px] leading-snug font-bold">Panels fade in over 80 ms</p>
              <p className="text-[11.5px] leading-snug text-muted-foreground">
                No sliding or zooming. Progress bars still move.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
          Saved on this device only. Your phone and other browsers keep their own appearance.
        </p>
        <div className="flex shrink-0 items-center gap-2.5">
          <Button
            variant="outline"
            className="h-10 rounded-full px-[18px] text-sm font-semibold"
            disabled={!dirty}
            onClick={handleCancel}
          >
            Cancel
          </Button>
          <Button
            className="h-10 rounded-full bg-primary px-[18px] text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-100 disabled:[background:#0078d4] dark:[background:#28a8ea]"
            disabled={!dirty}
            onClick={handleSave}
          >
            Save appearance
          </Button>
        </div>
      </footer>
    </div>
  )
}

function DensityViewport({ rows, rowHeight }: { rows: number; rowHeight: number }) {
  return (
    <span
      className="flex h-[104px] flex-col overflow-hidden rounded-md border border-border bg-white px-1.5 py-0.5 dark:bg-card"
      aria-hidden="true"
    >
      {Array.from({ length: rows }, (_, i) => (
        <span
          key={i}
          className="flex items-center gap-[5px] border-b border-border/60"
          style={{ height: rowHeight }}
        >
          <span className="size-[7px] shrink-0 rounded-[2px] bg-primary" />
          <span className="h-2 w-[30px] rounded-full bg-[#cbd5e1] dark:bg-zinc-600" />
          <span className="h-2 w-8 rounded-full bg-[#e8eef4] dark:bg-zinc-700" />
        </span>
      ))}
    </span>
  )
}
