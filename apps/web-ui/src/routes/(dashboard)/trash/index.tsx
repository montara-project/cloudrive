import { createFileRoute } from '@tanstack/react-router'

import TrashContent from '@/components/block/drive/trash-content'

export const Route = createFileRoute('/(dashboard)/trash/')({
  head: () => ({ meta: [{ title: 'Trash | Cloudrive' }] }),
  component: TrashContent,
})
