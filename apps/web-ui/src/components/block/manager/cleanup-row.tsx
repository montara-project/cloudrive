import type { ReactNode } from 'react'

import { formatBytes } from '@cloudrive/shared/lib'
import { Badge } from '@cloudrive/shared/ui'
import { IconFolder } from '@tabler/icons-react'

import type { CleanupItem } from '@/lib/api/dtos/manager-cleanup'

import { AccountIdentity } from '@/components/layout/account-identity'

import FileIcon from '../dashboard/file-icon'
import { emptyLabel, reasons } from './cleanup-model'
import { ProviderLogo } from './manager-account'
import { day } from './parts'
export const cleanupGrid =
  'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-3 px-4 @2xl:grid-cols-[1rem_minmax(0,2.3fr)_minmax(0,1fr)_8rem_5rem]'
export function CleanupRow({
  item,
  selected,
  control,
  children,
}: {
  item: CleanupItem
  selected?: boolean
  control?: ReactNode
  children?: ReactNode
}) {
  const table = selected !== undefined
  return (
    <li
      className={
        table
          ? cleanupGrid +
            ' min-h-[62px] border-t py-2 ' +
            (selected ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-muted/50')
          : 'flex items-start gap-3 p-3'
      }
    >
      {control || (table && <span />)}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {item.kind === 'folder' ? (
          <IconFolder className="size-5 text-primary" />
        ) : (
          <FileIcon fileName={item.name} className="size-8" />
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-bold wrap-anywhere">{item.name}</p>
          {item.empty_descendant_count != null && (
            <p className="text-xs text-muted-foreground">
              {emptyLabel(item.empty_descendant_count)}
            </p>
          )}
          {item.pool_name && <p className="text-xs wrap-anywhere">Pool · {item.pool_name}</p>}
          {item.actions.includes('hide') && !item.actions.includes('trash') && (
            <p className="text-xs">Google Drive Trash unavailable</p>
          )}
          {item.key && item.key !== item.name && (
            <p className="text-xs text-muted-foreground wrap-anywhere">
              {item.key.endsWith('/' + item.name)
                ? item.key.slice(0, -item.name.length - 1).replaceAll('/', ' / ')
                : item.key}
            </p>
          )}
          <p
            className={
              'flex flex-wrap gap-x-2 text-xs text-muted-foreground ' + (table ? '@2xl:hidden' : '')
            }
          >
            <AccountIdentity wrap name={item.account_name} slug={item.provider_slug} />
            <span>changed {day(item.modified_at)}</span>
          </p>
          {(item.shared || item.public_link || item.in_pool) && (
            <p className="flex flex-wrap gap-1 pt-1">
              {item.public_link && (
                <Badge appearance="light" variant="warning">
                  Public link
                </Badge>
              )}
              {item.shared && !item.public_link && (
                <Badge appearance="light" variant="warning">
                  Shared
                </Badge>
              )}
              {item.in_pool && (
                <Badge appearance="light" variant="secondary">
                  In a virtual drive
                </Badge>
              )}
            </p>
          )}
          {item.reason && item.reason !== 'in_pool' && (
            <p className="text-xs">{reasons[item.reason] ?? 'This item cannot be changed here.'}</p>
          )}
          {children}
        </div>
      </div>
      {table && (
        <>
          <span className="flex min-w-0 items-center gap-2 text-[13px] font-bold @max-2xl:hidden">
            <ProviderLogo slug={item.provider_slug} />
            <span className="truncate">{item.account_name}</span>
          </span>
          <span className="text-[13px] text-muted-foreground @max-2xl:hidden">
            {day(item.modified_at)}
          </span>
        </>
      )}
      <span className="shrink-0 font-bold tabular-nums">
        {item.kind === 'folder' ? '—' : formatBytes(item.size)}
      </span>
    </li>
  )
}
