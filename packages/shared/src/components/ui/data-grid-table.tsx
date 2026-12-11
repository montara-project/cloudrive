import {
  type Cell,
  type Column,
  flexRender,
  type Header,
  type HeaderGroup,
  type Row,
  type RowData,
} from '@tanstack/react-table'
import { cva } from 'class-variance-authority'
import * as React from 'react'
import { type CSSProperties, Fragment, type ReactNode } from 'react'

import { cn } from '../../lib/utils'
import { Checkbox } from './checkbox'
import { type DataGridProps, useDataGrid } from './data-grid'

const headerCellSpacingVariants = cva('', {
  variants: {
    size: {
      dense: 'px-2.5 h-9',
      default: 'px-4',
    },
  },
  defaultVariants: {
    size: 'default',
  },
})

const bodyCellSpacingVariants = cva('', {
  variants: {
    size: {
      dense: 'px-2.5 py-2',
      default: 'px-4 py-2.5',
    },
  },
  defaultVariants: {
    size: 'default',
  },
})

const HEAD_PINNED_CLASS =
  '[&[data-pinned][data-last-col]]:border-border data-pinned:bg-muted/90 data-pinned:backdrop-blur-xs [&:not([data-pinned]):has(+[data-pinned])_div.cursor-col-resize:last-child]:opacity-0 [&[data-last-col=left]_div.cursor-col-resize:last-child]:opacity-0 [&[data-pinned=left][data-last-col=left]]:border-e! [&[data-pinned=right]:last-child_div.cursor-col-resize:last-child]:opacity-0 [&[data-pinned=right][data-last-col=right]]:border-s!'

const BODY_PINNED_CLASS =
  '[&[data-pinned][data-last-col]]:border-border data-pinned:bg-background/90 data-pinned:backdrop-blur-xs [&[data-pinned=left][data-last-col=left]]:border-e! [&[data-pinned=right][data-last-col=right]]:border-s!'

function getPinningStyles<TData extends RowData>(column: Column<any, TData>): CSSProperties {
  const isPinned = column.getIsPinned()

  return {
    left: isPinned === 'start' ? `${column.getStart('start')}px` : undefined,
    right: isPinned === 'end' ? `${column.getAfter('end')}px` : undefined,
    position: isPinned ? 'sticky' : 'relative',
    width: column.getSize(),
    zIndex: isPinned ? 1 : 0,
  }
}

function getColumnPinMeta<TData extends RowData>(column: Column<any, TData>) {
  const isPinned = column.getIsPinned()
  const isLastLeftPinned = isPinned === 'start' && column.getIsLastColumn('start')
  const isFirstRightPinned = isPinned === 'end' && column.getIsFirstColumn('end')
  return {
    isPinned,
    edge: pinnedEdge(isLastLeftPinned, isFirstRightPinned),
  }
}

function getHeadCellStyle<TData extends RowData>(
  layout: DataGridProps<any>['tableLayout'],
  header: Header<any, TData, unknown>,
  dndStyle?: CSSProperties
): CSSProperties {
  const { column } = header
  return {
    ...(layout?.width === 'fixed' ? { width: `${header.getSize()}px` } : null),
    ...(layout?.columnsPinnable && column.getCanPin() ? getPinningStyles(column) : null),
    ...dndStyle,
  }
}

function getHeadCellClassName<TData extends RowData>(
  props: DataGridProps<any>,
  header: Header<any, TData, unknown>
): string {
  const { column } = header
  const layout = props.tableLayout
  const spacing = headerCellSpacingVariants({ size: layout?.dense ? 'dense' : 'default' })
  const colIndex = column.getIndex()
  const lastIndex = (header.headerGroup?.headers.length ?? 0) - 1
  const isEdge = colIndex === 0 || colIndex === lastIndex

  return cn(
    'text-muted-foreground relative py-2 text-left align-middle text-xs font-medium rtl:text-right [&:has([role=checkbox])]:pe-0',
    spacing,
    layout?.cellBorder && 'border-e',
    layout?.columnsResizable && column.getCanResize() && 'truncate',
    layout?.columnsPinnable && column.getCanPin() && HEAD_PINNED_CLASS,
    column.columnDef.meta?.headerClassName,
    isEdge && props.tableClassNames?.edgeCell
  )
}

