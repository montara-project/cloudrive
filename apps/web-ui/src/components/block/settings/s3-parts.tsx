import type { Models } from '@/lib/api/models'

export const GATEWAY_HOST = 's3.ap-southeast-1.cloudrive.app'
export const GATEWAY_ORIGIN = `https://${GATEWAY_HOST}`
export const GATEWAY_REGION = 'ap-southeast-1'

export function maskAccessKey(accessKeyId: string): string {
  if (accessKeyId.length <= 8) return accessKeyId
  return `${accessKeyId.slice(0, 4)} ···· ${accessKeyId.slice(-4)}`
}

export function formatRelTime(iso?: string | null): string {
  if (!iso) return 'never'
  const then = new Date(iso).getTime()
  const diffMs = Date.now() - then
  const mins = Math.floor(diffMs / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return `${days} d ago`
}

export function bucketLabel(bucket: Models.S3Bucket, providerName?: string): string {
  return providerName ? `${bucket.name} → ${providerName}` : bucket.name
}
