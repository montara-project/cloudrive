import { formatBytes } from '@cloudrive/shared/lib'

import type {
  CapacityAccount,
  CapacityForecast,
  CapacitySample,
} from '@/lib/api/dtos/manager-capacity'

export const levels = {
  ok: { label: 'Healthy', variant: 'success' },
  warning: { label: 'Filling up', variant: 'warning' },
  critical: { label: 'Almost full', variant: 'destructive' },
  unknown: { label: 'No limit known', variant: 'secondary' },
} as const satisfies Record<CapacityAccount['level'], { label: string; variant: string }>

export const failures = {
  '': '',
  denied: 'Access denied. Reconnect the account.',
  quota: 'The provider is limiting requests. Try again later.',
  timeout: 'The provider took too long to answer.',
  unavailable: 'The provider could not be reached.',
}

/** Fullest accounts first; accounts without a limit last. */
export const byUrgency = (accounts: CapacityAccount[]) =>
  [...accounts].sort((a, b) => (b.used_percent ?? -1) - (a.used_percent ?? -1))

export function quotaNote(account: CapacityAccount, all: CapacityAccount[]) {
  const shared = all.filter(
    (other) => other.quota_group === account.quota_group && other.account_id !== account.account_id
  )
  if (account.quota_kind === 'organization')
    return 'Usage covers the whole organization. Google does not report a separate personal limit.'
  if (account.quota_kind === 'unlimited') return 'This account has no storage limit.'
  if (account.quota_kind === 'unverified') return 'The provider did not confirm the storage limit.'
  if (shared.length) return `Shares its storage limit with ${shared.map((a) => a.name).join(', ')}.`
  return ''
}

/** The reserve can block uploads while the used percentage still looks healthy. */
export function uploadBlock(account: CapacityAccount) {
  if (account.available_bytes !== 0 || account.free_bytes === null) return ''
  if (account.free_bytes === 0) return 'Uploads are blocked because this account is full.'
  const free = formatBytes(account.free_bytes)
  const reserve = formatBytes(account.reserve_bytes)
  return account.free_bytes <= account.reserve_bytes
    ? `Uploads are blocked: only ${free} is free, and the reserve is set to ${reserve}. Free up space or lower the reserve in Settings.`
    : `Uploads are blocked for now: uploads in progress need the space above the ${reserve} reserve.`
}

export const needsAttention = (account: CapacityAccount) =>
  account.level === 'warning' || account.level === 'critical' || !!uploadBlock(account)

/** Why the reserve in force differs from the value saved on this account. */
export function reserveNote(account: CapacityAccount) {
  const own = account.reserve_setting_bytes
  return own !== null && account.reserve_bytes > own
    ? `Set to ${formatBytes(own)} here, but another connection of the same Google account reserves ${formatBytes(account.reserve_bytes)}. The larger value applies.`
    : ''
}

export function forecastText(forecast: CapacityForecast, date: (value: string) => string) {
  if (forecast.state === 'no_limit') return 'No forecast: this account has no known limit.'
  if (forecast.state === 'insufficient_data')
    return `Forecast needs 7 days of history. ${forecast.days} collected so far.`
  if (forecast.state === 'not_growing') return 'Storage use is not growing.'
  const pace = `Growing by about ${formatBytes(forecast.bytes_per_day)} a day.`
  const reserve = forecast.reserve_at
    ? ` Uploads stop at the reserve around ${date(forecast.reserve_at)}.`
    : ''
  if (forecast.full_at)
    return `${pace}${reserve} Full around ${date(forecast.full_at)} at this pace.`
  return `${pace}${reserve} Not expected to fill up in the next 5 years.`
}

const DAY = 86_400_000

/** Positions are percentages of the plot. Days without a sample keep their width. */
export function trend(samples: CapacitySample[]) {
  const values = samples.map((sample) => sample.used_bytes)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const pad = Math.max((high - low) * 0.15, high * 0.01, 1)
  const min = Math.max(0, low - pad)
  const max = high + pad
  const start = Date.parse(samples[0].day)
  const span = Math.max(Date.parse(samples[samples.length - 1].day) - start, DAY)
  return {
    min,
    max,
    points: samples.map((sample) => ({
      sample,
      x: samples.length === 1 ? 50 : ((Date.parse(sample.day) - start) / span) * 100,
      y: 100 - ((sample.used_bytes - min) / (max - min)) * 100,
    })),
  }
}

export function capacityStatus(account: CapacityAccount) {
  if (account.failure === 'denied' || account.status === 'expired' || account.status === 'revoked')
    return 'Reconnect'
  if (account.status !== 'active') return 'Inactive'
  if (account.failure) return 'Check failed'
  if (uploadBlock(account)) return 'Uploads blocked'
  if (!account.measured_at) return 'Not measured'
  if (account.quota_kind === 'organization') return 'Org storage'
  return levels[account.level].label
}

export function filterCapacity(
  accounts: CapacityAccount[],
  search: string,
  provider: string,
  status: string,
  sort: string
) {
  const term = search.toLowerCase().trim()
  const matches = accounts.filter(
    (a) =>
      (!term || [a.name, a.email].some((v) => v?.toLowerCase().includes(term))) &&
      (provider === 'all' || a.provider === provider) &&
      (status === 'all' ||
        (status === 'attention' ? needsAttention(a) : capacityStatus(a) === status))
  )
  if (sort === 'Name') return matches.sort((a, b) => a.name.localeCompare(b.name))
  if (sort === 'Most upload space')
    return matches.sort((a, b) => (b.available_bytes ?? -1) - (a.available_bytes ?? -1))
  return byUrgency(matches)
}

export const driveFiles = (a: CapacityAccount) =>
  a.drive_bytes === null ? null : Math.max(0, a.drive_bytes - (a.trash_bytes ?? 0))

export type TransferStart = { source: string; destination: string }

export function moveDestination(
  source: CapacityAccount,
  accounts: CapacityAccount[],
  supported: Set<string>
) {
  let best = ''
  let most = 0
  for (const a of accounts) {
    if (
      a.account_id === source.account_id ||
      a.quota_group === source.quota_group ||
      !supported.has(a.account_id) ||
      a.status !== 'active' ||
      a.failure ||
      !a.measured_at ||
      a.quota_kind === 'organization' ||
      a.quota_kind === 'unverified' ||
      a.available_bytes === null ||
      a.available_bytes <= most
    )
      continue
    most = a.available_bytes
    best = a.account_id
  }
  return best
}

export function driveActions(a: CapacityAccount, supported: Set<string>) {
  const files = driveFiles(a)
  const empty = a.drive_bytes === 0 && !a.trash_bytes
  let reason = ''
  if (empty) reason = 'There’s nothing in Drive to move or clean up.'
  else if (files === 0) reason = 'There are no Drive files outside Trash to move.'
  else if (a.status !== 'active' || a.failure === 'denied')
    reason = 'Reconnect this account to move files.'
  else if (!supported.has(a.account_id)) reason = 'Transfers are unavailable for this account.'
  else if (supported.size < 2) reason = 'Connect another account or pool to move files.'
  return {
    empty,
    reason,
    primary: !reason && files !== null && (files > (a.other_bytes ?? 0) || needsAttention(a)),
  }
}
