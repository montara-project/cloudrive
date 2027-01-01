import { expect, test } from 'bun:test'

import { policyBody, policyForm, PolicyFormSchema } from '@/lib/api/dtos/manager-balance'
import { GIB, limitsBody, limitsForm, LimitsFormSchema } from '@/lib/api/dtos/manager-capacity'

import {
  counter,
  duplicateTargets,
  reclaimable,
  runBatches,
  transferPrefill,
} from './cleanup-model'
import {
  byUrgency,
  capacityStatus,
  filterCapacity,
  forecastText,
  needsAttention,
  quotaNote,
  reserveNote,
  trend,
  uploadBlock,
} from './overview-model'
import { ownershipBatches, proposed, requestedFiles } from './rebalance-model'

const file = (id, more = {}) => ({
  account_id: 'a',
  file_id: id,
  key: `docs/${id}`,
  name: id,
  kind: 'file',
  size: 10,
  version: 'v1',
  actions: ['trash'],
  ...more,
})

test('batches stop at a lost response and never report unsent items as done', async () => {
  const targets = Array.from({ length: 60 }, (_, i) => ({ account_id: 'a', file_id: `${i}` }))
  const sizes = []
  const results = await runBatches(
    targets,
    async (batch) => {
      sizes.push(batch.length)
      if (sizes.length === 2) throw new Error('No response.')
      return batch.map((item) => ({ ...item, ok: true, code: '', error: '' }))
    },
    (error) => error.message
  )
  expect(sizes).toEqual([25, 25])
  expect(results).toHaveLength(60)
  expect(results.filter((r) => r.ok)).toHaveLength(25)
  expect(results[25]).toMatchObject({ ok: false, code: 'unverified' })
  expect(results[59]).toMatchObject({ ok: false, code: 'not_sent' })
})

test('an item missing from the reply is not treated as done', async () => {
  const [result] = await runBatches([{ account_id: 'a', file_id: '1' }], async () => [], String)
  expect(result).toMatchObject({ ok: false, code: 'unverified' })
})

test('duplicate targets never include the kept copy or files that cannot be trashed', () => {
  const group = {
    md5: 'm',
    size: 10,
    suggested_keep: { account_id: 'a', file_id: '1' },
    items: [file('1'), file('2'), file('1', { account_id: 'b' }), file('3', { actions: [] })],
  }
  const remove = ['a/1', 'a/2', 'b/1', 'a/3']
  expect(duplicateTargets([group], new Map())).toEqual([])
  const chosen = duplicateTargets(
    [group],
    new Map([['m10', { keep: group.suggested_keep, remove }]])
  )
  expect(chosen.map(({ item }) => `${item.account_id}/${item.file_id}`)).toEqual(['a/2', 'b/1'])
  expect(chosen.every(({ keep }) => keep.file_id === '1' && keep.account_id === 'a')).toBe(true)
})

test('reclaimable bytes follow the kept copy and ignore copies without Trash', () => {
  const archive = file('k', { account_id: 's3', actions: [], size: 10 })
  const group = {
    reclaimable_bytes: 22,
    suggested_keep: { account_id: 's3', file_id: 'k' },
    items: [archive, file('1'), file('2', { account_id: 'b', size: 12 })],
  }
  expect(reclaimable(group, group.suggested_keep)).toBe(22)
  expect(reclaimable(group, { account_id: 'b', file_id: '2' })).toBe(10)
  expect(reclaimable(group, { account_id: 'a', file_id: '1' })).toBe(12)
})

test('a transfer needs one account, known paths and at most 200 items', () => {
  expect(transferPrefill([file('1')])).toEqual({
    account_id: 'a',
    operation: 'move',
    items: [{ id: '1', key: 'docs/1', name: '1', folder: false, size: 10 }],
  })
  expect(transferPrefill([file('1'), file('2', { account_id: 'b' })])).toBeString()
  expect(transferPrefill([file('1', { key: null })])).toBeString()
  expect(transferPrefill(Array.from({ length: 201 }, (_, i) => file(`${i}`)))).toBeString()
})

test('category counters add accounts and take duplicates from the workspace', () => {
  const account = { large: { count: 2, bytes: 5 }, shortcuts: { count: 1, bytes: null } }
  const summary = { accounts: [account, account], duplicates: { groups: 1, count: 3, bytes: 9 } }
  expect(counter(summary, 'large')).toEqual({ count: 4, bytes: 10 })
  expect(counter(summary, 'shortcut')).toEqual({ count: 2, bytes: 0 })
  expect(counter(summary, 'duplicate').bytes).toBe(9)
  expect(counter(summary, 'folders')).toBeUndefined()
})

test('trend keeps the width of missing days and survives one or flat samples', () => {
  const sample = (day, used_bytes) => ({ day, used_bytes })
  const { points } = trend([
    sample('2026-12-01', 0),
    sample('2026-12-02', 50),
    sample('2026-12-05', 100),
  ])
  expect(points.map((p) => p.x)).toEqual([0, 25, 100])
  expect(points[0].y).toBeGreaterThan(points[2].y)
  for (const list of [
    [sample('2026-12-01', 0)],
    [sample('2026-12-01', 7), sample('2026-12-02', 7)],
  ])
    for (const { x, y } of trend(list).points) expect([x, y].every(Number.isFinite)).toBe(true)
})

