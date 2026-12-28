import { requiredString } from '@cloudrive/shared/lib'
import z from 'zod'

export const CreatePoolSchema = z.object({
  folder: requiredString('folder'),
  name: requiredString('name'),
  owner_account_id: requiredString('owner account'),
  member_account_ids: z.array(z.string()),
})
export const UpdatePoolSchema = CreatePoolSchema.pick({ name: true, member_account_ids: true })

export type CreatePoolDto = z.infer<typeof CreatePoolSchema>
export type UpdatePoolDto = Partial<z.infer<typeof UpdatePoolSchema>>

export type CreatePoolUploadDto = {
  idempotency_key: string
  name: string
  size: number
  mime_type: string
  folder_id?: string
}
