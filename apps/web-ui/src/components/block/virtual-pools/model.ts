import { axiosErrorMessage, formatBytes, uploadFailure } from '@cloudrive/shared/lib'
import { isAxiosError } from 'axios'

import type { VirtualPolicy, VirtualPool, VirtualRule } from '@/lib/api/models/virtual-pools'

import { poolKinds, poolSlugs } from '@/lib/api/pool-ref'

import type { Destination } from '../drive/upload-queue'

/** The server accepts one request per file, so it cannot be larger than this. */
export const MAX_UPLOAD_NOTE = '64 MiB each'

export const policies: Record<VirtualPolicy, { label: string; description: string }> = {
  priority: {
    label: 'Priority order',
    description: 'Fills the first account that has room, then the next one.',
  },
  most_free: {
    label: 'Most free space',
    description: 'Uses the account with the most room for each file.',
  },
  round_robin: {
    label: 'Take turns',
    description: 'Spreads files over the accounts one after another.',
  },
  rules: {
    label: 'Rules',
    description:
      'Sends files to an account by folder, type or size. Other files use priority order.',
  },
}

/** The provider shows pool files under these names, and the pool finds them by it. */
export const MANAGED_FILES_WARNING =
  'At the provider, pool files are named “cloudrive-” and an ID. Do not rename, move or delete them there, or the pool loses the file.'

export const virtualPoolHref = (id: string, org: string, ws: string) =>
  `/pools?${new URLSearchParams({ org, ws, vpool: id })}`

export const offlineMembers = (pool: Pick<VirtualPool, 'members'>) =>
  pool.members.filter((m) => m.status !== 'ok').length

export function ruleText(rule: Omit<VirtualRule, 'account_id'>) {
  const { prefix, extensions = [], min_bytes: min, max_bytes: max } = rule
  const parts = [
    prefix && `path starts with “${prefix}”`,
    extensions.length > 0 && `type is ${extensions.map((e) => '.' + e).join(', ')}`,
    min != null && max != null
      ? `size is ${formatBytes(min)} to ${formatBytes(max)}`
      : min != null
        ? `size is at least ${formatBytes(min)}`
        : max != null && `size is at most ${formatBytes(max)}`,
  ].filter(Boolean)
  return parts.length ? `When ${parts.join(' and ')}` : 'All files'
}

export const memberName = (member: { display_name: string; email: string | null }) =>
  member.display_name || member.email || 'Unnamed account'

export const poolBytes = (pool: Pick<VirtualPool, 'members'>) =>
  pool.members.reduce((sum, m) => sum + m.used_bytes, 0)

export const memberStatus = { unavailable: 'Not responding', disconnected: 'Disconnected' } as const

/** "a/b/" becomes one crumb per folder, each with its own prefix. */
export function prefixCrumbs(prefix: string) {
  const names = prefix.split('/').filter(Boolean)
  return names.map((name, i) => ({ name, prefix: names.slice(0, i + 1).join('/') + '/' }))
}

/** Links can carry any text, so only a clean folder path is used. */
export function safePrefix(raw: string | null) {
  const names = (raw ?? '').split('/').filter(Boolean)
  return names.length && !names.some((n) => n === '.' || n === '..') ? names.join('/') + '/' : ''
}

/** The queue outlives page changes, so the target carries its workspace. */
export const virtualTarget = (ws: string, pool: Pick<VirtualPool, 'id' | 'name'>): Destination => ({
  id: `${ws}/${pool.id}`,
  name: pool.name,
  slug: poolSlugs.virtual,
  provider: poolKinds.virtual,
  workspace: ws,
})

/** Pool answers come from Cloudrive itself. Without an answer the file may still have arrived. */
export const virtualUploadFailure = (error: unknown) =>
  isAxiosError(error) && error.response ? axiosErrorMessage(error) : uploadFailure(error)
