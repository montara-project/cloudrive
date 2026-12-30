import { expect, test } from 'bun:test'

import { rootScope, suggestBucketName } from '../src/components/block/s3/bucket-model'
import { CreateS3BucketSchema } from '../src/lib/api/dtos/s3/schema'

test('bucket previews use the same directory scope as the gateway', () => {
  for (const prefix of ['', '/']) expect(rootScope(prefix)).toBe('')
  for (const prefix of ['Campaign assets', 'Campaign assets/', '/Campaign assets/'])
    expect(rootScope(prefix)).toBe('Campaign assets/')
  expect(rootScope('a/b')).toBe('a/b/')
})
test('gateway accepts lowercase bucket names of 3–63 characters', () => {
  const name = CreateS3BucketSchema.shape.name
  for (const v of ['abc', 'client-files.1', 'a'.repeat(63)])
    expect(name.safeParse(v).success).toBe(true)
  for (const v of ['ab', 'a'.repeat(64), 'Bad', '-abc', 'abc.', 'a b'])
    expect(name.safeParse(v).success).toBe(false)
})

test('suggested bucket names are valid and free', () => {
  const name = CreateS3BucketSchema.shape.name
  expect(suggestBucketName('Team Documents', [])).toBe('team-documents')
  expect(suggestBucketName('ann.lee@example.com', [])).toBe('ann-lee-example-com')
  expect(suggestBucketName('drive', ['drive'])).toBe('drive-2')
  expect(suggestBucketName('drive-2', ['drive', 'drive-2', 'drive-3'])).toBe('drive-4')
  for (const label of ['', 'A', '写真', '--', 'x'.repeat(200), 'a'.repeat(49) + ' b c'])
    for (const taken of [[], [suggestBucketName(label, [])]]) {
      const suggested = suggestBucketName(label, taken)
      expect(name.safeParse(suggested).success).toBe(true)
      expect(taken).not.toContain(suggested)
    }
})
