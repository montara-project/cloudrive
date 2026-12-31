import { createFileRoute, redirect } from '@tanstack/react-router'

import { settingsPathForTab } from '@/data/settings-menu'

// Settings pages used to be `/settings?tab=…`; old links land on the matching page.
export const Route = createFileRoute('/(dashboard)/settings/')({
  validateSearch: (search: Record<string, unknown>) => search as { tab?: string },
  beforeLoad: ({ search: { tab, ...search } }) => {
    throw redirect({ to: settingsPathForTab(tab), search, replace: true })
  },
})
