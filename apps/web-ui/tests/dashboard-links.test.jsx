import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import AccountHealthStrip from '../src/components/block/dashboard/account-health'
import StorageByProvider from '../src/components/block/dashboard/storage-by-provider'

const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
const hrefs = (node) =>
  [
    ...renderToStaticMarkup(
      <RouterContextProvider router={router}>{node}</RouterContextProvider>
    ).matchAll(/<a [^>]*?href="([^"]*)"/g),
  ].map((match) => match[1].replaceAll('&amp;', '&'))

test('Home account and storage links lead to the filtered account list', () => {
  const health = { total: 3, healthy: 1, needSignIn: 0, nearCapacity: 1, failed: 1 }
  expect(hrefs(<AccountHealthStrip health={health} orgId="o" wsId="w" />)).toEqual([
    '/storage?org=o&ws=w&status=healthy',
    '/storage?org=o&ws=w&status=near',
    '/storage?org=o&ws=w&status=error',
    '/storage?org=o&ws=w',
  ])
  const group = { id: 'p', name: 'Drive', slug: 'google_drive', protocol: '', accounts: 1 }
  const usage = { ...group, used: 1, total: 2, measured: true }
  expect(
    hrefs(<StorageByProvider groups={[usage]} used={1} accountTotal={1} onConnect={() => {}} />)
  ).toEqual(['/storage', '/storage?provider=p'])
})
