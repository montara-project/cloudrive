import { createFileRoute } from '@tanstack/react-router'

import PoolsContent from '@/components/block/pools/content'

export const Route = createFileRoute('/(dashboard)/pools/')({
  head: () => ({ meta: [{ title: 'Storage Pools | Cloudrive' }] }),
  component: PoolsContent,
})
