export function readToken(hash: string) {
  return new URLSearchParams(hash).get('token')?.trim() || undefined
}
export function resetToken(link: string, origin: string) {
  try {
    const url = new URL(link.trim())
    if (
      url.origin === origin &&
      url.pathname === '/reset-password' &&
      !url.username &&
      !url.password
    )
      return readToken(url.hash.slice(1))
  } catch {
    return undefined
  }
}
export function passwordIssues(password: string, confirm: string) {
  return {
    password:
      password.length < 8
        ? 'Use at least 8 characters.'
        : new TextEncoder().encode(password).length > 128
          ? 'Use at most 128 bytes.'
          : '',
    confirm: password !== confirm ? 'Passwords don’t match. Re-enter your new password.' : '',
  }
}
