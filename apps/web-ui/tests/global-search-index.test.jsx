import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { FileResults } from '../src/components/layout/global-search-sections'

const state = (indexedAt) => ({
  canSearchFiles: true,
  fileEntries: [],
  fileRows: [{ kind: 'file-all', key: 'file-all', url: '/drive' }],
  filesQuery: { isFetching: false, isError: false },
  google: [],
  indexedAt,
  input: 'report',
  rowIndex: () => 0,
  safeActiveIndex: 0,
})

test('file results show the index age only when the index answered', () => {
  const at = new Date(Date.now() - 5 * 60_000).toISOString()
  expect(renderToStaticMarkup(<FileResults state={state(at)} />)).toContain(
    'Indexed results · updated 5 min ago'
  )
  expect(renderToStaticMarkup(<FileResults state={state()} />)).not.toContain('Indexed results')
})
