import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

let quota
let listing
mock.module('@/hooks/use-workspace-context', () => ({ useWorkspaceContext: () => ({ wsId: 'ws' }) }))
mock.module('@/hooks/use-storage-usage', () => ({ useStorageUsage: () => quota }))
mock.module('@/hooks/use-session', () => ({ useSession: () => ({}) }))
mock.module('@/lib/api/queries', () => ({ queries: { drive: { list: (id) => id } } }))
mock.module('@tanstack/react-query', () => ({ useQuery: () => listing }))
mock.module('@tanstack/react-router', () => ({ Link: ({ children }) => children }))
mock.module('@/components/layout/page-header', () => ({ default: ({ title }) => title }))

const { default: DashboardContent } = await import('./content')
const render = () => renderToStaticMarkup(<DashboardContent />)

test('shows provider usage and root files without folders or inactive actions', () => {
  quota = { hasUsage: true, used: 100, total: 400 }
  listing = {
    data: {
      data: [
        { type: 'folder', name: 'FolderOnly' },
        { type: 'file', name: 'example.pdf', account_id: 'one', size: 42 },
      ],
    },
  }
  const html = render()
  expect(html).toContain('100 B of 400 B used')
  expect(html).toContain('width:25%')
  expect(html).toContain('example.pdf')
  expect(html).not.toMatch(/FolderOnly|Upload File|Create|Actions for|Annual-Report/)
})

test('distinguishes loading, unavailable quota, empty results and errors', () => {
  quota = { isQuotaLoading: true }
  listing = { isLoading: true }
  expect(render()).toContain('Loading storage usage')
  expect(render()).toContain('Loading files')
  quota = { hasUsage: false }
  listing = { data: { data: [] } }
  expect(render()).toContain('No storage quota available')
  expect(render()).toContain('No files to show')
  listing = { isError: true }
  expect(render()).toContain('Could not load files')
})
