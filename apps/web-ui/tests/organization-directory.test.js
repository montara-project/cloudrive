import { expect, test } from 'bun:test'

import {
  filterInvitations,
  filterMembers,
  invitationStatus,
  recentActivity,
} from '../src/components/block/organizations/directory'
import { loadAccounts } from '../src/lib/api/queries/load-accounts'

test('directory can find names and emails outside the first page and combine with role filters', async () => {
  const members = Array.from({ length: 500 }, (_, i) => ({
    user_id: 'id-' + i,
    email: 'user' + i + '@example.invalid',
    role: i === 499 ? 'admin' : 'member',
  }))
  members[499].display_name = 'Dina Putri'
  const { data } = await loadAccounts('org', async (_, p) => ({
    data: {
      data: members.slice(p.offset, p.offset + p.limit),
      metadata: { total: members.length },
    },
  }))
  expect(filterMembers(data, '  DINA ', 'admin')).toEqual([members[499]])
  expect(filterMembers(data, 'USER499@EXAMPLE', 'all')).toEqual([members[499]])
  expect(filterMembers(data, 'Dina', 'member')).toEqual([])
  expect(filterMembers(data, 'user100@', 'all')).toEqual([members[100]])
})
test('an expired link is no longer pending but accepted invitations retain their status', () => {
  const old = { status: 'pending', expires_at: '2000-01-01', email: 'sam@example.invalid' }
  const accepted = { ...old, status: 'accepted' }
  const invitations = [old, accepted]
  expect(filterInvitations(invitations, ' SAM ', 'pending')).toEqual([])
  expect(filterInvitations(invitations, '', 'expired')).toEqual([old])
  expect(invitationStatus(accepted)).toBe('accepted')
})
test('recent activity merges joins and invitations by date and handles hidden profiles', () => {
  const people = [
    { id: 'a', user_id: 'one', display_name: 'Sari', role: 'owner', created_at: '2020-01-01' },
    { id: 'b', user_id: 'two', role: 'admin', created_at: '2021-01-01' },
  ]
  const invite = {
    id: 'c',
    invited_by: 'one',
    role: 'member',
    email: 'sam@example.invalid',
    created_at: '2022-01-01',
  }
  expect(recentActivity(people, [invite], 'one').map((e) => e.text)).toEqual([
    'You invited sam@example.invalid as a member.',
    'A member joined as an admin.',
    'You joined as an owner.',
  ])
})
