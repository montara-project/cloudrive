import z from 'zod'

/** An optional or required whole number typed into a text field. */
const whole = (max: number, message: string) =>
  z.string().refine((value) => /^\d+$/.test(value) && +value >= 1 && +value <= max, { message })

export const PublicLinkSchema = z.object({
  days: z.number(),
  password: z
    .string()
    .refine((value) => !value || ([...value].length >= 8 && [...value].length <= 128), {
      message: 'Use 8 to 128 characters',
    }),
  max_downloads: whole(100000, 'Enter a number from 1 to 100000').or(z.literal('')),
})

const TYPE = /^(\.[a-z0-9][a-z0-9._+-]{0,19}|[a-z0-9.+-]{1,60}\/(\*|[a-z0-9.+-]{1,100}))$/
export const splitTypes = (value: string) =>
  value
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)

export const UploadLinkSchema = z.object({
  name: z.string().trim().min(1, 'Enter a title').max(255, 'Use 255 characters or fewer'),
  days: z.number(),
  max_files: whole(1000, 'Enter a number from 1 to 1000'),
  max_size_mb: whole(5 * 1024 * 1024, 'Enter a size of at least 1 MB'),
  allowed_types: z
    .string()
    .refine(
      (value) => splitTypes(value).length <= 50 && splitTypes(value).every((t) => TYPE.test(t)),
      {
        message: 'Use types such as .pdf or image/*',
      }
    ),
})

export type CreateUploadLinkDto = {
  folder_id: string
  name: string
  days: number
  max_files: number
  max_file_size: number
  allowed_types: string[]
}
