import { createFileRoute } from '@tanstack/react-router'

import SecurityContent from '@/components/block/settings/security-content'

export const Route = createFileRoute('/(dashboard)/settings/account/security')({
  head: () => ({ meta: [{ title: 'Security | Settings | Cloudrive' }] }),
  component: SecurityContent,
})
