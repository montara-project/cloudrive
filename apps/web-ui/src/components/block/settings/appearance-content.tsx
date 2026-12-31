import { useAppForm } from '@cloudrive/shared/hooks'
import { cn } from '@cloudrive/shared/lib'
import { Switch } from '@cloudrive/shared/ui'
import {
  IconAccessible,
  IconCheck,
  IconDeviceDesktop,
  IconDeviceLaptop,
  IconMoon,
  IconSun,
} from '@tabler/icons-react'
import { useTheme } from 'next-themes'
import { useLayoutEffect, useMemo, useState } from 'react'

import { useAppearance, type AppearancePrefs } from '@/lib/providers/appearance'

import { ACCENT_OPTIONS } from './appearance-parts'
import { SplitPreview } from './appearance-split'
import { SettingsActions } from './settings-actions'

const themes = [
  ['light', IconSun],
  ['dark', IconMoon],
  ['system', IconDeviceDesktop],
] as const
const labels = {
  theme: 'Theme',
  density: 'File density',
  fontSize: 'Font size',
  accent: 'Accent color',
  reduceMotion: 'Motion',
}
const card =
  'flex h-[100px] min-w-0 flex-1 cursor-pointer flex-col justify-between rounded-xl border border-[#d5e1ef] p-2.5 text-sm font-extrabold hover:border-[#0078d4] aria-pressed:border-[#0078d4] aria-pressed:bg-[#eff8ff] aria-pressed:text-[#0067bb] dark:border-[#354c69] dark:bg-[#172439] dark:aria-pressed:border-[#7cc8ff] dark:aria-pressed:bg-[#163550] dark:aria-pressed:text-[#7cc8ff]'
const hint = 'mt-1 mb-3.5 text-[13.5px] leading-5 text-muted-foreground'

