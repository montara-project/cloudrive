import { expect, test } from 'bun:test'

import {
  ConnectStorageAccountSchema,
  normalizePCloudCredentials,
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

test('invalid JSON and non-objects cannot be submitted', () => {
  for (const field of ['settings', 'credentials']) {
    for (const value of ['null', 'true', '[]', '{']) {
      expect(UpdateStorageAccountSchema.safeParse({ ...edit, [field]: value }).success).toBe(false)
    }
  }
})

test('pCloud preserves literal markers and special characters in secrets on create and edit', () => {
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
    expect(normalizePCloudCredentials(parsed.credentials)).toEqual({
      email: 'User+qa@example.invalid',
      password,
    })
  }
  expect(normalizePCloudCredentials({ auth: password })).toEqual({ auth: password })
  for (const key of ['endpoint', 'bucket', 'host', 'share']) {
    expect(
      UpdateStorageAccountSchema.safeParse({
        ...edit,
        credentials: JSON.stringify({ [key]: 'REPLACE_example' }),
      }).success
    ).toBe(false)
  }
})
