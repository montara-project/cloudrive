import { axiosErrorMessage, formatBytes } from '@cloudrive/shared/lib'
import { Button, Progress } from '@cloudrive/shared/ui'
import { IconAlertTriangle, IconCircleCheck, IconFolderOpen, IconStack2 } from '@tabler/icons-react'
import { isAxiosError } from 'axios'

import type { Pool, PoolCapacity, PoolMemberStatus } from '@/lib/api/models/pools'

import driveLogo from '@/assets/googleDrive.svg'
import { PageError, type StatusSize } from '@/components/block/common/page-status'

import { memberStatus, percent, poolHealth } from './pool-model'

export function isDenied(error: unknown) {
  return isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)
}

export function isGone(error: unknown) {
  return isDenied(error) || (isAxiosError(error) && error.response?.status === 404)
}

export function Notice({
  error,
  retry,
  size,
}: {
  error: unknown
  retry: () => void
  /** Set it to center the message in an otherwise empty page or section. */
  size?: StatusSize
}) {
  const denied = isDenied(error)
  const message = denied
    ? 'Only organization owners and admins can use Storage Pools.'
    : axiosErrorMessage(error)
  if (size) return <PageError message={message} retry={denied ? undefined : retry} size={size} />
  if (denied) return <p role="alert">{message}</p>
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2">
      <span className="wrap-anywhere">{message}</span>
      <Button type="button" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

export const poolOutline = 'border-border h-[38px] rounded-[10px] font-bold shadow-none max-md:h-11'
export const poolHeading = 'text-[19px] font-extrabold leading-7 tracking-tight'
export const poolTabs =
  'gap-7 w-full max-sm:gap-3 [&>button]:flex [&>button]:items-center [&>button]:gap-2 [&>button]:min-h-11 [&>button]:font-extrabold [&>button]:focus-visible:ring-inset [&>button]:focus-visible:ring-2 [&>button]:focus-visible:ring-ring'
export const chartColors = [
  'bg-[#1683df]',
  'bg-[#069f92]',
  'bg-[#8163cd]',
  'bg-amber-500',
  'bg-pink-500',
  'bg-sky-500',
]

export function PoolIcon() {
  return (
    <span className="relative mr-1.5 mb-1.5 inline-grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary">
      <IconFolderOpen className="size-[21px]" aria-hidden />
      <img
        src={driveLogo}
        width={19}
        height={19}
        alt="Google Drive"
        className="absolute -bottom-1.5 -right-1.5"
      />
    </span>
  )
}

/** Tile of a virtual pool, next to `PoolIcon` for Google shared pools. */
export function PoolTile() {
  return (
    <span className="grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary">
      <IconStack2 className="size-[21px]" aria-hidden />
    </span>
  )
}

export function Status({ ready, label }: { ready: boolean; label: string }) {
  const Icon = ready ? IconCircleCheck : IconAlertTriangle
  return (
    <span
      className={
        'inline-flex w-fit max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-extrabold tracking-normal leading-[18px] ' +
        (ready
          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
          : 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200')
      }
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {label}
    </span>
  )
}

export function HealthBadge({ health }: { health: Pool['health'] }) {
  return <Status ready={health === 'healthy'} label={poolHealth[health]} />
}

export function MemberBadge({ status }: { status: PoolMemberStatus }) {
  return (
    <Status
      ready={status === 'ok'}
      label={status === 'disconnected' ? 'Disconnected' : memberStatus[status]}
    />
  )
}

export function Capacity({ value, label }: { value: PoolCapacity; label: string }) {
  const { used_bytes, total_bytes } = value
  const used = percent(used_bytes, total_bytes)
  if (used === null) return <span className="text-muted-foreground">Unavailable</span>
  return (
    <div className="w-full @min-[28rem]:max-w-[198px] space-y-1.5 tabular-nums text-[13px]">
      <div className="flex flex-wrap justify-between gap-x-1">
        <span className="font-bold">
          {formatBytes(used_bytes)} / {formatBytes(total_bytes)}
        </span>
        <span className="text-muted-foreground">{used}%</span>
      </div>
      <Progress
        aria-label={label}
        value={used}
        indicatorClassName={used >= 90 ? 'bg-amber-500' : 'bg-[#3294e7]'}
      />
    </div>
  )
}

export function freeSpace(bytes: number | null) {
  return bytes === null ? 'Unknown' : formatBytes(bytes)
}
