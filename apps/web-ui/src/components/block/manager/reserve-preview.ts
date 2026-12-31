import { GIB, type CapacityAccount, type LimitsForm } from '@/lib/api/dtos/manager-capacity'

export const defaultReserve = (a: CapacityAccount) => (a.provider === 'google_drive' ? 3 * GIB : 0)

export function reservePreview(a: CapacityAccount, all: CapacityAccount[], form: LimitsForm) {
  const requested = form.use_default ? defaultReserve(a) : Math.round(Number(form.reserve_gb) * GIB)
  if (
    !Number.isFinite(a.pending_bytes) ||
    a.free_bytes === null ||
    a.available_bytes === null ||
    (!form.use_default && !/^\d+(\.\d+)?$/.test(form.reserve_gb)) ||
    requested > 5120 * GIB
  )
    return
  const linked = all.filter(
    (b) => a.quota_group && b.quota_group === a.quota_group && a.account_id !== b.account_id
  )
  const own = a.reserve_setting_bytes ?? defaultReserve(a)
  const floor = Math.max(
    a.reserve_bytes > own ? a.reserve_bytes : 0,
    ...linked.map((b) => b.reserve_setting_bytes ?? defaultReserve(b))
  )
  const reserve = Math.max(floor, requested)
  const remaining = a.free_bytes - a.pending_bytes - reserve
  return {
    reserve,
    remaining,
    shared: reserve > requested,
    critical: a.used_percent !== null && a.used_percent >= Number(form.critical_percent),
  }
}
