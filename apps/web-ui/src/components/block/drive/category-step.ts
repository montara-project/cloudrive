import type { CategoryPage } from '@/lib/api/services/types/s3'

const pollDelays = [3000, 6000, 12000, 24000, 48000]

export function categoryStep(
  meta: CategoryPage['metadata'] | undefined,
  pages: number,
  count: number,
  hasNext: boolean,
  loads: number,
  polls: number
) {
  if (!meta || meta.retryable || pages > 3) return
  if (hasNext && count < 24 && pages < 3 && loads < 2) return 'next'
  if (meta.indexing) return pollDelays[polls]
}
