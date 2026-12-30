import { cloudDrive } from './cloud-drives'
import { brandFor } from './storage-source'

export const inputStyle =
  'h-11 rounded-[10px] border-[#C6D8F0] font-semibold shadow-none text-base sm:text-[14.5px] dark:border-input focus-visible:ring-2'

export const connectionFields = {
  display_name: '',
  external_account_id: '',
  account_email: '',
  root_prefix: '',
  endpoint: '',
  bucket: '',
  region: '',
  access_key_id: '',
  secret_access_key: '',
  host: '',
  share: '',
  username: '',
  password: '',
  port: '445',
  domain: '',
  brand: 'auto',
}

export function s3Endpoint(input: string) {
  const address = input.trim()
  if (!/^(?:https?:\/\/)?[^\s@/?#\\]+\/?$/i.test(address)) return
  try {
    const url = new URL(/^https?:\/\//i.test(address) ? address : 'https://' + address)
    if (!url.hostname || url.port === '0') return
    return { host: url.host, secure: url.protocol === 'https:' }
  } catch {
    return
  }
}

export function connectionConfig(protocol: string, value: typeof connectionFields, kind?: string) {
  const drive = cloudDrive(kind)
  if (kind && !drive?.transports.includes(protocol)) return
  const cloud_drive = drive?.kind
  const root_prefix = value.root_prefix.trim()
  if (protocol === 's3_compatible') {
    const endpoint = s3Endpoint(value.endpoint)
    if (!endpoint) return
    return {
      brand: brandFor(endpoint.host, value.brand),
      credentials: JSON.stringify({
        endpoint: endpoint.host,
        bucket: value.bucket.trim(),
        access_key_id: value.access_key_id.trim(),
        secret_access_key: value.secret_access_key,
      }),
      settings: JSON.stringify({
        cloud_drive,
        region: value.region.trim(),
        secure: endpoint.secure,
        root_prefix,
      }),
    }
  }
  if (protocol === 'smb') {
    return {
      brand: 'other',
      credentials: JSON.stringify({
        host: value.host.trim(),
        share: value.share.trim(),
        username: value.username.trim(),
        password: value.password,
        domain: value.domain.trim(),
        port: value.port || '445',
      }),
      settings: JSON.stringify({ root_prefix, cloud_drive }),
    }
  }
  return {
    brand: 'other',
    credentials: '',
    settings: cloud_drive ? JSON.stringify({ cloud_drive }) : '',
  }
}
