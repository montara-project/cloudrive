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
  expect(providerGuide('local')).toBeUndefined()
  expect(providerGuide('unknown')).toBeUndefined()
})
