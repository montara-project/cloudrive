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
