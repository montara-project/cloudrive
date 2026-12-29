import { createFileRoute } from '@tanstack/react-router'

import HelpContent from '@/components/block/settings/help-content'

export const Route = createFileRoute('/(dashboard)/settings/help')({
  head: () => ({ meta: [{ title: 'Help & About | Settings | Cloudrive' }] }),
  component: HelpContent,
})
