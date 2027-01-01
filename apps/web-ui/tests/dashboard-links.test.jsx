import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import AccountHealthStrip from '../src/components/block/dashboard/account-health'
import { accountHealth } from '../src/components/block/dashboard/dashboard-model'
import StorageByProvider from '../src/components/block/dashboard/storage-by-provider'
import { directory, matches } from '../src/components/block/storage/directory-model'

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

test('each account health count matches the rows its link shows', () => {
  const used = (used_bytes) => ({ usage: { used_bytes, total_bytes: 100 } })
  const accounts = [
    { status: 'active', ...used(10) },
    { status: 'active', ...used(95) },
    { status: 'expired', ...used(95) },
    { status: 'revoked' },
    { status: 'revoked' },
    { status: 'pending_auth' },
    { status: 'error' },
  ].map((account, i) => ({ id: String(i), provider_id: 'p', ...account }))
  const health = accountHealth(undefined, accounts)
  const shown = hrefs(<AccountHealthStrip health={health} orgId="o" wsId="w" />).map((href) => {
    const status = new URL(href, 'http://x').searchParams.get('status')
    return matches(directory(accounts, [], []), { q: '', status }, [], {}).rows.length
  })
  const { healthy, needSignIn, nearCapacity, failed, total } = health
  expect(needSignIn).toBe(4)
  expect(shown).toEqual([healthy, needSignIn, nearCapacity, failed, total])
})
