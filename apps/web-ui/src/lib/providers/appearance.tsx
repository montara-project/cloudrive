import { useTheme } from 'next-themes'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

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
  density: 'comfortable',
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
  setPrefs: (prefs: AppearancePrefs) => void
}>({ prefs: DEFAULT_APPEARANCE, setPrefs: () => {} })

export function useAppearance() {
  return useContext(AppearanceContext)
}

/**
 * Device-local appearance (theme is owned by next-themes; density, font size,
 * accent and reduce-motion live here). Per the design footer this is saved
 * on this device only — other browsers/devices keep their own appearance.
 * Applied immediately on change so the settings board previews itself;
 * Cancel in the panel restores the previously applied prefs.
 */
export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const { resolvedTheme } = useTheme()
  const [prefs, setPrefsState] = useState<AppearancePrefs>(() =>
    typeof window === 'undefined' ? DEFAULT_APPEARANCE : readStored()
  )

  useEffect(() => {
    applyAppearance(prefs, resolvedTheme === 'dark')
  }, [prefs, resolvedTheme])

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
    } catch {
      // storage unavailable (private mode) — prefs still apply for the session
    }
  }, [prefs])

  const setPrefs = useCallback((next: AppearancePrefs) => setPrefsState(next), [])
  const value = useMemo(() => ({ prefs, setPrefs }), [prefs, setPrefs])

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>
}
