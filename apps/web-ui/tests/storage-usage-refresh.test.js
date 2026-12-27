import { expect, test } from 'bun:test'

import { freshness, staleIds } from '../src/components/block/storage/usage'

test('only the ten oldest active snapshots beyond 15 minutes refresh', () => {
  const providers = [{ id: 'g', protocol: 'oauth2_cloud', is_active: true }]
  const now = Date.now()
  const row = (id, age, status = 'active') => ({
    id,
    provider_id: 'g',
    status,
    usage: age == null ? undefined : { checked_at: new Date(now - age).toISOString() },
  })
  const rows = Array.from({ length: 100 }, (_, i) => row(i, freshness + i + 1))
  expect(staleIds(rows, providers, () => 0, now)).toEqual([99, 98, 97, 96, 95, 94, 93, 92, 91, 90])
  expect(
    staleIds(
      [row(1, null, 'expired'), row(2, freshness), row(3, 0), rows[0], row(4, null)],
      providers,
      () => 0,
      now
    )
  ).toEqual([4, 0])
})

test('unsupported and recently failed accounts do not consume the ten slots', () => {
  const now = Date.now()
  const providers = ['smb', 's3_compatible', 'local', 'oauth2_cloud'].map((protocol, id) => ({
    id,
    protocol,
    is_active: true,
  }))
  const rows = Array.from({ length: 24 }, (_, id) => ({
    id,
    status: 'active',
    provider_id: id % 4,
  }))
  const failed = (id) => (id < 8 ? now : id === 9 ? now - 61000 : 0)
  expect(staleIds(rows, providers, failed, now)).toEqual([9, 10, 11, 13, 14, 15, 17, 18, 19, 21])
  expect(staleIds(rows, providers, () => 0, now)).toContain(1)
})
