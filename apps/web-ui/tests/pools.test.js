import { expect, test } from 'bun:test'

import {
  actionLabel,
  filterPoolSuggestions,
  filterPools,
  selectedCapacity,
  formatOwnerLabel,
  paginateItems,
  percent,
  reasonLabel,
  summarizeSuggestionIssues,
} from '../src/components/block/pools/pool-model'
import { canRetryJob, PoolQueue } from '../src/components/block/pools/pool-queue'
import { poolTime } from '../src/components/block/pools/pool-time'
import { transfer } from '../src/components/block/pools/pool-transfer'

const up = (offset, extra) => ({
  id: 'u',
  pool_id: 'p',
  size: 5,
  state: 'uploading',
  offset,
  chunk_size: 2,
  failovers: 0,
  reason: '',
  ...extra,
})
const http = (status, code, data) =>
  Object.assign(new Error('http'), {
    isAxiosError: true,
    response: { status, headers: {}, data: { code, data } },
  })
const file = (text = 'abcde', name = 'a.txt') => new File([text], name)

// Each call consumes the next scripted answer; the log shows what was sent.
function fake(script) {
  const log = []
  const step = async (name, ...args) => {
    log.push([name, ...args])
    const next = script.shift()
    const value = typeof next === 'function' ? await next() : next
    if (value instanceof Error) throw value
    return value
  }
  return {
    log,
    create: (body) => step('create', body.idempotency_key),
    chunk: async (_, offset, blob) => step('chunk', offset, await blob.text()),
    status: () => step('status'),
    cancel: () => step('cancel'),
  }
}
function send(api, extra) {
  const waits = []
  const result = transfer(api, {
    file: file(),
    key: 'k',
    signal: new AbortController().signal,
    onUpdate() {},
    wait: async (ms) => void waits.push(ms),
    ...extra,
  })
  return { result, waits }
}
const done = up(5, { state: 'completed', file_id: 'f' })

test('chunks follow the server offset and restart after failover', async () => {
  const api = fake([
    up(0),
    up(2),
    up(0, { failovers: 1 }),
    up(2, { failovers: 1 }),
    up(4, { failovers: 1 }),
    done,
  ])
  expect((await send(api).result).state).toBe('completed')
  expect(api.log.slice(1)).toEqual([
    ['chunk', 0, 'ab'],
    ['chunk', 2, 'cd'],
    ['chunk', 0, 'ab'],
    ['chunk', 2, 'cd'],
    ['chunk', 4, 'e'],
  ])
})

test('a lost answer asks for status before sending more bytes', async () => {
  const api = fake([up(0), new Error('network'), up(2), up(4), new Error('network'), done])
  const { result, waits } = send(api)
  expect((await result).file_id).toBe('f')
  expect(api.log.map(([name]) => name)).toEqual([
    'create',
    'chunk',
    'status',
    'chunk',
    'chunk',
    'status',
  ])
  expect(waits).toEqual([1000, 1000])
})

test('a fully sent but open file is settled with empty chunks, without resending bytes', async () => {
  const api = fake([up(0), up(2), up(4), up(5), up(5), done])
  await send(api).result
  expect(api.log.slice(-3)).toEqual([
    ['chunk', 4, 'e'],
    ['chunk', 5, ''],
    ['chunk', 5, ''],
  ])
})

test('an empty file sends one empty chunk', async () => {
  const api = fake([up(0, { size: 0 }), { ...done, size: 0, offset: 0 }])
  await send(api, { file: file('') }).result
  expect(api.log[1]).toEqual(['chunk', 0, ''])
})

test('busy answers back off exponentially and stop after six tries', async () => {
  const api = fake([up(0), ...Array.from({ length: 7 }, () => http(429, 'provider_busy', up(0)))])
  const { result, waits } = send(api)
  await expect(result).rejects.toThrow('http')
  expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000])
})

test('status that never advances does not hide failing chunks', async () => {
  const api = fake([
    up(0),
    ...Array.from({ length: 20 }, (_, i) => (i % 2 ? up(0) : new Error('network'))),
  ])
  await expect(send(api).result).rejects.toThrow('network')
  expect(api.log.filter(([name]) => name === 'chunk')).toHaveLength(7)
})

test('definite rejections are not retried and a final state inside an error is used', async () => {
  const rejected = fake([http(409, 'name_exists')])
  await expect(send(rejected).result).rejects.toThrow('http')
  expect(rejected.log).toHaveLength(1)
  const finished = fake([up(0), http(409, 'finished', done)])
  expect((await send(finished).result).state).toBe('completed')
})

