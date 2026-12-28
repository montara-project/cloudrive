import { axiosErrorMessage, formatBytes } from '@cloudrive/shared/lib'
import { Badge, Button, Progress } from '@cloudrive/shared/ui'
import { isAxiosError } from 'axios'

import type { Pool, PoolCapacity, PoolMemberStatus } from '@/lib/api/models/pools'

import { memberStatus, percent, poolHealth } from './pool-model'

export function isDenied(error: unknown) {
  return isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)
}

export function isGone(error: unknown) {
  return isDenied(error) || (isAxiosError(error) && error.response?.status === 404)
}

export function Notice({ error, retry }: { error: unknown; retry: () => void }) {
  if (isDenied(error))
    return <p role="alert">Only organization owners and admins can use Storage Pools.</p>
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <span className="wrap-anywhere">{axiosErrorMessage(error)}</span>
      <Button type="button" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

export function HealthBadge({ health }: { health: Pool['health'] }) {
  const variant = { healthy: 'success', degraded: 'warning', unavailable: 'destructive' } as const
  return (
    <Badge
      appearance="light"
      variant={health === 'unchecked' ? 'secondary' : variant[health]}
      size="md"
    >
      {poolHealth[health]}
    </Badge>
  )
}

export function MemberBadge({ status }: { status: PoolMemberStatus }) {
  const variant =
    status === 'ok'
      ? 'success'
      : status === 'unchecked'
        ? 'secondary'
        : ['denied', 'missing', 'disconnected', 'identity_changed', 'owner_changed'].includes(
              status
            )
          ? 'destructive'
          : 'warning'
  return (
    <Badge appearance="light" variant={variant} size="md">
      {memberStatus[status]}
    </Badge>
  )
}

export function Capacity({ value, label }: { value: PoolCapacity; label: string }) {
  const { used_bytes, total_bytes, free_bytes } = value
  const used = percent(used_bytes, total_bytes)
  if (used === null) return <p className="text-xs text-muted-foreground">Limit not reported</p>
  return (
    <div className="space-y-1.5">
      <Progress
        aria-label={label}
        value={used}
        indicatorClassName={used >= 90 ? 'bg-destructive' : undefined}
      />
      <p className="text-xs text-muted-foreground">
        {free_bytes === null ? '' : `${formatBytes(free_bytes)} free · `}
        {formatBytes(used_bytes)} of {formatBytes(total_bytes)} used
      </p>
    </div>
  )
}
