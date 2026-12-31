import type { Models } from '@/lib/api/models'

import { connectionConfig, connectionFields } from './connection-fields'
import { s3Guides } from './s3-guides'
import { brandFor } from './storage-source'

type Fields = typeof connectionFields
type Names = Partial<Record<string, (keyof Fields)[]>>

// Changing one of these needs the complete login again: the API never merges
// stored secrets into new credentials.
const loginFields: Names = {
  s3_compatible: ['endpoint', 'access_key_id', 'secret_access_key'],
  smb: ['host', 'port', 'domain', 'username', 'password'],
  local: ['external_account_id'],
}
const settingFields: Names = {
  s3_compatible: ['bucket', 'region', 'root_prefix', 'brand'],
  smb: ['share', 'root_prefix'],
}

function changed(names: (keyof Fields)[] | undefined, initial: Fields, value: Fields) {
  return !!names?.some((name) => value[name] !== initial[name])
}

/** Starting values of the edit form. The API returns no login, so it stays blank. */
export function editFields(record: Models.StorageAccount): Fields {
  const { source, folder_source: folder, settings } = record
  const saved = settings?.brand
  const custom =
    typeof saved === 'string' && s3Guides.has(saved) && saved !== brandFor(source?.endpoint)
  return {
    ...connectionFields,
    display_name: record.display_name,
    external_account_id: folder?.subfolder ?? '',
    root_prefix: typeof settings?.root_prefix === 'string' ? settings.root_prefix : '',
    endpoint: source ? (source.insecure ? 'http://' : 'https://') + source.endpoint : '',
    bucket: source?.bucket ?? '',
    region: source?.region ?? '',
    brand: custom ? saved : 'auto',
    host: folder?.host ?? '',
    share: folder?.share ?? '',
    port: folder?.port || '445',
    domain: folder?.domain ?? '',
  }
}

export function replacesLogin(protocol: string, initial: Fields, value: Fields) {
  return changed(loginFields[protocol], initial, value)
}

/** Only the parts that changed, as JSON. Undefined means the endpoint is invalid. */
export function accountEdit(
  protocol: string,
  initial: Fields,
  value: Fields,
  saved: Record<string, unknown> = {}
): { credentials?: string; settings?: string } | undefined {
  const login = replacesLogin(protocol, initial, value)
  if (!login && !changed(settingFields[protocol], initial, value)) return {}
  if (protocol === 'local')
    return { credentials: JSON.stringify({ subfolder: value.external_account_id.trim() }) }
  const config = connectionConfig(protocol, value)
  if (!config) return
  // Saved bucket and share settings win over the credentials, so always send both.
  const target =
    protocol === 'smb'
      ? { share: value.share.trim() }
      : { bucket: value.bucket.trim(), brand: config.brand }
  return {
    ...(login && { credentials: config.credentials }),
    settings: JSON.stringify({ ...saved, ...JSON.parse(config.settings), ...target }),
  }
}