test('cancel goes through the server, which can report that the file was saved', async () => {
  const controller = new AbortController()
  const api = fake([
    up(0),
    () => {
      controller.abort()
      return new Error('aborted')
    },
    http(409, 'busy'),
    done,
  ])
  expect((await send(api, { signal: controller.signal }).result).state).toBe('completed')
  expect(api.log.slice(-2)).toEqual([['cancel'], ['cancel']])
})

test('cancel during create still closes the created session', async () => {
  const controller = new AbortController()
  const api = fake([
    () => {
      controller.abort()
      return up(0)
    },
    up(0, { state: 'canceled' }),
  ])
  expect((await send(api, { signal: controller.signal }).result).state).toBe('canceled')
  expect(api.log.map(([name]) => name)).toEqual(['create', 'cancel'])
})

function queue(script) {
  const api = fake(script)
  let jobs = []
  const settled = []
  const q = new PoolQueue(
    () => api,
    (next) => (jobs = next),
    ({ wsId, poolId }) => settled.push(`${wsId}/${poolId}`),
    async () => {}
  )
  return { api, q, settled, jobs: () => jobs }
}

test('resume continues the open session and retry after a final state uses a new one', async () => {
  const { api, q, jobs, settled } = queue([
    up(0),
    http(403),
    up(2),
    up(4),
    up(4, { state: 'failed', reason: 'expired' }),
    up(0),
    done,
  ])
  await q.add([file()], { wsId: 'w', poolId: 'p', place: 'Pool' })
  expect(jobs()[0].state).toBe('interrupted')
  await q.resume(jobs()[0].id)
  expect(jobs()[0]).toMatchObject({ state: 'failed', reason: 'expired' })
  await q.resume(jobs()[0].id)
  expect(jobs()[0].state).toBe('completed')
  const keys = api.log.filter(([name]) => name === 'create').map(([, key]) => key)
  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
  expect(api.log[2]).toEqual(['status'])
  expect(settled).toEqual(['w/p', 'w/p', 'w/p'])
})

test('uncertain files offer no retry, queued files cancel locally, clear keeps open sessions', async () => {
  for (const reason of ['verification_failed', 'unconfirmed'])
    expect(canRetryJob({ state: 'failed', reason })).toBe(false)
  expect(canRetryJob({ state: 'failed', reason: 'expired' })).toBe(true)
  const { api, q, jobs } = queue([up(0), http(403), up(0, { state: 'canceled' })])
  const sending = q.add([file(), file('x', 'b.txt')], { wsId: 'w', poolId: 'p', place: 'Pool' })
  q.cancel(jobs()[1].id)
  await sending
  expect(jobs().map((j) => j.state)).toEqual(['interrupted', 'canceled'])
  q.clear('w')
  expect(jobs()).toHaveLength(1)
  q.cancel(jobs()[0].id)
  await Bun.sleep(5)
  expect(jobs()[0].state).toBe('canceled')
  expect(api.log.at(-1)[0]).toBe('cancel')
})

test('unknown codes stay readable and unknown capacity stays unknown', () => {
  expect(actionLabel('new_action')).toBe('New action')
  expect(reasonLabel('some_new_code')).toBe('Some new code')
  expect(percent(null, 10)).toBeNull()
  expect(percent(0, null)).toBeNull()
  expect(percent(5, 10)).toBe(50)
})

test('pool suggestion helpers keep same names distinct and exclude existing or duplicate IDs', () => {
  const input = [
    {
      folder_id: 'f1',
      name: 'Shared',
      owner: { name: 'Alice', email: 'alice@example.com' },
      owner_account_count: 1,
      member_account_count: 1,
      eligible_account_count: 2,
    },
    {
      folder_id: 'f1',
      name: 'Shared',
      owner: { name: 'Alice', email: 'alice@example.com' },
      owner_account_count: 1,
      member_account_count: 1,
      eligible_account_count: 2,
    },
    {
      folder_id: 'f2',
      name: 'Shared',
      owner: { name: 'Alice', email: '' },
      owner_account_count: 1,
      member_account_count: 2,
      eligible_account_count: 3,
    },
    {
      folder_id: 'existing',
      name: 'Already Pooled',
      owner: null,
      owner_account_count: 1,
      member_account_count: 1,
      eligible_account_count: 2,
    },
  ]
  const filtered = filterPoolSuggestions(input, new Set(['existing']))
  expect(filtered.map((item) => item.folder_id)).toEqual(['f1', 'f2'])
  expect(formatOwnerLabel(filtered[0].owner)).toBe('alice@example.com')
  expect(formatOwnerLabel(filtered[1].owner)).toBe('Alice')
  expect(formatOwnerLabel(null)).toBe('Unknown owner')
})

