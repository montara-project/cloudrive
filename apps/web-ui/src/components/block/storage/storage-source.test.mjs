import { test, expect } from 'bun:test'

import { UpdateStorageAccountSchema } from '../../../lib/api/dtos/storage-account/schema'
import { s3Guides } from './s3-guides'
import { brandFor, changeBrand, template, confirmSource, sourceLabel } from './storage-source'

test('brand defaults and old endpoint detection', () => {
  for (const [id, guide] of s3Guides) {
    const fields = template('s3_compatible', id)
    expect(fields.credentials).toContain(guide.endpoint)
    expect(fields.settings).toContain(guide.region)
    expect(JSON.parse(fields.credentials).access_key_id).toBe('')
    expect(brandFor(guide.endpoint)).toBe(id)
    expect(
      UpdateStorageAccountSchema.safeParse({ display_name: 'test', status: 'active', ...fields })
        .success
    ).toBe(false)
  }
  expect(brandFor('notbackblazeb2.com')).toBe('other')
  expect(
    sourceLabel({
      endpoint: 's3.us-west-004.backblazeb2.com',
      bucket: 'archive',
      region: 'us-west-004',
    })
  ).toContain('Backblaze B2')
  expect(JSON.parse(template('smb').credentials).port).toBe('445')
})
test('brand changes preserve edits per field', () => {
  const old = template('s3_compatible')
  expect(changeBrand({ ...old, credentials: 'custom' }, 'other', 'b2')).toEqual({
    credentials: 'custom',
    settings: template('s3_compatible', 'b2').settings,
  })
  expect(changeBrand({ ...old, settings: 'custom' }, 'other', 'b2').settings).toBe('custom')
})
test('duplicate confirmation retries only after explicit consent', async () => {
  for (const allowed of [true, false]) {
    const calls = []
    const save = async (yes) => {
      calls.push(yes)
      if (!yes) throw { response: { status: 409, data: { message: 'Duplicate source: Archive' } } }
    }
    expect(await confirmSource(save, (msg) => msg.includes('Archive') && allowed)).toBe(allowed)
    expect(calls).toEqual(allowed ? [false, true] : [false])
  }
})
test('duplicate prompt cleans only the quoted legacy name', async () => {
  const message = 'Duplicate source: "Local — NAS — Media Share" already points here.'
  let prompt
  await confirmSource(
    async () => {
      throw { response: { status: 409, data: { message } } }
    },
    (text) => {
      prompt = text
      return false
    }
  )
  expect(prompt).toBe('Duplicate source: "NAS — Media Share" already points here.')
})
