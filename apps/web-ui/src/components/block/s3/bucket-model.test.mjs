import { expect, test } from 'bun:test'

import { duplicateFolderNames, prefixProblem, rootScope } from './bucket-model'

test('rootScope matches the gateway directory scope', () => {
  expect(rootScope('')).toBe('')
  expect(rootScope('docs')).toBe('docs/')
  expect(rootScope('/docs/')).toBe('docs/')
  expect(rootScope('a/b')).toBe('a/b/')
})

test('prefixProblem accepts folder paths the gateway can scope to', () => {
  for (const prefix of ['', '/', 'docs', 'docs/', '/Campaign assets/', 'a/b/c']) {
    expect(prefixProblem(prefix)).toBeUndefined()
  }
})

test('prefixProblem rejects paths that would escape or misname a folder', () => {
  expect(prefixProblem('work:files', 'local')).toBeTypeOf('string')
  expect(prefixProblem('work:files', 'smb')).toBeTypeOf('string')
  expect(prefixProblem('work:files', 's3_compatible')).toBeUndefined()
  for (const prefix of [
    '../x',
    'a/../b',
    './x',
    'a/./b',
    'a//b/',
    'a/   /b',
    'a\tb',
    'x\u007f',
    'a\u0085b',
    'a\\b/',
    '..',
  ]) {
    expect(prefixProblem(prefix)).toBeTypeOf('string')
  }
})

test('duplicateFolderNames finds names listed more than once', () => {
  expect(duplicateFolderNames(['a', 'b', 'c'])).toEqual(new Set())
  expect(duplicateFolderNames(['a', 'b', 'a', 'b', 'a'])).toEqual(new Set(['a', 'b']))
})