test('pooled storage has its own status without masking connection failures', () => {
  const account = { status: 'active', measured_at: '2026-12-01', level: 'unknown' }
  const org = { ...account, quota_kind: 'organization' }
  expect(capacityStatus(org)).toBe('Org storage')
  expect(capacityStatus({ ...org, failure: 'denied' })).toBe('Reconnect')
  expect(capacityStatus({ ...account, quota_kind: 'personal' })).toBe('No limit known')
})

test('unknown capacity sorts last and forecasts never invent a date', () => {
  const list = [{ used_percent: null }, { used_percent: 0 }, { used_percent: 91 }]
  expect(byUrgency(list).map((a) => a.used_percent)).toEqual([91, 0, null])
  const date = (value) => value
  expect(forecastText({ state: 'insufficient_data', days: 3 }, date)).toContain('3 collected')
  expect(forecastText({ state: 'ok', bytes_per_day: 1024, full_at: null }, date)).toContain(
    'Not expected'
  )
  expect(forecastText({ state: 'ok', bytes_per_day: 1024, full_at: '2027-01-01' }, date)).toContain(
    '2027-01-01'
  )
  const a = { account_id: '1', quota_group: 'g', quota_kind: 'personal', name: 'One' }
  expect(quotaNote(a, [a, { ...a, account_id: '2', name: 'Two' }])).toContain('Two')
  expect(quotaNote(a, [a])).toBe('')
})

test('a healthy account still reports uploads blocked by its reserve', () => {
  const account = {
    level: 'ok',
    free_bytes: 0.6 * GIB,
    reserve_bytes: 3 * GIB,
    reserve_setting_bytes: null,
    available_bytes: 0,
  }
  expect(uploadBlock(account)).toContain('only 614 MB is free, and the reserve is set to 3 GB')
  expect(needsAttention(account)).toBe(true)
  expect(uploadBlock({ ...account, free_bytes: 0 })).toContain('full')
  expect(uploadBlock({ ...account, free_bytes: 4 * GIB })).toContain('in progress')
  const open = { ...account, free_bytes: 4 * GIB, available_bytes: GIB }
  expect(uploadBlock(open)).toBe('')
  expect(needsAttention(open)).toBe(false)
  // Unknown is not blocked.
  expect(uploadBlock({ ...account, free_bytes: null, available_bytes: null })).toBe('')
})

test('a larger reserve on a linked connection is explained, not shown as the own value', () => {
  const account = { reserve_bytes: 5 * GIB, reserve_setting_bytes: GIB }
  expect(reserveNote(account)).toContain('Set to 1 GB here')
  expect(limitsForm({ ...account, target_percent: 1 }).reserve_gb).toBe('1')
  expect(reserveNote({ reserve_bytes: GIB, reserve_setting_bytes: GIB })).toBe('')
  expect(reserveNote({ reserve_bytes: 3 * GIB, reserve_setting_bytes: null })).toBe('')
})

test('limits keep the default reserve as null and reject wrong levels', () => {
  const form = limitsForm({
    reserve_setting_bytes: null,
    reserve_bytes: 3 * GIB,
    target_percent: 70,
    warning_percent: 80,
    critical_percent: 90,
  })
  expect(form.reserve_gb).toBe('3')
  expect(limitsBody(form).reserve_bytes).toBeNull()
  expect(limitsBody({ ...form, use_default: false }).reserve_bytes).toBe(3221225472)
  const valid = (change) => LimitsFormSchema.safeParse({ ...form, ...change }).success
  expect(valid({})).toBe(true)
  expect(valid({ warning_percent: '90' })).toBe(false)
  expect(valid({ target_percent: '80' })).toBe(false)
  expect(valid({ warning_percent: '' })).toBe(false)
  expect(valid({ use_default: false, reserve_gb: '' })).toBe(false)
  expect(valid({ use_default: false, reserve_gb: '5121' })).toBe(false)
})

test('policy forms round-trip and reject a target above the start level', () => {
  const policy = {
    enabled: false,
    interval_hours: 24,
    trigger_percent: 80,
    target_percent: 70,
    min_size_bytes: 104857600,
    min_age_days: 180,
    max_items: 50,
    destination_account_ids: [],
    shared_files: 'ownership',
    archive_target_account_id: null,
    archive_types: [],
  }
  const form = policyForm(policy)
  expect(policyBody(form)).toEqual(policy)
  expect(PolicyFormSchema.safeParse(form).success).toBe(true)
  for (const change of [{ target_percent: '80' }, { interval_hours: '5' }, { max_items: '1.5' }])
    expect(PolicyFormSchema.safeParse({ ...form, ...change }).success).toBe(false)
})

