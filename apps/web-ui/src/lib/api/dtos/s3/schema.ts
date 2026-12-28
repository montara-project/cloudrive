import { requiredString } from '@cloudrive/shared/lib'
import z from 'zod'

import { poolField } from '../../pool-ref'

// Mirrors the server's bucket naming rule (3-63 chars, lowercase, dots/dashes).
const bucketName = requiredString('bucket name').regex(
  /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
  '3-63 chars: lowercase letters, numbers, dots and dashes'
)

export const CreateS3CredentialSchema = z.object({
  label: z.string(),
})

export const CreateS3BucketSchema = z.object({
  name: bucketName,
  /** An account ID, or a pool in the form of pool-ref.ts. */
  destination: requiredString('destination'),
  root_prefix: z.string(),
})

export type CreateS3CredentialDto = z.infer<typeof CreateS3CredentialSchema>
type BucketDestination =
  | { storage_account_id: string }
  | { virtual_pool_id: string }
  | { shared_pool_id: string }
export type CreateS3BucketDto = { name: string; root_prefix?: string } & BucketDestination

/** The server accepts exactly one destination field. */
export const s3BucketBody = ({
  name,
  destination,
  root_prefix,
}: z.infer<typeof CreateS3BucketSchema>): CreateS3BucketDto => ({
  name,
  ...(poolField(destination) ?? { storage_account_id: destination }),
  ...(root_prefix && { root_prefix }),
})
