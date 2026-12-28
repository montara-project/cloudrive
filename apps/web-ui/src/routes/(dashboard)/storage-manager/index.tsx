import { createFileRoute } from '@tanstack/react-router'

import StorageManager from '@/components/block/manager/content'

export const Route = createFileRoute('/(dashboard)/storage-manager/')({
  head: () => ({ meta: [{ title: 'Storage Manager | Cloudrive' }] }),
  component: StorageManager,
})
