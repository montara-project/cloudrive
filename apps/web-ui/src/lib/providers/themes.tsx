import { ThemeProvider as NextThemesProvider, useTheme } from 'next-themes'
import React, { useEffect } from 'react'

/**
 * Lets the browser chrome (mobile address bars) follow the active theme —
 * the light value is the one index.html ships, the dark one the canvas token.
 */
function ThemeColorMeta() {
  const { resolvedTheme } = useTheme()

  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', resolvedTheme === 'dark' ? '#080d16' : '#0078d4')
  }, [resolvedTheme])

  return null
}

/**
 * Theme provider
 * @param params
 * @returns
 */
export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      storageKey="cloudrive-theme"
      defaultTheme="light"
      attribute="class"
      disableTransitionOnChange
      enableColorScheme
      enableSystem
    >
      <ThemeColorMeta />
      {children}
    </NextThemesProvider>
  )
}
