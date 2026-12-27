import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { Details, Pager, typeLabel } from '../src/components/block/drive/preview-controls'

test('type labels use the last extension only when MIME is missing or generic', () => {
  const file = { name: 'photo.final.PnG' }
  expect(typeLabel(file)).toBe('PNG file')
  expect(typeLabel({ ...file, content_type: 'application/octet-stream' })).toBe('PNG file')
  expect(typeLabel({ ...file, content_type: 'text/plain; charset=utf-8' })).toBe('text/plain')
  expect(typeLabel({ name: '.env' })).toBe('File')
  expect(typeLabel({ name: 'README' })).toBe('File')
})

test('details omit type and filename already in the header and hide missing timestamps', () => {
  const html = renderToStaticMarkup(
    <Details
      file={{
        name: 'example.png',
        content_type: 'image/png',
        account_name: 'Studio',
        last_modified: '0001-01-01T00:00:00Z',
      }}
    />
  )
  expect(html).toContain('Studio')
  expect(html).not.toContain('example.png')
  expect(html).not.toContain('image/png')
  expect(html).not.toContain('Invalid Date')
  expect(html).toContain('Unknown')
})

test('a single resolved shortcut has no previous or next file', () => {
  const html = renderToStaticMarkup(<Pager index={0} total={1} />)
  expect(html.match(/aria-disabled="true"/g)).toHaveLength(2)
})

test('raster details use the verified MIME while converted documents retain their original type', () => {
  expect(typeLabel({ name: '3D owl.png' }, 'image/jpeg')).toBe('image/jpeg')
  expect(typeLabel({ name: '3D owl.png', content_type: 'image/jpeg' }, 'image/png')).toBe(
    'image/png'
  )
  expect(typeLabel({ name: 'Book.epub' }, 'application/zip')).toBe('EPUB file')
})

test('preview uses one accessible provider glyph and a clean account fallback', () => {
  for (const [slug, provider, icon] of [
    ['s3_compatible', 'S3 Compatible', 'bucket'],
    ['google_drive', 'Google Drive', 'brand-google-drive'],
    ['local', 'Local', 'cloud'],
  ]) {
    const html = renderToStaticMarkup(
      <Details
        file={{
          name: 'a',
          provider_slug: slug,
          account_name: provider + ' — Studio-1',
          last_modified: '2026-01-01',
        }}
      />
    )
    expect(html).toContain('aria-label="' + provider + '"')
    expect(html).toContain('tabler-icon-' + icon)
    expect(html.match(/role="img"/g)).toHaveLength(1)
    expect(html).toContain('Studio-1')
    expect(html).not.toContain(provider + ' — ')
  }
})
