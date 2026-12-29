import { createFileRoute } from '@tanstack/react-router'

import VirtualDrives from '@/components/block/pools/virtual-drives'

export const Route = createFileRoute('/(dashboard)/virtual-drives/')({
  head: () => ({ meta: [{ title: 'Virtual Drives | Cloudrive' }] }),
  component: VirtualDrives,
})
