import { expect, test } from 'bun:test'

import {
  ConnectStorageAccountSchema,
  TestStorageConnectionSchema,
  UpdateStorageAccountSchema,
} from './schema'

const edit = { display_name: 'Archive', status: 'active' }

test('empty edit fields keep the existing settings and vault entry', () => {
  const value = UpdateStorageAccountSchema.parse({ ...edit, settings: '', credentials: '  ' })
  expect(value.credentials).toBeUndefined()
  expect(value.settings).toBeUndefined()
})

test('a replacement can include new settings or explicitly clear overrides', () => {
  const value = UpdateStorageAccountSchema.parse({
    ...edit,
    settings: '{}',
    credentials: '{"subfolder":"team"}',
  })
  expect(value.settings).toEqual({})
  expect(value.credentials).toEqual({ subfolder: 'team' })
})

test('the connection test reuses the connect payload without account labels', () => {
  const value = TestStorageConnectionSchema.parse({
    workspace_id: 'w',
    provider_id: 'p',
    credentials: '{"endpoint":"s3.example","bucket":"b","secret_access_key":" s "}',
    settings: '{"region":"us-east-1","secure":false}',
  })
  expect(value).toEqual({
    workspace_id: 'w',
    provider_id: 'p',
    credentials: { endpoint: 's3.example', bucket: 'b', secret_access_key: ' s ' },
    settings: { region: 'us-east-1', secure: false },
  })
  expect(
    TestStorageConnectionSchema.safeParse({ workspace_id: 'w', provider_id: 'p' }).success
  ).toBe(false)
})

test('invalid JSON and non-objects cannot be submitted', () => {
  for (const field of ['settings', 'credentials']) {
    for (const value of ['null', 'true', '[]', '{']) {
      expect(UpdateStorageAccountSchema.safeParse({ ...edit, [field]: value }).success).toBe(false)
    }
  }
})

test('JSON preserves literal markers and special characters in secrets on create and edit', () => {
  const password = '  REPLACE_+&=%#?é漢🦊"\\ : /  '
  const credentials = JSON.stringify({ email: '  User+qa@example.invalid  ', password })
  const settings = JSON.stringify({ root_prefix: 'REPLACE_docs' })
  for (const parsed of [
    UpdateStorageAccountSchema.parse({ ...edit, credentials, settings }),
    ConnectStorageAccountSchema.parse({
      ...edit,
      credentials,
      settings,
      workspace_id: 'w',
      provider_id: 'p',
      external_account_id: 'qa',
    }),
  ]) {
    expect(parsed.credentials.password).toBe(password)
  }
  for (const key of ['endpoint', 'bucket', 'host', 'share']) {
    expect(
      UpdateStorageAccountSchema.safeParse({
        ...edit,
        credentials: JSON.stringify({ [key]: 'REPLACE_example' }),
      }).success
    ).toBe(false)
  }
})
