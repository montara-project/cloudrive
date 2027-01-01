import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

mock.module('@/config/env', () => ({ env: { API_URL: 'http://api.test' } }))
mock.module('@/hooks/use-workspace-context', () => ({
  useWorkspaceContext: () => ({ orgId: 'o', wsId: 'w' }),
}))
const { CategoryResults } = await import('../src/components/block/drive/category-results')

const shared = {
  id: 'g1',
  name: 'plan.pdf',
  prefix: '',
  type: 'file',
  size: 5,
  category: 'pdf',
  content_type: 'application/pdf',
  last_modified: '2026-01-01T00:00:00Z',
  account_id: 'a',
  account_name: 'me@example.test',
  provider_slug: 'google_drive',
  source: 'shared_with_me',
  read_only: true,
  unlinked: true,
}
const render = (file, props) =>
  renderToStaticMarkup(
    <CategoryResults
      files={[{ ...shared, ...file }]}
      actions={{
        wsId: 'w',
        accounts: [],
        targets: [{ id: 'a', kind: 'google' }],
        byAccount: new Map([['a', { kind: 'google' }]]),
        files: { entries: [] },
      }}
      sort={{ field: 'name', direction: 'asc' }}
      {...props}
    />
  )
const link = 'href="https://drive.google.com/open?id=g1"'

test('a downloadable shared file has read actions only', () => {
  for (const source of [undefined, 'shared_with_me', 'shared_drive'])
    for (const grid of [false, true]) {
      const html = render({ source: source ?? 'shared_with_me' }, { source, grid })
      const preview = /<button[^>]*aria-label="Preview plan.pdf"[^>]*>/.exec(html)?.[0]
      expect(preview).toBeDefined()
      expect(preview).not.toContain('disabled=""')
      expect(html).toContain('Actions for plan.pdf')
      expect(html).toContain('Read-only')
      expect(html).not.toContain(link)
      expect(html.includes('Download plan.pdf')).toBe(!grid)
      expect(html.includes('Details for plan.pdf')).toBe(!grid)
    }
})

test('a file that cannot be read here links to Google Drive', () => {
  for (const file of [
    { no_download: true },
    { source: 'unlinked' },
    { content_type: 'application/vnd.google-apps.form' },
    { account_id: 'gone' },
  ])
    for (const source of [undefined, file.source ?? 'shared_with_me']) {
      const html = render(file, { source })
      expect(html).toContain(link)
      expect(html).toContain('Buka di Google Drive')
      expect(html).not.toContain('Actions for')
      expect(html).not.toContain('Download plan.pdf')
    }
})
