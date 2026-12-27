import type { CategoryPage } from '@/lib/api/services/types/s3'

export function categoryStep(
  meta: CategoryPage['metadata'] | undefined,
  pages: number,
  count: number,
  hasNext: boolean,
  loads: number
) {
  if (!meta || meta.retryable || pages > 3) return
  if (hasNext && count < 24 && pages < 3 && loads < 2) return 'next'
}
