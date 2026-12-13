import { TooltipProvider } from '@cloudrive/shared/ui'
import { NuqsAdapter } from 'nuqs/adapters/tanstack-router'

import { AppearanceProvider } from './appearance'
import ThemeProvider from './themes'

export default function DecorationProvider({ children }: { children: React.ReactNode }) {
  return (
    <NuqsAdapter>
      <ThemeProvider>
        <AppearanceProvider>
          <TooltipProvider>{children}</TooltipProvider>
        </AppearanceProvider>
      </ThemeProvider>
    </NuqsAdapter>
  )
}
