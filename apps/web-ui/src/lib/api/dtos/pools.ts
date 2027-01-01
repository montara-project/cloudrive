import { requiredString } from '@cloudrive/shared/lib'
import z from 'zod'

import type { PoolRouting } from '../models/pools'

export const CreatePoolSchema = z.object({
  folder: requiredString('folder'),
  name: requiredString('name'),
  owner_account_id: requiredString('owner account'),
  member_account_ids: z.array(z.string()),
})
export const UpdatePoolSchema = CreatePoolSchema.pick({ name: true, member_account_ids: true })

export const PoolItemNameSchema = z.object({
  name: requiredString('name')
    .max(255, 'Name must be 255 characters or fewer')
    .refine(
      (value) => {
        const trimmed = value.trim()
        return (
          trimmed.length > 0 &&
          trimmed !== '.' &&
          trimmed !== '..' &&
          !trimmed.includes('/') &&
          !trimmed.includes('\\') &&
          !/\p{Cc}/u.test(trimmed)
        )
      },
      { message: 'Enter a valid name without path separators' }
    ),
})

export type CreatePoolDto = z.infer<typeof CreatePoolSchema>
export type UpdatePoolDto = Partial<
  z.infer<typeof UpdatePoolSchema> & { upload_routing: PoolRouting }
>
export type PoolItemNameFormDto = z.infer<typeof PoolItemNameSchema>

export type CreatePoolFolderDto = {
  folder_id: string
  name: string
}

export type RenamePoolFileDto = {
  folder_id: string
  name: string
}

export type MovePoolFileDto = {
  folder_id: string
  destination_id: string
}

export type TrashPoolFileDto = {
  folder_id: string
  confirm: string
}

export type CreatePoolUploadDto = {
  idempotency_key: string
  name: string
  size: number
  mime_type: string
  folder_id?: string
}
