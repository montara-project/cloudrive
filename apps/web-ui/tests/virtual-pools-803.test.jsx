import { expect, mock, test } from 'bun:test'

const calls = []
let uploadReply
const reply = { data: { data: {}, metadata: { next_cursor: null } } }
const record =
  (method) =>
  async (url, ...rest) => {
    calls.push([method, url, ...rest])
    if (url.includes('/uploads')) {
      if (uploadReply) return uploadReply(method, ...rest)
      return {
        data: {
          data: { id: 'session', offset: 0, state: method === 'put' ? 'completed' : 'uploading' },
        },
      }
    }
    return reply
  }
mock.module('@/config/env', () => ({ env: { API_URL: 'http://api.test' } }))
mock.module('../src/lib/api/client-fetch', () => ({
  ClientFetchApi: class {
    default = Object.fromEntries(
      ['get', 'post', 'put', 'patch', 'delete'].map((m) => [m, record(m)])
    )
  },
}))
const { virtualPoolServices } = await import('../src/lib/api/services/virtual-pools.ts?803')
const { transferCenter } = await import('../src/lib/api/services/transfer-center.ts?803')
const { UploadQueue } = await import('../src/components/block/drive/upload-queue')
const { blocked } = await import('../src/components/block/manager/transfers/model')
const { CreateS3BucketSchema, s3BucketBody } = await import('../src/lib/api/dtos/s3/schema')
const { parsePoolRef, poolRef, rowPoolRef } = await import('../src/lib/api/pool-ref')
const dto = await import('../src/lib/api/dtos/virtual-pools')
const model = await import('../src/components/block/virtual-pools/model')

const GIB = 1024 ** 3
const pool = {
  id: 'p',
  name: 'All',
  policy: 'rules',
  members: [
    { account_id: 'b', priority: 1, reserve_bytes: 0, limit_bytes: null },
    // Not a round number of GB, so a rounded field would change it.
    { account_id: 'a', priority: 0, reserve_bytes: 5 * GIB + 7, limit_bytes: 10 * GIB },
  ],
  rules: [{ account_id: 'b', extensions: ['jpg', 'png'], min_bytes: 0, max_bytes: 1_234_567 }],
}

test('saving an untouched pool changes nothing, and list order is the priority', () => {
  const form = dto.virtualPoolForm(pool)
  expect(dto.VirtualPoolFormSchema.safeParse(form).success).toBe(true)
  expect(dto.virtualPoolBody(form)).toEqual({
    name: 'All',
    policy: 'rules',
    members: [
      { account_id: 'a', priority: 0, reserve_bytes: 5 * GIB + 7, limit_bytes: 10 * GIB },
      { account_id: 'b', priority: 1, reserve_bytes: 0, limit_bytes: null },
    ],
    rules: pool.rules,
  })
  // The number field shows fixed decimals, which is still the same value.
  form.members[0].reserve_gb = '5.00'
  expect(dto.virtualPoolBody(form).members[0].reserve_bytes).toBe(5 * GIB + 7)
  form.members.reverse()
  form.members[1].limit_gb = ''
  form.members[1].reserve_gb = '1.5'
  expect(dto.virtualPoolBody(form).members).toEqual([
    { account_id: 'b', priority: 0, reserve_bytes: 0, limit_bytes: null },
    { account_id: 'a', priority: 1, reserve_bytes: 1.5 * GIB, limit_bytes: null },
  ])
})

test('rules are cleaned, and only sent and checked with the rules policy', () => {
  const form = { ...dto.virtualPoolForm(pool), rules: [dto.newRule()] }
  const paths = () =>
    dto.VirtualPoolFormSchema.safeParse(form).error?.issues.map((i) => i.path.join('.')) ?? []
  expect(paths()).toEqual(['rules.0.account_id'])
  Object.assign(form.rules[0], { account_id: 'a', min_mb: '5', max_mb: '2' })
  expect(paths()).toEqual(['rules.0.max_mb'])
  Object.assign(form.rules[0], { max_mb: '', extensions: '.JPG, *.png jpg tar.gz', prefix: 'x/' })
  expect(paths()).toEqual([])
  expect(dto.virtualPoolBody(form).rules).toEqual([
    { account_id: 'a', prefix: 'x/', extensions: ['jpg', 'png', 'tar.gz'], min_bytes: 5 << 20 },
  ])
  form.rules = [dto.newRule()]
  form.policy = 'priority'
  expect(paths()).toEqual([])
  expect(dto.virtualPoolBody(form).rules).toEqual([])
})