test('pool suggestion pagination clamps pages and reports partial or failed accounts safely', () => {
  const page = paginateItems([1, 2, 3, 4, 5], 9, 2)
  expect(page).toEqual({ page: 3, totalPages: 3, items: [5] })
  expect(paginateItems([], 1, 10)).toEqual({ page: 1, totalPages: 1, items: [] })

  const notes = summarizeSuggestionIssues({
    total: 105,
    partial: true,
    truncated: true,
    scanned_accounts: 4,
    total_accounts: 4,
    failed_accounts: 1,
    partial_accounts: 1,
    accounts: [
      { account_id: 'secret-uuid', display_name: 'Drive B', email: null, status: 'denied' },
      { account_id: 'secret-uuid-2', display_name: 'Drive C', email: null, status: 'partial' },
    ],
  })
  expect(notes).toEqual([
    'Could not scan 1 account: Drive B (No access).',
    'Showing the first 100 of 105 matching folders. Use New pool to enter another folder directly.',
  ])
  expect(notes.join(' ')).not.toContain('secret-uuid')
})

test('pool suggestions query scopes by workspace and user without polling or focus refetch', async () => {
  const prevWindow = globalThis.window
  globalThis.window = { __ENV__: {}, location: { origin: 'http://localhost' } }
  try {
    const { poolQueries } = await import('../src/lib/api/queries/pools')
    const wsAUser1 = poolQueries.suggestions('ws-a', 'u-1')
    const wsBUser1 = poolQueries.suggestions('ws-b', 'u-1')
    const wsAUser2 = poolQueries.suggestions('ws-a', 'u-2')
    expect(wsAUser1.queryKey).not.toEqual(wsBUser1.queryKey)
    expect(wsAUser1.queryKey).not.toEqual(wsAUser2.queryKey)
    expect(wsAUser1.refetchOnWindowFocus).toBe(false)
    expect(wsAUser1.refetchOnReconnect).toBe(false)
    expect(wsAUser1.refetchInterval).toBe(false)
    expect(wsAUser1.retry).toBe(false)
    expect(poolQueries.suggestions('ws-a', '').enabled).toBe(false)
  } finally {
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
  }
})

test('pool list combines health, search and account filters without changing the source order', () => {
  const pool = (name, health, free_bytes) => ({
    name,
    health,
    folder_name: name + ' folder',
    capacity: { free_bytes },
    members: [{ account_id: name, display_name: 'Owner', email: name + '@example.test' }],
  })
  const rows = [pool('A', 'healthy', null), pool('C', 'degraded', 0), pool('B', 'healthy', 42)]
  const names = (tab, query = '', account = '', sort = 'attention') =>
    filterPools(rows, tab, query, account, sort).map((p) => p.name)
  expect(names('active')).toEqual(['C', 'A', 'B'])
  expect(names('attention', ' c@EXAMPLE ')).toEqual(['C'])
  expect(names('healthy', 'folder', 'B')).toEqual(['B'])
  expect(names('healthy', '', 'C')).toEqual([])
  expect(names('active', '', '', 'free')).toEqual(['B', 'C', 'A'])
  expect(rows.map((p) => p.name)).toEqual(['A', 'C', 'B'])
})

test('pool setup counts owner once and distinguishes unavailable quotas from zero space', () => {
  const accounts = [0, 62, 86, null].map((free_bytes, i) => ({ account_id: String(i), free_bytes }))
  expect(selectedCapacity(accounts, '1', ['1', '2'])).toEqual({ count: 2, total: 148, largest: 86 })
  expect(selectedCapacity(accounts, '0', [])).toEqual({ count: 1, total: 0, largest: 0 })
  expect(selectedCapacity(accounts, '1', ['3'])).toEqual({ count: 2, total: null, largest: 62 })
  expect(selectedCapacity(accounts, '3', [])).toEqual({ count: 1, total: null, largest: null })
})

test('pool dates use local calendar days and distinguish activity time from file age', () => {
  const now = new Date(2026, 0, 1, 0, 12)
  const beforeMidnight = new Date(2025, 11, 31, 23, 56).toISOString()
  expect(poolTime(beforeMidnight, 'history', now)).toBe('Yesterday, 11:56 PM')
  expect(poolTime(beforeMidnight, 'files', now)).toBe('Yesterday')
  expect(poolTime(new Date(2026, 0, 1, 0, 10).toISOString(), 'files', now)).toBe('2 min ago')
  expect(poolTime(null, 'files', now)).toBe('—')
})
