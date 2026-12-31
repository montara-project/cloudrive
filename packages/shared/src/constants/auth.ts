export const AUTH_STORAGE_KEYS = {
  REFRESH_TOKEN: 'authRefreshToken',
  ACCESS_TOKEN: 'authAccessToken',
  ID_TOKEN: 'authIdToken',
  USER: 'authUser',
  ACCESS_TOKEN_EXPIRES_AT: 'authAccessTokenExpiresAt',
  REFRESH_TOKEN_EXPIRES_AT: 'authRefreshTokenExpiresAt',
  AUTH_STORAGE: 'authStorage',
} as const

/** How long a `/v1/me` answer is reused before the session is checked again. */
export const SESSION_POLL_INTERVAL_MS = 5 * 60_000

export enum AUTH_ERROR_TYPE {
  INVALID_LOGIN_CREDENTIALS = 'INVALID_LOGIN_CREDENTIALS',
  INVALID_CREDENTIALS = 'INVALID_CREDENTIALS',
}

export enum AUTH_PROVIDER {
  GOOGLE = 'google',
  CUSTOM = 'custom',
}
