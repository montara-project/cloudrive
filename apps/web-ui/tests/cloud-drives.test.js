import { expect, test } from 'bun:test'

import { cloudDrives, cloudOptions } from '../src/components/block/storage/cloud-drives'
import {
  connectionConfig,
  connectionFields,
} from '../src/components/block/storage/connection-fields'
import { accountBrand } from '../src/components/block/storage/storage-source'

const providers = ['s3_compatible', 'smb', 'local'].map((slug) => ({
  id: slug,
  slug,
  protocol: slug,
  is_active: true,
}))

test('only active, permitted transports and workspace presets appear', () => {
  const choices = cloudOptions(
    providers.map((p) => ({ ...p, connect_restricted: p.slug === 'local' })),
    cloudDrives
  )
  expect(choices.map((o) => o.id)).toEqual([
    'proton_drive:s3_compatible',
    'pcloud:s3_compatible',
    'cloudgate:smb',
    'mega:s3_compatible',
    'terabox:smb',
  ])
  expect(cloudOptions(providers, [])).toEqual([])
  expect(cloudOptions([{ ...providers[0], is_active: false }], cloudDrives)).toEqual([])
  expect(cloudOptions([providers[2]], cloudDrives).map((o) => o.id)).toEqual([
    'cloudgate:local',
    'terabox:local',
  ])
})

test('cloud metadata follows the chosen connector and does not expose credentials', () => {
  const values = {
    ...connectionFields,
    endpoint: 'http://127.0.0.1:9000',
    bucket: 'cloudrive',
    region: 'us-east-1',
    secret_access_key: 'gateway-secret',
    password: 'share-secret',
    host: 'nas.local',
    share: 'Sync',
  }
  for (const { drive, provider } of cloudOptions(providers, cloudDrives)) {
    const { settings, credentials } = connectionConfig(provider.protocol, values, drive.kind)
    const account = { settings: JSON.parse(settings) }
    expect(accountBrand(account, provider.slug)).toBe(drive.kind)
    expect(settings).not.toContain('secret')
    expect(credentials.includes('gateway-secret')).toBe(provider.slug === 's3_compatible')
    expect(credentials.includes('share-secret')).toBe(provider.slug === 'smb')
  }
  expect(connectionConfig('s3_compatible', values, 'terabox')).toBeUndefined()
  expect(connectionConfig('smb', values, 'pcloud')).toBeUndefined()
  expect(accountBrand({ settings: { cloud_drive: 'mega' } }, 'local')).toBeUndefined()
})
