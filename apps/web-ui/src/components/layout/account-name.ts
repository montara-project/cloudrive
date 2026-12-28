const providers: Record<string, string> = {
  google_drive: 'Google Drive',
  onedrive: 'OneDrive',
  dropbox: 'Dropbox',
  smb: 'SMB / Network Share',
  local: 'Local',
  s3: 'S3 Compatible',
  s3_compatible: 'S3 Compatible',
  b2: 'Backblaze B2',
  virtual_pool: 'Virtual pool',
  shared_pool: 'Google shared pool',
}
const s3 = ['S3 Compatible', 'S3', 'Backblaze B2', 'B2']
const local = ['Local Storage', 'Local']
const known = [...Object.values(providers), ...s3, ...local, 'SMB']

export function providerTitle(slug?: string) {
  return slug && (providers[slug] || slug.replaceAll('_', ' '))
}

// Limit cleanup to the matching provider. API errors and legacy entries
// without a catalog still use the standard provider names.
export function accountName(raw?: string, email?: string, slug?: string, provider?: string) {
  let value = raw?.trim() || ''
  const fallback = email?.trim()
  const aliases = !slug
    ? known
    : slug.startsWith('s3') || slug === 'b2'
      ? s3
      : slug === 'local'
        ? local
        : slug === 'smb'
          ? ['SMB']
          : []
  const names = [provider, providerTitle(slug), ...aliases]
  // An unspaced hyphen belongs to the alias (B2-Versa01), unless the
  // remainder is an email. Some older labels have repeated prefixes.
  while (value) {
    const lower = value.toLowerCase()
    const prefix = names.find(
      (name) =>
        name &&
        lower.startsWith(name.toLowerCase()) &&
        /^(?:\s*[—–:]|\s+-|-\s+|-(?=[^@\s]+@[^@\s]+$))/.test(value.slice(name.length))
    )
    if (!prefix) break
    value = value.slice(prefix.length).replace(/^\s*[—–:-]\s*/, '')
  }
  if (fallback && names.some((name) => name?.toLowerCase() === value.toLowerCase())) return fallback
  return value || fallback || ''
}
