import { expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

mock.module('@/config/env', () => ({ env: { API_URL: 'http://api.test' } }))
mock.module('@/hooks/use-workspace-context', () => ({
  useWorkspaceContext: () => ({ orgId: 'o', wsId: 'w' }),
}))
const { CategoryResults } = await import('../src/components/block/drive/category-results')
const { ThumbnailImage } = await import('../src/components/block/drive/category-thumbnail')
const { DriveViewToggle } = await import('../src/components/block/drive/drive-view-toggle')

const file = (name, rest) => ({
  id: name,
  name,
  prefix: '',
  type: 'file',
  size: 5,
  category: 'image',
  content_type: 'image/jpeg',
  last_modified: '2026-01-01T00:00:00Z',
  account_id: 'a',
  account_name: 'me@example.test',
  provider_slug: 'google_drive',
  source: 'my_drive',
  ...rest,
})
const render = (files) =>
  renderToStaticMarkup(
    <CategoryResults
      tiles
      files={files}
      actions={{
        wsId: 'w',
        accounts: [],
        byAccount: new Map([['a', { kind: 'google' }]]),
        files: { entries: [] },
      }}
      sort={{ field: 'modified', direction: 'desc' }}
      timeline
    />
  )

test('the tiles option is offered only when asked for', () => {
  const toggle = (props) => renderToStaticMarkup(<DriveViewToggle view="tiles" {...props} />)
  expect(toggle({ tiles: true })).toContain('aria-label="Tiles view" aria-pressed="true"')
  expect(toggle({})).not.toContain('Tiles view')
})

test('only the gallery tab asks for tiles', async () => {
  const page = await Bun.file(
    new URL('../src/components/block/drive/categories-content.tsx', import.meta.url)
  ).text()
  expect(page).toContain('tiles={photos}')
  expect(page).toContain("tiles={photos && view === 'tiles'}")
})

test('previewable files come first and keep their order', () => {
  const html = render([
    file('blocked.jpg', { source: 'shared_with_me', read_only: true, no_download: true }),
    file('b.jpg'),
    file('loose.jpg', { source: 'unlinked', unlinked: true }),
    file('shared.mp4', { source: 'shared_drive', read_only: true, category: 'video' }),
    file('a.jpg'),
  ])
  expect([...html.matchAll(/title="([^"]+)"/g)].map(([, name]) => name)).toEqual([
    'b.jpg',
    'shared.mp4',
    'a.jpg',
    'blocked.jpg',
    'loose.jpg',
  ])
  expect(html).toContain('aria-label="Preview shared.mp4"')
  expect(html).toContain('href="https://drive.google.com/open?id=blocked.jpg"')
  expect(html).toContain('href="https://drive.google.com/open?id=loose.jpg"')
  expect(html.match(/aria-label="Read-only"/g)).toHaveLength(3)
  expect(html.match(/aspect-square/g)).toHaveLength(5)
  expect(html).not.toContain('<h2')
})

test('a thumbnail loads lazily and fills its tile', () => {
  const html = renderToStaticMarkup(<ThumbnailImage src="http://api.test/t" />)
  for (const part of [
    'loading="lazy"',
    'decoding="async"',
    'object-cover',
    'src="http://api.test/t"',
  ])
    expect(html).toContain(part)
})
