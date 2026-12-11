import { useQueryState } from 'nuqs'

import { DEFAULT_PAGINATE } from '../constants/paginate'

interface UsePaginationQueryProps {
  offset?: number
  /** Forces the page size, ignoring ?pageSize. */
  limit?: number
  /** Page size when ?pageSize is absent (default 10, the API's list default). */
  defaultLimit?: number
  /** URL param holding the page, matching the table's `pageParam`; the size is `${pageParam}Size`. */
  pageParam?: string
}

const parseParam = (value: string | null, fallback: number) => {
  if (value === null) return fallback
  const n = Number.parseInt(value, 10)
  // Garbage like ?page=abc must fall back, not produce a NaN offset.
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export function usePaginationQuery({
  offset,
  limit,
  defaultLimit,
  pageParam = 'page',
}: UsePaginationQueryProps = {}) {
  const [queryPage] = useQueryState(pageParam)
  const [queryPageSize] = useQueryState(`${pageParam}Size`)

  const pageIndex = parseParam(queryPage, offset ?? 0)
  // A size of 0 (?pageSize=0) would make the page count infinite; fall back instead.
  const parsedSize = parseParam(queryPageSize, limit ?? defaultLimit ?? DEFAULT_PAGINATE.limit)
  const pageSize = parsedSize > 0 ? parsedSize : DEFAULT_PAGINATE.limit

  const calculatedOffset = pageIndex * pageSize

  return { offset: offset ?? calculatedOffset, limit: limit ?? pageSize, pageIndex }
}