test('a pool needs a name, an account, and a limit above zero', () => {
  const form = dto.virtualPoolForm()
  const paths = () =>
    dto.VirtualPoolFormSchema.safeParse(form).error?.issues.map((i) => i.path.join('.')) ?? []
  form.name = '  '
  expect(new Set(paths())).toEqual(new Set(['name', 'members']))
  form.name = 'Pool'
  form.members = [{ ...dto.newMember('a'), limit_gb: '0' }]
  expect(paths()).toEqual(['members.0.limit_gb'])
})

test('buckets send exactly one destination field', () => {
  const body = (destination) => s3BucketBody({ name: 'my-bucket', destination, root_prefix: '' })
  expect(body('acc')).toEqual({ name: 'my-bucket', storage_account_id: 'acc' })
  expect(body(poolRef('virtual', 'v'))).toEqual({ name: 'my-bucket', virtual_pool_id: 'v' })
  expect(body(poolRef('shared', 's'))).toEqual({ name: 'my-bucket', shared_pool_id: 's' })
  expect(
    CreateS3BucketSchema.safeParse({ name: 'my-bucket', destination: '', root_prefix: '' }).success
  ).toBe(false)
  expect(rowPoolRef({ storage_account_id: 'a', virtual_pool_id: null })).toBeUndefined()
  expect(parsePoolRef(rowPoolRef({ shared_pool_id: 's' }))).toEqual({ kind: 'shared', id: 's' })
})

test('transfers address a pool by its own field and path, and never read from one', async () => {
  const to = { account_id: 'virtual:v', id: 'ignored', key: 'a/b' }
  calls.length = 0
  await transferCenter.create('w', { source_account_id: 'acc', destination: to })
  await transferCenter.create('w', { destination: { account_id: 'acc', id: 'f', key: 'k' } })
  await transferCenter.browse('w', { ...to, account_id: 'shared:s' }, '')
  expect(calls[0][2].destination).toEqual({ virtual_pool_id: 'v', id: '', key: 'a/b' })
  expect(calls[1][2].destination).toEqual({ account_id: 'acc', id: 'f', key: 'k' })
  expect(calls[2][2].params).toEqual({ shared_pool_id: 's', id: '', key: 'a/b', cursor: undefined })
  const draft = {
    operation: 'copy',
    source: 'acc',
    items: [{ id: '1', key: 'x', name: 'x', folder: false, size: 1 }],
    destination: { account: 'virtual:v', trail: [] },
  }
  expect(blocked(draft)).toBe('')
  expect(
    blocked({ ...draft, source: 'virtual:v', destination: { account: 'acc', trail: [] } })
  ).toBe('Files can be sent to a pool, but not from one.')
})

test('an upload without a reply is not repeated by itself, and a retry keeps its ID', async () => {
  let jobs
  let error = Object.assign(new Error('lost'), { isAxiosError: true, request: {} })
  const queue = new UploadQueue((next) => (jobs = next), model.virtualUploadFailure)
  const ids = []
  const send = async ({ uploadId, key, replace, file, signal }) => {
    ids.push(uploadId)
    if (error) throw error
    await virtualPoolServices.upload('w', 'p', file, { key, uploadId, replace, signal })
  }
  const target = model.virtualTarget('w', { id: 'p', name: 'All' })
  await queue.add([new File(['x'], 'a.txt')], target, 'docs/', send)
  expect(ids).toHaveLength(1)
  expect(jobs[0]).toMatchObject({
    state: 'failed',
    reason: 'No response available. Check the destination before retrying.',
  })
  // The server's own reason is shown.
  error = Object.assign(new Error('full'), {
    isAxiosError: true,
    response: { status: 422, data: { message: 'No account has room.' } },
  })
  await queue.resume(jobs[0].controller, send)
  expect(jobs[0].reason).toBe('No account has room.')
  error = Object.assign(new Error('taken'), {
    isAxiosError: true,
    response: { status: 409, data: { canReplace: true } },
  })
  await queue.resume(jobs[0].controller, send)
  expect(jobs[0]).toMatchObject({ state: 'conflict', canReplace: true })
  error = undefined
  calls.length = 0
  await queue.resume(jobs[0].controller, send, 'replace')
  expect(jobs[0].state).toBe('accepted')
  expect(new Set(ids).size).toBe(1)
  expect(calls[0].slice(0, 3)).toEqual([
    'post',
    '/v1/workspaces/w/virtual-pools/p/uploads',
    { key: 'docs/a.txt', size: 1, idempotency_key: ids[0], replace: true },
  ])
  expect(calls[1][1]).toBe('/v1/workspaces/w/virtual-pools/p/uploads/session/chunk')
  expect(calls[1][3].headers['Upload-Offset']).toBe('0')
  // Clearing one workspace leaves the other's results.
  queue.clear('other')
  expect(jobs).toHaveLength(1)
  queue.clear('w')
  expect(jobs).toHaveLength(0)
})

