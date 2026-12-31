import { beforeEach, expect, mock, test } from 'bun:test'

// One cookie jar and one lock manager, shared by two copies of the module like two browser tabs.
const jar = new Map()
let queue = Promise.resolve()
globalThis.document ??= {}
Object.defineProperty(globalThis.document, 'cookie', {
  configurable: true,
  get: () => [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
  set: (line) => {
    const [pair, ...attributes] = line.split('; ')
    const at = pair.indexOf('=')
    if (attributes.includes('Max-Age=0')) jar.delete(pair.slice(0, at))
    else jar.set(pair.slice(0, at), pair.slice(at + 1))
  },
})
globalThis.window ??= globalThis
globalThis.window.location ??= { protocol: 'http:', origin: 'http://localhost:3000' }
Object.defineProperty(globalThis.navigator, 'locks', {
  configurable: true,
  value: { request: (_, run) => (queue = queue.then(run, run)) },
})

let refresh
mock.module('../src/lib/auth/client', () => ({
  authClient: { refreshTokenPair: (body) => refresh(body) },
}))
const tabA = await import('../src/lib/auth/refresh?tab=a')
const tabB = await import('../src/lib/auth/refresh?tab=b')
const { clearAuthTokens, SESSION_QUERY_KEY } = await import('../src/lib/auth/token-storage')
const { getQueryClient } = await import('../src/lib/providers/query-client')

beforeEach(() => {
  jar.clear()
  jar.set('authRefreshToken', 'r1')
  jar.set('authUser', '%7B%7D')
})

test.each([429, 500, 503])('a refresh answered with %d keeps the session', async (status) => {
  refresh = async () => ({ data: null, error: { status } })
  await expect(tabA.getValidAccessToken()).rejects.toThrow()
  expect(jar.get('authRefreshToken')).toBe('r1')
  refresh = async () => ({ data: { access_token: 'a2', refresh_token: 'r2', expires_in: 900 } })
  expect(await tabA.getValidAccessToken()).toBe('a2')
})

test('a rejected refresh token ends the session', async () => {
  refresh = async () => ({ data: null, error: { status: 401 } })
  expect(await tabA.getValidAccessToken()).toBeNull()
  expect(jar.size).toBe(0)
})

test('two tabs exchange one refresh token once', async () => {
  let live = 1
  let calls = 0
  refresh = async ({ refresh_token }) => {
    calls++
    const ok = refresh_token === `r${live}`
    if (ok) live++
    const next = live
    await Bun.sleep(ok ? 5 : 20)
    return ok
      ? { data: { access_token: `a${next}`, refresh_token: `r${next}`, expires_in: 900 } }
      : { data: null, error: { status: 401 } }
  }
  expect(await Promise.all([tabA.getValidAccessToken(), tabB.getValidAccessToken()])).toEqual([
    'a2',
    'a2',
  ])
  expect(calls).toBe(1)
  expect(jar.get('authRefreshToken')).toBe('r2')
})

test('clearing the tokens signs mounted gates out and drops other data', () => {
  const client = getQueryClient()
  client.setQueryData(['session'], { user: { id: 'u1' } })
  client.setQueryData(['organizations'], [1])
  clearAuthTokens()
  expect(client.getQueryData(SESSION_QUERY_KEY)).toBeNull()
  expect(client.getQueryData(['organizations'])).toBeUndefined()
})
