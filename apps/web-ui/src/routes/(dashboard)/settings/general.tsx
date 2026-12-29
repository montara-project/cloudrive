import { createFileRoute } from '@tanstack/react-router'

import GeneralContent from '@/components/block/settings/general-content'

export const Route = createFileRoute('/(dashboard)/settings/general')({
  head: () => ({ meta: [{ title: 'General | Settings | Cloudrive' }] }),
  component: GeneralContent,
})
