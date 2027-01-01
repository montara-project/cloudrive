import { expect, test } from 'bun:test'

import { driveActions, driveFiles, moveDestination } from './overview-model'

const account = (id, available, extra = {}) => ({
  account_id: id,
  status: 'active',
  quota_kind: 'personal',
  quota_group: id,
  measured_at: '2026-12-01',
  available_bytes: available,
  drive_bytes: 80,
  trash_bytes: 5,
  other_bytes: 10,
  ...extra,
})
const source = account('source', 200)
const supported = new Set(['source', 'small', 'big', 'other'])

test('pick the most usable space, ignoring raw free space and unsupported providers', () => {
  const small = account('small', 2, { free_bytes: 100, reserve_bytes: 90, pending_bytes: 8 })
  const big = account('big', 50)
  expect(
    moveDestination(source, [source, small, account('unsupported', 110), big], supported)
  ).toBe('big')
})
test('leave destination empty when none is independently usable', () => {
  for (const extra of [
    { quota_group: 'source' },
    { quota_kind: 'organization' },
    { quota_kind: 'unverified' },
    { status: 'revoked' },
    { failure: 'quota' },
    { measured_at: null },
    { available_bytes: 0 },
    { available_bytes: null },
  ]) {
    expect(moveDestination(source, [source, account('other', 100, extra)], supported)).toBe('')
  }
})
test('prefer moving Drive files when dominant or storage is constrained', () => {
  const other = { ...source, other_bytes: 100 }
  expect(driveFiles(source)).toBe(75)
  expect(driveActions(source, supported).primary).toBe(true)
  expect(driveActions(other, supported).primary).toBe(false)
  expect(driveActions({ ...other, level: 'warning' }, supported).primary).toBe(true)
  expect(driveActions({ ...other, available_bytes: 0, free_bytes: 0 }, supported).primary).toBe(
    true
  )
})
test('empty, trash-only and unsupported sources explain disabled moves', () => {
  expect(driveActions({ ...source, drive_bytes: 0, trash_bytes: 0 }, supported)).toMatchObject({
    empty: true,
    primary: false,
    reason: expect.stringContaining('nothing'),
  })
  expect(driveActions({ ...source, drive_bytes: 5 }, supported)).toMatchObject({
    empty: false,
    primary: false,
    reason: expect.stringContaining('Trash'),
  })
  expect(driveActions(source, new Set()).reason).toContain('unavailable')
  expect(driveActions(source, new Set(['source'])).reason).toContain('another')
  expect(driveActions({ ...source, status: 'expired' }, supported).reason).toContain('Reconnect')
})
