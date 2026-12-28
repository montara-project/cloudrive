import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { StorageView } from '../src/components/block/settings/index-storage-view'

const sample = (day, entries, unique_files) => ({
  measured_at: `2026-12-${day}T10:00:00Z`,
  entries,
  unique_files,
  estimated_bytes: 1536,
})

test('shows the latest sample as an estimate with derived duplicates', () => {
  const html = renderToStaticMarkup(<StorageView samples={[sample(27, 4, 4), sample(28, 10, 7)]} />)
  const values = [...html.matchAll(/<dd[^>]*>([^<]*)</g)].map((m) => m[1])
  for (const label of [
    'Files across accounts',
    'Unique files',
    'Shared across accounts',
    'Estimated index size',
  ]) {
    expect(html).toContain(`aria-label="About ${label}"`)
  }
  expect(html).not.toContain('Duplicate entries')
  expect(values.slice(0, 3)).toEqual(['10', '7', '3'])
  expect(values[3]).toStartWith('≈ 1.5')
  expect(html).toContain('Trend over 2 measured days')
  expect(html).toContain('height:40%')
})

test('handles no sample, one sample and an empty index', () => {
  expect(renderToStaticMarkup(<StorageView samples={[]} />)).toContain('Not measured yet')
  const html = renderToStaticMarkup(<StorageView samples={[sample(28, 0, 0)]} />)
  expect(html).not.toContain('Trend')
  expect(html).not.toContain('NaN')
})