test('folder links are cleaned and split into crumbs', () => {
  expect(model.safePrefix('/a//b')).toBe('a/b/')
  expect(model.safePrefix('a/../b')).toBe('')
  expect(model.safePrefix(null)).toBe('')
  expect(model.prefixCrumbs('a/b/')).toEqual([
    { name: 'a', prefix: 'a/' },
    { name: 'b', prefix: 'a/b/' },
  ])
  expect(model.ruleText({})).toBe('All files')
  expect(model.ruleText({ prefix: 'x/', extensions: ['jpg'] })).toBe(
    'When path starts with “x/” and type is .jpg'
  )
})

const { poolSpace } = await import('../src/components/block/virtual-pools/capacity')
const measured = (id, group = id) => ({
  account_id: id,
  quota_group: group,
  free_bytes: 12 * GIB,
  available_bytes: 8 * GIB,
  pending_bytes: GIB,
  reserve_bytes: 3 * GIB,
})

test('pool preview shows raw free and projects usable space with pending uploads and reserves', () => {
  const members = [{ ...dto.newMember('a'), reserve_gb: '4.5' }]
  const estimate = poolSpace(members, [measured('a'), measured('b')])
  expect(estimate.free('a')).toBe(12 * GIB)
  expect(estimate.total).toBe(6.5 * GIB)
  expect(estimate.withAccount('b')).toBe(14.5 * GIB)
  expect(estimate.total).toBe(6.5 * GIB)
})

test('linked accounts share one quota, each limit deducts bytes already stored in this pool', () => {
  const readings = [measured('a'), measured('b', 'a')]
  const members = [{ ...dto.newMember('a'), limit_gb: '5' }]
  const existing = { members: [{ account_id: 'a', used_bytes: 2 * GIB }] }
  const estimate = poolSpace(members, readings, existing)
  expect(estimate.total).toBe(3 * GIB)
  expect(estimate.withAccount('b')).toBe(8 * GIB)
  members.push({ ...dto.newMember('b'), reserve_gb: '6', limit_gb: '4' })
  expect(poolSpace(members, readings, existing).total).toBe(5 * GIB)
  expect(poolSpace(members.reverse(), readings, existing).total).toBe(5 * GIB)
})

test('unreported capacity is distinct from full storage even with an explicit limit', () => {
  const readings = [measured('a'), { ...measured('b'), free_bytes: null }]
  const members = [{ ...dto.newMember('b'), limit_gb: '8' }]
  expect(poolSpace(members, readings).total).toBeNull()
  members.push({ ...dto.newMember('a'), reserve_gb: '14' })
  const estimate = poolSpace(members, readings)
  expect(estimate.total).toBe(0)
  expect(estimate.unknown).toBe(1)
  expect(estimate.withAccount('missing')).toBeNull()
})

test('lost chunk reply resumes at server offset and cancel aborts the session', async () => {
  const controller = new AbortController()
  const file = new File(['abcd'], 'x')
  const options = { key: 'x', signal: controller.signal }
  const offsets = []
  let canceled = false
  uploadReply = async (method, blob, config) => {
    if (method === 'delete') {
      canceled = true
      return
    }
    if (method === 'put') {
      offsets.push(config.headers['Upload-Offset'])
      if (offsets.length === 1) throw Object.assign(new Error('lost'), { isAxiosError: true })
      if (offsets.length === 3) {
        controller.abort()
        throw new Error('canceled')
      }
      expect(await blob.text()).toBe('d')
    }
    return {
      data: {
        data: {
          id: 'session',
          offset: method === 'get' ? 3 : 0,
          state: method === 'put' ? 'completed' : 'uploading',
        },
      },
    }
  }
  try {
    await virtualPoolServices.upload('w', 'p', file, options)
    expect(offsets).toEqual(['0', '3'])
    await expect(virtualPoolServices.upload('w', 'p', file, options)).rejects.toThrow('canceled')
    expect(canceled).toBe(true)
  } finally {
    uploadReply = undefined
  }
})
