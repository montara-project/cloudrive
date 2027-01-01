// Keeps the query of /connect while the user is away to sign in or to connect
// a provider. localStorage, because a magic link opens in a new tab.
const KEY = 'cloudrive.connect-request'
const LIFETIME_MS = 30 * 60 * 1000

export type ConnectRequest = {
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
}

/** Reads the raw query: the router would parse a numeric state as a number. */
export function parseConnectRequest(search: string): ConnectRequest | null {
  const params = new URLSearchParams(search)
  const request = {
    clientId: params.get('client_id') ?? '',
    redirectUri: params.get('redirect_uri') ?? '',
    state: params.get('state') ?? '',
    codeChallenge: params.get('code_challenge') ?? '',
  }
  const isComplete = Object.values(request).every(Boolean)
  return isComplete && params.get('code_challenge_method') === 'S256' ? request : null
}

export function saveConnectRequest({
  clientId,
  redirectUri,
  state,
  codeChallenge,
}: ConnectRequest) {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  })
  localStorage.setItem(
    KEY,
    JSON.stringify({ query: query.toString(), expires: Date.now() + LIFETIME_MS })
  )
}

export function clearConnectRequest() {
  localStorage.removeItem(KEY)
}

/** Where to resume a saved request, with the result of a provider callback. */
export function pendingConnectUrl(): string | null {
  const raw = localStorage.getItem(KEY)
  if (!raw) return null
  const { query, expires } = JSON.parse(raw) as { query: string; expires: number }
  if (expires < Date.now()) {
    clearConnectRequest()
    return null
  }
  const params = new URLSearchParams(query)
  const current = new URLSearchParams(window.location.search)
  for (const name of ['connected', 'status', 'reason']) {
    const value = current.get(name)
    if (value) params.set(name, value)
  }
  return '/connect?' + params.toString()
}

/** The app's address with the outcome: a code, or an error on Cancel. */
export function connectResultUrl(
  { redirectUri, state }: ConnectRequest,
  outcome: { code: string } | { error: string }
) {
  const url = new URL(redirectUri)
  for (const [name, value] of Object.entries({ ...outcome, state }))
    url.searchParams.set(name, value)
  return url.toString()
}
