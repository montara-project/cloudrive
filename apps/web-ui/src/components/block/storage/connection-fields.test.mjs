import { test, expect } from 'bun:test'

import { connectionConfig, connectionFields, s3Endpoint } from './connection-fields'

test('an S3 URL becomes the connector host and transport settings', () => {
  expect(s3Endpoint('https://s3.us-east-1.amazonaws.com/')).toEqual({
    host: 's3.us-east-1.amazonaws.com',
    secure: true,
  })
  expect(s3Endpoint('store.example:9000')).toEqual({ host: 'store.example:9000', secure: true })
  expect(s3Endpoint('http://localhost:9000')).toEqual({ host: 'localhost:9000', secure: false })
  for (const input of [
    'https://user:pass@store.example',
    'https://store.example/bucket',
    'ftp://host',
    'host?key=test',
    'https://',
    'host:90000',
  ])
    expect(s3Endpoint(input)).toBeUndefined()
})

test('only the selected protocol receives credentials, never public settings', () => {
  const value = {
    ...connectionFields,
    endpoint: 'https://s3.us-east-1.amazonaws.com',
    region: 'us-east-1',
    bucket: 'archive',
    access_key_id: 'example',
    secret_access_key: ' secret ',
    host: 'nas.local',
    share: 'Team',
    username: 'example',
    password: ' private ',
    root_prefix: 'reports',
  }
  const s3 = connectionConfig('s3_compatible', value)
  expect(s3.brand).toBe('aws')
  expect(JSON.parse(s3.credentials)).toEqual({
    endpoint: 's3.us-east-1.amazonaws.com',
    bucket: 'archive',
    access_key_id: 'example',
    secret_access_key: ' secret ',
  })
  expect(JSON.parse(s3.settings)).toEqual({
    region: 'us-east-1',
    secure: true,
    root_prefix: 'reports',
  })
  const smb = connectionConfig('smb', value)
  expect(JSON.parse(smb.credentials)).toEqual({
    host: 'nas.local',
    port: '445',
    share: 'Team',
    username: 'example',
    password: ' private ',
    domain: '',
  })
  expect(JSON.parse(smb.settings)).toEqual({ root_prefix: 'reports' })
  expect(connectionConfig('oauth2_cloud', value).credentials).toBe('')
})
