import type { Pool, PoolCandidate, PoolMemberStatus } from '@/lib/api/models/pools'

export const memberStatus: Record<PoolMemberStatus, string> = {
  ok: 'Ready',
  read_only: 'View only',
  denied: 'No access',
  missing: 'Folder not shared',
  quota: 'Google is busy',
  unavailable: 'Google unavailable',
  timeout: 'Check timed out',
  identity_changed: 'Different Google account',
  owner_changed: 'Folder owner changed',
  disconnected: 'Reconnect account',
  unchecked: 'Not checked yet',
}

export const poolHealth: Record<Pool['health'], string> = {
  healthy: 'Healthy',
  degraded: 'Needs attention',
  unavailable: 'Unavailable',
  unchecked: 'Not checked yet',
}

const actions: Record<string, string> = {
  created: 'Pool created',
  updated: 'Pool updated',
  deleted: 'Pool deleted',
  member_added: 'Account added',
  member_removed: 'Account removed',
  health_changed: 'Account status changed',
  upload_started: 'Upload started',
  upload_failover: 'Upload moved to another account',
  upload_completed: 'Upload completed',
  upload_failed: 'Upload failed',
  upload_canceled: 'Upload canceled',
}

const reasons: Record<string, string> = {
  no_capacity: 'No connected account has enough free space.',
  no_eligible_account: 'No account in this pool can upload right now.',
  access_denied: 'The account can no longer add files to this folder.',
  verification_failed:
    'Google saved something that did not match. Check the folder in Google Drive.',
  unconfirmed: 'Google did not confirm the file. Check the folder in Google Drive.',
  expired: 'The upload was idle for too long.',
  provider_error: 'Google could not finish the upload.',
  provider_busy: 'Google is busy. Try again in a few minutes.',
  name_exists: 'A file with this name already exists in the folder.',
  idempotency_mismatch: 'The file changed since this upload started. Select it again.',
  denied: 'Google denied access.',
  session_expired: 'The upload session expired.',
}

const words = (value: string) => {
  const text = value.replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const actionLabel = (action: string) => actions[action] ?? words(action)
export const reasonLabel = (reason: string) =>
  reasons[reason] ??
  (Object.hasOwn(memberStatus, reason) ? memberStatus[reason as PoolMemberStatus] : words(reason))

export const accountLabel = (account: { display_name: string; email: string | null }) =>
  account.email && account.email !== account.display_name
    ? `${account.display_name} · ${account.email}`
    : account.display_name

export const canJoin = (a: PoolCandidate) => a.eligible_member && !a.duplicate_of

export const percent = (used: number | null, total: number | null) =>
  used !== null && total ? Math.min(100, Math.round((used / total) * 100)) : null
