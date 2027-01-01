import { afterAll, beforeEach, expect, setSystemTime, test } from 'bun:test'

import {
  clearConnectRequest,
  connectResultUrl,
  parseConnectRequest,
  pendingConnectUrl,
  saveConnectRequest,
} from './connect-request'

const query =
  '?client_id=tera-router&redirect_uri=https%3A%2F%2Fapp.example.com%2Fsettings%2Fstorage&state=12345678901234567890&code_challenge=abc&code_challenge_method=S256'

const original = { localStorage: globalThis.localStorage, window: globalThis.window }
afterAll(() => {
  Object.assign(globalThis, original)
  setSystemTime()
})

beforeEach(() => {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  }
  globalThis.window = { location: { search: '' } }
  setSystemTime()
})

test('a request needs every field and S256', () => {
  expect(parseConnectRequest(query)?.state).toBe('12345678901234567890')
  expect(parseConnectRequest(query.replace('S256', 'plain'))).toBeNull()
  expect(parseConnectRequest(query.replace('state=', 'x='))).toBeNull()
})

test('a saved request comes back with the provider result, then expires', () => {
  const request = parseConnectRequest(query)
  expect(pendingConnectUrl()).toBeNull()
  saveConnectRequest(request)
  window.location.search = '?connected=dropbox&status=ok&code=other'
  const url = new URL(pendingConnectUrl(), 'https://cloudrive.example')
  expect(url.pathname).toBe('/connect')
  expect(parseConnectRequest(url.search)).toEqual(request)
  expect(url.searchParams.get('connected')).toBe('dropbox')
  expect(url.searchParams.has('code')).toBe(false)

  setSystemTime(new Date(Date.now() + 31 * 60 * 1000))
  expect(pendingConnectUrl()).toBeNull()
  setSystemTime()
  saveConnectRequest(request)
  clearConnectRequest()
  expect(pendingConnectUrl()).toBeNull()
})

test('the result goes to the registered address with the state', () => {
  const request = parseConnectRequest(query)
  const allowed = new URL(connectResultUrl(request, { code: 'a b' }))
  expect(allowed.origin + allowed.pathname).toBe(request.redirectUri)
  expect(allowed.searchParams.get('code')).toBe('a b')
  expect(allowed.searchParams.get('state')).toBe(request.state)
  expect(connectResultUrl(request, { error: 'access_denied' })).toContain('error=access_denied')
})
