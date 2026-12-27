import { expect, test } from 'bun:test'

import { UpdateStorageAccountSchema } from './schema'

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
