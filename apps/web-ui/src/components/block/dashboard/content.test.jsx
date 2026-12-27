import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

let role = 'owner'
let quota
let listing
let accounts = []
mock.module('@/hooks/use-workspace-context', () => ({
  useWorkspaceContext: () => ({ wsId: 'ws' }),
}))
mock.module('@/hooks/use-storage-usage', () => ({ useStorageUsage: () => quota }))
mock.module('@/hooks/use-session', () => ({ useSession: () => ({ data: { user: { id: 'me' } } }) }))
mock.module('@/lib/api/queries', () => ({
  queries: {
    organizations: { members: { list: () => 'members' } },
    drive: { star: () => ({}), list: (id) => id, execute: () => ({}) },
    storageAccounts: { list: () => 'accounts', quota: () => 'quota' },
    providers: { list: () => 'providers' },
  },
}))
mock.module('@tanstack/react-query', () => ({
  useMutation: () => ({}),
  useInfiniteQuery: () => (listing.data ? { data: { pages: [listing.data] } } : listing),
  useQuery: (key) =>
    key === 'members'
      ? { data: { data: [{ user_id: 'me', role }] } }
      : key === 'accounts'
        ? { data: { data: accounts } }
        : key === 'providers'
          ? { data: { data: [{ id: 'p', slug: 'google_drive', is_active: true }] } }
          : listing,
}))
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
  expect(html).not.toMatch(/FolderOnly|Upload|Create|Actions for|Annual-Report/)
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

test('offers root actions only for connected supported accounts', () => {
  quota = { hasUsage: false }
  listing = { data: { data: [{ type: 'file', name: 'note.txt', size: 10, account_id: 'one' }] } }
  accounts = [{ id: 'one', provider_id: 'p', display_name: 'Drive', status: 'active' }]
  const html = render()
  expect(html).toContain('Upload')
  expect(html).toContain('Create folder')
  expect(html).toContain('Actions for note.txt')
  expect(html).toContain('Choose destination')
  accounts.push({ ...accounts[0], id: 'two', display_name: 'Second' })
  expect(render()).toMatch(/<button[^>]*>Choose destination<\/button>/)
  accounts.pop()
  role = 'member'
  expect(render()).toContain('Actions for note.txt')
  expect(render()).not.toMatch(/Upload|Create folder/)
  role = 'admin'
  expect(render()).toContain('Actions for note.txt')
  role = 'owner'
  accounts[0].status = 'expired'
  expect(render()).not.toMatch(/Upload|Create folder|Actions for/)
  accounts = []
})

test('folder shortcuts are read-only links without a byte size', () => {
  quota = { hasUsage: false }
  listing = {
    data: {
      data: [
        {
          id: 'source',
          account_id: 'one',
          type: 'folder',
          name: 'Linked folder',
          read_only: true,
          shortcut: true,
          size: 0,
        },
      ],
    },
  }
  const html = render()
  expect(html).toContain('Linked folder')
  expect(html).toContain('Shortcut')
  expect(html).not.toMatch(/0 B|Actions for Linked folder/)
})
