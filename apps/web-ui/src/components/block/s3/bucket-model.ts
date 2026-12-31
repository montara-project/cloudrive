import slugify from 'slugify'

import type { useAccountLinks } from '@/components/layout/use-account-links'

export type Accounts = ReturnType<typeof useAccountLinks>
export type BucketDestination = Pick<
  Accounts['links'][number],
  'id' | 'label' | 'slug' | 'providerName' | 'account_email'
>

// Match the gateway's directory scope, including mappings created without a trailing slash.
export function rootScope(prefix: string) {
  const path = prefix.replace(/^\//, '')
  return path && !path.endsWith('/') ? path + '/' : path
}

/** Why a typed folder path cannot be a bucket prefix, or undefined when it can. */
export function prefixProblem(prefix: string, slug?: string) {
  if ((slug === 'local' || slug === 'smb') && prefix.includes(':'))
    return 'This storage account does not allow colons in folder names.'
  const scoped = rootScope(prefix)
  if (!scoped) return undefined
  for (const segment of scoped.slice(0, -1).split('/')) {
    if (!segment.trim()) return 'Remove empty or blank folder names from the path.'
    if (/\p{Cc}/u.test(segment)) return 'Folder names cannot contain control characters.'
    if (segment === '.' || segment === '..')
      return `Folder path segment “${segment}” is not allowed.`
    if (segment.includes('\\'))
      return 'Folder names cannot contain a backslash. Use / between folders.'
  }
  return undefined
}

/** Entry names listed more than once; Google Drive allows them, S3 paths cannot tell them apart. */
export function duplicateFolderNames(names: string[]) {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const name of names) (seen.has(name) ? duplicates : seen).add(name)
  return duplicates
}

/** A valid bucket name for a label. A name that is taken gets the next number. */
export function suggestBucketName(label: string, taken: string[]) {
  const words = label.replace(/[^\p{L}\p{N}]+/gu, '-')
  const slug = slugify(words, { lower: true, strict: true })
    .slice(0, 50)
    .replace(/^-+|-+$/g, '')
  const name = slug.length < 3 ? [slug, 'storage'].filter(Boolean).join('-') : slug
  if (!taken.includes(name)) return name
  const [, base, count] = /^(.*?)(?:-(\d+))?$/.exec(name)!
  let next = Number(count ?? 1) + 1
  while (taken.includes(`${base}-${next}`)) next++
  return `${base}-${next}`
}
