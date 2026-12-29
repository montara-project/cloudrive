import { createFileRoute } from '@tanstack/react-router'

import SyncContent from '@/components/block/settings/sync-content'

export const Route = createFileRoute('/(dashboard)/settings/sync')({
  head: () => ({ meta: [{ title: 'Sync & Indexing | Settings | Cloudrive' }] }),
  component: SyncContent,
})
