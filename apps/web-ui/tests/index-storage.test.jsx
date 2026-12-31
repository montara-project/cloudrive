import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { StorageView, Trend } from '../src/components/block/settings/index-storage-view'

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
  expect(values[3]).toStartWith('1.5')
  expect(html).toContain('Est. index size')
})

test('handles no sample, one sample and an empty index', () => {
  expect(renderToStaticMarkup(<StorageView samples={[]} />)).toContain('Not measured yet')
  const html = renderToStaticMarkup(<StorageView samples={[sample(28, 0, 0)]} />)
  expect(html).not.toContain('Trend')
  expect(html).not.toContain('NaN')
})

test('plots the current UTC week of measurements and retains earlier history', () => {
  const samples = [8, 6, 2, 0].map((days) => ({
    ...sample(28, 0, 0),
    measured_at: new Date(Date.now() - days * 86400000).toISOString(),
  }))
  const html = renderToStaticMarkup(<Trend samples={samples} />)
  expect(html.match(/<circle /g)).toHaveLength(3)
  expect(html).toContain(samples[0].measured_at.slice(0, 10))
  expect(html).not.toMatch(/NaN|Infinity/)
})
