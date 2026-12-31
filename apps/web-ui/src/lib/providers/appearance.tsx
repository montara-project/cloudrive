import { useTheme } from 'next-themes'
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'

import { ThemePreviewContext } from './themes'

export type AppearanceTheme = 'light' | 'dark' | 'system'
export type AppearanceDensity = 'compact' | 'comfortable'
export type AppearanceFontSize = 'small' | 'medium' | 'large'
export type AppearanceAccent = 'blue' | 'teal' | 'violet' | 'amber' | 'red'

export type AppearancePrefs = {
  theme: AppearanceTheme
  density: AppearanceDensity
  fontSize: AppearanceFontSize
  accent: AppearanceAccent
  reduceMotion: boolean
}

export const DEFAULT_APPEARANCE: AppearancePrefs = {
  theme: 'system',
  density: 'compact',
  fontSize: 'medium',
  accent: 'blue',
  reduceMotion: false,
}

// Blue follows the app tokens. Custom accents need different luminance on dark surfaces.
const ACCENT_VALUES = {
  teal: { light: '#00473f', dark: '#7de4d4' },
  violet: { light: '#492191', dark: '#d6c0ff' },
  amber: { light: '#643300', dark: '#ffd685' },
  red: { light: '#85132a', dark: '#ffb7bd' },
}

const STORAGE_KEY = 'cloudrive-appearance'

function readStored(): AppearancePrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_APPEARANCE
    return { ...DEFAULT_APPEARANCE, ...(JSON.parse(raw) as Partial<AppearancePrefs>) }
  } catch {
    return DEFAULT_APPEARANCE
  }
}

function applyAppearance(prefs: AppearancePrefs, dark: boolean) {
  const root = document.documentElement
  const accent = prefs.accent === 'blue' ? undefined : ACCENT_VALUES[prefs.accent]
  for (const token of ['--primary', '--ring', '--sidebar-primary', '--sidebar-ring']) {
    if (accent) root.style.setProperty(token, dark ? accent.dark : accent.light)
    else root.style.removeProperty(token)
  }
  root.dataset.density = prefs.density
  root.dataset.fontSize = prefs.fontSize
  root.classList.toggle('reduce-motion', prefs.reduceMotion)
  root.style.fontSize =
    prefs.fontSize === 'small' ? '93.75%' : prefs.fontSize === 'large' ? '106.25%' : '100%'
}

const AppearanceContext = createContext<{
  prefs: AppearancePrefs
  preview: (prefs?: AppearancePrefs) => void
  save: (prefs: AppearancePrefs) => boolean
}>({ prefs: DEFAULT_APPEARANCE, preview: () => {}, save: () => false })

export function useAppearance() {
  return useContext(AppearanceContext)
}

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const { resolvedTheme, systemTheme, setTheme } = useTheme()
  const forceTheme = useContext(ThemePreviewContext)
  const [prefs, setPrefs] = useState(readStored)
  const [draft, preview] = useState<AppearancePrefs>()
  const temporaryTheme = draft?.theme === 'system' ? systemTheme : draft?.theme

  useLayoutEffect(() => {
    // next-themes writes to storage on setTheme, so only force the preview.
    forceTheme(temporaryTheme)
    applyAppearance(draft ?? prefs, (temporaryTheme ?? resolvedTheme) === 'dark')
  }, [draft, prefs, resolvedTheme, temporaryTheme, forceTheme])

  const save = useCallback(
    (next: AppearancePrefs) => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        return false
      }
      setTheme(next.theme)
      setPrefs(next)
      preview(undefined)
      return true
    },
    [setTheme]
  )
  const value = useMemo(() => ({ prefs, preview, save }), [prefs, save])

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>
}
