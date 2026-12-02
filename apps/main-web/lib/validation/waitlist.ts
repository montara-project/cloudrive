import { EMAIL_MESSAGE, EMAIL_PATTERN } from '@cloudrive/shared/dtos'
import { z } from 'zod'

export const waitlistSchema = z.object({
  email: z.string().trim().toLowerCase().regex(EMAIL_PATTERN, EMAIL_MESSAGE),
})

export type WaitlistDto = z.infer<typeof waitlistSchema>

export type WaitlistEntry = {
  ok: boolean
  position?: number
  error?: string
}
