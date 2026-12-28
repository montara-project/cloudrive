import { beforeEach, expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  poolLabels,
  poolOptionLabel,
  poolUploadTarget,
} from '../src/components/block/pools/pool-model'
import { PoolQueue, visibleJobs } from '../src/components/block/pools/pool-queue'

let role
let membersError
let context
mock.module('@/hooks/use-workspace-context', () => ({ useWorkspaceContext: () => context }))
mock.module('@/hooks/use-session', () => ({ useSession: () => ({ data: { user: { id: 'me' } } }) }))
mock.module('@/lib/api/queries', () => ({
  queries: { organizations: { members: { list: () => ({}) } } },
}))
mock.module('@tanstack/react-query', () => ({
  useQuery: ({ enabled }) =>
    enabled
      ? {
          error: membersError,
          data: {
            data: [
              { user_id: 'other', role: 'owner' },
              { user_id: 'me', role },
            ],
          },
        }
      : {},
}))
const { usePoolAccess } = await import('../src/hooks/use-pool-access')

const Probe = () => (usePoolAccess().allowed ? 'yes' : 'no')
const access = () => renderToStaticMarkup(<Probe />) === 'yes'
beforeEach(() => {
  membersError = undefined
  context = { orgId: 'o', wsId: 'w' }
})

test('only organization owners and admins with a workspace can upload to pools', () => {
  const allowed = ['owner', 'admin', 'member', 'viewer', undefined].map((next) => {
    role = next
    return access()
  })
  expect(allowed).toEqual([true, true, false, false, false])
  role = 'owner'
  membersError = { isAxiosError: true, response: { status: 403 } }
  expect(access()).toBe(false)
  membersError = undefined
  context = { orgId: 'o', wsId: '' }
  expect(access()).toBe(false)
  context = { orgId: '', wsId: 'w' }
  expect(access()).toBe(false)
})

test('the target keeps the folder ID and omits it only for the pool root', () => {
  const pool = { id: 'p', name: 'Team', folder_id: 'root' }
  const crumbs = [{ name: 'Shared' }, { name: 'Docs' }]
  expect(poolUploadTarget('w', pool, 'root', crumbs.slice(0, 1))).toEqual({
    wsId: 'w',
    poolId: 'p',
    folder: undefined,
    place: 'Team',
  })
  expect(poolUploadTarget('w', pool, 'docs', crumbs)).toMatchObject({
    folder: 'docs',
    place: 'Team / Docs',
  })
  expect(poolOptionLabel({ name: 'Team', folder_owner: { name: 'A', email: 'a@x.test' } })).toBe(
    'Team · a@x.test'
  )
  expect(poolOptionLabel({ name: 'Team', folder_owner: null })).toBe('Team')
})

test('jobs from two workspaces keep their own destination, including retry', async () => {
  const calls = []
  const settled = []
  let jobs
  let fail = true
  const queue = new PoolQueue(
    ({ wsId, poolId }) => ({
      create: async ({ folder_id }) => {
        calls.push([wsId, poolId, folder_id])
        if (wsId === 'a' && fail)
          throw Object.assign(new Error(), { isAxiosError: true, response: { status: 403 } })
        return { id: 'u', state: 'completed', offset: 1, failovers: 0, reason: '' }
      },
    }),
    (next) => (jobs = next),
    ({ wsId, poolId }) => settled.push([wsId, poolId])
  )
  const file = new File(['x'], 'same.txt')
  void queue.add([file], { wsId: 'a', poolId: 'p1', folder: 'f1', place: 'One' })
  await queue.add([file], { wsId: 'b', poolId: 'p2', place: 'Two' })
  expect(jobs.map((job) => job.state)).toEqual(['failed', 'completed'])
  fail = false
  await queue.resume(jobs[0].id)
  expect(jobs[0].state).toBe('completed')
  expect(calls).toEqual([
    ['a', 'p1', 'f1'],
    ['b', 'p2', undefined],
    ['a', 'p1', 'f1'],
  ])
  expect(settled).toEqual([
    ['a', 'p1'],
    ['b', 'p2'],
    ['a', 'p1'],
  ])
})

test('jobs are visible and cleared only in their workspace, and never without access', async () => {
  let jobs
  let finish
  const queue = new PoolQueue(
    ({ wsId }) => ({
      create: async () => {
        if (wsId === 'a') await new Promise((resolve) => (finish = resolve))
        return { id: 'u', state: 'completed', offset: 1, failovers: 0, reason: '' }
      },
    }),
    (next) => (jobs = next),
    () => {}
  )
  const file = new File(['x'], 'secret.txt')
  void queue.add([file], { wsId: 'a', poolId: 'p1', place: 'One' })
  const done = queue.add([file], { wsId: 'b', poolId: 'p2', place: 'Two' })
  await Bun.sleep(1)
  expect(visibleJobs(jobs, 'a', true).map((job) => job.poolId)).toEqual(['p1'])
  expect(visibleJobs(jobs, 'b', true).map((job) => job.poolId)).toEqual(['p2'])
  expect(visibleJobs(jobs, 'c', true)).toEqual([])
  expect(visibleJobs(jobs, 'a', false)).toEqual([])
  expect(jobs[0].state).toBe('active')
  finish()
  await done
  queue.clear('b')
  expect(jobs.map((job) => [job.wsId, job.state])).toEqual([['a', 'completed']])
})

test('same-name virtual drives distinguish even the same owner', () => {
  const team = { name: 'Team', folder_owner: { email: 'a@example.test' } }
  const pools = [
    { ...team, id: 'a', folder_id: 'folder-123' },
    { ...team, id: 'b', folder_id: 'folder-456' },
  ]
  for (const showOwner of [true, false]) {
    const labels = poolLabels(pools, showOwner)
    expect(labels.get('a')).not.toEqual(labels.get('b'))
    expect(labels.get('a')).toContain('a@example.test')
  }
  expect(poolLabels(pools.slice(0, 1)).get('a')).toBe('Team')
})
