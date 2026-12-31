import type { Models } from '@/lib/api/models'

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
export function organizationDate(date: string) {
  const time = Date.parse(date)
  return Number.isFinite(time) ? dateFormat.format(time) : '—'
}

export function invitationStatus(invitation: Models.OrganizationInvitation) {
  return invitation.status === 'pending' && Date.parse(invitation.expires_at) <= Date.now()
    ? 'expired'
    : invitation.status
}

export function filterMembers(rows: Models.OrganizationMember[], search: string, role: string) {
  const q = search.trim().toLowerCase()
  return rows.filter(
    (m) =>
      (role === 'all' || role === m.role) &&
      (!q || m.display_name?.toLowerCase().includes(q) || m.user_id.toLowerCase().includes(q))
  )
}

export function filterInvitations(
  rows: Models.OrganizationInvitation[],
  search: string,
  status: string
) {
  const q = search.trim().toLowerCase()
  return rows.filter(
    (i) => (status === 'all' || status === invitationStatus(i)) && i.email.toLowerCase().includes(q)
  )
}

export function recentActivity(
  members: Models.OrganizationMember[],
  invitations: Models.OrganizationInvitation[],
  userId?: string
) {
  const names = new Map(members.map((m) => [m.user_id, m.display_name]))
  const subject = (id: string) => (id === userId ? 'You' : names.get(id) || 'A member')
  const role = (r: string) => (r === 'member' ? 'a ' : 'an ') + r
  return [
    ...members.map((m) => ({
      id: m.id,
      date: m.created_at,
      invite: false,
      text: subject(m.user_id) + ' joined as ' + role(m.role) + '.',
    })),
    ...invitations.map((i) => ({
      id: i.id,
      date: i.created_at,
      invite: true,
      text: subject(i.invited_by) + ' invited ' + i.email + ' as ' + role(i.role) + '.',
    })),
  ]
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, 3)
}