export default function AppearanceContent() {
  const { theme, systemTheme } = useTheme()
  const { prefs, preview, save } = useAppearance()
  const saved: AppearancePrefs = {
    ...prefs,
    theme: theme === 'dark' || theme === 'system' ? theme : 'light',
  }
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle')
  const form = useAppForm({
    defaultValues: { appearance: saved },
    onSubmit: ({ value }) => {
      if (!save(value.appearance)) {
        setStatus('error')
        return
      }
      form.reset(value)
      setStatus('success')
    },
  })
  useLayoutEffect(() => () => preview(undefined), [preview])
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
  return (
    <form
      className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#465f7c] [--border:#dfe8f2] dark:text-[#eff5ff] dark:[--muted-foreground:#afc1db] dark:[--border:#26354c]"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <div className="mx-auto max-w-[1140px] pt-2 pb-3 wrap-anywhere md:pt-[22px]">
        <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
          Appearance
        </h1>
        <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
          Changes appear immediately and apply only to this browser.
        </p>
        <form.Subscribe selector={(s) => s.values.appearance}>
          {(draft) => {
            const changed = (Object.keys(labels) as (keyof AppearancePrefs)[])
              .filter((k) => draft[k] !== saved[k])
              .map((k) => labels[k])
            function edit(patch: Partial<AppearancePrefs>) {
              const next = { ...draft, ...patch }
              form.setFieldValue('appearance', next)
              preview(next)
              setStatus('idle')
            }
            const accent = ACCENT_OPTIONS.find((o) => o.value === draft.accent) ?? ACCENT_OPTIONS[0]
            return (
              <>
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-extrabold">Theme</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Drag the divider to compare themes. Your{' '}
                      {deviceLabel.includes('MacBook') ? 'Mac' : 'device'} is set to{' '}
                      {systemTheme ?? 'light'} mode.
                    </p>
                  </div>
                  <div
                    role="group"
                    aria-label="Theme"
                    className="flex h-12 w-full gap-1 rounded-xl bg-[#edf2f7] p-1 text-muted-foreground @min-[400px]:w-[346px] dark:bg-[#1b2a40]"
                  >
                    {themes.map(([value, Icon]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={draft.theme === value}
                        onClick={() => edit({ theme: value })}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] border border-transparent font-extrabold capitalize hover:bg-background/50 aria-pressed:border-[#0078d4] aria-pressed:bg-white aria-pressed:text-[#0067bb] aria-pressed:shadow-sm dark:aria-pressed:border-[#7cc8ff] dark:aria-pressed:bg-[#163550] dark:aria-pressed:text-[#7cc8ff]"
                      >
                        <Icon size={18} />
                        {value}
                      </button>
                    ))}
                  </div>
                </div>
                <SplitPreview
                  compact={draft.density === 'compact'}
                  dark={(draft.theme === 'system' ? systemTheme : draft.theme) === 'dark'}
                  accent={accent.hex}
                />
                <div className="my-6 grid gap-6 text-[18px] leading-6 @min-[680px]:grid-cols-2 @min-[980px]:grid-cols-[1.03fr_1fr_1fr] @min-[980px]:gap-10">
                  <fieldset className="min-w-0">
                    <legend className="font-extrabold">File density</legend>
                    <p className={hint}>Rows per screen on a 1080p display.</p>
                    <div className="flex gap-2.5">
                      {(['compact', 'comfortable'] as const).map((value) => {
                        const active = draft.density === value
                        return (
                          <button
                            key={value}
                            type="button"
                            className={cn(card, '@max-[345px]:px-1')}
                            aria-pressed={active}
                            onClick={() => edit({ density: value })}
                          >
                            <span className="flex h-12 flex-col justify-between p-0.5" aria-hidden>
                              {[36, 54, 44, 32].slice(0, value === 'compact' ? 4 : 3).map((w) => (
                                <span key={w} className="flex items-center gap-1">
                                  <span
                                    className={cn(
                                      'size-1.5 rounded-[2px]',
                                      !active && 'bg-[#8199b5]',
                                      active && 'bg-current'
                                    )}
                                  />
                                  <span
                                    className="h-1 rounded-full bg-current opacity-40"
                                    style={{ width: w + '%' }}
                                  />
                                  <span className="ml-auto h-1 w-3.5 rounded-full bg-[#92a7bf] opacity-50" />
                                </span>
                              ))}
                            </span>
                            <span className="flex items-center gap-1 text-[13.5px] capitalize @max-[345px]:text-xs">
                              {active && <IconCheck size={15} />}
                              {value}
                              <span className="ml-auto font-mono">
                                {value === 'compact' ? 18 : 12}
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </fieldset>
                  <fieldset className="min-w-0">
                    <legend className="font-extrabold">Font size</legend>
                    <p className={hint}>Adjust text throughout Cloudrive.</p>
                    <div className="flex gap-2.5">
                      {(['small', 'medium', 'large'] as const).map((value, i) => (
                        <button
                          key={value}
                          type="button"
                          className={cn(card, 'items-center px-1')}
                          aria-pressed={draft.fontSize === value}
                          onClick={() => edit({ fontSize: value })}
                        >
                          <span aria-hidden className="text-center">
                            <span
                              className="block h-8 leading-8"
                              style={{ fontSize: [19, 24, 30][i] }}
                            >
                              Aa
                            </span>
                            <span
                              className="block leading-4 font-semibold text-muted-foreground"
                              style={{ fontSize: 11 + i }}
                            >
                              Q4-deck.pdf
                            </span>
                          </span>
                          <span className="flex items-center gap-1 text-[13.5px] capitalize @max-[345px]:text-xs">
                            {value}
                            {draft.fontSize === value && <IconCheck size={15} />}
                          </span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset className="min-w-0">
                    <legend className="font-extrabold">Accent color</legend>
                    <p className={hint}>For buttons, links and selected files.</p>
                    <div className="flex h-[100px] items-center justify-between">
                      {ACCENT_OPTIONS.map((o) => (
                        <button
                          key={o.value}
                          type="button"
                          aria-pressed={draft.accent === o.value}
                          onClick={() => edit({ accent: o.value })}
                          className="group flex w-[17%] cursor-pointer flex-col items-center gap-3.5 text-sm text-muted-foreground aria-pressed:font-extrabold aria-pressed:text-primary"
                        >
                          <span
                            className="grid size-11 place-items-center rounded-full text-white outline-offset-3 group-hover:outline group-aria-pressed:outline-2"
                            style={{ backgroundColor: o.hex, outlineColor: o.hex }}
                          >
                            {draft.accent === o.value && <IconCheck size={24} />}
                          </span>
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </div>
                <label
                  htmlFor="appearance-motion"
                  className="flex min-h-[100px] cursor-pointer items-center gap-4 border-t py-5"
                >
                  <IconAccessible className="shrink-0 text-muted-foreground" size={21} />
                  <span className="flex-1">
                    <span className="text-[17px] font-extrabold">Reduce motion</span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      {draft.reduceMotion
                        ? 'Panels and menus fade in over 80 ms.'
                        : 'Replace 240 ms slides with 80 ms fades for panels and menus.'}{' '}
                      Progress bars still move.
                    </span>
                  </span>
                  <Switch
                    id="appearance-motion"
                    aria-label="Reduce motion"
                    checked={draft.reduceMotion}
                    onCheckedChange={(reduceMotion) => edit({ reduceMotion })}
                    className="h-[22px] w-10 data-[state=checked]:bg-[#0078d4] data-[state=unchecked]:bg-[#92a7bf]"
                    thumbClassName="size-[18px] bg-white shadow-none data-[state=checked]:translate-x-5"
                  />
                </label>
                <SettingsActions
                  changed={changed}
                  status={status}
                  cancel={() => {
                    form.reset({ appearance: saved })
                    preview(undefined)
                    setStatus('idle')
                  }}
                  submitLabel="Save appearance"
                  idle={{
                    title: deviceLabel,
                    detail: 'Saved on this device only',
                    icon: <IconDeviceLaptop size={17} />,
                  }}
                  success={{ title: 'Appearance saved', detail: deviceLabel }}
                  error={{
                    title: 'Could not save appearance',
                    detail: 'Allow browser storage and try again.',
                  }}
                />
              </>
            )
          }}
        </form.Subscribe>
      </div>
    </form>
  )
}
