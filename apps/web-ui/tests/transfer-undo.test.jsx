import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

const query = {}
const mutation = { isPending: false, mutate: () => {} }
const transferCenter = {}
mock.module('@/lib/api/services/transfer-center', () => ({ transferCenter }))
// The barrel pulls in the rich text editor, whose import cycle bun cannot load.
mock.module('@cloudrive/shared/block', () => ({
  SimpleAlertDialog: () => null,
  SimpleDialog: () => null,
}))
mock.module('@tanstack/react-query', () => ({
  queryOptions: (o) => o,
  infiniteQueryOptions: (o) => o,
  useMutation: () => mutation,
  useQueryClient: () => ({}),
  useQuery: () => query,
  useInfiniteQuery: () => ({}),
  keepPreviousData: (data) => data,
}))
const { isWorking, transferQueries } = await import('../src/lib/api/queries/transfer-center')
const { JobCard } = await import('../src/components/block/manager/transfers/job-card')

const base = {
  id: 'j',
  operation: 'move',
  status: 'completed',
  finished_at: '2026-12-28T00:00:00Z',
  created_at: '2026-12-28T00:00:00Z',
  source: { name: 'Source', provider: 's3' },
  destination: { name: 'Target', key: '' },
  files_total: 3,
  files_done: 3,
  bytes_total: 3,
  bytes_done: 3,
  actions: [],
}
const undo = { job_id: 'u', total: 3, done: 1, failed: 0, reason: '', message: '' }
const card = (extra) =>
  renderToStaticMarkup(<JobCard wsId="ws" job={{ ...base, ...extra }} review={() => {}} />)

test('restore is offered only when the server allows it', () => {
  expect(card({})).not.toContain('Restore originals')
  expect(card({ undo_available: 3 })).not.toContain('Restore originals')
  expect(card({ actions: ['undo'] })).toContain('Restore originals')
})

test('a running restore is polled, says the copy stays, and can be stopped', () => {
  const running = { undo: { ...undo, status: 'running', finished_at: null } }
  expect(isWorking({ ...base, ...running })).toBe(true)
  const html = card(running)
  expect(html).toContain('Restoring originals')
  expect(html).toContain('stay in place')
  expect(html).toContain('Stop restoring')
})

test('a partial or canceled restore is never shown as success', () => {
  const at = base.finished_at
  const partial = card({
    undo: { ...undo, status: 'completed_with_errors', failed: 2, finished_at: at },
  })
  expect(partial).toContain('Some originals were not restored')
  expect(partial).toContain('2 not restored')
  expect(partial).not.toContain('Stop restoring')
  expect(card({ undo: { ...undo, status: 'canceled', finished_at: at } })).toContain(
    'Restore stopped'
  )
  expect(isWorking({ ...base, undo: { status: 'canceled', finished_at: null } })).toBe(true)
  expect(isWorking({ ...base, undo: { status: 'canceled', finished_at: at } })).toBe(false)
})

test('a finished job has no bar and a running one does', () => {
  expect(card({})).not.toContain('role="progressbar"')
  expect(card({ status: 'canceled', files_done: 1 })).not.toContain('role="progressbar"')
  expect(card({ status: 'running', finished_at: null, files_done: 1 })).toContain(
    'role="progressbar"'
  )
})

test('a row keeps its hook, review button and both timestamps', () => {
  const html = card({})
  expect(html).toContain('data-job="j"')
  expect(html.match(/<time /g)).toHaveLength(2)
  expect(card({ status: 'review', finished_at: null })).toContain(
    'aria-label="Review, Move 3 files"'
  )
})

test('one history page is one request, and only live work polls fast', async () => {
  const asked = []
  transferCenter.list = async (...args) => (asked.push(args.slice(0, 3)), { jobs: [], next: '' })
  const page = transferQueries.jobs('ws', 'failed', 'cursor-25')
  await page.queryFn({})
  expect(asked).toEqual([['ws', 'failed', 'cursor-25']])
  expect(page.queryKey).toEqual(['transfer-center', 'ws', 'jobs', 'failed', 'cursor-25'])
  const every = (jobs) => page.refetchInterval({ state: { data: { jobs } } })
  expect(every([base])).toBe(15_000)
  expect(every([{ ...base, status: 'running' }])).toBe(2000)
})
