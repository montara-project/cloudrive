import z from 'zod'

import { wholeNumber } from './manager-balance'

export const GIB = 1024 ** 3

export type CapacityForecast = {
  state: 'ok' | 'insufficient_data' | 'not_growing' | 'no_limit'
  days: number
  bytes_per_day: number | null
  warning_at: string | null
  critical_at: string | null
  reserve_at: string | null
  full_at: string | null
}
export type CapacityAccount = {
  account_id: string
  name: string
  email: string | null
  provider: string
  status: string
  measured_at: string | null
  failure: '' | 'denied' | 'quota' | 'timeout' | 'unavailable'
  quota_kind: 'personal' | 'organization' | 'unlimited' | 'unverified' | 'filesystem' | 'none'
  quota_group: string
  partial: boolean
  total_bytes: number | null
  used_bytes: number | null
  drive_bytes: number | null
  trash_bytes: number | null
  other_bytes: number | null
  free_bytes: number | null
  reserve_bytes: number
  reserve_is_default: boolean
  /** This account's own value. `reserve_bytes` can be higher because of a linked connection. */
  reserve_setting_bytes: number | null
  pending_bytes: number
  available_bytes: number | null
  used_percent: number | null
  level: 'ok' | 'warning' | 'critical' | 'unknown'
  warning_percent: number
  critical_percent: number
  target_percent: number
  over_target_bytes: number | null
  forecast: CapacityForecast
}
export type CapacityOverview = {
  totals: {
    accounts: number
    measured: number
    total_bytes: number
    used_bytes: number
    free_bytes: number
    available_bytes: number
    reserve_bytes: number
    warning: number
    critical: number
  }
  accounts: CapacityAccount[]
}
/** One problem to act on. `account_id` is empty when no account could take an upload. */
export type CapacityAlert = {
  id: string
  account_id: string | null
  count: number
  reason: string
  used_percent: number | null
  at: string
} & (
  | { kind: 'account'; state: string }
  | { kind: 'capacity'; state: 'full' | 'reserve' | 'critical' | 'warning' | 'reserve_soon' }
  | { kind: 'sync'; state: 'failed' | 'warning' }
  | { kind: 'upload'; state: 'failed' }
)
export type CapacitySample = {
  day: string
  measured_at: string
  total_bytes: number | null
  used_bytes: number
  drive_bytes: number | null
  trash_bytes: number | null
  partial: boolean
}
export type CapacityHistory = { samples: CapacitySample[]; forecast: CapacityForecast }
export type CapacityLimitsBody = {
  reserve_bytes: number | null
  warning_percent: number
  critical_percent: number
  target_percent: number
}

export const LimitsFormSchema = z
  .object({
    use_default: z.boolean(),
    reserve_gb: z.string(),
    target_percent: wholeNumber('Target level', 1, 98),
    warning_percent: wholeNumber('Warning level', 2, 99),
    critical_percent: wholeNumber('Critical level', 3, 100),
  })
  .refine(
    (v) =>
      v.use_default || (/^\d+(\.\d+)?$/.test(v.reserve_gb) && Number(v.reserve_gb) <= 5 * 1024),
    { path: ['reserve_gb'], message: 'Reserve must be from 0 to 5,120 GB' }
  )
  .refine((v) => Number(v.target_percent) < Number(v.warning_percent), {
    path: ['target_percent'],
    message: 'Target level must be lower than the warning level',
  })
  .refine((v) => Number(v.warning_percent) < Number(v.critical_percent), {
    path: ['warning_percent'],
    message: 'Warning level must be lower than the critical level',
  })
export type LimitsForm = z.infer<typeof LimitsFormSchema>

export const limitsForm = (account: CapacityAccount): LimitsForm => ({
  use_default: account.reserve_setting_bytes === null,
  reserve_gb: String(
    Number(((account.reserve_setting_bytes ?? account.reserve_bytes) / GIB).toFixed(2))
  ),
  target_percent: String(account.target_percent),
  warning_percent: String(account.warning_percent),
  critical_percent: String(account.critical_percent),
})

export const limitsBody = (form: LimitsForm): CapacityLimitsBody => ({
  reserve_bytes: form.use_default ? null : Math.round(Number(form.reserve_gb) * GIB),
  target_percent: Number(form.target_percent),
  warning_percent: Number(form.warning_percent),
  critical_percent: Number(form.critical_percent),
})
