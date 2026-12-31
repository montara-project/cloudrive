import { createFileRoute } from '@tanstack/react-router'

import StorageSettingsPanel from '@/components/block/settings/storage-panel'

export const Route = createFileRoute('/(dashboard)/settings/storage')({
  head: () => ({ meta: [{ title: 'Storage | Settings | Cloudrive' }] }),
  component: StorageSettingsPanel,
})
