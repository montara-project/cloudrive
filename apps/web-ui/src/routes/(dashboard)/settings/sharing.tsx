import { createFileRoute } from '@tanstack/react-router'

import SharingContent from '@/components/block/settings/sharing-content'

export const Route = createFileRoute('/(dashboard)/settings/sharing')({
  head: () => ({ meta: [{ title: 'Sharing & Links | Settings | Cloudrive' }] }),
  component: SharingContent,
})
