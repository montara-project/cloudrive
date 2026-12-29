import { createFileRoute } from '@tanstack/react-router'

import AppearanceContent from '@/components/block/settings/appearance-content'

export const Route = createFileRoute('/(dashboard)/settings/appearance')({
  head: () => ({ meta: [{ title: 'Appearance | Settings | Cloudrive' }] }),
  component: AppearanceContent,
})