function getBodyCellStyle<TData extends RowData>(
  layout: DataGridProps<any>['tableLayout'],
  column: Column<any, TData>,
  dndStyle?: CSSProperties
): CSSProperties {
  return {
    ...(layout?.columnsPinnable && column.getCanPin() ? getPinningStyles(column) : null),
    ...dndStyle,
  }
}

function getBodyCellClassName<TData extends RowData>(
  props: DataGridProps<any>,
  cell: Cell<any, TData, unknown>
): string {
  const { column, row } = cell
  const layout = props.tableLayout
  const spacing = bodyCellSpacingVariants({ size: layout?.dense ? 'dense' : 'default' })
  const colIndex = column.getIndex()
  const isEdge = colIndex === 0 || colIndex === row.getVisibleCells().length - 1

  return cn(
    'align-middle',
    spacing,
    layout?.cellBorder && 'border-e',
    layout?.columnsResizable && column.getCanResize() && 'truncate',
    column.columnDef.meta?.cellClassName,
    layout?.columnsPinnable && column.getCanPin() && BODY_PINNED_CLASS,
    isEdge && props.tableClassNames?.edgeCell
  )
}

function DataGridTableBase({ children }: { children: ReactNode }) {
  const { props } = useDataGrid()

  return (
    <table
      data-slot="data-grid-table"
      className={cn(
        'text-foreground w-full caption-bottom text-left align-middle text-[13px] font-normal rtl:text-right',
        !props.tableLayout?.columnsDraggable && 'border-separate border-spacing-0',
        props.tableLayout?.width === 'fixed' ? 'table-fixed' : 'table-auto',
        props.tableClassNames?.base
      )}
    >
      {children}
    </table>
  )
}

function DataGridTableHead({ children }: { children: ReactNode }) {
  const { props } = useDataGrid()

  return (
    <thead
      className={cn(
        props.tableClassNames?.header,
        props.tableLayout?.headerSticky && props.tableClassNames?.headerSticky
      )}
    >
      {children}
    </thead>
  )
}

function DataGridTableHeadRow<TData extends RowData>({
  children,
  headerGroup,
}: {
  children: ReactNode
  headerGroup: HeaderGroup<any, TData>
}) {
  const { props } = useDataGrid()

  return (
    <tr
      key={headerGroup.id}
      className={cn(
        'dark:bg-muted/40',
        props.tableLayout?.headerBorder && '[&>th]:border-b',
        props.tableLayout?.cellBorder && '[&_>:last-child]:border-e-0',
        props.tableLayout?.stripped && 'bg-transparent',
        props.tableLayout?.headerBackground === false && 'bg-transparent',
        props.tableClassNames?.headerRow
      )}
    >
      {children}
    </tr>
  )
}

function DataGridTableHeadRowCell<TData extends RowData>({
  children,
  header,
  dndRef,
  dndStyle,
}: {
  children: ReactNode
  header: Header<any, TData, unknown>
  dndRef?: React.Ref<HTMLTableCellElement>
  dndStyle?: CSSProperties
}) {
  const { props } = useDataGrid()
  const { isPinned, edge } = getColumnPinMeta(header.column)

  return (
    <th
      key={header.id}
      ref={dndRef}
      style={getHeadCellStyle(props.tableLayout, header, dndStyle)}
      data-pinned={isPinned || undefined}
      data-last-col={edge}
      className={getHeadCellClassName(props, header)}
    >
      {children}
    </th>
  )
}

