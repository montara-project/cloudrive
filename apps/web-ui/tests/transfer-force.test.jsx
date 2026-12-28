import { beforeEach, expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

const calls = []
const api = {
  post: async (url, body) => {
    calls.push([url, body])
    return { data: { data: {} } }
  },
}
mock.module('@/config/env', () => ({ env: { API_URL: 'http://api.test' } }))
mock.module('../src/lib/api/client-fetch', () => ({
  ClientFetchApi: class {
    default = api
  },
}))
mock.module('@cloudrive/shared/block', () => ({
  SimpleAlertDialog: () => null,
  SimpleDialog: () => null,
}))
mock.module('@tanstack/react-query', () => ({
  queryOptions: (o) => o,
  infiniteQueryOptions: (o) => o,
  useMutation: (o) => ({ ...o, isPending: false, mutate: () => {} }),
  useQueryClient: () => ({}),
  useQuery: () => ({}),
  useInfiniteQuery: () => ({}),
  keepPreviousData: (data) => data,
}))
// By URL: another test file replaces this module's alias with an empty service.
const { transferCenter } = await import('../src/lib/api/services/transfer-center.ts?force')
const { approvable } = await import('../src/components/block/manager/transfers/model')
const { ForceMove } = await import('../src/components/block/manager/transfers/force-move')
const { JobCard } = await import('../src/components/block/manager/transfers/job-card')

const job = {
  id: 'j',
  operation: 'move',
  origin: 'manual',
  status: 'review',
  plan: 'j.1',
  actions: ['cancel'],
  created_at: '2026-12-28T00:00:00Z',
  finished_at: null,
  bandwidth_bps: null,
  source: { name: 'Drive', provider: 'google_drive' },
  destination: { name: 'Bucket', key: '' },
  files_total: 0,
  files_done: 0,
  folders_total: 0,
  bytes_total: 0,
  bytes_done: 0,
  force_move: false,
  force_eligible: 2,
}
const section = (extra) =>
  renderToStaticMarkup(
    <ForceMove job={{ ...job, ...extra }} agree={() => {}} change={() => {}} agreed={false} />
  )
beforeEach(() => void (calls.length = 0))

test('force move is offered when nothing else can move, and only where it applies', () => {
  expect(section({})).toContain('2 shared files')
  expect(section({})).toContain('role="switch"')
  expect(section({})).not.toContain('role="checkbox"')
  expect(section({})).not.toContain('are reset')
  expect(section({ conflicts: 1 })).toContain('are reset')
  expect(section({ force_eligible: 0 })).toBe('')
  expect(section({ force_eligible: undefined, force_move: undefined })).toBe('')
  expect(section({ operation: 'copy' })).toBe('')
  expect(section({ origin: 'balance' })).toBe('')
})

test('once on, it warns about links, asks separately and can be turned off', () => {
  const html = section({ force_move: true, force_eligible: 0 })
  expect(html).toContain('role="checkbox"')
  expect(html).toContain('links stop working')
  expect(html).toContain('aria-checked="true"')
})

test('a forced move needs both consents, each for the current plan', () => {
  const ready = { ...job, actions: ['approve'], force_move: true }
  expect(approvable(ready, 'j.1', '')).toBe(false)
  expect(approvable(ready, '', 'j.1')).toBe(false)
  expect(approvable(ready, 'j.1', 'j.1')).toBe(true)
  expect(approvable({ ...ready, plan: 'j.2' }, 'j.1', 'j.1')).toBe(false)
  expect(approvable({ ...ready, plan: 'j.2' }, 'j.2', 'j.1')).toBe(false)
  expect(approvable({ ...ready, plan: '' }, '', '')).toBe(false)
  expect(approvable({ ...ready, force_move: false }, 'j.1', '')).toBe(true)
  expect(approvable({ ...ready, actions: [] }, 'j.1', 'j.1')).toBe(false)
})

test('requests carry the plan, and force consent only for a forced job', async () => {
  await transferCenter.forceMove('w', 'j', 'j.1', true)
  await transferCenter.approve('w', 'j', 'j.2', true, true)
  await transferCenter.approve('w', 'j', 'j.2', true, false)
  expect(calls).toEqual([
    ['/v1/workspaces/w/manager/transfers/j/force-move', { plan: 'j.1', force_move: true }],
    [
      '/v1/workspaces/w/manager/transfers/j/approve',
      { plan: 'j.2', confirm_move: true, confirm_force_move: true },
    ],
    [
      '/v1/workspaces/w/manager/transfers/j/approve',
      { plan: 'j.2', confirm_move: true, confirm_force_move: undefined },
    ],
  ])
})

test('every icon action names itself and its row', () => {
  const html = renderToStaticMarkup(
    <JobCard
      wsId="w"
      review={() => {}}
      job={{
        ...job,
        status: 'paused',
        files_total: 3,
        actions: ['pause', 'resume', 'retry', 'cancel', 'undo'],
      }}
    />
  )
  for (const label of [
    'Pause',
    'Resume',
    'Retry failed',
    'Cancel',
    'Restore originals',
    'Files and details',
  ])
    expect(html).toContain(`aria-label="${label}, Move 3 files"`)
  expect(html).toContain('aria-label="Speed limit"')
})
