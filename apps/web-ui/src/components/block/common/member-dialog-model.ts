import type { InvitationResult } from '../organizations/invitation-dialog'

// The add-member response is either a workspace member or, for an email
// outside the organization, an invitation carrying the one-time token.
export function invitationFromAddResult(body: unknown): InvitationResult | null {
  if (!body || typeof body !== 'object') return null
  const data = (body as { data?: unknown }).data
  if (!data || typeof data !== 'object') return null
  const candidate = data as InvitationResult
  if (typeof candidate.token !== 'string' || candidate.token === '') return null
  return candidate
}
