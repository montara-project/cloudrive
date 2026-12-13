import { requiredString } from '@cloudrive/shared/lib'
import z from 'zod'

// Optional fields stay plain strings ('' = unset) so the schema input type
// matches the form state; the API clears the column on ''.
export const UpdateProfileSchema = z.object({
  first_name: requiredString('first name'),
  last_name: z.string(),
  job_title: z.string(),
  bio: z.string(),
  phone: z.string(),
})

export type UpdateProfileDto = z.infer<typeof UpdateProfileSchema>