function DataGridTableHeadRowCellResize<TData extends RowData>({
  header,
}: {
  header: Header<any, TData, unknown>
}) {
  const { column } = header

  return (
    <div
      {...{
        onDoubleClick: () => column.resetSize(),
        onMouseDown: header.getResizeHandler(),
        onTouchStart: header.getResizeHandler(),
        className:
          'absolute top-0 h-full w-4 cursor-col-resize user-select-none touch-none -end-2 z-10 flex justify-center before:absolute before:w-px before:inset-y-0 before:bg-border before:-translate-x-px',
      }}
    />
  )
}

function DataGridTableRowSpacer() {
  return <tbody aria-hidden="true" className="h-2"></tbody>
}

function DataGridTableBody({ children }: { children: ReactNode }) {
  const { props } = useDataGrid()

  return (
    <tbody
      className={cn(
        '[&_tr:last-child]:border-0',
        props.tableLayout?.rowRounded &&
          '[&_td:first-child]:rounded-s-lg [&_td:last-child]:rounded-e-lg',
        props.tableClassNames?.body
      )}
    >
      {children}
    </tbody>
  )
}

function DataGridTableBodyRowSkeleton({ children }: { children: ReactNode }) {
  const { table, props } = useDataGrid()

  return (
    <tr
      className={cn(
        'hover:bg-muted/40 data-[state=selected]:bg-muted/50',
        props.onRowClick && 'cursor-pointer',
        !props.tableLayout?.stripped &&
          props.tableLayout?.rowBorder &&
          'border-border border-b [&:not(:last-child)>td]:border-b',
        props.tableLayout?.cellBorder && '[&_>:last-child]:border-e-0',
        props.tableLayout?.stripped && 'odd:bg-muted/90 odd:hover:bg-muted hover:bg-transparent',
        table.options.enableRowSelection && '[&_>:first-child]:relative',
        props.tableClassNames?.bodyRow
      )}
    >
      {children}
    </tr>
  )
}

function DataGridTableBodyRowSkeletonCell<TData extends RowData>({
  children,
  column,
}: {
  children: ReactNode
  column: Column<any, TData>
}) {
  const { props, table } = useDataGrid()
  const bodyCellSpacing = bodyCellSpacingVariants({
    size: props.tableLayout?.dense ? 'dense' : 'default',
  })

  return (
    <td
      className={cn(
        'align-middle',
        bodyCellSpacing,
        props.tableLayout?.cellBorder && 'border-e',
        props.tableLayout?.columnsResizable && column.getCanResize() && 'truncate',
        column.columnDef.meta?.cellClassName,
        props.tableLayout?.columnsPinnable && column.getCanPin() && BODY_PINNED_CLASS,
        column.getIndex() === 0 || column.getIndex() === table.getVisibleFlatColumns().length - 1
          ? props.tableClassNames?.edgeCell
          : ''
      )}
    >
      {children}
    </td>
  )
}

function DataGridTableBodyRow<TData extends RowData>({
  children,
  row,
  dndRef,
  dndStyle,
}: {
  children: ReactNode
  row: Row<any, TData>
  dndRef?: React.Ref<HTMLTableRowElement>
  dndStyle?: CSSProperties
}) {
  const { props, table } = useDataGrid()

  const rowClick = props.onRowClick
  return (
    <tr
      ref={dndRef}
      style={{ ...(dndStyle ? dndStyle : null) }}
      data-state={table.options.enableRowSelection && row.getIsSelected() ? 'selected' : undefined}
      tabIndex={rowClick ? 0 : undefined}
      onClick={rowClick ? () => rowClick(row.original) : undefined}
      onKeyDown={
        rowClick
          ? (event) => {
              // Enter/Space on a control inside the row (action menu, select) belongs to that control, not to the row click.
              if (event.target !== event.currentTarget) return
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                rowClick(row.original)
              }
            }
          : undefined
      }
      className={cn(
        'hover:bg-muted/40 data-[state=selected]:bg-muted/50',
        props.onRowClick && 'cursor-pointer',
        !props.tableLayout?.stripped &&
          props.tableLayout?.rowBorder &&
          'border-border border-b [&:not(:last-child)>td]:border-b',
        props.tableLayout?.cellBorder && '[&_>:last-child]:border-e-0',
        props.tableLayout?.stripped && 'odd:bg-muted/90 odd:hover:bg-muted hover:bg-transparent',
        table.options.enableRowSelection && '[&_>:first-child]:relative',
        props.tableClassNames?.bodyRow
      )}
    >
      {children}
    </tr>
  )
}

