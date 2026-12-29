import { ThemeProvider as NextThemesProvider, useTheme } from 'next-themes'
import React, { createContext, useEffect, useState } from 'react'

/**
 * Lets the browser chrome (mobile address bars) follow the active theme —
 * the light value is the one index.html ships, the dark one the canvas token.
 */
function ThemeColorMeta() {
  const { resolvedTheme, forcedTheme } = useTheme()
  const activeTheme = forcedTheme ?? resolvedTheme

  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', activeTheme === 'dark' ? '#080d16' : '#0078d4')
  }, [activeTheme])

  return null
}

export const ThemePreviewContext = createContext<(theme?: string) => void>(() => {})

/**
 * Theme provider
 * @param params
 * @returns
 */
export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preview, setPreview] = useState<string>()
  return (
    <NextThemesProvider
      forcedTheme={preview}
      storageKey="cloudrive-theme"
      defaultTheme="light"
      attribute="class"
      disableTransitionOnChange
      enableColorScheme
      enableSystem
    >
      <ThemeColorMeta />
      <ThemePreviewContext.Provider value={setPreview}>{children}</ThemePreviewContext.Provider>
    </NextThemesProvider>
  )
}
