import { test, expect } from 'bun:test'

import { passwordIssues, resetToken, readToken } from './password-model'

const origin = 'https://drive.example'
const link = origin + '/reset-password'
test('accepts email fragment tokens only from the local reset page', () => {
  expect(resetToken(link + '#token=a%2Bb', origin)).toBe('a+b')
  expect(readToken('token=a%2Bb')).toBe('a+b')
  for (const value of [
    'abc',
    link + '?token=x',
    link + '#token=%20',
    origin + '/settings#token=x',
    'https://other.example/reset-password#token=x',
  ]) {
    expect(resetToken(value, origin)).toBeUndefined()
  }
})
test('requires matching passwords and enforces the byte limit', () => {
  expect(passwordIssues('1234567', '1234567').password).toBeTruthy()
  expect(passwordIssues('12345678', '12345679').confirm).toBeTruthy()
  const boundary = 'é'.repeat(64)
  expect(passwordIssues(boundary, boundary)).toEqual({ password: '', confirm: '' })
  expect(passwordIssues(boundary + 'x', boundary + 'x').password).toBeTruthy()
})
