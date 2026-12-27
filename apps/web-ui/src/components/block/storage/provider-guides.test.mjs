import { expect, test } from 'bun:test'

import { providerGuide } from './provider-guides'

for (const [slug, field] of Object.entries({
  google_drive: 'GOOGLE_CLIENT_ID',
  onedrive: 'ONEDRIVE_CLIENT_ID',
  dropbox: 'DROPBOX_CLIENT_ID',
  s3_compatible: 'secret_access_key',
  mega: 'email and password',
  pcloud: 'auth',
  smb: 'share',
})) {
  test(`selects setup instructions for ${slug}`, () => {
    const guide = providerGuide(slug)
    expect(guide.steps.join(' ')).toContain(field)
    expect(guide.troubleshooting).toBeTruthy()
    if (slug !== 'smb') expect(guide.consoleLink[1]).toStartWith('https://')
  })
}

test('unsupported providers do not inherit S3 setup', () => {
  expect(providerGuide('unknown')).toBeUndefined()
})

test('Local explains setup, access restrictions and permanent deletion', () => {
  const steps = providerGuide('local').steps.join(' ')
  for (const term of [
    'LOCAL_STORAGE_ROOT',
    'disables Local',
    'super user',
    'relative subfolder',
    'permanent',
  ])
    expect(steps).toContain(term)
})
