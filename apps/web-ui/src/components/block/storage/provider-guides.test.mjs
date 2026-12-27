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
    if (slug !== 'smb' && slug !== 's3_compatible')
      expect(guide.consoleLink[1]).toStartWith('https://')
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

for (const [brand, endpoint, region] of [
  ['aws', 's3.us-west-2.amazonaws.com', 'us-west-2'],
  ['b2', 's3.us-west-004.backblazeb2.com', 'us-west-004'],
  ['wasabi', 's3.us-east-2.wasabisys.com', 'us-east-2'],
  ['spaces', 'nyc3.digitaloceanspaces.com', 'us-east-1'],
  ['hetzner', 'fsn1.your-objectstorage.com', 'fsn1'],
  ['e2', 's3.us-midwest-1.idrivee2.com', 'us-midwest-1'],
  ['storj', 'gateway.storjshare.io', 'us-east-1'],
  ['other', 's3.example.org:9000', 'us-east-1'],
]) {
  test(`selects the ${brand} guide without adding a provider`, () => {
    const guide = providerGuide('s3_compatible', brand)
    expect(guide.example).toEqual({ endpoint, region })
    expect(guide.steps.length).toBeGreaterThanOrEqual(4)
    expect(guide.troubleshooting).toBeTruthy()
    if (brand === 'other') expect(guide.consoleLink).toBeUndefined()
    else expect(guide.consoleLink[1]).toStartWith('https://')
    expect(providerGuide(brand)).toBeUndefined()
  })
}

test('defaults to generic S3 and never substitutes a different brand', () => {
  expect(providerGuide('s3_compatible')).toEqual(providerGuide('s3_compatible', 'other'))
  expect(providerGuide('s3_compatible', 'unknown')).toBeUndefined()
})
test('Google guide notes the testing lifetime', () => {
  expect(providerGuide('google_drive').steps.join(' ')).toContain('7 days')
})

for (const slug of ['mega', 'pcloud']) {
  test(slug + ' warns before using a real account', () => {
    expect(providerGuide(slug).steps[0]).toMatch(/Beta.*not been tested.*test account/)
  })
}

test('pCloud explains social login and cooldown', () => {
  const guide = providerGuide('pcloud')
  expect(guide.steps.join(' ')).toMatch(/Google.*Forgot password.*Never enter your Google password/)
  expect(guide.troubleshooting).toContain('60 seconds')
})