test('an archive rule needs a target and drops its types when it balances again', () => {
  const form = policyForm({
    interval_hours: 24,
    trigger_percent: 80,
    target_percent: 70,
    min_size_bytes: 1048576,
    min_age_days: 180,
    max_items: 50,
    enabled: true,
    destination_account_ids: [],
    shared_files: 'skip',
    archive_target_account_id: 'cold',
    archive_types: ['mp4', 'image/*'],
  })
  expect(form).toMatchObject({ archive: true, archive_types: 'mp4, image/*' })
  expect(policyBody({ ...form, archive_types: ' .MP4;zip mp4,' }).archive_types).toEqual([
    'mp4',
    'zip',
  ])
  expect(policyBody({ ...form, archive: false })).toMatchObject({
    archive_target_account_id: null,
    archive_types: [],
  })
  const valid = (change) => PolicyFormSchema.safeParse({ ...form, ...change }).success
  expect(valid({})).toBe(true)
  expect(valid({ archive_target_account_id: '' })).toBe(false)
  expect(valid({ archive_types: 'a_b' })).toBe(false)
})

test('only open proposals offer files, grouped by destination in requests of 25', () => {
  const item = (id, to, method = 'ownership') => ({
    id,
    file_id: id,
    destination_account_id: to,
    method,
    state: 'proposed',
  })
  const items = [
    ...Array.from({ length: 26 }, (_, i) => item(`${i}`, 'x')),
    item('y', 'y'),
    item('m', 'x', 'transfer'),
  ]
  expect(proposed({ state: 'open', items }, 'transfer').map((i) => i.id)).toEqual(['m'])
  expect(proposed({ state: 'expired', items }, 'transfer')).toEqual([])
  const groups = ownershipBatches(proposed({ state: 'open', items }, 'ownership'))
  expect(groups.map((g) => g.length)).toEqual([25, 1, 1])
})

test('failed and canceled ownership requests can be sent again', () => {
  const entry = (file_id, state) => ({ source_account_id: 'a', file_id, state })
  const list = [
    entry('1', 'pending'),
    entry('2', 'failed'),
    entry('3', 'canceled'),
    entry('4', 'completed'),
  ]
  expect([...requestedFiles(list).keys()]).toEqual(['a/1', 'a/4'])
})

test('capacity filters preserve unknowns, distinguish blocked uploads and match email', () => {
  const normal = {
    name: 'Design',
    status: 'active',
    level: 'ok',
    measured_at: '2026-12-01',
    provider: 'dropbox',
    available_bytes: 12,
    used_percent: 56,
  }
  const blocked = {
    ...normal,
    name: 'Video',
    email: 'studio@example.org',
    provider: 'google_drive',
    available_bytes: 0,
    free_bytes: 2,
    reserve_bytes: 3,
  }
  const unknown = {
    ...normal,
    name: 'Backup',
    available_bytes: null,
    used_percent: null,
    measured_at: null,
  }
  const all = [normal, unknown, blocked]
  expect(filterCapacity(all, 'STUDIO', 'google_drive', 'attention', 'Name')).toEqual([blocked])
  expect(filterCapacity(all, '', 'all', 'Uploads blocked', 'Name')).toEqual([blocked])
  expect(filterCapacity(all, '', 'all', 'all', 'Most upload space')).toEqual([
    normal,
    blocked,
    unknown,
  ])
  expect(filterCapacity(all, '', 'dropbox', 'Not measured', 'Name')).toEqual([unknown])
})

import { reservePreview } from './reserve-preview'
test('reserve preview uses the default, linked reserves and pending writes', () => {
  const account = {
    account_id: 'source',
    provider: 'google_drive',
    quota_group: 'group',
    reserve_setting_bytes: 10 * GIB,
    reserve_bytes: 10 * GIB,
    available_bytes: 0,
    free_bytes: 4 * GIB,
    pending_bytes: 0,
    used_percent: 98,
  }
  const form = { use_default: true, critical_percent: '95' }
  expect(reservePreview(account, [], form)).toMatchObject({ remaining: GIB, critical: true })
  expect(
    reservePreview(account, [], { ...form, use_default: false, reserve_gb: '10' }).remaining
  ).toBe(-6 * GIB)
  expect(reservePreview({ ...account, pending_bytes: GIB }, [], form).remaining).toBe(0)
  expect(reservePreview(account, [{ ...account, account_id: 'other' }], form)).toMatchObject({
    shared: true,
    remaining: -6 * GIB,
  })
  expect(reservePreview({ ...account, available_bytes: null }, [], form)).toBeUndefined()
})

test('expanded subfolders keep their result and are not sent again on later pages', async () => {
  const targets = Array.from({ length: 26 }, (_, i) => file(String(i)))
  let calls = 0
  const results = await runBatches(
    targets,
    async (batch) => {
      calls++
      return [
        { ...targets[25], ok: false, error: 'Not empty' },
        ...batch.map((item) => ({ ...item, ok: true })),
      ]
    },
    String
  )
  expect(calls).toBe(1)
  expect(results).toHaveLength(26)
  expect(results[0].error).toBe('Not empty')
})
