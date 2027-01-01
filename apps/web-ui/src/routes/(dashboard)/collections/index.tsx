import { createFileRoute } from '@tanstack/react-router'

import CollectionsContent from '@/components/block/collections/content'

export const Route = createFileRoute('/(dashboard)/collections/')({
  head: () => ({ meta: [{ title: 'Collections | Cloudrive' }] }),
  component: CollectionsContent,
})
