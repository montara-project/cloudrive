import { expect, test } from 'bun:test'

import { AddWorkspaceMemberSchema } from '../../../lib/api/dtos/workspace/schema'
import { invitationFromAddResult } from './member-dialog-model'

test('add-member schema accepts an email and a workspace role only', () => {
  expect(
    AddWorkspaceMemberSchema.safeParse({ email: 'Teammate@Example.org', role: 'viewer' }).success
  ).toBe(true)
  expect(AddWorkspaceMemberSchema.safeParse({ email: 'nope', role: 'member' }).success).toBe(false)
  expect(AddWorkspaceMemberSchema.safeParse({ email: '', role: 'member' }).success).toBe(false)
  expect(
    AddWorkspaceMemberSchema.safeParse({ email: 'a@example.org', role: 'owner' }).success
  ).toBe(false)
})

test('an invitation payload is recognized by its one-time token', () => {
  const invitation = { email: 'a@example.org', token: 'a'.repeat(64), email_sent: true }
  expect(invitationFromAddResult({ data: invitation })).toEqual(invitation)
  expect(invitationFromAddResult({ data: { user_id: 'u1', role: 'member' } })).toBeNull()
  expect(invitationFromAddResult({ data: { token: '' } })).toBeNull()
  expect(invitationFromAddResult(null)).toBeNull()
  expect(invitationFromAddResult('done')).toBeNull()
})
