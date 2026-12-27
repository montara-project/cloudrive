import { createFileRoute } from '@tanstack/react-router'

import CategoriesContent from '@/components/block/drive/categories-content'

export const Route = createFileRoute('/(dashboard)/categories/')({
  head: () => ({ meta: [{ title: 'Categories | Cloudrive' }] }),
  component: CategoriesContent,
})