function DataGridTableBodyRowExpandded<TData extends RowData>({ row }: { row: Row<any, TData> }) {
  const { props, table } = useDataGrid()

  return (
    <tr className={cn(props.tableLayout?.rowBorder && '[&:not(:last-child)>td]:border-b')}>
      <td colSpan={row.getVisibleCells().length}>
        {table
          .getAllColumns()
          .find((column) => column.columnDef.meta?.expandedContent)
          ?.columnDef.meta?.expandedContent?.(row.original)}
      </td>
    </tr>
  )
}

function DataGridTableBodyRowCell<TData extends RowData>({
  children,
  cell,
  dndRef,
  dndStyle,
}: {
  children: ReactNode
  cell: Cell<any, TData, unknown>
  dndRef?: React.Ref<HTMLTableCellElement>
  dndStyle?: CSSProperties
}) {
  const { props } = useDataGrid()
  const { isPinned, edge } = getColumnPinMeta(cell.column)
  const draggableAttr = props.tableLayout?.columnsDraggable && !isPinned ? { cell } : {}

  return (
    <td
      key={cell.id}
      ref={dndRef}
      {...draggableAttr}
      style={getBodyCellStyle(props.tableLayout, cell.column, dndStyle)}
      data-pinned={isPinned || undefined}
      data-last-col={edge}
      className={getBodyCellClassName(props, cell)}
    >
      {children}
    </td>
  )
}

function DataGridTableEmpty() {
  const { table, props } = useDataGrid()
  const totalColumns = table.getAllColumns().length

  return (
    <tr>
      <td colSpan={totalColumns} className="text-muted-foreground py-6 text-center">
        {props.emptyMessage || 'No data available'}
      </td>
    </tr>
  )
}

function DataGridTableLoader() {
  const { props } = useDataGrid()

  return (
    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
      <div className="text-muted-foreground bg-card flex items-center gap-2 rounded-md border px-4 py-2 text-sm leading-none font-medium shadow-xs">
        <svg
          className="text-muted-foreground -ml-1 h-5 w-5 animate-spin"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="3"
          ></circle>
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
          ></path>
        </svg>
        {props.loadingMessage || 'Loading...'}
      </div>
    </div>
  )
}

function DataGridTableRowSelect<TData extends RowData>({
  row,
  size,
}: {
  row: Row<any, TData>
  size?: 'sm' | 'md' | 'lg'
}) {
  return (
    <>
      <div
        className={cn(
          'bg-primary absolute start-0 top-0 bottom-0 hidden w-[2px]',
          row.getIsSelected() && 'block'
        )}
      ></div>
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="Select row"
        size={size ?? 'sm'}
        className="align-[inherit]"
      />
    </>
  )
}

function DataGridTableRowSelectAll({ size }: { size?: 'sm' | 'md' | 'lg' }) {
  const { table, recordCount, isLoading } = useDataGrid()

  return (
    <Checkbox
      checked={
        table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && 'indeterminate')
      }
      disabled={isLoading || recordCount === 0}
      onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
      aria-label="Select all"
      size={size}
      className="align-[inherit]"
    />
  )
}

/** The pinned edge a column sits at, for the corner rounding styles; undefined when unpinned or mid-edge. */
function pinnedEdge(
  isLastLeftPinned: boolean,
  isFirstRightPinned: boolean
): 'left' | 'right' | undefined {
  if (isLastLeftPinned) return 'left'
  if (isFirstRightPinned) return 'right'
  return undefined
}

