import { expect, test } from 'bun:test'

import { accountEdit, editFields, replacesLogin } from './account-edit'

const parse = (edit) =>
  Object.fromEntries(Object.entries(edit).map(([key, json]) => [key, JSON.parse(json)]))

const s3 = {
  display_name: 'Archive',
  source: { endpoint: 's3.us-west-004.backblazeb2.com', bucket: 'old', region: 'us-west-004' },
  settings: { brand: 'b2', region: 'us-west-004', secure: true, tls_skip_verify: true },
}
const smb = {
  display_name: 'NAS',
  folder_source: { host: 'nas.local', share: 'Team', domain: 'OFFICE' },
  settings: { cloud_drive: 'terabox', root_prefix: 'docs' },
}

test('an untouched form sends neither settings nor credentials', () => {
  for (const [protocol, record] of Object.entries({
    s3_compatible: s3,
    smb,
    local: { display_name: 'Local', folder_source: { subfolder: 'team' } },
    oauth2_cloud: { display_name: 'Drive', settings: { root_folder_id: 'x' } },
  })) {
    const initial = editFields(record)
    expect(
      accountEdit(protocol, initial, { ...initial, display_name: 'New' }, record.settings)
    ).toEqual({})
  }
})

test('bucket and region change without the keys and keep other saved settings', () => {
  const initial = editFields(s3)
  expect(initial.endpoint).toBe('https://s3.us-west-004.backblazeb2.com')
  const edit = accountEdit('s3_compatible', initial, { ...initial, bucket: 'new' }, s3.settings)
  expect(parse(edit)).toEqual({
    settings: { ...s3.settings, bucket: 'new', root_prefix: '' },
  })
})

test('a plain HTTP endpoint stays HTTP when only the bucket changes', () => {
  const record = { ...s3, source: { ...s3.source, endpoint: 'minio:9000', insecure: true } }
  const initial = editFields(record)
  expect(initial.endpoint).toBe('http://minio:9000')
  const edit = accountEdit('s3_compatible', initial, { ...initial, bucket: 'new' })
  expect(parse(edit).settings.secure).toBe(false)
})

test('a new endpoint or key sends the complete login and the service is detected again', () => {
  const initial = editFields(s3)
  const value = {
    ...initial,
    endpoint: 'https://s3.us-east-2.wasabisys.com',
    access_key_id: 'key',
    secret_access_key: ' secret ',
  }
  expect(replacesLogin('s3_compatible', initial, value)).toBe(true)
  const edit = parse(accountEdit('s3_compatible', initial, value, s3.settings))
  expect(edit.credentials).toEqual({
    endpoint: 's3.us-east-2.wasabisys.com',
    bucket: 'old',
    access_key_id: 'key',
    secret_access_key: ' secret ',
  })
  expect(edit.settings).toMatchObject({ brand: 'wasabi', bucket: 'old', tls_skip_verify: true })
  expect(
    accountEdit('s3_compatible', initial, { ...value, endpoint: 'https://host/bucket' })
  ).toBeUndefined()
})

test('a custom S3 service is kept, a detected one is shown as automatic', () => {
  expect(editFields(s3).brand).toBe('auto')
  expect(editFields({ ...s3, settings: { brand: 'aws' } }).brand).toBe('aws')
})

test('SMB share changes alone, a new server needs the login, and the drive kind survives', () => {
  const initial = editFields(smb)
  const share = accountEdit('smb', initial, { ...initial, share: 'Media' }, smb.settings)
  expect(parse(share)).toEqual({
    settings: { cloud_drive: 'terabox', root_prefix: 'docs', share: 'Media' },
  })
  const value = { ...initial, host: 'nas2.local', username: 'u', password: 'p' }
  expect(replacesLogin('smb', initial, value)).toBe(true)
  expect(parse(accountEdit('smb', initial, value, smb.settings)).credentials).toEqual({
    host: 'nas2.local',
    share: 'Team',
    username: 'u',
    password: 'p',
    domain: 'OFFICE',
    port: '445',
  })
})

test('a new local subfolder replaces the stored one', () => {
  const initial = editFields({ display_name: 'Local', folder_source: { subfolder: 'team' } })
  const edit = accountEdit('local', initial, { ...initial, external_account_id: ' team/a ' })
  expect(parse(edit)).toEqual({ credentials: { subfolder: 'team/a' } })
})
