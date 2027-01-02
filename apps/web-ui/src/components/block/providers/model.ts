import type { ProviderPreset } from '@/lib/api/dtos/provider-presets'
import type { Models } from '@/lib/api/models'

import b2 from '@/assets/backblaze.svg'
import mega from '@/assets/mega.svg'
import pcloud from '@/assets/pcloud.svg'
import protonDrive from '@/assets/proton.svg'
import terabox from '@/assets/terabox.jpg'

import { cloudDrives } from '../storage/cloud-drives'
import { connectionProviders } from '../storage/connection-providers'

export const extras: ProviderPreset[] = [
  ...cloudDrives.map(({ kind, name }) => ({ kind, name })),
  { kind: 'b2', name: 'Backblaze B2' },
]
export const logos = {
  proton_drive: protonDrive,
  pcloud,
  mega,
  terabox,
  b2,
  s3: connectionProviders.get('s3_compatible')?.src,
}

export function providerUsage(accounts: Models.StorageAccount[]) {
  let used = 0,
    limit = 0,
    unknown = 0,
    partial = false
  // Match the workspace summary by taking the most recent reading per shared quota.
  const quotas = new Map<string, NonNullable<Models.StorageAccount['usage']>>()
  for (const { usage } of accounts) {
    if (!usage?.total_bytes) unknown++
    if (!usage) continue
    if (usage.quota_group && usage.total_bytes) {
      const previous = quotas.get(usage.quota_group)
      if (previous && Date.parse(previous.checked_at) >= Date.parse(usage.checked_at)) continue
      if (previous) {
        used -= previous.used_bytes
        limit -= previous.total_bytes ?? 0
      }
      quotas.set(usage.quota_group, usage)
    }
    used += usage.used_bytes
    limit += usage.total_bytes ?? 0
    partial ||= usage.partial
  }
  return { used, limit, unknown, partial }
}
