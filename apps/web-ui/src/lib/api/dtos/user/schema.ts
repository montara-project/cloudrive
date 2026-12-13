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
  notification_prefs: z
    .object({
      file_shared: z.boolean(),
      link_opened: z.boolean(),
      storage_alert: z.boolean(),
      weekly_digest: z.boolean(),
      product_news: z.boolean(),
      digest: z.enum(['immediately', 'daily', 'weekly']),
    })
    .optional(),
  general_prefs: z
    .object({
      language: z.enum(['en', 'id', 'de']),
      date_format: z.enum(['long', 'numeric', 'iso']),
      time_zone: z.string(),
      upload_destination: z.string(),
      auto_rename: z.boolean(),
      resume_uploads: z.boolean(),
      confirm_delete: z.boolean(),
    })
    .optional(),
})

export type UpdateProfileDto = z.infer<typeof UpdateProfileSchema>
