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

export const ACCENT_VALUES: Record<AppearanceAccent, { hex: string; soft: string; ring: string }> =
  {
    blue: { hex: '#0078d4', soft: '#e8f1fd', ring: '#1490df' },
    teal: { hex: '#0f766e', soft: '#e6f4f1', ring: '#14b8a6' },
    violet: { hex: '#7c3aed', soft: '#f1eafd', ring: '#8b5cf6' },
    amber: { hex: '#d97706', soft: '#fdf3e3', ring: '#f59e0b' },
    red: { hex: '#dc2626', soft: '#fdecec', ring: '#ef4444' },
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

function applyAppearance(prefs: AppearancePrefs) {
  const root = document.documentElement
  const accent = ACCENT_VALUES[prefs.accent]
  root.style.setProperty('--primary', accent.hex)
  root.style.setProperty('--ring', accent.ring)
  root.style.setProperty('--sidebar-primary', accent.hex)
  root.style.setProperty('--sidebar-ring', accent.ring)
  root.dataset.density = prefs.density
  root.dataset.fontSize = prefs.fontSize
  root.classList.toggle('reduce-motion', prefs.reduceMotion)
  root.style.fontSize =
    prefs.fontSize === 'small' ? '15px' : prefs.fontSize === 'large' ? '17px' : '16px'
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
  const [prefs, setPrefsState] = useState<AppearancePrefs>(() =>
    typeof window === 'undefined' ? DEFAULT_APPEARANCE : readStored()
  )

  useEffect(() => {
    applyAppearance(prefs)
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
