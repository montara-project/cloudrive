import { createFileRoute } from '@tanstack/react-router'

import PrivacyContent from '@/components/block/settings/privacy-content'

export const Route = createFileRoute('/(dashboard)/settings/privacy')({
  head: () => ({ meta: [{ title: 'Privacy | Settings | Cloudrive' }] }),
  component: PrivacyContent,
})
