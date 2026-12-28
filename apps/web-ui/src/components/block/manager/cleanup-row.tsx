import type { ReactNode } from 'react'

import { formatBytes } from '@cloudrive/shared/lib'
import { Badge } from '@cloudrive/shared/ui'
import { IconFile, IconFolder } from '@tabler/icons-react'

import type { CleanupItem } from '@/lib/api/dtos/manager-cleanup'

import { AccountIdentity } from '@/components/layout/account-identity'

import { reasons } from './cleanup-model'
import { day } from './parts'

export function CleanupRow({
  item,
  control,
  children,
}: {
  item: CleanupItem
  control?: ReactNode
  children?: ReactNode
}) {
  const Icon = item.kind === 'folder' ? IconFolder : IconFile
  return (
    <li className="flex items-start gap-3 p-3">
      {control}
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-medium wrap-anywhere">{item.name}</p>
        {item.key && item.key !== item.name && (
          <p className="text-xs text-muted-foreground wrap-anywhere">{item.key}</p>
        )}
        <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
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
      <span className="shrink-0 tabular-nums">
        {item.kind === 'folder' ? '—' : formatBytes(item.size)}
      </span>
    </li>
  )
}
