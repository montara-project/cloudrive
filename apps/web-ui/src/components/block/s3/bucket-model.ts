import type { useAccountLinks } from '@/components/layout/use-account-links'

export type Accounts = ReturnType<typeof useAccountLinks>
export type Account = Accounts['links'][number]

// Match the gateway's directory scope, including mappings created without a trailing slash.
export function rootScope(prefix: string) {
  const path = prefix.replace(/^\//, '')
  return path && !path.endsWith('/') ? path + '/' : path
}
