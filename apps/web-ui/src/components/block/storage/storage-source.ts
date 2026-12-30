import { accountName } from '@/components/layout/account-name'

import { cloudDrive } from './cloud-drives'
import { s3Guides } from './s3-guides'

export function brandFor(host = '', saved?: unknown) {
  if (typeof saved === 'string' && s3Guides.has(saved)) return saved
  const domains: Record<string, string> = {
    'backblazeb2.com': 'b2',
    'wasabisys.com': 'wasabi',
    'digitaloceanspaces.com': 'spaces',
    'your-objectstorage.com': 'hetzner',
    'idrivee2.com': 'e2',
    'idrivee2.io': 'e2',
    'storjshare.io': 'storj',
    'amazonaws.com': 'aws',
  }
  const match = /^([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::\d+)?$/i.exec(host)
  if (!match) return 'other'
  const name = match[1].toLowerCase()
  return (
    Object.entries(domains).find(
      ([domain]) => name === domain || name.endsWith('.' + domain)
    )?.[1] ?? 'other'
  )
}
export function accountBrand(
  account: { source?: { endpoint: string }; settings?: Record<string, unknown> },
  slug?: string,
  protocol?: string
) {
  const drive = cloudDrive(account.settings?.cloud_drive)
  if (drive?.transports.includes(protocol ?? slug ?? '')) return drive.kind
  if (slug === 'b2') return 'b2'
  if (slug?.startsWith('s3') || protocol === 's3_compatible' || (!slug && account.source))
    return brandFor(account.source?.endpoint, account.settings?.brand)
  return undefined
}

export function sourceLabel(
  source: { endpoint: string; bucket: string; region: string },
  brand?: unknown
) {
  const key = brandFor(source.endpoint, brand)
  return [
    key === 'other' ? 'S3 Compatible' : s3Guides.get(key)?.name,
    source.endpoint,
    source.region,
    source.bucket,
  ]
    .filter(Boolean)
    .join(' · ')
}
export async function confirmSource(
  save: (confirm_duplicate: boolean) => Promise<unknown>,
  ask: (message: string) => boolean = window.confirm.bind(window)
) {
  try {
    await save(false)
  } catch (error) {
    const res = (error as { response?: { status: number; data?: { message?: string } } }).response
    const message = res?.data?.message
    if (res?.status !== 409 || !message?.startsWith('Duplicate source:')) throw error
    const prompt = message.replace(
      /^Duplicate source: "([^"]+)" /,
      (_, name: string) => `Duplicate source: "${accountName(name)}" `
    )
    if (!ask(prompt)) return false
    await save(true)
  }
  return true
}
