import { expect, test } from 'bun:test'

import { rootScope } from '../src/components/block/s3/bucket-model'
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
