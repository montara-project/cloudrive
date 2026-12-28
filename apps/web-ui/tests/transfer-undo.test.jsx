import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

const query = {}
const mutation = { isPending: false, mutate: () => {} }
mock.module('@/lib/api/services/transfer-center', () => ({ transferCenter: {} }))
mock.module('@tanstack/react-query', () => ({
  queryOptions: (o) => o,
  infiniteQueryOptions: (o) => o,
  useMutation: () => mutation,
  useQueryClient: () => ({}),
  useQuery: () => query,
  useInfiniteQuery: () => ({}),
}))
const { isWorking } = await import('../src/lib/api/queries/transfer-center')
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
