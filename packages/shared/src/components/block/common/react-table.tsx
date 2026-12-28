/* eslint-disable react-hooks/incompatible-library */

'use client'

import {
  useTable,
  type ColumnDef,
  type ColumnFiltersState,
  type ColumnSort,
  type ColumnVisibilityState,
  type FilterFnOption,
  type PaginationState,
  type ReactTable,
  type RowData,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table'
import { useState } from 'react'

import { DataGrid, DataGridContainer } from '../../ui/data-grid'
import { DataGridPagination } from '../../ui/data-grid-pagination'
import { DataGridTable } from '../../ui/data-grid-table'
import { ScrollArea, ScrollBar } from '../../ui/scroll-area'
import { features } from './react-table-features'

interface ReactTableProps<T extends RowData> {
  columns: ColumnDef<typeof features, T, unknown>[]
  data: T[]
  pageSize?: number
  pageIndex?: number
  total: number
  stickyHeader?: boolean
  onSortChange?: (sorting: SortingState) => void
  columnSort?: ColumnSort[]
  onPageChange?: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  globalFilterFn?: FilterFnOption<typeof features, T>
  getRowId?: (row: T) => string
  /** Opens the row's page; makes rows clickable and keyboard-focusable. */
  onRowClick?: (row: T) => void
  emptyMessage?: React.ReactNode
  /** Choices in the pager's "Rows per page" select. */
  pageSizes?: number[]
  /** Show the pager footer; summary tables of a fixed top-N turn it off. */
  pagination?: boolean
  /** URL param the pager keeps its page in (default `page`, size in `${pageParam}Size`). */
  pageParam?: string
  /** Extra classes on the <table>, e.g. a min width before it scrolls. */
  tableClassName?: string
  /** Rendered in place of the table above the same pager: a card grid of the page's rows. */
  body?: React.ReactNode
}

export default function ReactTable<T extends RowData>({
  columns,
  data,
  pageSize = 10,
  pageIndex = 0,
  total,
  stickyHeader,
  onSortChange,
  columnSort = [],
  globalFilterFn,
  getRowId,
  onRowClick,
  emptyMessage,
  onPageChange,
  onPageSizeChange,
  pageSizes,
  pagination: showPagination = true,
  pageParam,
  tableClassName,
  body,
}: ReactTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>(columnSort)
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([])
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({})
  const [globalFilter, setGlobalFilter] = useState('')
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex,
    pageSize,
  })
  const [prevPageProps, setPrevPageProps] = useState({ pageIndex, pageSize })

  if (prevPageProps.pageIndex !== pageIndex || prevPageProps.pageSize !== pageSize) {
    setPrevPageProps({ pageIndex, pageSize })
    setPagination({ pageIndex, pageSize })
  }

  const table = useTable({
    features,
    columns,
    data,
    pageCount: Math.ceil(total / pagination.pageSize),
    // Rows without an id fall back to their index, so they don't all share the key "undefined".
    getRowId:
      getRowId ??
      ((row: T, index: number) => {
        const id = (row as Record<string, unknown>).id
        return id == null ? String(index) : String(id)
      }),
    getRowCanExpand: (row) => Boolean(row.original as Record<string, unknown>),
    state: {
      sorting: onSortChange ? columnSort : sorting,
      columnFilters,
      columnVisibility,
      rowSelection,
      globalFilter,
      pagination,
    },
    globalFilterFn,
    columnResizeMode: 'onChange',
    manualPagination: true,
    manualSorting: !!onSortChange,
    onSortingChange: onSortChange
      ? (next) => onSortChange(typeof next === 'function' ? next(columnSort) : next)
      : setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onRowSelectionChange: setRowSelection,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
  })

  // Styled after the /providers table: flush inside SectionCardPanel (no own border), the pager is the panel footer.
  return (
    <DataGrid
      table={table as unknown as ReactTable<any, T>}
      recordCount={total}
      onRowClick={onRowClick}
      emptyMessage={emptyMessage}
      tableLayout={{ width: 'auto', headerSticky: stickyHeader }}
      tableClassNames={{ base: tableClassName }}
    >
      <div className="w-full">
        {emptyMessage && data.length === 0 && emptyMessage}
        {!(emptyMessage && data.length === 0) && body}
        {!(emptyMessage && data.length === 0) && !body && (
          <DataGridContainer border={false}>
            {stickyHeader ? (
              <div key={pageIndex} className="max-h-[max(18rem,calc(100dvh-25rem))] overflow-auto">
                <DataGridTable />
              </div>
            ) : (
              <ScrollArea>
                <DataGridTable />
                <ScrollBar orientation="horizontal" />
              </ScrollArea>
            )}
          </DataGridContainer>
        )}
        {showPagination && total > 0 && (
          <DataGridPagination
            className="border-t border-border px-4 py-2.5 sm:py-2.5"
            total={total}
            pageSize={pagination.pageSize}
            pageIndex={pagination.pageIndex}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            pageParam={pageParam}
            {...(pageSizes ? { sizes: pageSizes } : {})}
          />
        )}
      </div>
    </DataGrid>
  )
}
