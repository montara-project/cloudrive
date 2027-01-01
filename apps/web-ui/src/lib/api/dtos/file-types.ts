import z from 'zod'

/** The API accepts extensions ("mp4"), MIME types and MIME groups ("video/*"). */
const pattern = /^([a-z0-9][a-z0-9.+-]{0,31}|[a-z]+\/(\*|[a-z0-9][a-z0-9.+-]{0,99}))$/

export const parseFileTypes = (text: string) => [
  ...new Set(
    text
      .toLowerCase()
      .split(/[\s,;]+/)
      .map((type) => type.replace(/^\./, ''))
      .filter(Boolean)
  ),
]

export const fileTypesField = z
  .string()
  .refine((text) => parseFileTypes(text).every((type) => pattern.test(type)), {
    message: 'Use extensions such as mp4 or groups such as video/*, separated by commas',
  })
  .refine((text) => parseFileTypes(text).length <= 50, { message: 'Use at most 50 file types' })
