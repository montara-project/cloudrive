import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import { useQueryState } from 'nuqs'
import { type ReactNode, useMemo } from 'react'

import { cn } from '../../lib/utils'
import { Button } from './button'
import { useDataGrid } from './data-grid'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select'
import { Skeleton } from './skeleton'

interface DataGridPaginationProps {
  sizes?: number[]
  sizesInfo?: string
  sizesLabel?: string
  sizesDescription?: string
  sizesSkeleton?: ReactNode
  more?: boolean
  moreLimit?: number
  info?: string
  infoSkeleton?: ReactNode
  className?: string
  pageIndex?: number
  pageSize?: number
  total?: number
  onPageChange?: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  /** URL param holding the page; the size lives in `${pageParam}Size`. Rename it when two paged tables share a page. */
  pageParam?: string
}

function DataGridPagination({
  pageIndex = 0,
  pageSize = 10,
  total = 10,
  onPageChange,
  onPageSizeChange,
  pageParam = 'page',
  sizes = [5, 10, 25, 50, 100],
  sizesSkeleton = <Skeleton className="h-8 w-44" />,
  moreLimit = 5,
  info = '{from} - {to} of {count}',
  infoSkeleton = <Skeleton className="h-8 w-60" />,
  className,
}: DataGridPaginationProps) {
  const { recordCount, isLoading } = useDataGrid()

  const [queryPage, setQueryPage] = useQueryState(pageParam)
  const [queryPageSize, setQueryPageSize] = useQueryState(`${pageParam}Size`)

  const newPageSize = useMemo(() => {
    const n = Number(queryPageSize)
    return queryPageSize && Number.isInteger(n) && n > 0 ? n : pageSize
  }, [queryPageSize, pageSize])

  const pageCount = Math.ceil(total / newPageSize)
  const maxPageIndex = Math.max(0, pageCount - 1)

  // A hand-edited or malformed ?page=/?pageSize= falls back instead of turning the labels into NaN,
  // and out-of-bounds pages clamp to the last page when a dataset shrinks or a tab switches.
  const newPageIndex = useMemo(() => {
    const n = Number(queryPage)
    const raw = queryPage && Number.isInteger(n) && n >= 0 ? n : pageIndex
    return Math.min(raw, maxPageIndex)
  }, [queryPage, pageIndex, maxPageIndex])

  const btnBaseClasses = 'size-7 p-0 text-sm'
  const btnArrowClasses = btnBaseClasses + ' rtl:transform rtl:rotate-180'

  const from = recordCount === 0 ? 0 : newPageIndex * newPageSize + 1
  const to = Math.min((newPageIndex + 1) * newPageSize, recordCount)

  const currentPage = newPageIndex + 1

  const paginationInfo = info
    ? info
        .replace('{from}', from.toString())
        .replace('{to}', to.toString())
        .replace('{count}', recordCount.toString())
    : `${from} - ${to} of ${recordCount}`

  const paginationMoreLimit = moreLimit || 5

  const currentGroupStart = Math.floor(newPageIndex / paginationMoreLimit) * paginationMoreLimit
  const currentGroupEnd = Math.min(currentGroupStart + paginationMoreLimit, pageCount)

  const renderPageButtons = () => {
    const buttons = []
    for (let i = currentGroupStart; i < currentGroupEnd; i++) {
      buttons.push(
        <Button
          key={i}
          size="sm"
          mode="icon"
          variant="ghost"
          className={cn(btnBaseClasses, 'text-muted-foreground', {
            'bg-accent text-accent-foreground': newPageIndex === i,
          })}
          onClick={() => {
            if (newPageIndex !== i) {
              onPageChange?.(i)
              setQueryPage(i.toString())
            }
          }}
        >
          {i + 1}
        </Button>
      )
    }
    return buttons
  }

  const renderEllipsisPrevButton = () => {
    if (currentGroupStart > 0) {
      return (
        <Button
          size="sm"
          mode="icon"
          className={btnBaseClasses}
          variant="ghost"
          onClick={() => {
            const result = currentGroupStart - 1
            onPageChange?.(result)
            setQueryPage(result.toString())
          }}
        >
          ...
        </Button>
      )
    }
    return null
  }

  const renderEllipsisNextButton = () => {
    if (currentGroupEnd < pageCount) {
      return (
        <Button
          className={btnBaseClasses}
          variant="ghost"
          size="sm"
          mode="icon"
          onClick={() => {
            onPageChange?.(currentGroupEnd)
            setQueryPage(currentGroupEnd.toString())
          }}
        >
          ...
        </Button>
      )
    }
    return null
  }

  return (
    <div
      data-slot="data-grid-pagination"
      className={cn(
        'flex grow flex-col flex-wrap items-center justify-between gap-2.5 py-2.5 sm:flex-row sm:py-0',
        className
      )}
    >
      <div className="order-2 flex flex-wrap items-center space-x-2.5 pb-2.5 sm:order-1 sm:pb-0">
        {isLoading && !recordCount ? (
          sizesSkeleton
        ) : (
          <>
            <div className="text-muted-foreground text-xs">Rows per page</div>
            <Select
              value={`${newPageSize}`}
              indicatorPosition="right"
              onValueChange={(value) => {
                const result = Number(value)
                onPageSizeChange?.(result)
                setQueryPageSize(result.toString())
                // The current page may not exist at the new size.
                setQueryPage(null)
              }}
            >
              <SelectTrigger className="w-fit" size="sm">
                <SelectValue placeholder={`${newPageSize}`} />
              </SelectTrigger>
              <SelectContent side="top" className="min-w-12.5">
                {sizes.map((size: number) => (
                  <SelectItem key={size} value={`${size}`}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}
      </div>
      <div className="order-1 flex flex-col items-center justify-center gap-2.5 pt-2.5 sm:order-2 sm:flex-row sm:justify-end sm:pt-0">
        {isLoading && !recordCount ? (
          infoSkeleton
        ) : (
          <>
            <div className="text-muted-foreground order-2 text-xs text-nowrap tabular-nums sm:order-1">
              {paginationInfo}
            </div>
            {pageCount > 1 && (
              <div className="order-1 flex items-center space-x-1 sm:order-2">
                <Button
                  size="sm"
                  mode="icon"
                  variant="ghost"
                  className={btnArrowClasses}
                  onClick={() => {
                    const result = newPageIndex - 1
                    onPageChange?.(result)
                    setQueryPage(result.toString())
                  }}
                  disabled={currentPage === 1}
                >
                  <span className="sr-only">Go to previous page</span>
                  <IconChevronLeft className="size-4" />
                </Button>

                {renderEllipsisPrevButton()}

                {renderPageButtons()}

                {renderEllipsisNextButton()}

                <Button
                  size="sm"
                  mode="icon"
                  variant="ghost"
                  className={btnArrowClasses}
                  onClick={() => {
                    const result = newPageIndex + 1
                    onPageChange?.(result)
                    setQueryPage(result.toString())
                  }}
                  disabled={currentPage >= pageCount}
                >
                  <span className="sr-only">Go to next page</span>
                  <IconChevronRight className="size-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export { DataGridPagination, type DataGridPaginationProps }
