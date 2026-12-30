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