/** Which body the grid renders: a loading affordance first, rows when there
 * are some, else the empty state. Exactly one renders at a time. */
function gridBodyState(
  isLoading: boolean,
  loadingMode: string | undefined,
  pageSize: number | undefined,
  rowCount: number
): 'skeleton' | 'spinner' | 'rows' | 'empty' {
  if (isLoading && loadingMode === 'skeleton' && pageSize) return 'skeleton'
  if (isLoading && loadingMode === 'spinner') return 'spinner'
  if (rowCount) return 'rows'
  return 'empty'
}

function DataGridTable() {
  const { table, isLoading, props } = useDataGrid()
  const pagination = table.state.pagination
  const bodyState = gridBodyState(
    isLoading,
    props.loadingMode,
    pagination?.pageSize,
    table.getRowModel().rows.length
  )

  return (
    <DataGridTableBase>
      <DataGridTableHead>
        {table.getHeaderGroups().map((headerGroup: HeaderGroup<any, any>) => {
          return (
            <DataGridTableHeadRow headerGroup={headerGroup} key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                const { column } = header

                return (
                  <DataGridTableHeadRowCell header={header} key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                    {props.tableLayout?.columnsResizable && column.getCanResize() && (
                      <DataGridTableHeadRowCellResize header={header} />
                    )}
                  </DataGridTableHeadRowCell>
                )
              })}
            </DataGridTableHeadRow>
          )
        })}
      </DataGridTableHead>

      {(props.tableLayout?.stripped || !props.tableLayout?.rowBorder) && <DataGridTableRowSpacer />}

      <DataGridTableBody>
        {bodyState === 'skeleton' &&
          Array.from({ length: pagination.pageSize }).map((_, rowIndex) => (
            <DataGridTableBodyRowSkeleton key={rowIndex}>
              {table.getVisibleFlatColumns().map((column, colIndex) => {
                return (
                  <DataGridTableBodyRowSkeletonCell column={column} key={colIndex}>
                    {column.columnDef.meta?.skeleton}
                  </DataGridTableBodyRowSkeletonCell>
                )
              })}
            </DataGridTableBodyRowSkeleton>
          ))}
        {bodyState === 'spinner' && (
          <tr>
            <td colSpan={table.getVisibleFlatColumns().length} className="p-8">
              <div className="flex items-center justify-center">
                <svg
                  className="text-muted-foreground mr-3 -ml-1 h-5 w-5 animate-spin"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  ></circle>
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
                {props.loadingMessage || 'Loading...'}
              </div>
            </td>
          </tr>
        )}
        {bodyState === 'rows' &&
          table.getRowModel().rows.map((row: Row<any, any>) => {
            return (
              <Fragment key={row.id}>
                <DataGridTableBodyRow row={row}>
                  {row.getVisibleCells().map((cell: Cell<any, any, unknown>) => {
                    return (
                      <DataGridTableBodyRowCell cell={cell} key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </DataGridTableBodyRowCell>
                    )
                  })}
                </DataGridTableBodyRow>
                {row.getIsExpanded() && <DataGridTableBodyRowExpandded row={row} />}
              </Fragment>
            )
          })}
        {bodyState === 'empty' && <DataGridTableEmpty />}
      </DataGridTableBody>
    </DataGridTableBase>
  )
}

export {
  DataGridTable,
  DataGridTableBase,
  DataGridTableBody,
  DataGridTableBodyRow,
  DataGridTableBodyRowCell,
  DataGridTableBodyRowExpandded,
  DataGridTableBodyRowSkeleton,
  DataGridTableBodyRowSkeletonCell,
  DataGridTableEmpty,
  DataGridTableHead,
  DataGridTableHeadRow,
  DataGridTableHeadRowCell,
  DataGridTableHeadRowCellResize,
  DataGridTableLoader,
  DataGridTableRowSelect,
  DataGridTableRowSelectAll,
  DataGridTableRowSpacer,
}
